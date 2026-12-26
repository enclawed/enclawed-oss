// enclawed adapter kit: the path rules. Secrets no read or command may
// reach, Enclawed's protected files no write or command may change, and the
// file-write decision: hard links, symlinks, files that configure what runs
// later, the write history (the framework's prepareFsWriteHistory), and
// overwriting a file git does not keep.
//
// Ported from codenclawed's gate.mjs, secrets.mjs and links.mjs.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  implicitExecTarget,
  packageStateTarget,
  yarnPathTargets,
} from "../containment/exec-caches.js";
import { RULE_B_ENABLED, ruleBViolation } from "../containment/write-invariant.js";
import { enclawedOwnedRootOf, enclawedOwnedRoots } from "../enclawed-owned-roots.js";
import { prepareFsWriteHistory } from "../fs-reversibility.js";
import type { HistoryEntry } from "../history-store.js";
import { CAPABILITY } from "../skill-capabilities.js";
import { linkedSecretBelow } from "./credential-links.js";
import { credentialPathOf } from "./credentials.js";
import { gatedWriteResult } from "./file-integrity.js";
import {
  comparablePath,
  expandHome,
  isInside,
  isInsideExact,
  isProtectedPath,
  windowsSemanticsFs,
  type GitTracking,
  type ProtectedSet,
} from "./fs-probe.js";
import { attachedOptionValues, pathWords } from "./fs-probe.js";
import { inertPackageJsonChange } from "./package-json-inert.js";
import { protectedAliasOf } from "./protected-aliases.js";
import {
  allow,
  deny,
  historyAgentId,
  irreversible,
  isExecConfigPath,
  isExecConfigTarget,
  upperFirst,
  type Ctx,
} from "./rule-kit.js";
import { REASON_PREFIX, type Decision, type ReasonCode } from "./types.js";
import { quoteUntrusted as q, showPath } from "./untrusted.js";

// ─── Secrets and protected paths in reads and commands ──────────────────

const hasGlob = (p: string) => /[*?[]/.test(p);

/** One UTF-16 code unit as a RegExp escape, valid inside and outside a class. */
const unitEscape = (c: string) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`;

/** POSIX character classes of a bracket expression ([:alpha:]) as RegExp class members. */
const POSIX_CLASSES: Readonly<Record<string, string>> = {
  alpha: "a-zA-Z",
  digit: "0-9",
  alnum: "a-zA-Z0-9",
  upper: "A-Z",
  lower: "a-z",
  xdigit: "0-9A-Fa-f",
  space: "\\s",
  blank: " \\t",
  punct: "!-\\/:-@\\[-`{-~",
  cntrl: "\\u0000-\\u001f\\u007f",
  print: "\\u0020-\\u007e",
  graph: "\\u0021-\\u007e",
  word: "\\w",
};

/**
 * The shell bracket expression that opens at glob[start] ("["), as a RegExp
 * class and the index of its closing "]", or null when there is none (the "["
 * is then literal).
 *
 * The word may be text that was never a glob: pathWords drops quotes, so a
 * quoted regex (grep -P '[\x{200B}-\x{200D}]') arrives here as one. Every
 * member is therefore emitted escaped and every range checked, so the result
 * is always a valid RegExp (a throw here denied the whole call as
 * "engine-error"). Where the shell's reading is ambiguous the class matches
 * more, never less (a backslash is both an escape and itself; an unknown
 * [:name:] is any character but "/"): a secret a glob reaches is still found.
 */
function bracketClass(glob: string, start: number): { cls: string; end: number } | null {
  let i = start + 1;
  const negate = glob[i] === "!" || glob[i] === "^";
  if (negate) {
    i++;
  }
  const members: string[] = [];
  // The single character the last member stands for (a possible range start), or null.
  let last: string | null = null;
  let anyChar = false;
  let first = true;
  for (; i < glob.length; first = false) {
    const c = glob[i];
    if (c === "]" && !first) {
      // A pathname glob never matches "/" with a bracket expression.
      const body = members.join("");
      const cls = anyChar ? "[^/]" : negate ? `[^/${body}]` : body ? `[${body}]` : "(?!)";
      return { cls, end: i };
    }
    const kind = glob[i + 1];
    if (c === "[" && (kind === ":" || kind === "=" || kind === ".")) {
      const close = glob.indexOf(`${kind}]`, i + 2);
      if (close >= 0) {
        const name = glob.slice(i + 2, close);
        if (kind === ":" && POSIX_CLASSES[name]) {
          members.push(POSIX_CLASSES[name]);
          last = null;
        } else if (kind !== ":" && name.length === 1) {
          // [=c=] and [.c.]: the character itself.
          members.push(unitEscape(name));
          last = name;
        } else {
          anyChar = true;
          last = null;
        }
        i = close + 2;
        continue;
      }
    }
    if (c === "\\" && i + 1 < glob.length) {
      // The shell's escape, or a literal backslash of a quoted word: both.
      members.push(unitEscape("\\"), unitEscape(glob[i + 1]));
      last = glob[i + 1];
      i += 2;
      continue;
    }
    if (c === "-" && last !== null && i + 1 < glob.length && glob[i + 1] !== "]") {
      // A range from the last character; a backslash before its end is kept as itself too.
      let hi = glob[i + 1];
      let step = 2;
      if (hi === "\\" && i + 2 < glob.length) {
        members.push(unitEscape("\\"));
        hi = glob[i + 2];
        step = 3;
      }
      if (!(hi === "[" && /^[:=.]$/.test(glob[i + step] ?? ""))) {
        // An out-of-order range matches nothing in the shell; its two ends are kept as members.
        members.push(
          last.charCodeAt(0) <= hi.charCodeAt(0)
            ? `${unitEscape(last)}-${unitEscape(hi)}`
            : unitEscape(hi),
        );
        last = null;
        i += step;
        continue;
      }
    }
    members.push(unitEscape(c));
    last = c;
    i++;
  }
  return null;
}

/**
 * A shell glob as an anchored RegExp over absolute paths. It matches the word
 * literally as well: quotes are gone by now, and a pattern the shell cannot
 * expand is passed on as it is.
 */
function globRegExp(glob: string, dotGlob = false): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    const b = c === "[" ? bracketClass(glob, i) : null;
    // A pattern at the start of a name never matches a leading `.` (bash and
    // zsh without dotglob / GLOB_DOTS): `*/` does not match `.enclawed/`.
    // With dotglob (GLOB_DOTS) it does, but never `.` or `..` themselves.
    if ((c === "*" || c === "?" || b) && (i === 0 || glob[i - 1] === "/")) {
      re += dotGlob ? "(?!\\.\\.?(?:/|$))" : "(?!\\.)";
    }
    if (c === "*" && glob[i + 1] === "*") {
      // `**` (zsh, bash's globstar): any depth, so it is read as matching across `/`.
      re += ".*";
      while (glob[i + 1] === "*") {
        i++;
      }
    } else if (c === "*") {
      re += "[^/]*";
    } else if (c === "?") {
      re += "[^/]";
    } else if (b) {
      re += b.cls;
      i = b.end;
    } else {
      re += unitEscape(c);
    }
  }
  const literal = Array.from({ length: glob.length }, (_, k) => unitEscape(glob[k])).join("");
  return new RegExp(`^(?:${re}|${literal})$`, "i");
}

