// enclawed adapter kit: what a remembered ("approve always") approval of one
// call is, decided here (the adapter only stores rules, records them with the
// person's second factor, shows the words this module returns and passes the
// person's answer back). The rules for a line of several parts and a git push
// are in ./approval-parts.ts; this module holds the single-call ones:
//
//   - a shell call with exactly the same words, as the strict classifier
//     splits a simple command (no pipes, redirections, substitutions or
//     variables: spacing and quoting do not matter, one extra argument does
//     not match), in the same real directory (`rm -r build` elsewhere is other
//     files);
//   - a file write with the same tool and the same resolved path;
//   - an MCP tool of the same pinned server (its definition digest) with the
//     same pinned tool definition;
//   - a compound line whose one part that needs a person takes nothing from a
//     pipe and is followed only by filters of its output (compoundRulePart).
//
// Anything else is approved once only, with a closed code (NO_RULE_TEXT).
// A target in the adapter's protected state is never rememberable.

import fs from "node:fs";
import path from "node:path";
import {
  canonicalMatch,
  describeRememberMatch,
  neutralEnv,
  REMEMBER_ONCE_ONLY,
  rememberableMatch,
  rememberKeyMatch,
  rememberPlanOfLine,
  stdinFilterArgv,
  validRememberMatch,
  type PartDecider,
  type RememberMatch,
} from "./approval-parts.js";
import { isInside, isProtectedPath, realpathNearestSync, type ProtectedSet } from "./fs-probe.js";
import { OPAQUE_DIGITS } from "./shell-compound.js";
import { splitSimpleCommand } from "./shell-readonly.js";
import { sanitizeText } from "./untrusted.js";

/** The version of this API (an adapter checks it before relying on these shapes). */
export const APPROVAL_RULES_VERSION = 1 as const;

const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);

export type ShellCallMatch = Readonly<{
  kind: "shell";
  tool: "Bash";
  argv: readonly string[];
  cwd: string;
}>;
export type WriteCallMatch = Readonly<{ kind: "write"; tool: string; path: string }>;
export type McpCallMatch = Readonly<{
  kind: "mcp";
  tool: string;
  server: string;
  definitionDigest: string;
  toolDigest: string;
}>;
/** GPU use by the contained builds of one project (never answers a prompt). */
export type GpuMatch = Readonly<{ kind: "gpu" }>;
/** A hook the person approved at the launch question, by its grant digest. */
export type HookMatch = Readonly<{ kind: "hook"; digest: string; event: string; source: string }>;
export type RuleMatch =
  | ShellCallMatch
  | WriteCallMatch
  | McpCallMatch
  | GpuMatch
  | HookMatch
  | RememberMatch;

/** A shell match: the words and the real directory they run in. */
export function shellMatch(argv: readonly string[], cwd: string): ShellCallMatch {
  return {
    kind: "shell",
    tool: "Bash",
    argv: [...argv],
    cwd: realpathNearestSync(path.resolve(cwd)),
  };
}

export type CallIdentity = Readonly<{
  tool: string;
  input: unknown;
  cwd: string | null;
  mcp?: Readonly<{ server: string; definitionDigest: string; toolDigest: string }> | null;
}>;

const field = (v: unknown, k: string): unknown =>
  v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined;

/** What a remembered rule for this call would match, or null when it can only be approved once. */
export function ruleMatchOf(
  call: CallIdentity,
): ShellCallMatch | WriteCallMatch | McpCallMatch | null {
  const { tool, input, cwd } = call;
  if (tool === "Bash") {
    const s = splitSimpleCommand(field(input, "command"));
    return s.ok && typeof cwd === "string" && path.isAbsolute(cwd) ? shellMatch(s.argv, cwd) : null;
  }
  if (WRITE_TOOLS.has(tool)) {
    const fp = field(input, "file_path");
    const np = field(input, "notebook_path");
    const p = typeof fp === "string" ? fp : typeof np === "string" ? np : null;
    if (!p || p.includes("\0") || (!path.isAbsolute(p) && !cwd)) {
      return null;
    }
    return { kind: "write", tool, path: realpathNearestSync(path.resolve(cwd ?? "/", p)) };
  }
  const mcp = call.mcp ?? null;
  if (
    tool.startsWith("mcp__") &&
    mcp &&
    typeof mcp.definitionDigest === "string" &&
    mcp.definitionDigest &&
    typeof mcp.toolDigest === "string" &&
    mcp.toolDigest
  ) {
    return {
      kind: "mcp",
      tool,
      server: mcp.server,
      definitionDigest: mcp.definitionDigest,
      toolDigest: mcp.toolDigest,
    };
  }
  return null;
}

