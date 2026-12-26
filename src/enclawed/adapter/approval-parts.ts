// enclawed adapter kit: what a remembered ("approve always") approval of an
// asked shell line is keyed by, decided here so an adapter only stores the
// rules (with its audit record and the person's second factor), shows the
// words this module returns and passes the person's answer back.
//
// Two kinds, beyond an adapter's exact-words rule for one simple command:
//
//   - a line of several commands (`;`, `&&`, `||`, `|`, redirections,
//     assignments, export, cd): each part that needs a person becomes its own
//     rule (rememberPlanOfLine). A part's rule is its words after expansion and
//     the directory it runs in, plus the directories it writes into by
//     redirection and what the line exported before it, when any. A later line
//     is answered only when every part of it that needs a person matches an
//     active rule (rememberedHit) and its other parts are harmless;
//   - a history-preserving git push (Decision.rememberKey): its remote URL.
//
// A part that must never be remembered keeps the line once-only, with a closed
// reason code (REMEMBER_ONCE_ONLY) and the part it is about named first.

import fs from "node:fs";
import path from "node:path";
import {
  changesShellCommands,
  classifyEnv,
  codeLoadingEnvOf,
  isRefusedEnvClass,
} from "./env-trust.js";
import { isInside, isProtectedPath, realpathNearestSync, type ProtectedSet } from "./fs-probe.js";
import {
  parseCompound,
  rememberableEnvName,
  simpleCommandText,
  type SimpleCommand,
} from "./shell-compound.js";
import { splitSimpleCommand } from "./shell-readonly.js";
import type { Decision } from "./types.js";
import { sanitizeText } from "./untrusted.js";

/** The version of this API (an adapter checks it before relying on these shapes). */
export const APPROVAL_PARTS_VERSION = 1 as const;

/** One simple command, exactly (an adapter's own single-command rule has this shape too). */
export type ShellMatch = Readonly<{
  kind: "shell";
  tool: "Bash";
  argv: readonly string[];
  cwd: string;
}>;
/** A part of a line that writes by redirection or runs after the line exported something. */
export type ShellPartMatch = Readonly<{
  kind: "shellpart";
  tool: "Bash";
  argv: readonly string[];
  cwd: string;
  writeDirs: readonly string[];
  env: Readonly<Record<string, string>>;
}>;
/** Each part of a line that needs a person: saved as one rule per part, never as one rule. */
export type PartsMatch = Readonly<{
  kind: "parts";
  tool: "Bash";
  parts: readonly (ShellMatch | ShellPartMatch)[];
}>;
/** A history-preserving git push to one remote URL. */
export type GitPushMatch = Readonly<{ kind: "git-push"; url: string }>;
export type RememberMatch = ShellMatch | ShellPartMatch | PartsMatch | GitPushMatch;

/**
 * Why a line is approved once only (closed codes), as the prompt says them.
 * The part each is about is the first of `asking`.
 */
/** At most this many parts of one line are remembered by one approval. */
const MAX_PARTS = 16;

export const REMEMBER_ONCE_ONLY = Object.freeze({
  line: "the line as a whole needs approval, not one of its parts alone",
  commit:
    "a part is a git commit that needs a person (it rewrites a commit, signs, or the repository's hooks or configuration start a program), approved this time only (named first under Asking because of)",
  alone:
    "a part needs approval and cannot be read as a command of its own (a here-document, a value not known before it runs, or files a listing names; named first under Asking because of)",
  piped:
    "a part that needs approval reads the output of the command before it (named first under Asking because of)",
  reads:
    "a command reads files after a part that needs approval and could have changed them (named first under Asking because of)",
  denied: "a part of this line is refused",
  parts: `more parts of this line need approval than one approval can remember (${MAX_PARTS})`,
  pattern: "the part that needs approval names files by a pattern or ~",
  loads:
    "a part that needs approval runs with a variable set by the line that can change what code it loads or where it connects (named first under Asking because of)",
} as const);
export type RememberOnceOnlyCode = keyof typeof REMEMBER_ONCE_ONLY;

/** A part decided alone (the engine's decidePreAction of the part's own text, where it runs). */
export type PartDecider = (
  text: string,
  cwd: string,
) => Promise<Pick<Decision, "outcome" | "codes" | "contain"> | null>;