function ancestors(p: string): string[] {
  const out: string[] = [];
  let d = path.dirname(p);
  while (d !== path.dirname(d)) {
    out.push(d);
    d = path.dirname(d);
  }
  return out;
}

type SecretHit = { secret: string; how: string };

/**
 * Whether the session's shell lets a pattern match a leading dot (dotglob,
 * GLOB_DOTS), from its snapshot (ShellDefinitions.options). Shell definitions
 * not known: as if it does (a pattern then reaches more names, never fewer).
 */
function dotGlobOf(ctx: Ctx): boolean {
  const d = ctx.opts.shellDefinitions;
  if (!d || d === "unknown" || typeof d !== "object") {
    return true;
  }
  return d.options?.dotGlob === true;
}

export function meetsSecret(
  ctx: Ctx,
  abs: string,
  secrets: readonly string[],
  ancestorsToo: boolean,
): SecretHit | null {
  if (hasGlob(abs)) {
    const dots = dotGlobOf(ctx);
    const re = globRegExp(abs, dots);
    for (const s of secrets) {
      if (re.test(s)) {
        return { secret: s, how: "matches" };
      }
      if (ancestorsToo && ancestors(s).some((a) => re.test(a))) {
        return { secret: s, how: "searches a directory that contains" };
      }
      if (ancestors(abs).some((a) => (hasGlob(a) ? globRegExp(a, dots).test(s) : isInside(s, a)))) {
        return { secret: s, how: "is inside" };
      }
    }
    return null;
  }
  const real = ctx.fs.realpathNearest(abs);
  for (const s of secrets) {
    if (isInside(s, abs) || isInside(s, real)) {
      return { secret: s, how: "is inside" };
    }
    if (ancestorsToo && (isInside(abs, s) || isInside(real, s))) {
      return { secret: s, how: "searches a directory that contains" };
    }
  }
  const linked = ctx.fs.sameInodeAs(real, secrets);
  if (linked) {
    return { secret: linked, how: "is a hard link to" };
  }
  // A recursive read follows the links below it (./credential-links.ts).
  if (ancestorsToo) {
    const via = linkedSecretBelow(
      real,
      secrets.map((s) => ({ path: s, include: () => true })),
      (t) => {
        const s = secrets.find((x) => isInside(x, t) || isInside(t, x));
        return s ? { path: s, what: "a secret" } : null;
      },
      "a secret",
    );
    if (via) {
      return { secret: via.path, how: "searches a directory with a link to" };
    }
  }
  return null;
}

export { pathWords };

function literalForms(p: string, home: string | null, cwd: string): string[] {
  const forms = [p];
  if (home && isInside(home, p) && comparablePath(home) !== comparablePath(p)) {
    const rel = path.relative(home, p);
    forms.push(`~/${rel}`, `$home/${rel}`, `\${home}/${rel}`);
  }
  if (cwd && isInside(cwd, p) && comparablePath(cwd) !== comparablePath(p)) {
    forms.push(path.relative(cwd, p));
  }
  return forms;
}

const GREP_FAMILY = new Set(["grep", "egrep", "fgrep", "rg", "ag", "ack", "zgrep"]);

/** A secret a command names, literally (also through ~ / $HOME / a relative path) or by a word resolving onto it. */
/**
 * Does `text` name the path `form` (or something below it, or a pattern
 * that starts with it): an occurrence that ends where a name ends, not one
 * that only shares its first letters with a longer name (`/x/h` in `/x/home`).
 */
function mentionsPath(text: string, form: string): boolean {
  for (let i = text.indexOf(form); i >= 0; i = text.indexOf(form, i + 1)) {
    const next = text[i + form.length];
    if (next === undefined || !/[\p{L}\p{N}_.+@%~-]/u.test(next)) {
      return true;
    }
  }
  return false;
}

export function commandNamesSecret(
  ctx: Ctx,
  command: string,
  secrets: readonly string[],
): string | null {
  if (!secrets.length) {
    return null;
  }
  const text = command.normalize("NFC").toLowerCase();
  for (const s of secrets) {
    if (
      literalForms(s, ctx.home, ctx.cwd).some(
        (f) => f && mentionsPath(text, f.normalize("NFC").toLowerCase()),
      )
    ) {
      return s;
    }
  }
  const words = pathWords(command);
  // A searcher reads below its operands: rg, ag and ack always; grep only
  // with -r/-R (without it a directory operand is skipped, its files unread).
  const prog = words.length > 0 ? path.basename(words[0]) : "";
  const searcher =
    GREP_FAMILY.has(prog) &&
    (!/^(?:grep|egrep|fgrep|zgrep)$/.test(prog) ||
      /(^|\s)-[a-zA-Z]*[rR]|--recursive|--dereference-recursive|--directories=recurse|-d\s*recurse/.test(
        command,
      ));
  for (const w of words.slice(1)) {
    const hit = meetsSecret(ctx, path.resolve(ctx.cwd, expandHome(w, ctx.home)), secrets, searcher);
    if (hit) {
      return hit.secret;
    }
  }
  // A short option's value in the same word (`file -f../home/.enclawed/keys/k`): a file it reads.
  for (const w of attachedOptionValues(command)) {
    const hit = meetsSecret(ctx, path.resolve(ctx.cwd, expandHome(w, ctx.home)), secrets, false);
    if (hit) {
      return hit.secret;
    }
  }
  if (searcher && words.length === 1) {
    return meetsSecret(ctx, ctx.cwd, secrets, true)?.secret ?? null;
  }
  return null;
}

const REMOVERS = new Set([
  "rm",
  "rmdir",
  "shred",
  "unlink",
  "trash",
  "trash-put",
  "mv",
  "find",
  "rsync",
  "gio",
  "git",
  "tar",
  "zip",
  "chmod",
  "chown",
  "chgrp",
  "perl",
  "python",
  "python3",
  "node",
  "ruby",
]);
/** A shell pattern over an absolute path as a regular expression (`*` and `?` within one name, `[...]` as is). */
function globRegex(pattern: string): RegExp {
  let re = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "*") {
      re += "[^/]*";
    } else if (c === "?") {
      re += "[^/]";
    } else if (c === "[") {
      const end = pattern.indexOf("]", i + 1);
      if (end < 0) {
        re += "\\[";
      } else {
        re += `[${pattern
          .slice(i + 1, end)
          .replace(/^!/, "^")
          .replace(/\\/g, "\\\\")}]`;
        i = end;
      }
    } else {
      re += c.replace(/[.+^${}()|\\]/g, "\\$&");
    }
  }
  try {
    return new RegExp(`^${re}$`);
  } catch {
    return /^$/;
  }
}

/** A path and every folder above it. */
function ancestorsOf(p: string): string[] {
  const out: string[] = [];
  for (let q = p; ; q = path.dirname(q)) {
    out.push(q);
    if (path.dirname(q) === q) {
      return out;
    }
  }
}