/** Closed codes for why a call cannot be remembered, as the prompt says them. */
export const NO_RULE_TEXT = Object.freeze({
  pipe: "this line has a pipe",
  several: "this line runs several commands (; && || &)",
  redirect: "this line has a redirection",
  substitution: "this line has a subshell or command substitution",
  variable: "this line uses a variable or an expansion",
  assignment: "this line sets a variable before its command",
  complex: "this line is not one simple command",
  tool: "approvals of this kind of tool are not remembered",
  parts: "more than one part of this line needs approval",
  after:
    "commands run after the part that needs approval (only filters of its output, like | tail, may follow it)",
  state: "this line changes the directory or the shell's environment",
  pattern: "the part that needs approval names files by a pattern or ~",
  protected: "it names Enclawed Code's own protected files",
  unsandboxed: "it runs without a sandbox on this Mac, so it is approved one time only",
  // A line of several parts (./approval-parts.ts): its once-only reasons.
  ...Object.fromEntries(
    Object.entries(REMEMBER_ONCE_ONLY).filter(([k]) => !["parts", "pattern"].includes(k)),
  ),
}) as Readonly<Record<string, string>>;

/** Why a call has no rule (ruleMatchOf gave null), as a NO_RULE_TEXT code; null when it has one. */
export function noRuleCode(call: Pick<CallIdentity, "tool" | "input">): string | null {
  const { tool, input } = call;
  if (tool === "Bash") {
    const s = splitSimpleCommand(field(input, "command"));
    if (s.ok) {
      return null;
    }
    if (s.code === "shell-metacharacter") {
      const c = String(s.detail ?? "");
      return c === "|"
        ? "pipe"
        : c === "<" || c === ">"
          ? "redirect"
          : c === "$"
            ? "variable"
            : c === "(" || c === ")" || c === "`"
              ? "substitution"
              : c === ";" || c === "&" || c === "\n"
                ? "several"
                : "complex";
    }
    return s.code === "shell-expansion"
      ? "variable"
      : s.code === "env-assignment"
        ? "assignment"
        : "complex";
  }
  if (WRITE_TOOLS.has(tool) || tool.startsWith("mcp__")) {
    return null;
  }
  return "tool";
}

// ------------------------------------------------------------ compound lines

// File-descriptor duplications that change no file (stderr into the pipe, stdout to stderr).
const FD_DUP = ["2>&1", "1>&2", ">&2"];
// Commands that change what later commands of the line run as: a line holding one is never
// remembered by one of its parts.
const STATE_WORDS = new Set(
  "cd pushd popd export unset set source . alias unalias eval exec shopt umask declare typeset readonly local ulimit trap hash builtin command env enable exit return".split(
    " ",
  ),
);

/** Is `argv` a stdin filter with no file operand? */
export const stdinFilter = stdinFilterArgv;

export type CompoundPart = Readonly<{
  text: string;
  argv: readonly string[];
  pipeIn: boolean;
  pipeOut: boolean;
  /** The directory it runs in, when a `cd` before it in the line moved there (CdRoots). */
  cwd?: string;
  /** A `cd DIR &&` the line starts a chain with into a root (moves the parts after it). */
  cd?: true;
}>;