export type RememberPlan =
  | Readonly<{ ok: true; match: PartsMatch; asking: readonly string[] }>
  | Readonly<{ ok: false; code: RememberOnceOnlyCode; asking: readonly string[] }>;

// File-descriptor stdin filters: allowed after a part in its own pipe (`make 2>&1 | tail -20`).
// Per program: options that take a value, and how many operands it may have.
const STDIN_FILTERS: Readonly<Record<string, { values: readonly string[]; operands: number }>> = {
  head: { values: ["-n", "-c", "--lines", "--bytes"], operands: 0 },
  tail: { values: ["-n", "-c", "--lines", "--bytes"], operands: 0 },
  grep: { values: ["-e", "-m", "-A", "-B", "-C", "--max-count", "--regexp"], operands: 1 },
  wc: { values: [], operands: 0 },
  sort: { values: ["-k", "-t", "--key", "--field-separator"], operands: 0 },
  uniq: { values: ["-f", "-s", "-w"], operands: 0 },
  cut: { values: ["-d", "-f", "-c", "-b", "--delimiter", "--fields"], operands: 0 },
  tr: { values: [], operands: 2 },
  cat: { values: [], operands: 0 },
};

/** Is `argv` a filter of its standard input with no file operand? */
export function stdinFilterArgv(argv: readonly string[]): boolean {
  const f = Object.hasOwn(STDIN_FILTERS, argv[0] ?? "") ? STDIN_FILTERS[argv[0]] : null;
  if (!f) {
    return false;
  }
  let operands = 0;
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      operands += argv.length - i - 1;
      break;
    }
    if (a.startsWith("-") && a !== "-") {
      if (f.values.includes(a)) {
        i++;
      }
      // A file named by an option (grep -f FILE, sort -o FILE, -T DIR) is a file operand.
      if (
        /^-(?:f|o|T)$|^--(?:file|output|temporary-directory|files0-from)(?:=|$)/.test(a) &&
        !(argv[0] === "cut" && a === "-f")
      ) {
        return false;
      }
      continue;
    }
    operands++;
  }
  return operands <= f.operands;
}

// Programs that only print their words or compare them: harmless anywhere in a line.
const OUTPUT_ONLY = new Set(["echo", "printf", "true", "false", ":", "test", "["]);
// Programs that run code the line's checks do not read (a build or test runner over a tree):
// once a part that needs a person runs one, that code could itself read and print any file the
// user can, so a later read in the same line gives nothing more.
const CODE_RUNNERS = new Set([
  "make",
  "gmake",
  "cmake",
  "ctest",
  "ninja",
  "meson",
  "pytest",
  "tox",
  "nox",
  "cargo",
  "go",
  "npm",
  "pnpm",
  "yarn",
  "gradle",
  "mvn",
]);

function runsUncheckedCode(
  argv: readonly string[],
  cwd: string,
  projectDir: string | null,
): boolean {
  const prog = path.basename(argv[0] ?? "");
  if (CODE_RUNNERS.has(prog)) {
    return true;
  }
  if (/^python(?:3(?:\.\d+)?)?$/.test(prog)) {
    const m = argv.indexOf("-m");
    return m > 0 && ["pytest", "unittest", "tox", "nox"].includes(argv[m + 1] ?? "");
  }
  if ((argv[0] ?? "").includes("/") && projectDir) {
    const abs = path.resolve(cwd, argv[0]);
    const proj = path.resolve(projectDir);
    return abs === proj || abs.startsWith(`${proj}${path.sep}`);
  }
  return false;
}

/**
 * Whether a variable the line gives a part (NAME=VALUE before it, or an earlier
 * export) cannot change what code the part loads or where it connects, so a
 * rule may name the part with it: a name the line may set for a remembered part
 * (shell-compound rememberableEnvName: no shell variable, no LD_*, PYTHON*,
 * NODE_*, PERL*, RUBY*, LUA_*, JAVA_*, GIT_*, *_PATH, *_OPTIONS, ...), none the
 * engine treats as code-loading (env-trust codeLoadingEnvOf), none that changes
 * what read-only commands do (changesShellCommands), none of a class refused
 * from a repository (load, credential, destination, trust, telemetry), and no
 * list of libraries or audit modules (OMP_TOOL_LIBRARIES, *_AUDIT).
 */