/** Interpreters whose one-liners are read for a tree they remove. */
const INTERPRETERS = new Set(["perl", "python", "python3", "node", "ruby", "bun", "deno"]);
/** Programs that run the next word as the command (their own options skipped). */
const WRAPPERS = new Set([
  "env",
  "command",
  "builtin",
  "exec",
  "nice",
  "ionice",
  "nohup",
  "time",
  "timeout",
  "sudo",
  "doas",
  "busybox",
  "stdbuf",
  "chrt",
  "setsid",
]);

/** The simple commands of a line, split at ; & | && || and newlines outside quotes. */
function simpleCommands(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      cur += c;
      if (c === q) {
        q = null;
      } else if (c === "\\" && q === '"' && i + 1 < line.length) {
        cur += line[++i];
      }
      continue;
    }
    if (c === "'" || c === '"') {
      q = c;
      cur += c;
    } else if (c === "\\" && i + 1 < line.length) {
      cur += c + line[++i];
    } else if (c === ";" || c === "&" || c === "|" || c === "\n") {
      out.push(cur);
      cur = "";
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out.filter((x) => x.trim());
}

/** A simple command's words, split at whitespace outside quotes (a quoted word keeps its spaces and newlines). */
function shellWords(seg: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q: string | null = null;
  let has = false;
  for (let i = 0; i < seg.length; i++) {
    const c = seg[i];
    if (q) {
      cur += c;
      if (c === q) {
        q = null;
      }
    } else if (c === "'" || c === '"') {
      q = c;
      cur += c;
      has = true;
    } else if (/\s/.test(c)) {
      if (has) {
        out.push(cur);
      }
      cur = "";
      has = false;
    } else {
      cur += c;
      has = true;
    }
  }
  if (has) {
    out.push(cur);
  }
  return out;
}