/**
 * Where a leading `cd DIR &&` may move a line and still leave its parts
 * rememberable: the directory the line starts in, and the roots a `cd` may
 * enter (the project, the session's scratch directories). A `cd` anywhere
 * else, to a directory that is not there, with a pattern or `~`, or not
 * followed by `&&` (a failed cd would leave the rest where it was) keeps the
 * line once-only ("state").
 */
export type CdRoots = Readonly<{ cwd: string; roots: readonly string[] }>;

/** The real directory `cd DIR` from `from` enters, when it is inside a root; else null. */
function cdInto(dir: string, from: string, roots: readonly string[]): string | null {
  if (/[*?[~]/.test(dir) || dir.startsWith("-")) {
    return null;
  }
  const abs = path.resolve(from, dir);
  let real: string;
  try {
    real = fs.realpathSync(abs);
    if (!fs.statSync(real).isDirectory()) {
      return null;
    }
  } catch {
    return null;
  }
  const inside = (r: string) => {
    let rr: string;
    try {
      rr = fs.realpathSync(r);
    } catch {
      return false;
    }
    return real === rr || real.startsWith(`${rr}${path.sep}`);
  };
  return roots.some(inside) ? real : null;
}

/**
 * A compound shell line split for remembering one of its parts: its simple
 * commands (each split as a simple command), with only the fd duplications
 * FD_DUP taken off. { ok: false, code } (a NO_RULE_TEXT code) for anything
 * else: a newline, a background `&`, a redirection to a file, a subshell, a
 * substitution, a variable, a quote left open, a state word.
 */
export function compoundParts(
  command: unknown,
  cd: CdRoots | null = null,
): { ok: true; parts: CompoundPart[] } | { ok: false; code: string } {
  if (typeof command !== "string" || command.length > 4000 || /[\n\r]/.test(command)) {
    return { ok: false, code: "complex" };
  }
  const texts: string[] = [];
  const ops: string[] = [];
  let cur = "";
  let i = 0;
  const atWordStart = () => cur === "" || /\s$/.test(cur);
  const wordEnds = (j: number) => j >= command.length || /[\s;|&]/.test(command[j]);
  while (i < command.length) {
    const c = command[i];
    if (c === "'") {
      const j = command.indexOf("'", i + 1);
      if (j < 0) {
        return { ok: false, code: "complex" };
      }
      cur += command.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < command.length && command[j] !== '"') {
        j += command[j] === "\\" ? 2 : 1;
      }
      if (j >= command.length) {
        return { ok: false, code: "complex" };
      }
      cur += command.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (c === "\\") {
      cur += command.slice(i, i + 2);
      i += 2;
      continue;
    }
    const dup = atWordStart()
      ? FD_DUP.find((t) => command.startsWith(t, i) && wordEnds(i + t.length))
      : undefined;
    if (dup) {
      i += dup.length;
      continue;
    }
    const two = command.slice(i, i + 2);
    if (two === "&&" || two === "||") {
      texts.push(cur);
      ops.push(two);
      cur = "";
      i += 2;
      continue;
    }
    if (c === ";" || c === "|") {
      if (c === "|" && command[i + 1] === "&") {
        return { ok: false, code: "redirect" }; // |& : stderr into the pipe, not read here
      }
      texts.push(cur);
      ops.push(c);
      cur = "";
      i++;
      continue;
    }
    if (c === "&") {
      return { ok: false, code: "several" }; // a background command
    }
    cur += c;
    i++;
  }
  texts.push(cur);
  if (texts.length < 2) {
    return { ok: false, code: "complex" };
  }
  const parts: CompoundPart[] = [];
  let at = cd ? realpathNearestSync(path.resolve(cd.cwd)) : null;
  let moved = false;
  for (const [k, raw] of texts.entries()) {
    const text = raw.trim();
    const s = splitSimpleCommand(text);
    if (!s.ok) {
      const code = noRuleCode({ tool: "Bash", input: { command: text } }) ?? "complex";
      return { ok: false, code: text === "" ? "complex" : code };
    }
    // `cd DIR &&` at the head of the line (only cds before it), into a root: the parts after it
    // run there, and each rule names that directory.
    if (s.argv[0] === "cd" && cd && at !== null && parts.every((p) => p.cd)) {
      const to =
        s.argv.length === 2 && ops[k] === "&&" && ops[k - 1] !== "|"
          ? cdInto(s.argv[1], at, cd.roots)
          : null;
      if (to === null) {
        return { ok: false, code: "state" };
      }
      at = to;
      moved = true;
      parts.push({ text, argv: [...s.argv], pipeIn: false, pipeOut: false, cwd: to, cd: true });
      continue;
    }
    if (STATE_WORDS.has(s.argv[0])) {
      return { ok: false, code: "state" };
    }
    parts.push({
      text,
      argv: [...s.argv],
      pipeIn: ops[k - 1] === "|",
      pipeOut: ops[k] === "|",
      ...(moved && at !== null ? { cwd: at } : {}),
    });
  }
  return { ok: true, parts };
}

/** Does a simple command's text hold an unquoted *, ?, [ or a leading ~ (expanded by the shell)? */
function compoundExpands(text: string): boolean {
  let q: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === q) {
        q = null;
      } else if (q === '"' && c === "\\") {
        i++;
      }
      continue;
    }
    if (c === "'" || c === '"') {
      q = c;
    } else if (c === "\\") {
      i++;
    } else if (
      c === "*" ||
      c === "?" ||
      c === "[" ||
      (c === "~" && (i === 0 || /[\s=:]/.test(text[i - 1])))
    ) {
      return true;
    }
  }
  return false;
}