export function neutralEnv(name: string, value: string): boolean {
  return (
    rememberableEnvName(name) &&
    codeLoadingEnvOf({ [name]: value === "" ? "x" : value }) === null &&
    !changesShellCommands(name) &&
    !isRefusedEnvClass(classifyEnv(name, value).class) &&
    !/(?:^|_)(?:LIBRARIES|AUDIT)(?:_|$)/i.test(name)
  );
}

/**
 * The directories a `tee` in a pipe writes into, when it is read like a
 * redirection of the parts before it: `tee [-a] [-i] FILE...` from PATH, fed by
 * the pipe, with no assignment or redirection of its own, every FILE a literal
 * name (no pattern) whose real path is a file (or a new name) inside the
 * project. null otherwise (the tee stays a part of its own).
 */
function projectTeeDirs(c: SimpleCommand, projectDir: string | null): string[] | null {
  if (
    !projectDir ||
    c.argv[0] !== "tee" ||
    !c.piped ||
    c.assigns.length ||
    (c.writes ?? []).length ||
    (c.reads ?? []).length ||
    c.globbed?.some(Boolean) ||
    c.cwds.length !== 1
  ) {
    return null;
  }
  const proj = realpathNearestSync(path.resolve(projectDir));
  const files = c.argv
    .slice(1)
    .filter((a) => !/^(?:-a|-i|-ai|-ia|--append|--ignore-interrupts)$/.test(a));
  if (files.length === 0 || files.some((f) => f.startsWith("-") || f.includes("\0"))) {
    return null;
  }
  const dirs: string[] = [];
  for (const f of files) {
    const real = realpathNearestSync(path.resolve(c.cwd, f));
    if (real === proj || !isInside(proj, real)) {
      return null;
    }
    try {
      if (!fs.lstatSync(real).isFile()) {
        return null; // a directory, a device, a fifo
      }
    } catch {
      // A new name: written as a new file there.
    }
    dirs.push(path.dirname(real));
  }
  return dirs;
}

/**
 * What an "always" approval of a line of several commands would remember:
 * one rule per part that needs a person, read from the engine's own parse of
 * the line (so `L=dir && cmd > $L/x.log` is read with its value), each part
 * decided alone (`decide`). null: not such a line (one simple command, or a
 * line the engine does not read exactly).
 *
 * Remembered only when (else a once-only code, with the part it is about first):
 *   - at least one part needs a person and none is refused ("line", "denied");
 *   - every part that needs a person stands alone ("alone"), names no file
 *     pattern the shell expands later ("pattern"), does not read the previous
 *     command's output ("piped") and is not a git commit ("commit");
 *   - after a part that needs a person, every other part only prints or
 *     compares its words, sets or exports a variable, changes the directory,
 *     runs contained, filters that part's own pipe, or reads files only when a
 *     part before it that needs a person runs code its checks do not read.
 *     Otherwise a read decided before the part ran could read what the part
 *     changed (`ln -s ~/.ssh/id_rsa x && cat x`) ("reads").
 */
type PlanOptions = Readonly<{
  cwd: string;
  home: string | null;
  env: Readonly<Record<string, string>> | null;
  zsh: boolean;
  projectDir: string | null;
  decide: PartDecider;
}>;