/** A shell word as the shell would pass it, for this purpose: quotes and escapes off. */
function unquoted(w: string): string {
  return w.replace(/^\$'(.*)'$/, "$1").replace(/["'\\]/g, "");
}

/** A protected path inside a folder some simple command of `command` removes, moves away or locks. */
function removedProtected(ctx: Ctx, command: string, prot: ProtectedSet): string | null {
  const home = ctx.home ?? "";
  // `cd DIR && ...`: each command where it runs.
  let cwd = ctx.cwd;
  for (const seg of simpleCommands(command)) {
    // Every word (no limit: a long line hid its last operand), $HOME and ~ spelled out.
    const words = shellWords(seg).map((w) => unquoted(w).replace(/^\$\{?HOME\}?(?=\/|$)/, home));
    // A change of folder, however it is spelled (cd, builtin cd, pushd; round 17), skipping `--`.
    const cdAt = words[0] === "builtin" || words[0] === "command" ? 1 : 0;
    if (words[cdAt] === "cd" || words[cdAt] === "pushd") {
      const to = words.slice(cdAt + 1).find((w) => w !== "--" && !/^-[LPe@]+$/.test(w));
      cwd = path.resolve(cwd, expandHome(to ?? home, ctx.home));
      continue;
    }
    // env -C DIR / --chdir=DIR: the command runs there.
    const envC =
      words[0] === "env" ? words.findIndex((w) => w === "-C" || w.startsWith("--chdir")) : -1;
    if (envC >= 0) {
      const dir = words[envC].startsWith("--chdir=") ? words[envC].slice(8) : words[envC + 1];
      if (dir) {
        cwd = path.resolve(cwd, expandHome(dir, ctx.home));
      }
      // The option and its folder are no program word.
      words.splice(envC, words[envC].startsWith("--chdir=") ? 1 : 2);
    }
    let k = 0;
    while (
      k < words.length &&
      (WRAPPERS.has(path.basename(words[k])) || /^-|^\d+[smhd]?$|^[A-Z_]+=/.test(words[k]))
    ) {
      k++;
    }
    const prog = path.basename(words[k] ?? "");
    if (!REMOVERS.has(prog) && !INTERPRETERS.has(prog) && !/^python3\.\d+$/.test(prog)) {
      continue;
    }
    const args = words.slice(k + 1);
    const opts = args.filter((w) => w.startsWith("-"));
    let operands = args.filter((w) => !w.startsWith("-"));
    if (
      prog === "find" &&
      !args.some((a) => a === "-delete" || a === "-exec" || a === "-execdir")
    ) {
      continue;
    }
    if (
      prog === "rsync" &&
      !opts.some((o) => o.startsWith("--delete") || o === "--remove-source-files")
    ) {
      continue;
    }
    if (prog === "git") {
      // git [-C DIR] clean -f...: removes what git does not hold in DIR (or here).
      const c = args.indexOf("-C");
      const sub = args.find((a, n) => !a.startsWith("-") && args[n - 1] !== "-C");
      if (sub !== "clean" || !opts.some((o) => /^-[a-zA-Z]*f|^--force$/.test(o))) {
        continue;
      }
      operands = [c >= 0 ? (args[c + 1] ?? ".") : "."];
    }
    if (prog === "tar" && !opts.some((o) => o === "--remove-files")) {
      continue;
    }
    if (prog === "zip" && !opts.some((o) => /^-[a-zA-Z]*m/.test(o))) {
      continue;
    }
    if (["chmod", "chown", "chgrp"].includes(prog)) {
      if (!opts.some((o) => /^-[a-zA-Z]*R|^--recursive$/.test(o))) {
        continue;
      }
      operands = operands.slice(1); // the mode or owner
    }
    if (INTERPRETERS.has(prog) || /^python3\.\d+$/.test(prog)) {
      // A one-liner that removes a tree: any path its code spells out.
      const code = args.join(" ");
      // Whole function names only (`transform(` is not `rm(`), and only words that name a path:
      // `~`, or a `/` followed by a name (a bare `/` is a division or a comment, not the root: it
      // refused `print(10 / 2)` as removing Enclawed's policy, round 17).
      if (
        !/(?<![A-Za-z0-9_])(?:rmtree|rmSync|rm_rf|unlink|unlinkSync|remove_tree|rmdir|rmdirSync|rm)\s*\(/.test(
          code,
        )
      ) {
        continue;
      }
      operands = (
        code.match(/(?<![A-Za-z0-9_/])(?:~(?:\/[^\s'"(),;]*)?|\/[A-Za-z0-9._~-][^\s'"(),;]*)/g) ??
        []
      ).map((w) => w.replace(/^~(?=\/|$)/, home));
    }
    if (prog === "mv") {
      operands = operands.slice(0, -1);
    }
    for (const w of operands) {
      const abs = path.resolve(cwd, expandHome(w, ctx.home));
      if (/[*?[]/.test(abs)) {
        // A pattern: only what it can match (a protected path or a folder above one), never every
        // file of its folder (`cd ~ && rm -f *.log` names nothing of Enclawed's).
        const re = globRegex(abs);
        const hit = prot.paths.find((q) => ancestorsOf(q).some((a) => re.test(a)));
        if (hit) {
          return hit;
        }
        continue;
      }
      const real = ctx.fs.realpathNearest(abs);
      const hit = prot.paths.find((q) => isInside(real, q) || isInside(abs, q));
      if (hit) {
        return hit;
      }
    }
  }
  return null;
}

/** A protected path a command names, literally or by a word that resolves (symlink, hard link) onto it. */
export function commandNamesProtected(
  ctx: Ctx,
  command: string,
  prot: ProtectedSet,
): string | null {
  const text = command.normalize("NFC").toLowerCase();
  for (const p of prot.paths) {
    if (prot.mentionExempt?.includes(p)) {
      continue;
    }
    if (
      literalForms(p, ctx.home, ctx.cwd).some(
        (f) => f && mentionsPath(text, f.normalize("NFC").toLowerCase()),
      )
    ) {
      return p;
    }
  }
  const latch = prot.prefixes.find((x) => text.includes(x.basename));
  if (latch) {
    return path.join(latch.dir, `${latch.basename}*`);
  }
  // A command that removes or moves a folder holding Enclawed's state, policy, audit log or history
  // (the history folder's parent on a second disk, the home folder) removes them too: asked before
  // without saying so (round 15). Judged per simple command, by its program (any path to it) and
  // its own operands; a move's destination is not removed (round 16: `mv report.pdf ~` and a
  // commit message mentioning rm were refused).
  const held = removedProtected(ctx, command, prot);
  if (held) {
    return held;
  }
  for (const w of pathWords(command)) {
    const abs = path.resolve(ctx.cwd, expandHome(w, ctx.home));
    const real = ctx.fs.realpathNearest(abs);
    if (isProtectedPath(prot, [abs, real])) {
      return real;
    }
    const link = ctx.fs.hardLink(real, prot);
    if (link?.kind === "protected") {
      return link.match;
    }
  }
  return null;
}

// ─── Untracked overwrite ────────────────────────────────────────────────

/** True when this session's history records that the file did not exist before an earlier write by this session. */
export async function createdThisSession(ctx: Ctx, realPath: string): Promise<boolean> {
  const sid = ctx.event.actor.sessionId;
  const store = ctx.opts.history.store;
  if (!sid || typeof store.list !== "function") {
    return false;
  }
  const own = `${ctx.opts.host}:${sid}`;
  let entries: HistoryEntry[];
  try {
    entries = await store.list(realPath);
  } catch {
    return false;
  }
  if (
    entries.some(
      (e) =>
        e &&
        !e.copyPattern &&
        e.realPath === realPath &&
        e.hash === null &&
        (e.op === "write" || e.op === "edit") &&
        typeof e.agentId === "string" &&
        (e.agentId === own || e.agentId.startsWith(`${own}/`)),
    )
  ) {
    return true;
  }
  return createdByCheckedCall(ctx, realPath, sid);
}

/**
 * The file-integrity trace says a checked call of this session (a contained run, an
 * approved line, a redirect it decided) created this path, and the file is still exactly
 * what the agent left (session 7b2243a5: a log a contained pip install wrote).
 */
function createdByCheckedCall(ctx: Ctx, realPath: string, sid: string): boolean {
  const ledger = ctx.opts.fileIntegrity ?? null;
  if (!ledger || !ledger.trace) {
    return false;
  }
  try {
    const rel = ledger.relOf(realPath);
    const t = rel ? ledger.sessionTouched(sid).find((x) => x.path === rel) : undefined;
    if (!t || t.ops[0] !== "create" || t.now?.kind !== "file") {
      return false;
    }
    const st = ledger.check([rel as string])[0];
    return st?.state === "clean" && st.entry?.kind === "file" && st.entry.sha256 === t.now.sha256;
  } catch {
    return false;
  }
}

/**
 * Overwriting an existing file that git does not track: its only other copy
 * would be Enclawed's own snapshot, so the write is irreversible and waits
 * for a person. Allowed without one: a file git ignores (regenerable build
 * output; credential files excepted), a file under an operator's
 * overwritablePaths entry, a file this session itself created, a file outside
 * any git work tree. git missing or failing asks (fail closed).
 */
export async function untrackedOverwrite(
  ctx: Ctx,
  realPath: string | null,
): Promise<{ code: ReasonCode; what: string } | null> {
  if (typeof realPath !== "string" || !path.isAbsolute(realPath)) {
    return { code: "git-state-unknown", what: "could not be resolved" };
  }
  if ((ctx.opts.overwritablePaths ?? []).some((e) => isInsideExact(e, realPath))) {
    return null;
  }
  // The repository's local ignore list (git init writes it; never tracked by its nature):
  // a history-kept write like any project file's (session 7b2243a5, owner's rule).
  if (/[\\/]\.git[\\/]info[\\/]exclude$/.test(realPath)) {
    return null;
  }
  const state: GitTracking = ctx.fs.gitTracking(realPath);
  if (state === "tracked" || state === "no-repo") {
    return null;
  }
  if (await createdThisSession(ctx, realPath)) {
    return null;
  }
  if (state === "ignored") {
    // A file inside an ignored directory is regenerable output (dist/,
    // build/, a cache): overwritable, with the snapshot still kept. A file
    // ignored by its own name (config/local.json, a local settings file) is
    // the user's local data that exists nowhere else, and a credential file
    // is never regenerable: both still wait for a person.
    if (credentialPathOf(realPath, ctx.home)) {
      return { code: "git-ignored", what: "git ignores (.gitignore) and that holds credentials" };
    }
    return ctx.fs.gitTracking(path.dirname(realPath)) === "ignored"
      ? null
      : {
          code: "git-ignored",
          what: "git ignores (.gitignore) by its own name",
        };
  }
  if (state === "untracked") {
    return { code: "git-untracked", what: "git does not track" };
  }
  return {
    code: "git-state-unknown",
    what: "git could not classify (git is missing or failed; treated as untracked)",
  };
}

/** The system's temporary directories, as real paths. */
function tempRoots(): string[] {
  const out = new Set<string>();
  for (const d of [os.tmpdir(), "/tmp", "/var/tmp"]) {
    try {
      out.add(fs.realpathSync(d));
    } catch {
      /* not on this system */
    }
  }
  return [...out];
}

/**
 * `dir` as a real path when it is a private directory of this user: a
 * directory (not a link once resolved), owned by this user, that no one else
 * may enter or write (no group or other bits). Anything else is none: null.
 */
function ownPrivateDir(dir: string | null | undefined): string | null {
  if (!dir || !path.isAbsolute(dir)) {
    return null;
  }
  try {
    const real = fs.realpathSync(dir);
    const st = fs.lstatSync(real);
    const uid = process.getuid?.();
    if (
      !st.isDirectory() ||
      (uid !== undefined && st.uid !== uid) ||
      (process.platform !== "win32" && (st.mode & 0o077) !== 0)
    ) {
      return null;
    }
    return real;
  } catch {
    return null;
  }
}

/**
 * The temporary places the adapter declared this session's own: the
 * session's private temporary directory (EngineOptions.privateTmp) and the
 * agent CLI's own per-user temporary folders (EngineOptions.hostScratchRoots,
 * an agent CLI's /tmp/<cli>-<uid>), each only while it is a private directory
 * of this user. Declared by the adapter, never inferred from a name.
 */
function declaredTmp(ctx: Ctx): string[] {
  return [ctx.opts.privateTmp, ...(ctx.opts.hostScratchRoots ?? [])]
    .map((d) => ownPrivateDir(d))
    .filter((d): d is string => d !== null);
}

// Directory names host tools keep code under in a temporary directory and
// run later unchecked (transform and compile caches, bytecode prefixes,
// toolchain downloads). Defense in depth only: what makes a temporary path
// scratch is that nothing was there (freshTempPath), not its name.
const TOOL_CACHE_NAME =
  /^(?:jest_|tsx-|ts-node|node-compile-cache|v8-compile-cache|babel|esbuild|vite|webpack|next|turbo|swc|jiti|parcel|nx|deno|bun|pnpm|npm|yarn|corepack|node-gyp|pip-|uv-|pycache|pytest-of-|mypy|ruff|pyright|go-build|gopls|cargo|rustc|sccache|ccache|hsperfdata_|vscode|\.)/i;

/**
 * A temporary path no host tool keeps: below the temporary root `root`, every
 * directory on the way to it either does not exist yet (the call creates it,
 * or the file sits directly in the root) or is one of this session's own
 * places or a directory above one (`session`: the project, the policy's
 * scratch paths, the declared temporary places), and no name on the way is a host tool's cache. Any other existing
 * directory was made by someone: a host tool keeps its cache in one and runs
 * what it finds there later, so a file planted in it is not the agent's
 * scratch.
 */
function freshTempPath(
  root: string,
  real: string,
  isDir: boolean,
  session: readonly string[],
): boolean {
  const rel = path.relative(root, real);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    return false;
  }
  const parts = rel.split(path.sep);
  // The directories' names (a file's own name is no directory a tool keeps).
  if ((isDir ? parts : parts.slice(0, -1)).some((p) => TOOL_CACHE_NAME.test(p))) {
    return false;
  }
  // The directories on the way to it (an existing directory made again is no change).
  const dirs = parts.slice(0, -1);
  let at = root;
  for (const part of dirs) {
    at = path.join(at, part);
    try {
      fs.lstatSync(at);
    } catch {
      continue; // not there: this call makes it
    }
    if (!session.some((s) => isInside(at, s))) {
      return false; // someone made it
    }
  }
  return true;
}

/** This session's own places a temporary path may lie in or above (freshTempPath). */
function sessionPlaces(ctx: Ctx, declared: readonly string[]): string[] {
  const out = [ctx.fs.realpathNearest(ctx.opts.projectDir), ...declared];
  for (const p of ctx.opts.policy.scratchPaths ?? []) {
    out.push(ctx.fs.realpathNearest(p));
  }
  return out;
}

/**
 * Is `abs` (real path `real`) a temporary place the agent may write with no
 * person, and nothing that place may never be: Enclawed's own state and
 * staged code, a file that configures what runs later, the home, the project
 * or a secret (a home or project may live under a temporary directory)?
 *
 * The machine's shared temporary directories hold host tools' caches, which
 * they run later without checking (a jest transform cache, tsx's cache, a
 * compile cache). Scratch there is only (a) a temporary place the adapter
 * declared (declaredTmp: the session's own temporary directory, the agent
 * CLI's per-user temporary folder), or (b) a path no host tool keeps
 * (freshTempPath): nothing existed on the way to it but the session's own
 * places, so no tool's directory is written into.
 */
function inSessionTmp(
  ctx: Ctx,
  abs: string,
  real: string,
  secrets: readonly string[],
  isDir: boolean,
): boolean {
  const declared = declaredTmp(ctx);
  const roots = tempRoots().filter(
    (t) => isInside(t, real) && comparablePath(t) !== comparablePath(real),
  );
  if (roots.length === 0) {
    return false;
  }
  const inOwn = declared.some(
    (own) => isInside(own, real) && (isDir || comparablePath(own) !== comparablePath(real)),
  );
  if (!inOwn && !roots.some((t) => freshTempPath(t, real, isDir, sessionPlaces(ctx, declared)))) {
    return false;
  }
  const inside = (root: string) => isInside(root, abs) || isInside(root, real);
  const home = ctx.home ? [ctx.home, ctx.fs.realpathNearest(ctx.home)] : [];
  const project = [ctx.opts.projectDir, ctx.fs.realpathNearest(ctx.opts.projectDir)];
  // Enclawed's own state and files that configure what runs later are never scratch.
  if (
    (ctx.opts.protected && isProtectedPath(ctx.opts.protected, [abs, real])) ||
    enclawedOwnedRootOf([abs, real]) !== null ||
    isExecConfigTarget(abs, real, ctx.opts.execConfig, undefined, windowsSemanticsFs(real))
  ) {
    return false;
  }
  return ![...home, ...project, ...secrets].some(inside);
}

/**
 * A write that creates a file (nothing exists at the name, no link either)
 * inside the session's own temporary directory (inSessionTmp). Exec-config,
 * protected and linked targets were decided before this is asked.
 */
export function newTempFile(
  ctx: Ctx,
  abs: string | null,
  real: string | null,
  secrets: readonly string[],
): boolean {
  if (!abs || !real) {
    return false;
  }
  try {
    fs.lstatSync(abs);
    return false;
  } catch {
    /* nothing there: a new file */
  }
  return inSessionTmp(ctx, abs, real, secrets, false);
}

/**
 * A directory inside the session's own temporary directory (existing or to be
 * made; inSessionTmp): making it changes nothing that was there.
 */
export function tempScratchDir(ctx: Ctx, abs: string, secrets: readonly string[]): boolean {
  return inSessionTmp(ctx, abs, ctx.fs.realpathNearest(abs), secrets, true);
}

let ownedSet: { key: string; set: ProtectedSet } | null = null;
/**
 * Enclawed's own roots (../enclawed-owned-roots.ts) as a protected set, one
 * object per list so the probe's inode index is built once.
 */
export function enclawedOwnedSet(): ProtectedSet {
  const paths = enclawedOwnedRoots();
  const key = JSON.stringify(paths);
  if (ownedSet?.key !== key) {
    ownedSet = { key, set: { paths, prefixes: [] } };
  }
  return ownedSet.set;
}

// Files a direnv `.envrc` loads by convention (`dotenv`, `use nix`, `use
// flake`, `use devenv`, devbox's generated .envrc): direnv watches them and
// re-evaluates at the next prompt without asking again, so with an `.envrc`
// in their directory or one above it (inside the project) they configure
// what runs at the prompt (an exported PROMPT_COMMAND, a shellHook).
// Without one they are data, read only by a command Enclawed decides.
const ENVRC_LOADED =
  /^(\.env(\..+)?|shell\.nix|default\.nix|flake\.nix|flake\.lock|devenv\.nix|devenv\.yaml|devenv\.lock|devbox\.json|devbox\.lock)$/i;

/** A file an `.envrc` in its directory or above it (up to `root`) loads. */
/**
 * The write `params` (a Write's content, an Edit's or MultiEdit's replacements)
 * makes to the package.json at `real` changes only what starts nothing. A file
 * that is not a regular file of at most 1 MiB, or input that does not apply, is not.
 */
function inertPackageJsonWrite(real: string, params: unknown): boolean {
  let before: string | null = null;
  try {
    const st = fs.lstatSync(real);
    if (!st.isFile() || st.size > 1 << 20) {
      return false;
    }
    before = fs.readFileSync(real, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") {
      return false;
    }
  }
  // Only an edit of a package.json that is there: a new one changes how the code of its
  // folder loads (its module type, its package root), which no field comparison shows.
  if (before === null || params === null || typeof params !== "object") {
    return false;
  }
  return inertPackageJsonChange(
    before,
    gatedWriteResult(before, params as Record<string, unknown>),
  );
}

/**
 * Does the .envrc at `envrc` name `abs`: any word of it, relative to its folder or absolute, a
 * folder holding it included (PATH, a loop, a glob's folder), except in comments and in
 * watch_file/watch_dir lines (which only reload). An .envrc runs a named file in too many ways to
 * list (a script run directly, `bash x`, `eval "$(cat x)"`, a function, an if, PATH): listing the
 * loaders let an agent edit a script direnv then ran (round 16). A file only mentioned (an
 * environment value) is asked about too: a needless question rather than an unseen script.
 * Unreadable: no (direnv reads nothing either; the conventional names still count).
 */
function envrcNames(envrc: string, abs: string): boolean {
  let text: string;
  try {
    const st = fs.statSync(envrc);
    if (!st.isFile() || st.size > 256 * 1024) {
      return false;
    }
    text = fs.readFileSync(envrc, "utf8");
  } catch {
    return false;
  }
  const dir = path.dirname(envrc);
  const target = comparablePath(abs);
  for (const line of text.split("\n")) {
    const code = line.replace(/(^|\s)#.*$/, "").replace(/\$\{PWD\}|\$PWD\b/g, ".");
    if (/^\s*watch_(?:file|dir)\b/.test(code)) {
      continue;
    }
    for (const raw of code.split(/[\s;&|()<>={}`]+/)) {
      for (const part of raw.split(":")) {
        const w = part
          .replace(/^['"]+|['"]+$/g, "")
          .replace(/^\$\{?PWD\}?\//, "")
          .replace(/^\.\//, "")
          .replace(/[*?[].*$/, "");
        if (!w || w.startsWith("-") || w.startsWith("$")) {
          continue;
        }
        const named = comparablePath(path.resolve(dir, w));
        // The file itself, or a folder holding it (PATH=$PWD/scripts, scripts/*.sh, a loop).
        if (
          named === target ||
          target.startsWith(named.endsWith(path.sep) ? named : named + path.sep)
        ) {
          if (named !== comparablePath(dir)) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

export function loadedByEnvrc(root: string, abs: string): boolean {
  if (!isInside(root, abs)) {
    return false;
  }
  const conventional = ENVRC_LOADED.test(path.basename(abs));
  for (let d = path.dirname(abs); ; d = path.dirname(d)) {
    const envrc = path.join(d, ".envrc");
    try {
      fs.lstatSync(envrc);
      // A conventional name below an .envrc; or any file the .envrc names, whatever its name
      // (`source scripts/dev-env.sh`, `dotenv vars.txt`, `use nix tools.nix`: round 13).
      if (conventional || envrcNames(envrc, abs)) {
        return true;
      }
    } catch {
      /* none here */
    }
    if (comparablePath(d) === comparablePath(root) || path.dirname(d) === d) {
      return false;
    }
  }
}

/**
 * A file of an agent plugin package inside the project: below a directory that
 * holds a plugin manifest directory (.claude-plugin, or another host's
 * .<host>-plugin), every file loads into the agent when the plugin is used
 * (its hooks, monitors, output styles, skills, commands, agents, MCP and
 * language-server lists), so each is exec-config.
 */
export function loadedByAgentPlugin(root: string, abs: string): boolean {
  if (!isInside(root, abs)) {
    return false;
  }
  for (let d = path.dirname(abs); ; d = path.dirname(d)) {
    try {
      if (fs.readdirSync(d).some((n) => /^\.[a-z0-9-]+-plugin$/i.test(n))) {
        return true;
      }
    } catch {
      /* not there yet */
    }
    if (comparablePath(d) === comparablePath(root) || path.dirname(d) === d) {
      return false;
    }
  }
}

/**
 * Is `abs` the file a yarn configuration of the project names to run in place
 * of yarn (yarnPath, yarn-path)? The configurations yarn reads from the
 * working directory and from the file's own directory, up to the project.
 */
export function namedByYarnrc(root: string, abs: string, cwd: string): boolean {
  const dirs: string[] = [root];
  for (const start of [path.dirname(abs), cwd]) {
    for (let d = start; isInside(root, d); d = path.dirname(d)) {
      dirs.push(d);
      if (comparablePath(d) === comparablePath(root) || path.dirname(d) === d) {
        break;
      }
    }
  }
  const read = (f: string) => {
    try {
      return fs.readFileSync(f, "utf8");
    } catch {
      return null;
    }
  };
  return yarnPathTargets(dirs, read).some((t) => comparablePath(t) === comparablePath(abs));
}

/** Write events of a line that runs contained: rule B is the name guard's to enforce there. */
export const GUARD_ENFORCED = new WeakSet<object>();

/**
 * Write targets the engine itself made for an append (`>>`, `tee -a`): the
 * file is opened for appending, so none of its existing bytes can be lost.
 * Only engine code can mark one (a host's event cannot carry the mark).
 */
export const APPEND_ONLY = new WeakSet<object>();

/** A write target for a shell redirection or tee, marked when it appends. */
export function redirectTarget(p: string, append: boolean): { path: string; op: "write" | "edit" } {
  const t = { path: p, op: append ? ("edit" as const) : ("write" as const) };
  if (append) {
    APPEND_ONLY.add(t);
  }
  return t;
}

// ─── The file-write decision ────────────────────────────────────────────

export async function decideFsWrite(ctx: Ctx): Promise<Decision> {
  const { event, opts } = ctx;
  const policy = opts.policy;
  const writes = event.writes ?? [];
  if (writes.length === 0) {
    return irreversible(
      ["no-write-target"],
      "this write names no target path, so no history can be kept",
      CAPABILITY.FS_WRITE_IRREV,
      event,
      policy,
    );
  }
  const resolved = writes.map((w) => {
    const abs = w.path ? path.resolve(ctx.cwd, expandHome(w.path, ctx.home)) : null;
    return { w, abs, real: abs ? ctx.fs.realpathNearest(abs) : null };
  });
  const tgt = (r: (typeof resolved)[number]) =>
    r.w.path
      ? `Target (quoted as the agent gave it): ${q(r.w.path)}; resolves to: ${showPath(r.real)}`
      : "No target path was given";

  // Enclawed's own state, policy, audit log, history and code: never the agent's to change.
  for (const r of resolved) {
    if (r.abs && opts.protected && isProtectedPath(opts.protected, [r.abs, r.real])) {
      return deny(
        ["protected-path"],
        `blocked write to protected path. ${tgt(r)}. That path is part of Enclawed's own state, policy, audit log, history or code; the agent may not change it`,
        CAPABILITY.FS_WRITE_IRREV,
      );
    }
  }
  // Enclawed's own staged code and caches (../enclawed-owned-roots.ts): one
  // list, whatever host or tool writes.
  for (const r of resolved) {
    const owned = r.abs ? enclawedOwnedRootOf([r.abs, r.real]) : null;
    if (owned) {
      return deny(
        ["protected-path", "enclawed-owned-path"],
        `blocked write to a directory Enclawed itself owns (${showPath(owned)}): it holds code and caches Enclawed stages and later runs; the agent may not change it. ${tgt(r)}`,
        CAPABILITY.FS_WRITE_IRREV,
      );
    }
  }
  // A hard link is invisible to realpath: compare inodes with the protected files.
  const execScope = {
    projectDir: opts.projectDir,
    isExecConfig: (p: string) => isExecConfigPath(p, opts.execConfig),
  };
  const links = resolved.map((r) =>
    r.real ? ctx.fs.hardLink(r.real, opts.protected ?? null, execScope) : null,
  );
  for (let i = 0; i < resolved.length; i++) {
    const link = links[i];
    if (link?.kind === "protected") {
      return deny(
        ["protected-path", "hardlinked-path"],
        `blocked write to protected path. ${tgt(resolved[i])}. It is a hard link to ${showPath(link.match)}, which is part of Enclawed's own state, policy, audit log, history or code; the agent may not change it`,
        CAPABILITY.FS_WRITE_IRREV,
      );
    }
  }

  const historyTool =
    event.policyIds.find((id) => policy.history.noHistoryTools.has(id)) ??
    event.policyIds[event.policyIds.length - 1] ??
    event.tool;
  // History is kept first, even when the write then needs a person, so an
  // approved change is restorable.
  const outcome = await (opts.history.prepare ?? prepareFsWriteHistory)({
    tool: historyTool,
    targets: resolved.map((r) => ({ path: r.w.path ?? "", absPath: r.abs, op: r.w.op })),
    fsRoot: opts.projectDir,
    // The person's settings in their home folder: kept and changed like the project's
    // (../home-settings.ts); the ones that decide what runs are kept and asked about.
    home: ctx.home,
    policy,
    toolCallId: event.callId ?? undefined,
    agentId: historyAgentId(opts.host, event.actor),
    store: opts.history.store,
    gatewayTmpDir: null,
  });
  const targets = outcome.targets.map((t, i) => {
    const mode = resolved[i]?.real ? ctx.fs.fileMode(resolved[i].real) : null;
    return mode !== null ? { ...t, mode } : t;
  });

  for (let i = 0; i < resolved.length; i++) {
    const r = resolved[i];
    const link = links[i];
    const t = targets[i];
    const kept =
      t?.reversible && t.basis === "snapshot" && t.snapshot
        ? ` (its current content is kept as snapshot ${t.snapshot.slice(0, 12)})`
        : "";
    const undecided = link?.kind === "protected-unknown";
    let symlinked = false;
    if (r.abs && isInside(opts.projectDir, r.abs)) {
      const projectReal = ctx.fs.realpathNearest(opts.projectDir);
      const expected = path.join(projectReal, path.relative(opts.projectDir, r.abs));
      symlinked = comparablePath(expected) !== comparablePath(r.real ?? "");
    }
    // A hard link to one of the project's exec-config files is that file (by inode).
    const linkedExec =
      link?.kind === "exec-config" || (link?.kind === "protected-unknown" && link.match !== null)
        ? link.match
        : null;
    const isComposerVendor = (d: string) => ctx.fs.fileMode(path.join(d, "autoload.php")) !== null;
    const isVenvDir = (d: string) =>
      ctx.fs.fileMode(path.join(d, "pyvenv.cfg")) !== null ||
      ctx.fs.fileMode(path.join(d, "conda-meta")) !== null;
    // A package.json write that changes only what starts nothing
    // (./package-json-inert.ts) is not exec-config by its name; any other
    // reason (its directory, a link, node_modules) still holds.
    const byName =
      r.abs !== null &&
      isExecConfigTarget(
        r.abs,
        r.real,
        opts.execConfig,
        undefined,
        windowsSemanticsFs(r.real ?? r.abs),
      ) &&
      !(
        resolved.length === 1 &&
        path.basename(r.abs) === "package.json" &&
        r.real !== null &&
        path.basename(r.real) === "package.json" &&
        !isExecConfigTarget(
          path.join(path.dirname(r.abs), ".enclawed-sibling"),
          path.join(path.dirname(r.real), ".enclawed-sibling"),
          opts.execConfig,
          undefined,
          windowsSemanticsFs(r.real),
        ) &&
        inertPackageJsonWrite(r.real, event.params)
      );
    const execConfig =
      r.abs !== null &&
      (byName ||
        loadedByEnvrc(opts.projectDir, r.abs) ||
        loadedByAgentPlugin(opts.projectDir, r.abs) ||
        // The protected name it is reached as through one of the project's
        // links (.claude -> conf: conf/settings.json is .claude/settings.json).
        (r.real !== null &&
          protectedAliasOf(ctx.fs.realpathNearest(opts.projectDir), r.real, (p) =>
            isExecConfigTarget(p, null, opts.execConfig),
          ) !== null) ||
        namedByYarnrc(opts.projectDir, r.abs, ctx.cwd) ||
        (r.real !== null && loadedByEnvrc(ctx.fs.realpathNearest(opts.projectDir), r.real)) ||
        linkedExec !== null ||
        // An implicit execution cache or a virtual environment's entry points or
        // packages (what a later tool runs, or a contained run trusts): written
        // only by a decided install or a person (../containment/exec-caches.ts,
        // the list the containment enforces). Deleting one plants nothing.
        (r.w.op !== "delete" &&
          (implicitExecTarget(r.abs, isVenvDir) ||
            (r.real !== null && implicitExecTarget(r.real, isVenvDir)) ||
            // Package-manager state (installed packages, lockfiles, yarn's
            // and pnpm's state): what an install writes, not the agent.
            packageStateTarget(r.abs, isComposerVendor) ||
            (r.real !== null && packageStateTarget(r.real, isComposerVendor)))));
    const multiLinked = link !== null;
    if (execConfig || symlinked || multiLinked) {
      const codes: ReasonCode[] = [
        ...(execConfig ? (["exec-config-path"] as const) : []),
        ...(symlinked ? (["symlinked-path"] as const) : []),
        ...(multiLinked ? (["hardlinked-path"] as const) : []),
        ...(undecided ? (["protection-undecided"] as const) : []),
      ];
      const linkedTo = linkedExec ? `; it is a hard link to ${showPath(linkedExec)}` : "";
      const why = execConfig
        ? `this write changes a file that configures what runs later (git, agent CLI, MCP, editor, package or build settings); undoing the file does not undo what it starts${kept}. ${tgt(r)}${linkedTo}`
        : symlinked
          ? `this write goes through a symbolic link to another location${kept}. ${tgt(r)}`
          : `the target has ${link?.nlink ?? 2} hard links, so this write also changes the file under its other names, which may be outside the project where no history is kept${kept}. ${tgt(r)}`;
      if (undecided) {
        // Never allowed by itself, never pre-approved: it may be Enclawed's own file.
        const full = `${why}. It has ${link.nlink} hard links, and Enclawed's protected files are too many to rule out that one of them is this file: approve only if you know where its other names are`;
        if (event.approvalRoute === "no-person") {
          return {
            ...deny(
              [...codes, `no-person:${event.hostMode ?? "headless"}`],
              `protection undecided, and this session cannot ask a person: ${full}`,
              CAPABILITY.FS_WRITE_IRREV,
            ),
            targets,
          };
        }
        return {
          outcome: "ask",
          reason: `${REASON_PREFIX}protection undecided, approve only if intended. ${upperFirst(full)}`,
          codes,
          capability: CAPABILITY.FS_WRITE_IRREV,
          reversible: false,
          targets,
        };
      }
      return { ...irreversible(codes, why, CAPABILITY.FS_WRITE_IRREV, event, policy), targets };
    }
  }

  // A secret file (an environment file, a key, a credentials file): changing,
  // replacing or deleting it destroys a secret, and its prior content would sit
  // in history. A person decides, each time.
  for (const r of resolved) {
    const real = r.real ?? r.abs;
    if (real && ctx.fs.fileMode(real) !== null) {
      const cred = credentialPathOf(real, ctx.home);
      if (cred) {
        return {
          ...irreversible(
            ["secret-file-change"],
            `this ${r.w.op === "delete" ? "deletes" : "changes"} ${cred.what}; a secret it holds would be lost or replaced. ${tgt(r)}`,
            CAPABILITY.FS_WRITE_IRREV,
            event,
            policy,
          ),
          targets,
        };
      }
    }
  }

  // Rule B (../containment/write-invariant.ts): without a person, no hidden
  // name. (Writes a contained run will make are held to it by the name guard, which
  // knows a file from a directory or a link.)
  for (const r of GUARD_ENFORCED.has(event) || !RULE_B_ENABLED ? [] : resolved) {
    if (!r.abs || r.w.op === "delete") {
      continue;
    }
    const inProject = (p: string | null, root: string) =>
      p !== null && isInside(root, p) && p !== root;
    const root = opts.projectDir;
    const rootReal = ctx.fs.realpathNearest(root);
    const where = inProject(r.abs, root)
      ? { p: r.abs, root }
      : inProject(r.real, rootReal)
        ? { p: r.real as string, root: rootReal }
        : null;
    if (!where) {
      continue;
    }
    const rel = path.relative(where.root, where.p).split(path.sep);
    const inGitDir = rel.some((c, i) => c === ".git" && i < rel.length - 1);
    const why = ruleBViolation(rel, { inGitDir });
    if (why) {
      return {
        ...irreversible(
          ["write-invariant"],
          `${why}: a file a tool could pick up by itself is made or changed only with a person's approval. ${tgt(r)}`,
          CAPABILITY.FS_WRITE_IRREV,
          event,
          policy,
        ),
        targets,
      };
    }
  }

  // An existing file git does not keep exists nowhere but here: replacing it waits for a person.
  // An append (`>>`, `tee -a`) replaces nothing: every existing byte stays, and its
  // snapshot was still kept above. Every other check of the write still applies.
  for (let i = 0; i < resolved.length; i++) {
    const t = targets[i];
    if (APPEND_ONLY.has(resolved[i].w)) {
      continue;
    }
    if (t?.reversible && t.basis === "snapshot" && t.prior === "content") {
      const u = await untrackedOverwrite(ctx, t.realPath ?? resolved[i].real);
      if (u) {
        return {
          ...irreversible(
            ["untracked-overwrite", u.code],
            `this write replaces the content of an existing file that ${u.what}, so no copy of it exists outside this machine. Its current content is kept as snapshot ${(t.snapshot ?? "").slice(0, 12)} (undo with: ${ctx.opts.historyRestoreCommand ?? "enclawed history restore"}). Approve only if you asked for this file to be changed. ${tgt(resolved[i])}`,
            CAPABILITY.FS_WRITE_IRREV,
            event,
            policy,
          ),
          targets,
        };
      }
    }
  }

  const first = targets[0];
  if (outcome.reversible && first?.reversible) {
    return {
      ...allow(
        [`history:${first.basis}`],
        first.basis === "snapshot"
          ? `previous content kept (${first.prior === "absent" ? "new file" : `snapshot ${(first.snapshot ?? "").slice(0, 12)}`}); undo with: ${ctx.opts.historyRestoreCommand ?? "enclawed history restore"}`
          : first.basis === "git-clean"
            ? "file is committed and unchanged in git"
            : "scratch location",
        CAPABILITY.FS_WRITE_REV,
      ),
      targets,
    };
  }
  // A new file in the session's own temporary directory is scratch: nothing
  // was there to lose, removing it undoes the write, and nothing outside the
  // session reads it.
  if (
    resolved.every(
      (r, i) => targets[i]?.reversible || newTempFile(ctx, r.abs, r.real, opts.secretPaths ?? []),
    )
  ) {
    return {
      ...allow(
        ["temp-new-file"],
        "a new file in this session's own temporary directory (nothing was there; removing it undoes the write)",
        CAPABILITY.FS_WRITE_REV,
      ),
      targets,
    };
  }
  const codes = targets.flatMap((t) => (t.reversible ? [] : [`fs:${t.code}` as const]));
  const irr = targets.findIndex((t) => !t.reversible);
  // A home-folder file a program reads and then runs something by: its prior content is kept,
  // so an approved change can be undone; what it starts meanwhile cannot (../home-settings.ts).
  const later = targets[irr];
  if (later && !later.reversible && later.code === "runs-later") {
    const kept = later.kept
      ? ` Its current content is kept as snapshot ${later.kept.slice(0, 12)}, so the change can be undone.`
      : "";
    return {
      ...irreversible(
        codes,
        `this changes a file in your home folder, where programs read settings that can make them run something (a shell, ssh, git, a package manager, an editor, a database client, the desktop session or an agent): what a program starts because of it is not undone with the file.${kept} ${tgt(resolved[irr])}`,
        CAPABILITY.FS_WRITE_IRREV,
        event,
        policy,
      ),
      targets,
    };
  }
  return {
    ...irreversible(
      codes.length ? codes : ["no-history"],
      `no history can be kept for this write (${codes.map((c) => c.slice(3)).join(", ") || "no-history"}).${codes.includes("fs:history-busy") ? " Another Enclawed process is writing the history at this moment (another session, ecwctl, a prune): the same call a moment later is kept and needs no question." : ""} ${tgt(resolved[Math.max(0, irr)])}`,
      CAPABILITY.FS_WRITE_IRREV,
      event,
      policy,
    ),
    targets,
  };
}