/** The engine's decision of one part alone (what the adapter's decider returns). */
export type PartDecision =
  | Readonly<{ outcome?: string; codes?: readonly string[]; contain?: unknown }>
  | null
  | undefined;
/** The engine's decision of one part alone, where it runs (`cwd`: a leading cd's directory). */
export type TextDecider = (text: string, cwd?: string) => Promise<PartDecision> | PartDecision;

const readOnlyPart = (d: PartDecision) =>
  d?.outcome === "allow" &&
  Array.isArray(d.codes) &&
  d.codes.includes("read-only-command") &&
  !d.contain;

/**
 * The parts of a compound line that need a person, each decided alone: their
 * texts in order, or null when the line is not one split here or has one
 * command. A part asks unless it is decided read-only.
 */
export async function askingPartsOf(
  command: unknown,
  decide: TextDecider,
  cd: CdRoots | null = null,
): Promise<string[] | null> {
  const c = compoundParts(command, cd);
  if (!c.ok || c.parts.length < 2) {
    return null;
  }
  const out: string[] = [];
  for (const p of c.parts) {
    if (!p.cd && !readOnlyPart(await decide(p.text, p.cwd))) {
      out.push(p.text);
    }
  }
  return out;
}

/**
 * The part a remembered approval of a compound line would name, or why none:
 * exactly one part asks (and is not denied) and every other part is decided
 * read-only on its own; the asking part takes nothing from a pipe and names no
 * pattern or ~; every part after it is a stdin filter in its pipe (nothing
 * after it may read a file it could have changed, a decision made before it
 * ran); no part changes the directory, the environment or the shell.
 */
export async function compoundRulePart(
  command: unknown,
  decide: TextDecider,
  cd: CdRoots | null = null,
): Promise<{ ok: true; argv: readonly string[]; cwd?: string } | { ok: false; code: string }> {
  const c = compoundParts(command, cd);
  if (!c.ok) {
    return c;
  }
  const decisions: PartDecision[] = [];
  for (const p of c.parts) {
    // A leading cd into a root changes nothing but where the rest runs.
    decisions.push(
      p.cd ? { outcome: "allow", codes: ["read-only-command"] } : await decide(p.text, p.cwd),
    );
  }
  const asking = decisions.flatMap((d, k) => (readOnlyPart(d) ? [] : [k]));
  if (asking.length !== 1) {
    return { ok: false, code: asking.length === 0 ? "complex" : "parts" };
  }
  const k = asking[0];
  if (decisions[k]?.outcome !== "ask") {
    return { ok: false, code: "complex" };
  }
  const part = c.parts[k];
  if (compoundExpands(part.text)) {
    return { ok: false, code: "pattern" };
  }
  if (part.pipeIn) {
    return { ok: false, code: "pipe" };
  }
  for (let j = k + 1; j < c.parts.length; j++) {
    if (!c.parts[j].pipeIn || !stdinFilter(c.parts[j].argv)) {
      return { ok: false, code: "after" };
    }
  }
  return { ok: true, argv: part.argv, ...(part.cwd ? { cwd: part.cwd } : {}) };
}