export async function rememberPlanOfLine(
  command: string,
  o: PlanOptions,
): Promise<RememberPlan | null> {
  if (typeof command !== "string" || !path.isAbsolute(o.cwd)) {
    return null;
  }
  if (splitSimpleCommand(command).ok) {
    return null;
  }
  const ctx = { cwd: o.cwd, home: o.home, env: o.env, zsh: o.zsh };
  const p = parseCompound(command, ctx, { fileRedirects: true });
  if (p.ok) {
    return planOfCommands(p.commands, o);
  }
  // zsh or a shell not known to be bash, and the line passes the line's own literal with
  // blanks unquoted (`--spec $sp`): bash splits it, zsh does not. Its parts under both
  // readings (the engine decides it so, splitReadings): each reading planned alone, every
  // part of both remembered; a once-only reason of either stands.
  if (!o.zsh || !(p.detail ?? "").endsWith("(zsh does not split it)")) {
    return null;
  }
  const bash = parseCompound(command, { ...ctx, zsh: false }, { fileRedirects: true });
  const zsh = parseCompound(command, { ...ctx, zshNoSplit: true }, { fileRedirects: true });
  if (!bash.ok || !zsh.ok) {
    return null;
  }
  const a = await planOfCommands(bash.commands, o);
  const b = await planOfCommands(zsh.commands, o);
  if (!a || !b || !a.ok || !b.ok) {
    return a && !a.ok ? a : b && !b.ok ? b : null;
  }
  // A zsh part of the project's own program (a path to a file of the project) that is a bash
  // part with its split words joined (the same text read the other way) is left to the bash
  // part's rule: that program is unchecked project code with any arguments (approval-rules-match
  // sameProjectProgram). A program from PATH keeps both parts, each exact.
  const proj = o.projectDir ? realpathNearestSync(path.resolve(o.projectDir)) : null;
  const ownProgram = (m: ShellMatch | ShellPartMatch) => {
    const w = m.argv[0];
    if (!proj || !w.includes("/") || w.startsWith("~")) {
      return false;
    }
    const real = realpathNearestSync(path.resolve(m.cwd, w));
    try {
      return real !== proj && isInside(proj, real) && fs.statSync(real).isFile();
    } catch {
      return false;
    }
  };
  const joined = (m: ShellMatch | ShellPartMatch) =>
    canonicalMatch({ ...m, argv: [m.argv.join(" ")] });
  const fromBash = new Set(a.match.parts.filter(ownProgram).map(joined));
  const seen = new Set<string>();
  const parts: (ShellMatch | ShellPartMatch)[] = [];
  const asking: string[] = [];
  for (const [k, m] of [...a.match.parts, ...b.match.parts].entries()) {
    const key = canonicalMatch(m);
    const zshPart = k >= a.match.parts.length;
    if (!seen.has(key) && !(zshPart && ownProgram(m) && fromBash.has(joined(m)))) {
      seen.add(key);
      parts.push(m);
      asking.push(zshPart ? b.asking[k - a.match.parts.length] : a.asking[k]);
    }
  }
  if (parts.length > MAX_PARTS) {
    return { ok: false, code: "parts", asking };
  }
  return { ok: true, match: { kind: "parts", tool: "Bash", parts }, asking };
}