// ------------------------------------------------------------ rule shapes

const REMEMBER_KINDS = new Set(["shellpart", "git-push", "parts"]);

/** Is a match well formed (what a hook sends is checked again where rules are saved)? */
export function validMatch(m: unknown): m is RuleMatch {
  if (!m || typeof m !== "object") {
    return false;
  }
  const o = m as Record<string, unknown>;
  const keys = Object.keys(o).length;
  if (o.kind === "shell") {
    // A shell rule names the directory it runs in; one without it (an earlier rule) matches nothing.
    return (
      o.tool === "Bash" &&
      Array.isArray(o.argv) &&
      o.argv.length > 0 &&
      o.argv.length <= 64 &&
      o.argv.every((a) => typeof a === "string" && a.length <= 4096) &&
      typeof o.cwd === "string" &&
      path.isAbsolute(o.cwd) &&
      o.cwd.length <= 4096 &&
      keys === 4
    );
  }
  if (typeof o.kind === "string" && REMEMBER_KINDS.has(o.kind)) {
    return validRememberMatch(m);
  }
  if (o.kind === "write") {
    return (
      typeof o.tool === "string" &&
      WRITE_TOOLS.has(o.tool) &&
      typeof o.path === "string" &&
      path.isAbsolute(o.path) &&
      o.path.length <= 4096 &&
      keys === 3
    );
  }
  if (o.kind === "mcp") {
    return (
      typeof o.tool === "string" &&
      o.tool.startsWith("mcp__") &&
      ["server", "definitionDigest", "toolDigest"].every(
        (k) =>
          typeof o[k] === "string" && (o[k] as string).length > 0 && (o[k] as string).length <= 512,
      ) &&
      keys === 5
    );
  }
  if (o.kind === "gpu") {
    return keys === 1;
  }
  if (o.kind === "hook") {
    return (
      typeof o.digest === "string" &&
      /^[0-9a-f]{64}$/.test(o.digest) &&
      typeof o.event === "string" &&
      o.event.length <= 60 &&
      typeof o.source === "string" &&
      o.source.length <= 4096 &&
      keys === 4
    );
  }
  return false;
}

/**
 * Whether a match may be remembered at all: never for a target in the
 * adapter's protected state (`prot`), whatever was decided; a GPU grant
 * answers no prompt.
 */
export function rememberable(m: unknown, prot: ProtectedSet | null, home: string | null): boolean {
  if (!validMatch(m) || m.kind === "gpu" || !prot) {
    return false;
  }
  if (m.kind === "write") {
    return !isProtectedPath(prot, [m.path]);
  }
  if (m.kind === "parts" || m.kind === "shellpart") {
    return rememberableMatch(m, prot, home);
  }
  if (m.kind === "shell") {
    const words = m.argv.filter((a) => a.includes("/") || a.startsWith("~"));
    return !isProtectedPath(prot, [
      m.cwd,
      ...words.map((a) =>
        path.resolve(m.cwd, a.startsWith("~/") && home ? path.join(home, a.slice(2)) : a),
      ),
    ]);
  }
  return true;
}

const t = (s: string, max = 200) => sanitizeText(s, { max });

/** A match as the person reads it at the prompt and in the listing. */
export function describeMatch(m: RuleMatch, projectDir: string | null = null): string {
  if (m.kind === "gpu") {
    return "GPU use by the contained builds of this project";
  }
  if (m.kind === "hook") {
    return `the ${t(m.event, 60)} hook in ${t(m.source, 400)} as it is now (grant digest ${m.digest.slice(0, 12)})`;
  }
  if (m.kind === "shell" || m.kind === "shellpart" || m.kind === "parts" || m.kind === "git-push") {
    return describeRememberMatch(m, projectDir);
  }
  if (m.kind === "write") {
    return `${m.tool} of exactly ${t(m.path, 400)}`;
  }
  return `${t(m.tool)} of the pinned server ${t(m.server, 100)} (definition ${m.definitionDigest.slice(0, 12)}, tool ${m.toolDigest.slice(0, 12)})`;
}

/**
 * Whether a stored rule answers a call's match here: the same match exactly
 * (canonicalMatch), for every project or for this one (`project`: the real
 * project directory). The adapter decides only whether the rule is active
 * (its audit records).
 */
/**
 * A build driver's command line without its parallelism options (make, gmake,
 * ninja: -jN, -j N, -lN, --jobs, --load-average; cmake --build: -j/--parallel
 * and the native tool's -jN after `--`; ctest: -j/--parallel): how many jobs a
 * build runs changes nothing it does, so a remembered build line answers the
 * same line with any of them, or none. Anything else (a target, -C, a directory)
 * stays part of the match.
 */
export function withoutParallelism(argv: readonly string[]): string[] {
  const prog = path.basename(argv[0] ?? "");
  const isMake = /^(?:make|gmake|ninja)$/.test(prog);
  const isCmakeBuild = prog === "cmake" && argv[1] === "--build";
  const isCtest = prog === "ctest";
  if (!isMake && !isCmakeBuild && !isCtest) {
    return [...argv];
  }
  const out: string[] = [];
  let native = false;
  // A count of processors (`-j$(nproc)`, shell-compound OPAQUE_DIGITS) is a job count like any.
  // Read as a number only in the options tested here; every word kept stays as written.
  const words = argv;
  argv = argv.map((w) => w.replaceAll(OPAQUE_DIGITS, "8"));
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (isCmakeBuild && a === "--") {
      native = true;
      out.push(words[i]);
      continue;
    }
    const makeLike = isMake || native;
    if (makeLike && /^-(?:j|l)\d*(?:\.\d+)?$/.test(a)) {
      if (/^-(?:j|l)$/.test(a) && /^\d+(?:\.\d+)?$/.test(argv[i + 1] ?? "")) {
        i++;
      }
      continue;
    }
    if (makeLike && /^--(?:jobs|load-average|max-load)(?:=\d+(?:\.\d+)?)?$/.test(a)) {
      if (!a.includes("=") && /^\d+(?:\.\d+)?$/.test(argv[i + 1] ?? "")) {
        i++;
      }
      continue;
    }
    if ((isCmakeBuild && !native) || isCtest) {
      if (/^-j\d*$/.test(a) || /^--parallel(?:=\d+)?$/.test(a)) {
        if ((a === "-j" || a === "--parallel") && /^\d+$/.test(argv[i + 1] ?? "")) {
          i++;
        }
        continue;
      }
    }
    out.push(words[i]);
  }
  return out;
}

/** A match with every build line's parallelism options left out (withoutParallelism). */
function parallelismFree(m: unknown): unknown {
  if (!m || typeof m !== "object") {
    return m;
  }
  const x = m as Record<string, unknown>;
  if ((x.kind === "shell" || x.kind === "shellpart") && Array.isArray(x.argv)) {
    return { ...x, argv: withoutParallelism(x.argv as string[]) };
  }
  if (x.kind === "parts" && Array.isArray(x.parts)) {
    return { ...x, parts: x.parts.map(parallelismFree) };
  }
  return m;
}