/** A plan of one reading of a line (rememberPlanOfLine): its commands, as the engine parsed them. */
async function planOfCommands(
  commands: readonly SimpleCommand[],
  o: PlanOptions,
): Promise<RememberPlan | null> {
  if (commands.length === 0) {
    return null;
  }
  const p = { commands };
  // Each asking part: its words, where it runs, the directories it writes into (its
  // redirections, and a `tee` into the project its output is piped to) and its variables.
  type Asked = {
    text: string;
    argv: readonly string[];
    cwd: string;
    writeDirs: Set<string>;
    env: Record<string, string>;
  };
  const parts: { text: string; asked?: Asked }[] = [];
  const exported: Record<string, string> = {};
  let codeRan = false;
  let askedBefore = false;
  let fail: { code: RememberOnceOnlyCode; text: string } | null = null;
  const failAt = (code: RememberOnceOnlyCode, text: string) => {
    fail ??= { code, text };
  };
  for (const c of p.commands) {
    const prog = c.argv[0] ?? "";
    const exportsHere = c.exports ?? [];
    const writes = c.writes ?? [];
    // NAME=VALUE alone (the parse runs `true`), export NAME=VALUE, cd: state for what follows.
    const state =
      (prog === "export" && exportsHere.length > 0) ||
      prog === "cd" ||
      (prog === "true" && c.argv.length === 1 && writes.length === 0);
    if (
      state ||
      (OUTPUT_ONLY.has(prog) &&
        writes.length === 0 &&
        (c.reads ?? []).length === 0 &&
        c.stdin == null &&
        !c.filesets?.length)
    ) {
      for (const e of exportsHere) {
        exported[e.name] = e.value;
      }
      continue;
    }
    const text = simpleCommandText(c);
    if (text === null) {
      // Not decidable alone: a part that needs a person here is never remembered.
      failAt("alone", c.argv.join(" "));
      parts.push({ text: c.argv.join(" ") });
      askedBefore = true;
      continue;
    }
    const d = await o.decide(text, c.cwd);
    if (d?.outcome === "deny") {
      failAt("denied", text);
      parts.push({ text });
      continue;
    }
    if (d?.outcome === "allow") {
      if (askedBefore && !d.contain && !(c.piped && stdinFilterArgv(c.argv)) && !codeRan) {
        failAt("reads", text);
      }
      continue;
    }
    // A tee into the project after a part that needs a person: a redirection of the parts
    // before it (their rules name its directories, as they name a `>` target), not a part.
    const teeDirs = d?.outcome === "ask" ? projectTeeDirs(c, o.projectDir) : null;
    const before = parts.filter((x) => x.asked);
    if (teeDirs && before.length) {
      for (const x of before) {
        for (const dir of teeDirs) {
          x.asked?.writeDirs.add(dir);
        }
      }
      continue;
    }
    // It needs a person.
    askedBefore = true;
    if (
      (d?.codes ?? []).includes("git-commit-accepts-changes") ||
      (path.basename(prog) === "git" && c.argv.includes("commit"))
    ) {
      failAt("commit", text);
    } else if (c.globbed?.some(Boolean)) {
      failAt("pattern", text);
    } else if (c.piped) {
      failAt("piped", text);
    }
    const writeDirs = new Set(
      writes.map((w) => realpathNearestSync(path.dirname(path.resolve(c.cwd, w.path)))),
    );
    const cwd = realpathNearestSync(path.resolve(c.cwd));
    // What the part runs with: the line's exports and its own NAME=VALUE words (the
    // assignment is part of what was approved, never dropped from the rule). A name that
    // can change what code it loads keeps the line once-only.
    const env: Record<string, string> = { ...exported };
    for (const a of c.assigns) {
      env[a.name] = a.value;
    }
    if (Object.entries(env).some(([k, v]) => !neutralEnv(k, v))) {
      failAt("loads", text);
    }
    parts.push({ text, asked: { text, argv: [...c.argv], cwd, writeDirs, env } });
    if (runsUncheckedCode(c.argv, c.cwd, o.projectDir)) {
      codeRan = true;
    }
  }
  const matched = parts.map((x): { text: string; match?: ShellMatch | ShellPartMatch } => {
    const a = x.asked;
    if (!a) {
      return { text: x.text };
    }
    const writeDirs = [...a.writeDirs].toSorted();
    return {
      text: x.text,
      match:
        writeDirs.length || Object.keys(a.env).length
          ? { kind: "shellpart", tool: "Bash", argv: a.argv, cwd: a.cwd, writeDirs, env: a.env }
          : { kind: "shell", tool: "Bash", argv: a.argv, cwd: a.cwd },
    };
  });
  // A part repeated word for word (a command written twice, a loop's passes):
  // one rule, named once, at its first place.
  {
    const seen = new Set<string>();
    const unique = matched.filter((x) => {
      const key = x.match ? canonicalMatch(x.match) : `text:${x.text}`;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
    matched.splice(0, matched.length, ...unique);
  }
  const asking = matched.map((x) => x.text);
  const f = fail as { code: RememberOnceOnlyCode; text: string } | null;
  if (f) {
    return { ok: false, code: f.code, asking: [f.text, ...asking.filter((t) => t !== f.text)] };
  }
  if (matched.length === 0) {
    return { ok: false, code: "line", asking };
  }
  if (matched.length > MAX_PARTS) {
    return { ok: false, code: "parts", asking };
  }
  return {
    ok: true,
    match: {
      kind: "parts",
      tool: "Bash",
      parts: matched.map((x) => x.match as ShellMatch | ShellPartMatch),
    },
    asking,
  };
}

/** The rule an asked call is remembered by when the engine keyed it beyond its words (Decision.rememberKey), or null. */
export function rememberKeyMatch(
  key: Decision["rememberKey"] | null | undefined,
): GitPushMatch | null {
  if (key && key.kind === "git-push" && typeof key.url === "string") {
    const m: GitPushMatch = { kind: "git-push", url: key.url };
    return validRememberMatch(m) ? m : null;
  }
  return null;
}

const str = (a: unknown) => typeof a === "string" && a.length <= 4096;

/** Is `m` a well-formed match of this module's kinds (shell, shellpart, parts, git-push)? */
export function validRememberMatch(m: unknown): m is RememberMatch {
  if (!m || typeof m !== "object") {
    return false;
  }
  const x = m as Record<string, unknown>;
  if (x.kind === "shell") {
    return (
      x.tool === "Bash" &&
      Array.isArray(x.argv) &&
      x.argv.length > 0 &&
      x.argv.length <= 64 &&
      x.argv.every(str) &&
      typeof x.cwd === "string" &&
      path.isAbsolute(x.cwd) &&
      x.cwd.length <= 4096 &&
      Object.keys(x).length === 4
    );
  }
  if (x.kind === "shellpart") {
    const env = x.env as Record<string, unknown> | null;
    return (
      x.tool === "Bash" &&
      Array.isArray(x.argv) &&
      x.argv.length > 0 &&
      x.argv.length <= 64 &&
      x.argv.every(str) &&
      typeof x.cwd === "string" &&
      path.isAbsolute(x.cwd) &&
      x.cwd.length <= 4096 &&
      Array.isArray(x.writeDirs) &&
      x.writeDirs.length <= 16 &&
      x.writeDirs.every((d) => str(d) && path.isAbsolute(d as string)) &&
      env !== null &&
      typeof env === "object" &&
      !Array.isArray(env) &&
      Object.keys(env).length <= 32 &&
      Object.entries(env).every(([k, v]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && str(v)) &&
      Object.keys(x).length === 6 &&
      // A part with no writes and no exports is a plain shell rule.
      (x.writeDirs.length > 0 || Object.keys(env).length > 0)
    );
  }
  if (x.kind === "git-push") {
    return (
      typeof x.url === "string" &&
      x.url.length > 0 &&
      x.url.length <= 4096 &&
      !x.url.includes("\u0000") &&
      !/[\r\n]/.test(x.url) &&
      Object.keys(x).length === 2
    );
  }
  if (x.kind === "parts") {
    return (
      x.tool === "Bash" &&
      Array.isArray(x.parts) &&
      x.parts.length > 0 &&
      x.parts.length <= MAX_PARTS &&
      x.parts.every(
        (p) =>
          ((p as { kind?: unknown })?.kind === "shell" ||
            (p as { kind?: unknown })?.kind === "shellpart") &&
          validRememberMatch(p),
      ) &&
      Object.keys(x).length === 3
    );
  }
  return false;
}

/** May `m` be remembered at all: never when it names Enclawed's protected state (its directory, writes or words). */
export function rememberableMatch(
  m: RememberMatch,
  prot: ProtectedSet | null,
  home: string | null,
): boolean {
  if (!validRememberMatch(m) || !prot) {
    return false;
  }
  if (m.kind === "git-push") {
    return true;
  }
  if (m.kind === "parts") {
    return m.parts.every((x) => rememberableMatch(x, prot, home));
  }
  const words = m.argv.filter((a) => a.includes("/") || a.startsWith("~"));
  const at = (a: string) =>
    path.resolve(m.cwd, a.startsWith("~/") && home ? path.join(home, a.slice(2)) : a);
  return !isProtectedPath(prot, [
    m.cwd,
    ...(m.kind === "shellpart" ? m.writeDirs : []),
    ...words.map(at),
  ]);
}

const t = (s: string, max = 200) => sanitizeText(s, { max });

/** A match as the person reads it at the prompt and in the listing. */
export function describeRememberMatch(m: RememberMatch, projectDir: string | null = null): string {
  // A program given by its path (./warmref): a rule of this project answers it with any
  // arguments from any directory of the project, while that path is a file of the project
  // (approval-rules-match.ts sameProjectProgram); a rule for every project stays exact. A
  // program outside the project (a virtual environment's python) is matched exactly: said so.
  // (Owner's session, 2026-12-02: ~/venvs/openmc-gpu/bin/python was described as "with any
  // arguments", which the matcher never did.)
  const prog =
    (m.kind === "shell" || m.kind === "shellpart") && m.argv[0].includes("/")
      ? realpathNearestSync(path.resolve(m.cwd, m.argv[0]))
      : null;
  const inProject =
    prog === null
      ? false
      : projectDir === null
        ? null
        : isInside(realpathNearestSync(projectDir), prog);
  if (
    (m.kind === "shell" || m.kind === "shellpart") &&
    m.argv[0].includes("/") &&
    !m.argv[0].startsWith("~") &&
    inProject !== false
  ) {
    const exact = `${m.argv.map((a) => JSON.stringify(t(a))).join(" ")}, run in ${t(m.cwd, 400)}`;
    // Variables that cannot change what code it loads match with any value (neutralEnv).
    const env =
      m.kind === "shellpart"
        ? Object.entries(m.env).map(([k, v]) =>
            neutralEnv(k, v) ? `${k} (any value)` : `${k}=${JSON.stringify(t(v))}`,
          )
        : [];
    const writes =
      m.kind === "shellpart" && m.writeDirs.length
        ? ", writing by redirection only into the project's directories"
        : "";
    const broad = `${JSON.stringify(t(m.argv[0]))} (${t(path.resolve(m.cwd, m.argv[0]), 400)}) with any arguments, from any directory of this project${writes}${env.length ? `, with ${env.join(" ")} set by the line` : ""}`;
    return inProject === null
      ? `${broad}, while that path is a file of this project; otherwise, and for every project, exactly ${exact}`
      : `${broad} (for every project: exactly ${exact})`;
  }
  if (m.kind === "shell") {
    return `Bash with exactly these words: ${m.argv.map((a) => JSON.stringify(t(a))).join(" ")}, run in ${t(m.cwd, 400)} (alone, or in a line whose other parts only read)`;
  }
  if (m.kind === "git-push") {
    return `a git push that keeps history (a fast-forward or a new branch; never a force push, a deletion or a rewrite) to ${t(m.url, 400)}`;
  }
  if (m.kind === "shellpart") {
    const env = Object.entries(m.env).map(([k, v]) => `${k}=${JSON.stringify(t(v))}`);
    return `Bash with exactly these words: ${m.argv.map((a) => JSON.stringify(t(a))).join(" ")}, run in ${t(m.cwd, 400)}${m.writeDirs.length ? `, writing only by redirection into ${m.writeDirs.map((d) => t(d, 400)).join(", ")}` : ""}${env.length ? `, with ${env.join(" ")} exported by the line` : ""}`;
  }
  return `each part of this line that needs approval, as its own rule (a later line runs without asking when every part that needs approval matches one and the rest only read or print): ${m.parts.map((x, i) => `(${i + 1}) ${describeRememberMatch(x, projectDir)}`).join("; ")}`;
}

/** What a match is saved as: one stored rule per part of a parts match, else the match itself. */
export function rulesToSave(m: RememberMatch): readonly RememberMatch[] {
  return m.kind === "parts" ? m.parts : [m];
}

/** A stable text of a match, for equality (keys sorted at every level). */
export function canonicalMatch(v: unknown): string {
  if (Array.isArray(v)) {
    return `[${v.map(canonicalMatch).join(",")}]`;
  }
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .toSorted()
      .map((k) => `${JSON.stringify(k)}:${canonicalMatch(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/**
 * Whether active rules answer `m`: every rule `m` needs (each part of a parts
 * match; the match itself otherwise) equals some active rule's match. `find`
 * is the adapter's lookup of one stored rule by its match (null: none).
 * Returns the rules that answer it, in order, or null.
 */
export async function rememberedHit<R>(
  m: RememberMatch,
  find: (one: RememberMatch) => Promise<R | null> | R | null,
): Promise<R[] | null> {
  if (!validRememberMatch(m)) {
    return null;
  }
  const hits: R[] = [];
  for (const one of rulesToSave(m)) {
    const h = await find(one);
    if (h === null || h === undefined) {
      return null;
    }
    hits.push(h);
  }
  return hits;
}

/** The ids a joined id names (`a1b2c3d4+e5f6a7b8`, the rules of a line's parts), or null for one id. */
export function joinedRuleIds(id: string): string[] | null {
  return /^[0-9a-f]{8}(?:\+[0-9a-f]{8})+$/.test(id) ? id.split("+") : null;
}