export function ruleAnswers(
  rule: Readonly<{ match: unknown; scope: string; project?: string | null }>,
  match: unknown,
  project: string,
): boolean {
  if (!validMatch(match)) {
    return false;
  }
  const projectReal = realpathNearestSync(path.resolve(project));
  const here = rule.scope === "global" || rule.project === projectReal;
  if (!here) {
    return false;
  }
  if (canonicalMatch(parallelismFree(rule.match)) === canonicalMatch(parallelismFree(match))) {
    return true;
  }
  // A rule of this project for the project's own program: the same program, any arguments.
  return rule.scope !== "global" && sameProjectProgram(rule.match, match, projectReal);
}

/**
 * The real file a shell part runs, when its program word is a path (./warmref, bin/tool,
 * /abs/path) to a regular file inside `projectReal`; null for a program found on PATH
 * (python, git, rm: their arguments decide what they do) or anything else.
 */
export function projectProgramOf(m: unknown, projectReal: string): string | null {
  if (!m || typeof m !== "object") {
    return null;
  }
  const x = m as Record<string, unknown>;
  if (
    (x.kind !== "shell" && x.kind !== "shellpart") ||
    !Array.isArray(x.argv) ||
    typeof x.cwd !== "string"
  ) {
    return null;
  }
  const word = x.argv[0];
  if (typeof word !== "string" || !word.includes("/") || word.startsWith("~")) {
    return null;
  }
  const real = realpathNearestSync(path.resolve(x.cwd, word));
  if (real === projectReal || !isInside(projectReal, real)) {
    return null;
  }
  try {
    return fs.statSync(real).isFile() ? real : null;
  } catch {
    return null;
  }
}

/**
 * Whether a project rule for the project's own program answers this part: the same real
 * program file inside the project, with any arguments, from any directory of the project.
 * The program is unchecked project code either way (it can do anything its arguments could
 * ask of it), so the arguments add nothing to approve; a program from PATH never counts.
 * What the line itself does stays bound: the same variables it exports, and redirections
 * only into directories of the project.
 */
function sameProjectProgram(ruleMatch: unknown, match: unknown, projectReal: string): boolean {
  if (!validMatch(ruleMatch)) {
    return false;
  }
  const a = ruleMatch as Record<string, unknown>;
  const b = match as Record<string, unknown>;
  if (a.kind !== b.kind || (a.kind !== "shell" && a.kind !== "shellpart")) {
    return false;
  }
  const prog = projectProgramOf(a, projectReal);
  if (!prog || prog !== projectProgramOf(b, projectReal)) {
    return false;
  }
  if (!isInside(projectReal, realpathNearestSync(String(b.cwd)))) {
    return false;
  }
  if (a.kind === "shellpart") {
    // The same variables; their values may differ only when every name is one that cannot
    // change what code the program loads or where it connects (approval-parts neutralEnv:
    // OMP_NUM_THREADS=8 and =16 alike, never LD_PRELOAD, PATH, PYTHONPATH, ...).
    if (!sameEnvNames(a.env, b.env) && canonicalMatch(a.env) !== canonicalMatch(b.env)) {
      return false;
    }
    const dirs = Array.isArray(b.writeDirs) ? (b.writeDirs as unknown[]) : [];
    if (
      !dirs.every(
        (d) => typeof d === "string" && isInside(projectReal, realpathNearestSync(path.resolve(d))),
      )
    ) {
      return false;
    }
  }
  return true;
}

/** Two parts' variables: the same names, every one neutral (neutralEnv) in both. */
function sameEnvNames(a: unknown, b: unknown): boolean {
  const entries = (e: unknown) =>
    e && typeof e === "object" && !Array.isArray(e)
      ? Object.entries(e as Record<string, unknown>)
      : null;
  const x = entries(a);
  const y = entries(b);
  if (!x || !y || x.length !== y.length) {
    return false;
  }
  const names = new Set(x.map(([k]) => k));
  return (
    y.every(([k]) => names.has(k)) &&
    [...x, ...y].every(([k, v]) => typeof v === "string" && neutralEnv(k, v))
  );
}

// ------------------------------------------------------------ one asked call

/** What the prompt offers for an asked call: the rule an "always" saves, or why none, and the parts it names. */
export type AskedCallRemember = Readonly<{
  /** The rule an "always" would save (null: approved once only). */
  rule: RuleMatch | null;
  /** Why it is once only (a NO_RULE_TEXT code), when no rule is offered and a reason is known. */
  noRule: string | null;
  /** The parts of the line that need a person (the prompt names them), or null. */
  askingParts: readonly string[] | null;
}>;

/**
 * The whole choice for one call put to the person's prompt: its exact rule;
 * else a compound line's one asking part (a leading cd into a root allowed);
 * else each asking part of a line (./approval-parts.ts rememberPlanOfLine);
 * a git push the decision keyed (`rememberKey`) is remembered by that key; a
 * run the decision marks unsandboxed on macOS is never remembered.
 * `decide(text, cwd)` is the engine's decision of one part alone, made by the
 * adapter with the session's options (nothing recorded, nothing run).
 */
export async function rememberOfAskedCall(
  o: Readonly<{
    call: CallIdentity;
    /** The decision's codes and remember key, as the approval request carries them. */
    codes?: readonly string[] | null;
    rememberKey?: Readonly<{ kind: "git-push"; url: string }> | null;
    decide: TextDecider;
    home: string | null;
    env: Readonly<Record<string, string>> | null;
    zsh: boolean;
    projectDir: string | null;
    /** The session's scratch directories a leading cd may enter (with the project). */
    scratchRoots?: readonly string[];
  }>,
): Promise<AskedCallRemember> {
  const { call } = o;
  let rule: RuleMatch | null = ruleMatchOf(call);
  let noRule: string | null = rule ? null : noRuleCode(call);
  let askingParts: readonly string[] | null = null;
  const command = call.tool === "Bash" ? field(call.input, "command") : undefined;
  const cwd = typeof call.cwd === "string" && path.isAbsolute(call.cwd) ? call.cwd : null;
  if (typeof command === "string") {
    const memo = new Map<string, Promise<PartDecision> | PartDecision>();
    const decide: TextDecider = (text, at) => {
      const k = `${at ?? ""}\u0000${text}`;
      if (!memo.has(k)) {
        memo.set(k, o.decide(text, at));
      }
      return memo.get(k) as Promise<PartDecision> | PartDecision;
    };
    const cd: CdRoots | null = cwd
      ? { cwd, roots: [...(o.projectDir ? [o.projectDir] : []), ...(o.scratchRoots ?? [])] }
      : null;
    askingParts = await askingPartsOf(command, decide, cd).catch(() => null);
    if (!rule) {
      const part = await compoundRulePart(command, decide, cd).catch(
        () => ({ ok: false, code: "complex" }) as const,
      );
      if (part.ok && cwd) {
        rule = shellMatch(part.argv, part.cwd ?? cwd);
        noRule = null;
      } else {
        const line = cwd
          ? await rememberPlanOfLine(command, {
              cwd,
              home: o.home,
              env: o.env,
              zsh: o.zsh,
              projectDir: o.projectDir,
              // The same decisions (one per part and directory); the engine's own shape.
              decide: async (text, at) =>
                ((await decide(text, at)) ?? null) as Awaited<ReturnType<PartDecider>>,
            }).catch(() => null)
          : null;
        if (line?.ok) {
          rule = line.match;
          noRule = null;
        } else if (line) {
          noRule = line.code;
        } else if (!part.ok && ["parts", "after", "state", "pattern"].includes(part.code)) {
          noRule = part.code;
        }
        if (line?.asking.length) {
          askingParts = [...line.asking];
        }
      }
    }
    const keyed = rememberKeyMatch(o.rememberKey ?? null);
    if (keyed) {
      rule = keyed;
      noRule = null;
    }
  }
  if ((o.codes ?? []).includes("contained-execution-unsandboxed-macos")) {
    rule = null;
    noRule = "unsandboxed";
  }
  return { rule, noRule, askingParts };
}
