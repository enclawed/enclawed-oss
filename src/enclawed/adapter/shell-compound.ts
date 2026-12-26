// enclawed adapter kit: a POSIX command line as the list of simple commands
// the shell will run, or a refusal.
//
// The grammar accepted is a strict subset of the shell's: simple commands
// joined by `;`, `&&`, `||`, `|` and newlines; words made of unquoted text,
// '...' and "..." with backslash escapes; leading NAME=VALUE assignments; and
// only these redirections: a descriptor duplicated onto another (2>&1, >&2,
// 1>&2) and anything sent to or read from /dev/null (>/dev/null, 2>/dev/null,
// &>/dev/null, >>/dev/null, </dev/null). The only expansions are the ones
// whose value is known when the command is decided: `~` and `~/...` at the
// start of an unquoted word (the home directory) and $HOME / ${HOME} and
// $PWD / ${PWD} (the directory the command runs in at that point, `cd`
// followed), and a `for` loop's variable (below).
//
// Also read exactly, because what they run is known:
//   - `for NAME in WORDS; do LIST; done`: LIST once per word, NAME bound to
//     that word's text (a glob stays the pattern, as the same glob written
//     in place would be); a word list with an unknown value is refused;
//   - `( LIST )`, a subshell: its `cd` does not reach the commands after it;
//   - `{ LIST; }`, a brace group: its `cd` reaches the commands after it
//     (unless the group feeds a pipeline); not after a `|`;
//   - `"$(cat <<'EOF' ... EOF)"`: the here-document's literal text;
//   - `$(LIST)` and `$?`, values the kit cannot know, only as an argument of
//     echo, printf, test or `[` (which only print or compare it); the
//     substitution's own commands are returned in front of the command that
//     uses them, so every rule decides them too;
//   - `!` inside a word or as an argument (the host's shell is not
//     interactive: there is no history expansion, `!` is literal there);
//   - `{}` as a word (find -exec's placeholder; no brace expansion).
// With `fileRedirects` (the engine's own parse), redirections to and from
// files and here-documents are returned on the command (writes, reads,
// stdin) for the engine to decide; without it they are refused, so a caller
// that does not look at them never misses one.
//
// Everything else a shell could turn into another command, a file write or
// an unknown value is refused: process substitution, other variables,
// background jobs, other redirections, brace expansion, comments.
//
// `cd DIR` (a literal directory, after the expansions above) changes the
// working directory of the commands after it in the same list, as the shell
// does; in a pipeline each part is its own process, so a `cd` there is
// refused. Each simple command is returned with the directory it runs in, so
// every rule that resolves a path resolves it where the shell would.

import fs from "node:fs";
import path from "node:path";
import { credentialLike } from "./env-trust.js";
import type { HostReadOnlyCommand } from "./host-readonly-forms.js";

export type Redirect = Readonly<{ text: string }>;

/** A file a command's output is written to (`>`, `>>`, `2>`, `&>`), its text resolved. */
export type FileWrite = Readonly<{
  path: string;
  append: boolean;
  /** What is written there: standard output (`>`, `1>`), standard error (`2>`), or both (`&>`). */
  stream: "out" | "err" | "both";
}>;

export type SimpleCommand = Readonly<{
  /** The command's words, quotes removed and the known expansions applied. */
  argv: readonly string[];
  /**
   * For each word of argv, whether the shell expands it as a file pattern (an
   * unquoted *, ? or [): absent when none does. argv holds the pattern itself.
   */
  globbed?: readonly boolean[];
  /** Leading NAME=VALUE assignments (values expanded). */
  assigns: readonly Readonly<{ name: string; value: string }>[];
  /**
   * The word the shell looks up as the command (after the assignments), as
   * written: its text, and whether it is unquoted literal text (only such a
   * word is read as an alias). Absent: the command runs nothing (NAME=VALUE
   * alone). `argv[0]` may differ (`cd A B` is returned as `false`).
   */
  commandWord?: Readonly<{ name: string; aliasable: boolean }>;
  /** The redirections it carries (all of the accepted kinds, file ones included). */
  redirects: readonly Redirect[];
  /** The absolute directory the command runs in when every `cd` before it succeeded. */
  cwd: string;
  /**
   * Every directory it may run in: a `cd` that fails (a missing directory)
   * leaves the shell where it was, and the commands after a `;`, a newline
   * or a `||` still run, there. Path rules check each of them.
   */
  cwds: readonly string[];
  /** Whether its input comes from the previous command's output (a pipeline). */
  piped: boolean;
  /** How it joins the next command (null for the last one; a background job's end reads as `;`). */
  next: ";" | "&&" | "||" | "|" | null;
  /**
   * It runs as a background job (`CMD &`, `( ... ) &`, `{ ...; } &`): in a
   * subshell, so its `cd` and assignments reach nothing after it. A job not
   * joined by a later `wait` may outlive the line (backgroundEscapes).
   */
  background?: true;
  /** fileRedirects only: the files its output is written to. */
  writes?: readonly FileWrite[];
  /** fileRedirects only: the files it reads as its input (`< FILE`). */
  reads?: readonly string[];
  /** fileRedirects only: a here-document's literal text, its standard input. */
  stdin?: string | null;
  /** Some argument's value is unknown ($?, $(...), a variable); only echo, printf, test and `[` take one. */
  unknownArgs?: boolean;
  /** File names it is given from a listed set (`cat $(git ls-files)`): every file there is checked. */
  filesets?: readonly Fileset[];
  /**
   * The PATH it runs with when the line itself changed it (`export PATH=DIR:$PATH`): its
   * command word was looked up along it (linePathCommand), and a wrapper's program is.
   */
  path?: string;
  /** Its own `PATH=DIR:$PATH` prefix the parser read: `path` is that value (its PATH assign is shown as written). */
  pathPrefix?: true;
  /** `export NAME=VALUE ...` the parser read (exportedName): the line's variables, exported. */
  exports?: readonly Readonly<{ name: string; value: string }>[];
  /**
   * xargs fed by `find ... -print0 | xargs -0`: the names it appends are exactly the
   * files the find lists (also in `filesets`, so every one is checked).
   */
  xargsListed?: boolean;
  /**
   * Indices (in the returned list) of earlier commands that must each have
   * exited 0 for this one to run: the commands before it in its `&&` chain
   * (a compound adds none of its own, only what it required), a command
   * followed by `|| exit` (a failure ends the shell), and under `set -e`
   * every earlier plain command whose failure ends the shell. Exact; a
   * command of a `$(...)` is never one of them.
   */
  requires?: readonly number[];
}>;

export type CompoundParse =
  | Readonly<{ ok: true; commands: readonly SimpleCommand[] }>
  | Readonly<{ ok: false; code: string; detail?: string }>;

export type ShellContext = Readonly<{
  cwd: string;
  home: string | null;
  /** The top of the git work tree `dir` is in (`git rev-parse --show-toplevel`), when known. */
  gitTop?: (dir: string) => string | null;
  /**
   * The environment the line's shell starts with (the session's). `$NAME` takes its
   * value from here when the name is not credential-shaped and the line does not
   * set, export, unset or read it (nor source or eval anything that could).
   */
  env?: Readonly<Record<string, string>> | null;
  /**
   * The host application's own CLI forms it declares read-only
   * (EngineOptions.hostReadOnlyCommands, ./host-readonly-forms.ts): exact
   * argument vectors and form specs. A simple command that matches one is
   * read-only (classifyCompound).
   */
  readOnlyArgv?: readonly HostReadOnlyCommand[] | null;
  /** The project's directory: a form spec's project-path value must name a place inside it. */
  projectDir?: string | null;
  /**
   * Whether a program named by its path (`/usr/local/cuda/bin/cuobjdump`) is
   * the machine's own: in a system program directory or a vendor toolchain
   * tree, owned by the system and writable by no one else (the identity
   * check the compilers pass). Such a word is read as its program's name.
   */
  trustedProgram?: ((word: string, cwd: string) => boolean) | null;
  /** The session's whole environment (set by parseCompound: `env` leaves out what the line touches). */
  exported?: Readonly<Record<string, string>> | null;
  /**
   * The line may run in zsh (EngineOptions.shellDialect not "bash"): zsh does
   * not split an unquoted parameter's value on blanks, so a value the reader
   * would split is not read (bash and zsh would run different words).
   */
  zsh?: boolean;
  /**
   * With `zsh`: read the line as zsh runs it (SH_WORD_SPLIT off) instead of
   * refusing a split: an unquoted `$NAME` of the line's own literal value with
   * blanks (and no pattern character) stays one word. The engine decides such a
   * line under this reading and under bash's split one, and takes the stricter.
   */
  zshNoSplit?: boolean;
  /** The PATH the line starts with, when the session's environment (`env`) is not known. */
  pathVar?: string | null;
}>;

/**
 * A path component whose value is unknown but drawn from a fixed alphabet (digits
 * and . _ : -), such as `$(date +%F)`. It never holds `/`, a blank or a glob
 * character; the engine decides a word holding it only when no existing entry
 * of its directory could be that component (./engine.ts).
 */
export const OPAQUE = "\uE000";
/** The names an OPAQUE component may take. */
export const OPAQUE_NAMES = /^[0-9._:-]+$/;
/** As OPAQUE, a lower-case hexadecimal object id (`git hash-object`): [0-9a-f]+. */
export const OPAQUE_HEX = "\uE001";
/**
 * As OPAQUE, a count of processors (`$(nproc)`, `$(getconf _NPROCESSORS_ONLN)`): a
 * digit string [0-9]+. Read only where a literal number word stands: the whole word,
 * or the value glued to an option (`-j$(nproc)`, `--jobs=$(nproc)`); see digitWord.
 */
export const OPAQUE_DIGITS = "\uE002";

// date +FORMAT with only numeric conversions and . _ : - : its output is in OPAQUE_NAMES.
const DATE_FORMAT = /^\+(?:%[YmdFHMSjsuVGgCye]|[._:-])+$/;

/** The value a pure command prints, when the kit knows it or its alphabet: date, basename, dirname. */
function pureValue(cmds: readonly SimpleCommand[]): string | null {
  if (cmds.length !== 1 || cmds[0].unknownArgs || cmds[0].assigns.length) {
    return null;
  }
  const [prog, ...args] = cmds[0].argv;
  if (prog === "date" && args.length === 1 && DATE_FORMAT.test(args[0])) {
    return OPAQUE;
  }
  // The number of processors, in exactly these two forms (no other word, no redirection).
  if (
    cmds[0].redirects.length === 0 &&
    ((prog === "nproc" && args.length === 0) ||
      (prog === "getconf" && args.length === 1 && args[0] === "_NPROCESSORS_ONLN"))
  ) {
    return OPAQUE_DIGITS;
  }
  // git hash-object without -w: one object id (the read-only allowlist decides the rest of its form).
  if (
    prog === "git" &&
    args[0] === "hash-object" &&
    !args.some((a) => a === "-w" || a.startsWith("--stdin"))
  ) {
    return OPAQUE_HEX;
  }
  if (
    (prog === "basename" || prog === "dirname") &&
    args.length === 1 &&
    !args[0].startsWith("-")
  ) {
    const a = args[0].replace(/\/+$/, "") || "/";
    return prog === "basename" ? path.posix.basename(a) || "/" : path.posix.dirname(a);
  }
  return null;
}

/**
 * Whether the substitution `sub` (one of `parts`, a word) stands where a literal
 * number word would: the whole word (`$(nproc)`), or the value glued to an
 * option (`-j$(nproc)`, `--jobs=$(nproc)`), with only literal text before it and
 * nothing after it. Not `$(nproc)x`, `N=$(nproc)`, `a$(nproc)` or a word holding
 * a variable or another substitution.
 */
function digitWord(parts: readonly Part[], sub: Part): boolean {
  const at = parts.indexOf(sub);
  const literal = (p: Part) =>
    p.variable === undefined &&
    !p.unknown &&
    p.sub === undefined &&
    p.arith === undefined &&
    !p.dflt &&
    !p.pexp &&
    !p.brace &&
    !p.fileset;
  const before = parts.slice(0, at);
  const after = parts.slice(at + 1);
  return (
    at >= 0 &&
    before.every(literal) &&
    after.every((p) => literal(p) && p.s === "") &&
    /^(?:-[A-Za-z]|--[A-Za-z][A-Za-z0-9-]*=)?$/.test(before.map((p) => p.s).join(""))
  );
}

/** The value `$name` has from the line's starting environment, when the kit may use it. */
function envValue(ctx: ShellContext, name: string): string | null {
  const env = ctx.env;
  if (!env || !Object.hasOwn(env, name) || credentialLike(name)) {
    return null;
  }
  return env[name];
}

/** The environment a line may read: names it sets, exports, unsets or reads left out; none when it sources or evals. */
function lineEnv(command: string, env: ShellContext["env"]): ShellContext["env"] {
  if (!env) {
    return null;
  }
  // `export NAME=...` is read by the parser (exportedName); any other export form is not.
  const plain = command.replace(/(?:^|(?<=[\s;&|(`]))export(?=\s+[A-Za-z_][A-Za-z0-9_]*=)/g, "");
  if (
    /(?:^|[\s;&|(`])(?:source|eval|export|unset|declare|typeset|local|readonly|read|\.)(?=\s|$)/.test(
      plain,
    ) ||
    // set with positional words or -a (export everything); set -e / -u / -x / -o pipefail change no variable.
    /(?:^|[\s;&|(`])set\s+(?:--|[-+][A-Za-z]*a|[^-+\s])/.test(command)
  ) {
    return null;
  }
  const out: Record<string, string> = { ...env };
  for (const m of command.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\+?=/g)) {
    delete out[m[1]];
  }
  return out;
}

export type CompoundOptions = Readonly<{
  /** Return redirections to and from files and here-documents on the command (else refused). */
  fileRedirects?: boolean;
  /**
   * The shell that runs the text, when it is known: dash (sh) leaves braces
   * literal and bash expands them, so a brace form (`{a,b}`, `{a,}`, `{a..b}`)
   * is refused in dash text and a sequence (`{a..b}`, not expanded here) in
   * bash text. Unset: bash's alternatives are expanded as before.
   */
  shell?: "dash" | "bash";
}>;

const MAX_LEN = 16 * 1024;
const MAX_COMMANDS = 64;
const MAX_NESTING = 4;

type Part = {
  s: string;
  quoted: boolean;
  /** A variable: HOME, PWD or a `for` loop's name. */
  variable?: string;
  split?: boolean;
  /** A value the kit cannot know: `$?`, or `$(sub)` (whose commands still run). */
  unknown?: boolean;
  /** An unknown value that is a number: `$?`, `$!`, `${PIPESTATUS[n]}`, `$((...))`. */
  num?: boolean;
  sub?: string;
  /** A brace expansion's alternatives (`{a,b}`): the word becomes one word per alternative. */
  brace?: readonly string[];
  /** The files a `$(git ls-files ...)` or `$(find ...)` lists (set when its commands are read). */
  fileset?: Fileset;
  /** `${NAME:-WORD}` / `${NAME-WORD}`: the literal WORD, and whether an empty value takes it too (`:-`). */
  dflt?: Readonly<{ word: string; colon: boolean }>;
  /**
   * `${NAME%PAT}` `${NAME%%PAT}` `${NAME#PAT}` `${NAME##PAT}` with a literal
   * pattern of * and ? (no class, quote, escape or expansion), or `${#NAME}`:
   * computed from NAME's known value (paramOp).
   */
  pexp?: Readonly<{ kind: "trim"; op: "%" | "%%" | "#" | "##"; pattern: string } | { kind: "len" }>;
  /**
   * `$((EXPR))`: an arithmetic expansion (also marked unknown: only where the command's words
   * are read with the line's bindings is it computed, arithValue; anywhere else it is not read).
   */
  arith?: string;
};

/** What `seq [-w] [FIRST [STEP]] LAST` over literal integers prints (at most 10000 numbers), or null. */
function seqValues(text: string): string[] | null {
  const m =
    /^\s*seq((?:\s+-w)?)\s+(-?[0-9]{1,9})(?:\s+(-?[0-9]{1,9}))?(?:\s+(-?[0-9]{1,9}))?\s*$/.exec(
      text,
    );
  if (!m) {
    return null;
  }
  const nums = [m[2], m[3], m[4]].filter((x): x is string => x !== undefined).map(Number);
  const [first, step, last] =
    nums.length === 1 ? [1, 1, nums[0]] : nums.length === 2 ? [nums[0], 1, nums[1]] : nums;
  if (step === 0) {
    return null;
  }
  const out: number[] = [];
  for (let v = first; step > 0 ? v <= last : v >= last; v += step) {
    if (out.length >= 10_000) {
      return null;
    }
    out.push(v);
  }
  if (!m[1]) {
    return out.map(String);
  }
  // -w: equal width, padded with leading zeros (the sign kept in front).
  const width = Math.max(...[first, last].map((v) => String(Math.abs(v)).length + (v < 0 ? 1 : 0)));
  return out.map((v) =>
    v < 0 ? `-${String(-v).padStart(width - 1, "0")}` : String(v).padStart(width, "0"),
  );
}

const INT64_MAX = 2n ** 63n - 1n;
const INT64_MIN = -(2n ** 63n);

/**
 * The value of an arithmetic expansion `$((EXPR))`, exactly as bash computes it, or null (not
 * read: the line is asked). Every name in it (`i`, `$i`, `${i}`) must be the line's own with a
 * known value that is an integer literal: in bash a variable's value is itself evaluated as an
 * expression, so a value that is not a plain number could run a command (x='a[$(id)]'). Only
 * + - * / % and parentheses, unary + and -, decimal, octal (a leading 0) and BASE#DIGITS numbers;
 * assignment, increment, comparison and bit operators are not read.
 */
function arithValue(expr: string, scope: Scope): string | null {
  const valueOf = (name: string): string | null => {
    const b = scope.tainted?.has(name) ? undefined : scope.bindings.get(name);
    return typeof b === "string" && /^[+-]?[0-9]+$/.test(b.trim()) ? b.trim() : null;
  };
  // $NAME and ${NAME} expand to text first; a bare NAME is read as its value (one level, checked).
  let bad = false;
  const text = expr
    .replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (_m, a, b) => {
      const v = valueOf(a ?? b);
      if (v === null) {
        bad = true;
        return "0";
      }
      return v;
    })
    .replace(/(^|[^0-9#A-Za-z_])([A-Za-z_][A-Za-z0-9_]*)/g, (_m, pre, name) => {
      const v = valueOf(name);
      if (v === null) {
        bad = true;
        return `${pre}0`;
      }
      return `${pre}(${v})`;
    });
  if (bad || /\$/.test(text)) {
    return null;
  }
  const toks = text.match(/\s+|[0-9]+#[0-9A-Za-z@_]+|[0-9]+|[-+*/%()]|[\s\S]/g) ?? [];
  const t = toks.filter((x) => !/^\s+$/.test(x));
  let i = 0;
  const num = (x: string): bigint | null => {
    const based = /^([0-9]+)#([0-9A-Za-z@_]+)$/.exec(x);
    if (based) {
      const base = Number(based[1]);
      if (base < 2 || base > 36) {
        return null;
      }
      let v = 0n;
      for (const c of based[2].toLowerCase()) {
        const d = parseInt(c, 36);
        if (Number.isNaN(d) || d >= base) {
          return null;
        }
        v = v * BigInt(base) + BigInt(d);
      }
      return v;
    }
    if (/^0[0-7]+$/.test(x)) {
      return BigInt(`0o${x.slice(1)}`);
    }
    if (/^0[0-9]+$/.test(x)) {
      return null; // 08, 09: bash's error (value too great for base)
    }
    return /^[0-9]+$/.test(x) ? BigInt(x) : null;
  };
  const primary = (): bigint | null => {
    const x = t[i++];
    if (x === "(") {
      const v = sum();
      return t[i++] === ")" ? v : null;
    }
    if (x === "-" || x === "+") {
      const v = primary();
      return v === null ? null : x === "-" ? -v : v;
    }
    return x === undefined ? null : num(x);
  };
  const product = (): bigint | null => {
    let v = primary();
    while (v !== null && (t[i] === "*" || t[i] === "/" || t[i] === "%")) {
      const op = t[i++];
      const r = primary();
      if (r === null || (op !== "*" && r === 0n)) {
        return null;
      }
      v = op === "*" ? v * r : op === "/" ? v / r : v % r;
    }
    return v;
  };
  const sum = (): bigint | null => {
    let v = product();
    while (v !== null && (t[i] === "+" || t[i] === "-")) {
      const op = t[i++];
      const r = product();
      if (r === null) {
        return null;
      }
      v = op === "+" ? v + r : v - r;
    }
    return v;
  };
  const v = sum();
  if (v === null || i !== t.length || v > INT64_MAX || v < INT64_MIN) {
    return null;
  }
  return v.toString();
}

/** A literal shell pattern of * and ? as an anchored regular expression. */
function patternRegex(pattern: string): RegExp {
  let re = "";
  for (const c of pattern) {
    re +=
      c === "*" ? "[\\s\\S]*" : c === "?" ? "[\\s\\S]" : c.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** The value of a trim or length expansion of `v`, as bash and zsh compute it. */
export function paramOp(v: string, e: NonNullable<Part["pexp"]>): string {
  if (e.kind === "len") {
    return String(Array.from(v).length);
  }
  const re = patternRegex(e.pattern);
  const n = v.length;
  if (e.op === "#" || e.op === "##") {
    // The shortest (#) or longest (##) prefix the pattern matches, removed.
    for (let k = 0; k <= n; k++) {
      const len = e.op === "#" ? k : n - k;
      if (re.test(v.slice(0, len))) {
        return v.slice(len);
      }
    }
    return v;
  }
  // The shortest (%) or longest (%%) suffix the pattern matches, removed.
  for (let k = 0; k <= n; k++) {
    const len = e.op === "%" ? k : n - k;
    if (re.test(v.slice(n - len))) {
      return v.slice(0, n - len);
    }
  }
  return v;
}

/**
 * Files a substitution lists: a subset of every file below `roots` (git ls-files
 * lists the index, find what it walks; grep, head, tail, sort and uniq only drop
 * or reorder names). The engine checks every file there before the command runs.
 */
export type Fileset = Readonly<{
  /** Every directory the listing starts from, in each directory it may run in. */
  roots: readonly string[];
  source: "git ls-files" | "find" | "grep -l";
  /** grep --include: files found below a root are only those whose name matches one (absent: all). */
  include?: readonly string[];
  /** find: its start words as given and its expression; a file it can never print is not listed (./find-expr.ts). */
  find?: Readonly<{ starts: readonly string[]; expr: readonly string[] }>;
  /** The directories the listing may run in (its names are relative to the one it ran in). */
  bases: readonly string[];
}>;
type FileRedir = {
  kind: "write" | "read" | "herestring";
  op: string;
  append: boolean;
  target: Part[] | null;
};
type HereDoc = { delim: string; expand: boolean; strip: boolean; body: string | null };
type Op = ";" | "&&" | "||" | "|" | "&";
type Tok =
  | { t: "word"; parts: Part[] }
  | { t: "op"; op: Op; nl?: boolean }
  | { t: "redir"; text: string }
  | { t: "file"; r: FileRedir }
  | { t: "heredoc"; r: HereDoc }
  | { t: "open" }
  | { t: "close" };

const refuse = (code: string, detail?: string): CompoundParse => ({
  ok: false,
  code,
  ...(detail !== undefined ? { detail } : {}),
});

class Refusal extends Error {
  constructor(
    readonly code: string,
    readonly detail?: string,
  ) {
    super(code);
  }
}

// Redirections that change nothing: a descriptor duplicated onto another, or /dev/null.
// The console counts as no file: /dev/stdout, /dev/stderr, /dev/fd/1 and /dev/fd/2
// are the command's own output streams (a `>` there is a `>&1` / `>&2`), which
// the host captures. /dev/tty is not: it reaches the person's terminal past the
// host (escape sequences included), decided as a file. Other descriptors
// (/dev/fd/3, /proc/self/fd/N) are whatever the shell holds open there: files.
const HARMLESS_REDIRECT =
  /^(?:(?:\d?>>?|&>>?|\d?>\|)\s*\/dev\/(?:null|stdout|stderr|fd\/[12])|\d?>&\d|\d?<\s*\/dev\/null)(?=$|[\s;&|)])/;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const HEREDOC_CAT =
  /^\$\(\s*cat\s*<<(-?)[ \t]*(?:'([A-Za-z0-9_]+)'|"([A-Za-z0-9_]+)"|([A-Za-z0-9_]+))[ \t]*\n/;

/** A here-document's body starting at text[from]: [body, index after the delimiter line]. */
function readHereDoc(text: string, from: number, doc: HereDoc): [string, number] {
  let pos = from;
  let body = "";
  while (pos <= text.length) {
    const eol = text.indexOf("\n", pos);
    const line = text.slice(pos, eol < 0 ? text.length : eol);
    const cmp = doc.strip ? line.replace(/^\t+/, "") : line;
    if (cmp === doc.delim) {
      if (doc.expand && /[$`\\]/.test(body)) {
        throw new Refusal("shell-expansion", "a here-document with expansions");
      }
      return [body, eol < 0 ? text.length : eol + 1];
    }
    if (eol < 0) {
      break;
    }
    body += `${cmp}\n`;
    pos = eol + 1;
  }
  // Ended by the end of input: bash runs it on what is there; the kit does not guess.
  throw new Refusal("redirect", "a here-document with no end");
}

/** The `$...` at text[j]: one part and the length it takes. */
function dollar(text: string, j: number, quoted: boolean): [Part, number] {
  const rest = text.slice(j);
  if (rest.startsWith("$((")) {
    // Arithmetic: up to the `))` that closes it. Only numbers, names, `$NAME` / `${NAME}`,
    // a base prefix (10#) and operators; no substitution, quote, subscript or backslash.
    let depth = 0;
    let k = 3;
    for (; k < rest.length; k++) {
      const c = rest[k];
      if (c === "(") {
        depth++;
      } else if (c === ")") {
        if (depth === 0) {
          break;
        }
        depth--;
      } else if (!/[0-9A-Za-z_\s+\-*/%<>=!&|^~?:,#${}]/.test(c)) {
        throw new Refusal("shell-expansion", "$((...))");
      }
    }
    if (rest[k] !== ")" || rest[k + 1] !== ")") {
      throw new Refusal("shell-expansion", "$((");
    }
    const expr = rest.slice(3, k);
    if (/\$\(|\$\{[^}]*[^A-Za-z0-9_}]/.test(expr)) {
      throw new Refusal("shell-expansion", "$((...))");
    }
    return [{ s: "", quoted, unknown: true, num: true, arith: expr }, k + 2];
  }
  const hd = HEREDOC_CAT.exec(rest);
  if (hd) {
    const doc: HereDoc = {
      delim: hd[2] ?? hd[3] ?? hd[4],
      expand: hd[4] !== undefined,
      strip: hd[1] === "-",
      body: null,
    };
    const [body, after] = readHereDoc(rest, hd[0].length, doc);
    const close = /^\s*\)/.exec(rest.slice(after));
    // Unquoted, the text would be split into words and globbed: refused, not guessed.
    if (!close || !quoted) {
      throw new Refusal("shell-expansion", "$(cat <<...)");
    }
    // $(...) drops the trailing newlines.
    return [{ s: body.replace(/\n+$/, ""), quoted: true }, after + close[0].length];
  }
  if (rest.startsWith("$(")) {
    let depth = 1;
    let k = 2;
    while (k < rest.length && depth > 0) {
      const c = rest[k];
      if (c === "'") {
        const e = rest.indexOf("'", k + 1);
        if (e < 0) {
          throw new Refusal("unbalanced-quote");
        }
        k = e + 1;
        continue;
      }
      if (c === '"') {
        k++;
        while (k < rest.length && rest[k] !== '"') {
          if (rest[k] === "`" || rest.startsWith("$(", k)) {
            throw new Refusal("shell-expansion", "nested substitution");
          }
          k += rest[k] === "\\" ? 2 : 1;
        }
        if (k >= rest.length) {
          throw new Refusal("unbalanced-quote");
        }
        k++;
        continue;
      }
      if (c === "\\") {
        k += 2;
        continue;
      }
      if (c === "`" || rest.startsWith("<<", k) || rest.startsWith("$(", k)) {
        throw new Refusal("shell-expansion", "nested substitution or here-document");
      }
      if (c === "(") {
        depth++;
      } else if (c === ")") {
        depth--;
      }
      k++;
    }
    if (depth !== 0) {
      throw new Refusal("unbalanced-quote", "$(");
    }
    const inner = rest.slice(2, k - 1);
    // $(pwd) is the directory, as $PWD.
    if (/^\s*pwd(?:\s+-L)?\s*$/.test(inner)) {
      return [{ s: "", quoted, variable: "PWD", split: !quoted }, k];
    }
    return [{ s: "", quoted, unknown: true, sub: inner }, k];
  }
  if (rest.startsWith("$?")) {
    return [{ s: "", quoted, unknown: true, num: true }, 2];
  }
  // $!: the last background job's process id, a number (as $?: only where an unknown value may stand).
  if (rest.startsWith("$!")) {
    return [{ s: "", quoted, unknown: true, num: true }, 2];
  }
  // ${PIPESTATUS[n]}: an exit status of the last pipeline's commands, a number
  // (as $?: only where an unknown value may stand). `echo "exit ${PIPESTATUS[0]}"`
  // after `prog | grep` asked "not in the shell grammar Enclawed reads exactly".
  // No other array: a line can fill one (`a=(rm -rf x)`).
  const ps = /^\$\{PIPESTATUS\[[0-9]{1,3}\]\}/.exec(rest);
  if (ps) {
    return [{ s: "", quoted, unknown: true, num: true }, ps[0].length];
  }
  // A `$` that starts no expansion is a literal (`grep "x$"`, `echo $ 1`); $'...', $"...",
  // $[...] and the special parameters are refused.
  const after = rest[1];
  if (
    after === undefined ||
    (!/[A-Za-z0-9_{([#@*!$'"-]/.test(after) && !(quoted && after === '"'))
  ) {
    return [{ s: "$", quoted }, 1];
  }
  if (quoted && (after === '"' || after === "'")) {
    return [{ s: "$", quoted }, 1];
  }
  // $0..$9: a positional parameter (known only where a script's arguments are, find -exec sh -c).
  const pos = /^\$(?:\{([0-9])\}|([0-9]))/.exec(rest);
  if (pos) {
    return [{ s: "", quoted, variable: pos[1] ?? pos[2], split: !quoted }, pos[0].length];
  }
  // ${NAME%PAT}, ${NAME%%PAT}, ${NAME#PAT}, ${NAME##PAT}: a literal pattern of * and ?.
  const t = /^\$\{([A-Za-z_][A-Za-z0-9_]*)(%%|%|##|#)([^}$`\\"'{[\]]*)\}/.exec(rest);
  if (t) {
    return [
      {
        s: "",
        quoted,
        variable: t[1],
        split: !quoted,
        pexp: { kind: "trim", op: t[2] as "%" | "%%" | "#" | "##", pattern: t[3] },
      },
      t[0].length,
    ];
  }
  // ${#NAME}: the length of NAME's value.
  const len = /^\$\{#([A-Za-z_][A-Za-z0-9_]*)\}/.exec(rest);
  if (len) {
    return [
      { s: "", quoted, variable: len[1], split: !quoted, pexp: { kind: "len" } },
      len[0].length,
    ];
  }
  // ${NAME:-WORD} / ${NAME-WORD} with a literal WORD (no expansion, quote or brace in it).
  const d = /^\$\{([A-Za-z_][A-Za-z0-9_]*)(:?)-([^}$`\\"'{]*)\}/.exec(rest);
  if (d) {
    return [
      { s: "", quoted, variable: d[1], split: !quoted, dflt: { word: d[3], colon: d[2] === ":" } },
      d[0].length,
    ];
  }
  const m = /^\$(?:\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))/.exec(rest);
  if (!m) {
    throw new Refusal("shell-expansion", "$");
  }
  return [{ s: "", quoted, variable: m[1] ?? m[2], split: !quoted }, m[0].length];
}

function tokenize(command: string, o: CompoundOptions): Tok[] {
  const toks: Tok[] = [];
  let parts: Part[] = [];
  let target: FileRedir | null = null;
  const docs: HereDoc[] = [];
  const endWord = () => {
    if (parts.length) {
      const braces = parts.filter((p) => p.brace);
      if (braces.length > 1 || (braces.length && target)) {
        throw new Refusal("shell-metacharacter", "{");
      }
      if (target) {
        target.target = parts;
        target = null;
      } else if (braces.length) {
        const b = braces[0];
        for (const alt of b.brace ?? []) {
          toks.push({
            t: "word",
            parts: parts.map((p) => (p === b ? { s: alt, quoted: true } : p)),
          });
        }
      } else {
        toks.push({ t: "word", parts });
      }
    }
    parts = [];
  };
  const boundary = () => {
    endWord();
    if (target) {
      throw new Refusal("redirect", "a redirection with no file");
    }
  };
  let i = 0;
  while (i < command.length) {
    const c = command[i];
    if (c === " " || c === "\t") {
      endWord();
      i++;
      continue;
    }
    if (c === "\n") {
      boundary();
      toks.push({ t: "op", op: ";", nl: true });
      i++;
      // The here-documents of this line: their bodies come next.
      while (docs.length) {
        const doc = docs.shift() as HereDoc;
        const [body, after] = readHereDoc(command, i, doc);
        doc.body = body;
        i = after;
      }
      continue;
    }
    if (c === ";") {
      boundary();
      toks.push({ t: "op", op: ";" });
      i++;
      continue;
    }
    if (c === "&" && command[i + 1] === "&") {
      boundary();
      toks.push({ t: "op", op: "&&" });
      i += 2;
      continue;
    }
    // A background job's end (`CMD &`): not `&&`, not `&>` (a redirection).
    if (c === "&" && command[i + 1] !== ">") {
      boundary();
      toks.push({ t: "op", op: "&" });
      i++;
      continue;
    }
    if (c === "|" && command[i + 1] === "|") {
      boundary();
      toks.push({ t: "op", op: "||" });
      i += 2;
      continue;
    }
    if (c === "|") {
      if (command[i + 1] === "&") {
        throw new Refusal("shell-metacharacter", "|&");
      }
      boundary();
      toks.push({ t: "op", op: "|" });
      i++;
      continue;
    }
    // A redirection: at the start of a word (a descriptor number may begin it).
    if (
      c === ">" ||
      c === "<" ||
      (c === "&" && command[i + 1] === ">") ||
      (/\d/.test(c) && /^\d[<>]/.test(command.slice(i, i + 2)) && parts.length === 0)
    ) {
      if (parts.length || target) {
        throw new Refusal("shell-metacharacter", c);
      }
      const rest = command.slice(i);
      const m = HARMLESS_REDIRECT.exec(rest);
      if (m) {
        toks.push({ t: "redir", text: m[0] });
        i += m[0].length;
        continue;
      }
      // A here-string (`<<< WORD`): WORD and a newline are the command's input, as a here-document's body.
      const hs = o.fileRedirects ? /^0?<<<[ \t]*/.exec(rest) : null;
      if (hs) {
        target = { kind: "herestring", op: "<<<", append: false, target: null };
        toks.push({ t: "file", r: target });
        i += hs[0].length;
        continue;
      }
      if (!o.fileRedirects || /^\d?[<>]\(|^\d?<<<|^\d?<>|^\d?>&|^&>&/.test(rest)) {
        throw new Refusal("redirect", command.slice(i, i + 40));
      }
      const hd =
        /^0?<<(-?)[ \t]*(?:'([A-Za-z0-9_.-]+)'|"([A-Za-z0-9_.-]+)"|([A-Za-z0-9_.-]+))/.exec(rest);
      if (hd) {
        const doc: HereDoc = {
          delim: hd[2] ?? hd[3] ?? hd[4],
          expand: hd[4] !== undefined,
          strip: hd[1] === "-",
          body: null,
        };
        docs.push(doc);
        toks.push({ t: "heredoc", r: doc });
        i += hd[0].length;
        continue;
      }
      const w = /^(?:[12]?|&)(>>|>\||>)[ \t]*/.exec(rest);
      const r = /^0?<[ \t]*/.exec(rest);
      if (w) {
        target = { kind: "write", op: w[0].trim(), append: w[1] === ">>", target: null };
        toks.push({ t: "file", r: target });
        i += w[0].length;
        continue;
      }
      if (r) {
        target = { kind: "read", op: "<", append: false, target: null };
        toks.push({ t: "file", r: target });
        i += r[0].length;
        continue;
      }
      throw new Refusal("redirect", command.slice(i, i + 40));
    }
    if (c === "'") {
      const end = command.indexOf("'", i + 1);
      if (end < 0) {
        throw new Refusal("unbalanced-quote");
      }
      parts.push({ s: command.slice(i + 1, end), quoted: true });
      i = end + 1;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let s = "";
      const flush = () => {
        // An empty "" is still a (empty) word.
        parts.push({ s, quoted: true });
        s = "";
      };
      for (;;) {
        if (j >= command.length) {
          throw new Refusal("unbalanced-quote");
        }
        const d = command[j];
        if (d === '"') {
          break;
        }
        if (d === "\\") {
          const n = command[j + 1];
          if (n === undefined) {
            throw new Refusal("unbalanced-quote");
          }
          if (n !== "\n") {
            s += '$`"\\'.includes(n) ? n : `\\${n}`;
          }
          j += 2;
          continue;
        }
        if (d === "$") {
          const [p, len] = dollar(command, j, true);
          flush();
          parts.push(p);
          j += len;
          continue;
        }
        if (d === "`") {
          throw new Refusal("shell-expansion", d);
        }
        s += d;
        j++;
      }
      flush();
      i = j + 1;
      continue;
    }
    if (c === "\\") {
      const n = command[i + 1];
      if (n === undefined) {
        throw new Refusal("shell-metacharacter", "\\");
      }
      if (n !== "\n") {
        parts.push({ s: n, quoted: true });
      }
      i += 2;
      continue;
    }
    if (c === "$") {
      const [p, len] = dollar(command, i, false);
      parts.push(p);
      i += len;
      continue;
    }
    // `#` starts a comment only at the start of a word; inside one it is text.
    if (c === "#" && parts.length) {
      parts.push({ s: c, quoted: false });
      i++;
      continue;
    }
    // At the start of a word it starts a comment, to the end of the line.
    if (c === "#" && !target) {
      const eol = command.indexOf("\n", i);
      i = eol < 0 ? command.length : eol;
      continue;
    }
    if (c === "(" && parts.length === 0 && !target) {
      toks.push({ t: "open" });
      i++;
      continue;
    }
    if (c === ")") {
      boundary();
      toks.push({ t: "close" });
      i++;
      continue;
    }
    if (
      c === "{" &&
      ((o.shell === "dash" && /^\{[^\s{}]*(?:,|\.\.)[^\s{}]*\}/.test(command.slice(i, i + 256))) ||
        (o.shell === "bash" && /^\{[^\s{},]*\.\.[^\s{},]*\}/.test(command.slice(i, i + 256))))
    ) {
      throw new Refusal("shell-metacharacter", "{");
    }
    // Brace expansion of plain alternatives (`dir/{a,b}`): one word per alternative.
    const brace =
      c === "{" ? /^\{([A-Za-z0-9_./-]*(?:,[A-Za-z0-9_./-]*)+)\}/.exec(command.slice(i)) : null;
    if (brace) {
      parts.push({ s: "", quoted: false, brace: brace[1].split(",") });
      i += brace[0].length;
      continue;
    }
    // `{}` alone is a word (find -exec's placeholder); no brace expansion or group.
    if (
      c === "{" &&
      command[i + 1] === "}" &&
      parts.length === 0 &&
      /^$|^[\s;&|)]/.test(command.slice(i + 2, i + 3))
    ) {
      parts.push({ s: "{}", quoted: true });
      i += 2;
      continue;
    }
    // `{` and `}` standing alone are words: the reserved words of a brace group
    // in command position (the parser reads `{ LIST; }`), plain text as arguments.
    if (
      (c === "{" || c === "}") &&
      parts.length === 0 &&
      !target &&
      (c === "{" ? /^$|^[ \t\n]/ : /^$|^[\s;&|)]/).test(command.slice(i + 1, i + 2))
    ) {
      toks.push({ t: "word", parts: [{ s: c, quoted: false }] });
      i++;
      continue;
    }
    // The host's shell is not interactive: no history expansion, `!` is a literal
    // (a `!` in command position, pipeline negation, is refused by the parser).
    if (c === "!") {
      parts.push({ s: c, quoted: false });
      i++;
      continue;
    }
    if ("`()&{}#<>\r".includes(c)) {
      throw new Refusal("shell-metacharacter", c);
    }
    parts.push({ s: c, quoted: false });
    i++;
  }
  endWord();
  if (target) {
    throw new Refusal("redirect", "a redirection with no file");
  }
  if (docs.length) {
    throw new Refusal("redirect", "a here-document with no end");
  }
  return toks;
}

type Scope = {
  cwd: string;
  cwds: string[];
  bindings: Map<string, string | Fileset>;
  /** Variables set where it may not happen, or once per pass of a loop: their value after is not known. */
  tainted?: Set<string>;
  /**
   * PATH after an `&& export PATH=...` whose && chain ended: either the value it set or the
   * one before it (a command word is read only where both find the same program).
   */
  pathChoices?: readonly string[];
};

// Shell builtins: found before any PATH lookup (bash and zsh).
const PATH_BUILTINS = new Set(
  "echo printf test [ true false : cd pwd export unset set read type command exit return eval exec source . alias unalias kill wait jobs shift trap umask ulimit hash getopts let local declare typeset readonly builtin enable".split(
    " ",
  ),
);

/**
 * The value of `PATH=...$PATH...` in an export word: the PATH the line runs with
 * at that point (the session's, or what the line set before) with absolute,
 * literal directories added in front of it or behind it. null for any other shape
 * (a relative or empty entry: the working directory would be searched).
 */
function linePathValue(parts: readonly Part[], ctx: ShellContext, scope: Scope): string | null {
  let text = "";
  let refs = 0;
  for (const p of parts) {
    if (p.unknown || p.sub !== undefined || p.dflt || p.pexp || p.brace || p.fileset) {
      return null;
    }
    if (p.variable !== undefined) {
      if (p.variable !== "PATH") {
        return null;
      }
      refs++;
      text += "\u0000";
      continue;
    }
    text += p.s;
  }
  if (refs !== 1 || !text.startsWith("PATH=")) {
    return null;
  }
  const before = scope.bindings.has("PATH")
    ? scope.bindings.get("PATH")
    : ((ctx.exported ?? null)?.PATH ?? ctx.pathVar);
  if (typeof before !== "string" || before === "" || scope.tainted?.has("PATH")) {
    return null;
  }
  const entries = text.slice(5).split(":");
  const at = entries.indexOf("\u0000");
  if ((at !== 0 && at !== entries.length - 1) || entries.length < 2) {
    return null;
  }
  const added = entries.filter((_, i) => i !== at);
  if (added.some((d) => !path.isAbsolute(d) || d.includes("\u0000") || d.includes("\n"))) {
    return null;
  }
  return at === 0 ? [before, ...added].join(":") : [...added, before].join(":");
}

/**
 * A command word looked up along a PATH the line set: the program's path when it
 * is found first in a directory the session's PATH does not hold (what runs is
 * that file, as if the line named it), else the word as it is (found where the
 * session finds it, decided as before).
 */
function linePathCommand(word: string, linePath: string, ctx: ShellContext): string {
  if (word.includes("/") || PATH_BUILTINS.has(word) || word === "") {
    return word;
  }
  const session = new Set(((ctx.exported ?? null)?.PATH ?? ctx.pathVar ?? "").split(":"));
  for (const dir of linePath.split(":")) {
    const cand = path.join(dir, word);
    let found = false;
    try {
      const st = fs.statSync(cand);
      found = st.isFile() && (st.mode & 0o111) !== 0;
    } catch {
      found = false;
    }
    if (found) {
      return session.has(dir) ? word : cand;
    }
  }
  return word;
}

/** A word as written, for a reason: its variables and substitutions by name, never their values. */
function shownWord(parts: readonly Part[], max = 80): string {
  return parts
    .map((p) =>
      p.unknown
        ? p.sub !== undefined
          ? `$(${p.sub.slice(0, 40)})`
          : "$?"
        : p.variable !== undefined
          ? `$${p.variable}`
          : p.s,
    )
    .join("")
    .slice(0, max);
}

/**
 * Why a word's value is not known, for a reason: the word as written (its
 * start and its end, so a variable at the end stays in view) and the
 * variables in it whose value the line does not know at that point.
 */
function unknownWordDetail(parts: readonly Part[]): string {
  const full = shownWord(parts, 2000);
  const shown = full.length > 80 ? `${full.slice(0, 40)}...${full.slice(-37)}` : full;
  const vars = [
    ...new Set(parts.filter((p) => p.variable !== undefined).map((p) => `$${p.variable}`)),
  ];
  if (!vars.length) {
    return `${shown} (its value is not known here)`;
  }
  const pathNote = vars.includes("$PATH")
    ? ": neither the session's environment nor the PATH its shell starts with was given"
    : "";
  return `${shown} (the value of ${vars.join(", ")} at this point is not known here${pathNote})`;
}

/** The word's text: variables resolved; `~` and `~/...` at the start of an unquoted word as the home directory. */
function wordText(parts: readonly Part[], ctx: ShellContext, scope: Scope): string {
  let out = "";
  for (const p of parts) {
    if (p.dflt || p.pexp) {
      throw new Refusal("shell-expansion", `\${${p.variable ?? ""}...}`);
    }
    if (p.unknown) {
      throw new Refusal("shell-expansion", shownWord([p]));
    }
    if (!p.variable) {
      out += p.s;
      continue;
    }
    let v: string | null;
    let own = false;
    if (scope.tainted?.has(p.variable)) {
      throw new Refusal("shell-expansion", `$${p.variable} (set where it may not run)`);
    }
    if (scope.bindings.has(p.variable)) {
      const b = scope.bindings.get(p.variable);
      if (typeof b !== "string") {
        throw new Refusal("shell-expansion", `$${p.variable}`);
      }
      v = b;
      own = true;
    } else if (p.variable === "PWD") {
      // $PWD is known only while the directory is (no earlier `cd` that may have failed).
      if (scope.cwds.length !== 1) {
        throw new Refusal("shell-expansion", "$PWD after a cd that may fail");
      }
      v = scope.cwds[0];
    } else if (p.variable === "HOME") {
      v = ctx.home;
    } else {
      v = envValue(ctx, p.variable);
      if (v === null) {
        throw new Refusal("shell-expansion", `$${p.variable}`);
      }
    }
    if (v === null) {
      throw new Refusal("shell-expansion", `$${p.variable}`);
    }
    // Unquoted, the shell splits the value on blanks and expands globs in it: refused, not guessed.
    // (zsh's reading, zshNoSplit: the line's own literal with blanks is one word, unsplit.)
    if (
      p.split &&
      /[\s*?[\]]/.test(v) &&
      !(ctx.zsh && ctx.zshNoSplit && own && !/[*?[\]]/.test(v))
    ) {
      throw new Refusal("shell-expansion", `$${p.variable}`);
    }
    out += v;
  }
  const tilde = parts[0] && !parts[0].quoted && !parts[0].variable && parts[0].s === "~";
  if (tilde) {
    const next = parts[1];
    if (!next || (!next.quoted && !next.variable && next.s === "/")) {
      if (!ctx.home) {
        throw new Refusal("shell-expansion", "~");
      }
      return ctx.home + out.slice(1);
    }
    if (next && !next.quoted && !next.variable) {
      throw new Refusal("shell-expansion", "~user");
    }
  }
  return out;
}

type WordInfo = { text: string; unknown: boolean; fileset: Fileset | null };

/**
 * A word whose value may be partly unknown: `$?`, `$(...)`, an environment
 * variable that is not credential-shaped (printing it is what `printenv NAME`
 * does), or a file name from a listed set. Unknown parts read as "".
 */
function wordInfo(parts: readonly Part[], ctx: ShellContext, scope: Scope): WordInfo {
  if (parts.some((p) => p.dflt || p.pexp)) {
    throw new Refusal("shell-expansion", "${...}");
  }
  const bound = (p: Part) => (p.variable ? scope.bindings.get(p.variable) : undefined);
  const isSet = (p: Part) =>
    Boolean(p.fileset) || (bound(p) !== undefined && typeof bound(p) !== "string");
  const env = (p: Part) =>
    p.variable !== undefined &&
    (!scope.bindings.has(p.variable) || Boolean(scope.tainted?.has(p.variable))) &&
    p.variable !== "HOME" &&
    p.variable !== "PWD" &&
    !/^[0-9]$/.test(p.variable) &&
    envValue(ctx, p.variable) === null;
  if (!parts.some((p) => p.unknown || isSet(p) || env(p))) {
    return { text: wordText(parts, ctx, scope), unknown: false, fileset: null };
  }
  let text = "";
  for (const p of parts) {
    if (p.brace) {
      throw new Refusal("shell-metacharacter", "{");
    }
    if (env(p) && credentialLike(p.variable as string)) {
      throw new Refusal("shell-expansion", `$${p.variable}`);
    }
    text += p.unknown || isSet(p) || env(p) ? "" : p.variable ? wordText([p], ctx, scope) : p.s;
  }
  // A file name from a set only when it is the whole word ("$f": empty quoted text around it).
  const solid = parts.filter((p) => !(p.s === "" && !p.variable && !p.unknown));
  const only = solid.length === 1 ? solid[0] : null;
  const fileset = only?.fileset ?? (only && isSet(only) ? (bound(only) as Fileset) : null);
  return { text, unknown: true, fileset };
}

// Commands whose arguments are files they read (or a pattern): a name from a listed set may be one.
const FILE_READERS = new Set([
  "cat",
  "head",
  "tail",
  "wc",
  "grep",
  "ls",
  "stat",
  "file",
  "du",
  // Readers of object files (./shell-readonly-inspect.ts binaryReaderReadOnly).
  "cuobjdump",
  "nvdisasm",
  "objdump",
  "readelf",
  "nm",
  "size",
  "strings",
]);

/** `grep -l/-L [-r] PATTERN PATHS`: the names of files under PATHS (null: not that shape). */
function grepListRoots(args: readonly string[]): { paths: string[]; include: string[] } | null {
  const include: string[] = [];
  let lists = false;
  let recursive = false;
  let pattern = false;
  const pos: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") {
      pos.push(...args.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      if (a.startsWith("--include=")) {
        include.push(a.slice("--include=".length));
        continue;
      }
      if (/^--(?:exclude|exclude-dir)=/.test(a)) {
        continue;
      }
      if (a === "--files-with-matches" || a === "--files-without-match") {
        lists = true;
      } else if (a === "--recursive") {
        recursive = true;
      } else if (
        ![
          "--ignore-case",
          "--extended-regexp",
          "--fixed-strings",
          "--word-regexp",
          "--invert-match",
        ].includes(a)
      ) {
        return null;
      }
      continue;
    }
    if (a.startsWith("-") && a.length > 1) {
      const m = /^-([lLriEFwvIsx]*)(e?)$/.exec(a);
      if (!m) {
        return null;
      }
      lists ||= /[lL]/.test(m[1]);
      recursive ||= m[1].includes("r");
      if (m[2]) {
        if (i + 1 >= args.length) {
          return null;
        }
        pattern = true;
        i++;
      }
      continue;
    }
    pos.push(a);
  }
  if (!lists) {
    return null;
  }
  const paths = pattern ? pos : pos.slice(1);
  if (!pattern && pos.length === 0) {
    return null;
  }
  if (paths.length === 0) {
    return recursive ? { paths: ["."], include } : null;
  }
  return paths.some((p) => /[*?[]/.test(p)) ? null : { paths, include };
}
// The filters a listing may pass through: they only drop or reorder names.
const NAME_FILTERS = new Set(["grep", "head", "tail", "sort", "uniq"]);
const FIND_REFUSED = new Set([
  "-L",
  "-H",
  "-follow",
  "-exec",
  "-execdir",
  "-ok",
  "-okdir",
  "-printf",
  "-fprintf",
  "-fprint",
  "-fprint0",
  "-print0",
  "-ls",
  "-fls",
  "-delete",
]);

/** A filter of a listing's names that prints only (a subset of) the names it reads, one per line. */
function nameFilter(argv: readonly string[]): boolean {
  const [prog, ...args] = argv;
  if (!NAME_FILTERS.has(prog)) {
    return false;
  }
  if (prog === "grep") {
    let patterns = 0;
    let e = false;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === "-e") {
        e = true;
        i++;
      } else if (/^-[viEFxwG]+$/.test(a)) {
        continue;
      } else if (a.startsWith("-")) {
        return false;
      } else {
        patterns++;
      }
    }
    // No file operand: it reads the listing.
    return e ? patterns === 0 : patterns === 1;
  }
  if (prog === "head" || prog === "tail") {
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "-n" && /^\d+$/.test(args[i + 1] ?? "")) {
        i++;
      } else if (!/^-(?:n)?\d+$/.test(args[i])) {
        return false;
      }
    }
    return true;
  }
  if (prog === "sort") {
    return args.every((a) => /^-[rufnV]+$/.test(a));
  }
  return args.length === 0;
}

/** The set of files a substitution's commands list, or null when it is not a listing the kit reads. */
function filesetOf(cmds: readonly SimpleCommand[]): Fileset | null {
  const [first, ...rest] = cmds;
  if (!first || first.assigns.length) {
    return null;
  }
  const bases = first.cwds;
  const under = (rels: readonly string[]) =>
    bases.flatMap((b) => rels.map((r) => path.resolve(b, r)));
  let roots: string[];
  let source: Fileset["source"];
  let findSpec: Fileset["find"];
  let include: string[] | undefined;
  if (first.argv[0] === "git" && first.argv[1] === "ls-files") {
    const args = first.argv.slice(2).filter((a) => a !== "--");
    if (args.some((a) => (a.startsWith("-") ? a !== "--cached" && a !== "-c" : /[*?[:]/.test(a)))) {
      return null;
    }
    const specs = args.filter((a) => !a.startsWith("-"));
    roots = under(specs.length ? specs : ["."]);
    source = "git ls-files";
  } else if (first.argv[0] === "find") {
    const args = first.argv.slice(1);
    if (args.some((a) => FIND_REFUSED.has(a))) {
      return null;
    }
    const starts: string[] = [];
    for (const a of args) {
      if (a.startsWith("-") || ["!", "(", ")", ","].includes(a)) {
        break;
      }
      starts.push(a);
    }
    if (starts.some((a) => /[*?[]/.test(a))) {
      return null;
    }
    roots = under(starts.length ? starts : ["."]);
    source = "find";
    findSpec = { starts: starts.length ? starts : ["."], expr: args.slice(starts.length) };
  } else if (first.argv[0] === "grep") {
    const g = grepListRoots(first.argv.slice(1));
    if (!g) {
      return null;
    }
    roots = under(g.paths);
    source = "grep -l";
    include = g.include.length ? g.include : undefined;
  } else {
    return null;
  }
  for (const c of rest) {
    if (!c.piped || c.assigns.length || !nameFilter(c.argv)) {
      return null;
    }
  }
  return {
    roots: [...new Set(roots)],
    source,
    bases,
    ...(include ? { include } : {}),
    ...(findSpec ? { find: findSpec } : {}),
  };
}

const ASSIGN = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;
// Commands that only print or compare an argument: one whose value is unknown changes no effect.
// (wait takes a job's process id, `wait $!`: a number it only waits for.) Only echo takes one
// anywhere: printf, test, [ and wait only where it cannot be an option or an operator
// (unknownOperandRisk).
const TAKES_UNKNOWN = new Set(["echo", "printf", "test", "[", "wait"]);

// test's operators an unknown operand may stand beside (the file tests, -n, -z; the string and
// file comparisons): none reads a variable by name (-v and -R do, -o reads a shell option).
const TEST_UNARY = new Set(
  "-a -b -c -d -e -f -g -h -k -p -r -s -t -u -w -x -G -L -N -O -S -n -z".split(" "),
);
const TEST_BINARY = new Set(["=", "==", "!=", "<", ">", "-nt", "-ot", "-ef"]);
// Integer comparisons: bash's test takes base-10 integers only ("integer expected"); zsh's
// arithmetic reading is not relied on: there an unknown operand must be a number ($?, $!).
const TEST_ARITH = new Set(["-eq", "-ne", "-lt", "-le", "-gt", "-ge"]);

/** One argument word of printf, test, [ or wait: its text when known, else what its value may be. */
type ArgSlot =
  | Readonly<{ known: string }>
  | Readonly<{ known?: undefined; single: boolean; num: boolean }>;

/** The argument words as the command gets them (a known split value: one word per field). */
function argSlots(
  wparts: readonly (readonly Part[])[],
  infos: readonly WordInfo[],
  fields: readonly (string[] | null)[],
): ArgSlot[] {
  const out: ArgSlot[] = [];
  for (let j = 0; j < wparts.length; j++) {
    const f = fields[j];
    if (f) {
      out.push(...f.map((known) => ({ known })));
      continue;
    }
    if (!infos[j].unknown) {
      out.push({ known: infos[j].text });
      continue;
    }
    const loose = wparts[j].filter(
      (p) => p.unknown || p.fileset || p.sub !== undefined || p.variable !== undefined,
    );
    out.push({
      // Exactly one word: every unknown part quoted (a number cannot split), no pattern.
      single:
        loose.every((p) => p.quoted || p.num) &&
        !wparts[j].some((p) => !p.quoted && /[*?[]/.test(p.s)),
      // Only a number: number-valued parts and nothing else.
      num:
        loose.length > 0 &&
        loose.every((p) => p.num) &&
        wparts[j].every((p) => loose.includes(p) || p.s === ""),
    });
  }
  return out;
}

/**
 * Why an argument of printf, test, [ or wait whose value is not known may run a command, or null
 * (round 9, F1). bash evaluates an array subscript in a variable name, command substitutions and
 * all: `printf -v NAME`, `test -v NAME` / `-R NAME`, `wait -p NAME`. An unknown word may be such
 * an option, or its name (`test "$(echo -v)" "$(cat f)"`), and an unquoted one may split into
 * both (`test $(cat f)`). So: printf's first word (an option, else its format) is known and is
 * no option; wait takes only numbers ($!); test and [ take an unknown operand only as one word
 * in a form whose operators are known: X; OP X (OP a file test, -n or -z); X OP Y (a string,
 * file or integer comparison); ! OP X; ( X ); ! X OP Y.
 */
function unknownOperandRisk(name: string, slots: readonly ArgSlot[], zsh: boolean): string | null {
  if (name === "printf") {
    const [first, second] = slots;
    const ok =
      first?.known !== undefined &&
      (first.known === "--" ? second?.known !== undefined : !first.known.startsWith("-"));
    return ok
      ? null
      : "printf whose format or option is not known here (printf -v NAME evaluates NAME)";
  }
  if (name === "wait") {
    return slots.every((x) => x.known !== undefined || x.num)
      ? null
      : "wait with an argument that is not a process id ($!): wait -p NAME evaluates NAME";
  }
  let ops = slots;
  if (name === "[") {
    if (ops.at(-1)?.known !== "]") {
      return "[ without its closing ]";
    }
    ops = ops.slice(0, -1);
  }
  if (ops.some((x) => x.known === undefined && !x.single)) {
    return `${name} with an unquoted value that is not known (the shell may split it into operators)`;
  }
  const k = (i: number) => ops[i]?.known;
  const isNum = (i: number) => {
    const x = ops[i];
    return x !== undefined && (x.known !== undefined ? /^-?[0-9]+$/.test(x.known) : x.num);
  };
  const binary = (i: number) => {
    const op = k(i);
    if (op === undefined) {
      return false;
    }
    return TEST_BINARY.has(op) || (TEST_ARITH.has(op) && (!zsh || (isNum(i - 1) && isNum(i + 1))));
  };
  const n = ops.length;
  const ok =
    n === 1 ||
    (n === 2 && (TEST_UNARY.has(k(0) ?? "") || k(0) === "!")) ||
    (n === 3 &&
      (binary(1) ||
        (k(0) === "!" && TEST_UNARY.has(k(1) ?? "")) ||
        (k(0) === "(" && k(2) === ")"))) ||
    (n === 4 && k(0) === "!" && binary(2));
  return ok
    ? null
    : `${name} with a value that is not known where it could be an operator (test -v NAME evaluates NAME)`;
}

// Variables the shell itself reads (bash and zsh, zsh's tied lower-case arrays
// included): assigning one changes how the line is read or what it runs, even
// unexported.
const SHELL_SPECIAL = new Set(
  "PATH IFS CDPATH HOME PWD OLDPWD ENV BASH_ENV PS1 PS2 PS3 PS4 PROMPT_COMMAND PROMPT_COMMANDS SHELLOPTS BASHOPTS GLOBIGNORE FIGNORE EXECIGNORE HISTFILE HISTCONTROL HISTIGNORE HISTSIZE HISTFILESIZE HISTTIMEFORMAT HOSTFILE INPUTRC MAIL MAILPATH MAILCHECK OPTIND OPTARG OPTERR REPLY TMOUT TIMEFORMAT FUNCNEST POSIXLY_CORRECT SHELL TERM TERMINFO TMPDIR LANG LANGUAGE NLSPATH COLUMNS LINES FPATH MANPATH MODULE_PATH ZDOTDIR KEYTIMEOUT WORDCHARS PROMPT RPROMPT PROMPT2 PROMPT3 PROMPT4 READNULLCMD NULLCMD PAGER EDITOR VISUAL BROWSER CC CXX CFLAGS CXXFLAGS LDFLAGS MAKEFLAGS path cdpath fpath manpath module_path mailpath fignore psvar watch histchars auto_resume http_proxy https_proxy all_proxy no_proxy ftp_proxy".split(
    " ",
  ),
);
// Families that change what programs run or load.
const BEHAVIOR_NAME =
  /^(?:LD_|DYLD_|GIT_|GH_|NODE_|NPM_|PYTHON|PERL|RUBY|BASH_|ZSH_|LC_|SSH_|GPG_|DOCKER_|KUBE|AWS_|CARGO_|RUST|GO[A-Z]|JAVA_|MAVEN_|GRADLE_|CMAKE_|PKG_CONFIG|COMP_|HIST)|_(?:COMMAND|COMMANDS|PROGRAM|OPTIONS|OPTS|FLAGS|PATH|HOOK|SHELL|EDITOR|PAGER|PROXY)$/;

// Exported, a name reaches every program the line runs after it: also refused are
// the variables the C library, the loader, locale and pagers read, and names of
// the shape programs use for their configuration (a file, a directory, arguments).
const EXPORT_BEHAVIOR =
  /^(?:GCONV_PATH|GLIBC_TUNABLES|MALLOC_\w*|LOCPATH|NLSPATH|HOSTALIASES|RES_OPTIONS|LOCALDOMAIN|TZDIR|LESS\w*|MAN\w*|GREP_\w*|TAR_\w*|XZ_\w*|ZSTD_\w*|GZIP|BZIP2?|SSL_\w*|OPENSSL_\w*|CURL_\w*|WGETRC|JQ_\w*|TERM\w*|DISPLAY|WAYLAND_\w*|DBUS_\w*|XDG_\w*|SUDO_\w*|OMP_\w*|PERL\w*|LUA_\w*|TCL\w*|R_\w*|JULIA_\w*|ENCLAWED\w*|ECWCODE\w*|CLAUDE\w*|ANTHROPIC\w*|[Hh][Tt][Tt][Pp][Ss]?_[Pp][Rr][Oo][Xx][Yy]|[Aa][Ll][Ll]_[Pp][Rr][Oo][Xx][Yy]|[Nn][Oo]_[Pp][Rr][Oo][Xx][Yy]|\w*(?:_CONFIG|_HOME|_DIR|_RC|_FILE|_LIBRARY|_ARGS|_PLUGINS|_PRELOAD|_ROOT|RC|_URL|_URI|_HOST|_HOSTS|_ENDPOINT|_SERVER|_PROXY|_TOKEN|_KEY|_SECRET|_PASSWORD|_ADDR|_ADDRESS|_PORT))$/;

/**
 * A name a `for NAME in ...` loop may assign, as `NAME=VALUE` alone may: one the line may set
 * as its own shell variable (shellOwnName: not one the shell reads, not a family that changes
 * what programs run or load) and none programs read for their behavior when exported
 * (exportedName); the session's environment known, also none it exports (assigning an
 * exported name changes what every program after it sees).
 */
function loopVariableName(
  name: string,
  ctx: Readonly<{ exported?: Readonly<Record<string, string>> | null }>,
): boolean {
  return exportedName(name) && !(ctx.exported && Object.hasOwn(ctx.exported, name));
}

/** A name `export NAME=VALUE` may set: one the line may set, and none programs read for their behavior. */
function exportedName(name: string): boolean {
  return shellOwnName(name) && !EXPORT_BEHAVIOR.test(name);
}

// OpenMP's thread controls (the OpenMP specification, "Environment Variables"): how many
// threads and where they run, never a library or a file (OMP_TOOL_LIBRARIES is not here).
const OMP_THREADS =
  /^OMP_(?:NUM_THREADS|THREAD_LIMIT|PROC_BIND|PLACES|SCHEDULE|DYNAMIC|WAIT_POLICY|MAX_ACTIVE_LEVELS|NESTED|STACKSIZE|DISPLAY_ENV|CANCELLATION)$/;

/**
 * A name a line may assign or export for a part an approval rule remembers
 * (./approval-parts.ts): one the line may set (shellOwnName: not one the shell
 * reads, not a family that changes what programs run or load) and none of the
 * names programs read for their behavior when exported (EXPORT_BEHAVIOR), but
 * OpenMP's thread controls.
 */
export function rememberableEnvName(name: string): boolean {
  return shellOwnName(name) && (!EXPORT_BEHAVIOR.test(name) || OMP_THREADS.test(name));
}

/**
 * A name `NAME=VALUE` alone may set as the line's own shell variable: not one
 * the shell reads itself, not one of a family that changes what programs run,
 * and (checked by the caller) not already exported by the session.
 */
function shellOwnName(name: string): boolean {
  return (
    /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !SHELL_SPECIAL.has(name) && !BEHAVIOR_NAME.test(name)
  );
}
// Reserved words of compound commands the kit does not read.
const RESERVED = new Set([
  "if",
  "then",
  "elif",
  "else",
  "fi",
  "while",
  "until",
  "case",
  "esac",
  "select",
  "function",
  "do",
  "done",
  "in",
  "!",
  "[[",
  "]]",
  "{",
  "}",
  "time",
  "coproc",
]);

// Builtins that set or unset shell variables or the positional parameters.
const VARIABLE_SETTERS = new Set(
  "read readarray mapfile export unset declare typeset local readonly getopts let eval source . set shift exec alias unalias enable builtin command trap".split(
    " ",
  ),
);

/** A word that is exactly `w`, unquoted (a reserved word only counts unquoted). */
// Words that end a compound command's part.
const BODY_END = ["done", "then", "elif", "else", "fi"];

const isWord = (t: Tok | undefined, w: string): boolean =>
  t?.t === "word" &&
  t.parts.every((p) => !p.quoted && !p.variable && !p.unknown) &&
  t.parts.map((p) => p.s).join("") === w;

class Parser {
  pos = 0;
  /** What every command parsed now requires (from the && chain around the current compound). */
  inherited: number[] = [];
  /** The && chain before the current item. */
  chain: number[] = [];
  /** Commands whose failure ends the shell (`X || exit`, set -e), for everything after them. */
  fatal: number[] = [];
  /** set -e is on. */
  errexit = false;
  /** Inside a subshell (an exit ends only it), or a condition (set -e does not apply). */
  noExit = 0;
  inCond = 0;
  /** Inside a part that may not run at all (an if branch, a while body): nothing there is required later. */
  maybeSkipped = 0;
  /** Inside a for loop's body. */
  loopDepth = 0;
  /**
   * Inside an item of an and-or list that is not its first (after `&&` or `||`): it
   * runs only when what came before succeeded (or failed), so a variable it sets may
   * not be set after it.
   */
  condItem = 0;
  /** The item runs only after `&&` (not `||`): what it sets holds for the rest of its && chain. */
  andItem = 0;
  /** Variables an `&&` item set: unknown once its && chain ends (`;`, `||`, the end). */
  pendingTaint: string[] = [];
  /**
   * Every item before the current one in its && chain cannot fail (an assignment
   * alone, `export NAME=VALUE`, with no substitution or redirection): an
   * assignment there always happens, so its value holds after the chain.
   */
  sureChain = true;
  /** PATH before an `&&` item's export of it, while that item's && chain runs. */
  pathBefore: string | null = null;
  /** How many variable assignments were read (a loop that makes one is not read). */
  assignments = 0;
  /** Names the line sets with NAME=VALUE (shared with nested parsers). */
  assignedNames = new Set<string>();
  constructor(
    readonly toks: readonly Tok[],
    readonly ctx: ShellContext,
    readonly o: CompoundOptions,
    readonly out: SimpleCommand[],
    readonly depth: number,
  ) {}

  /** Add a command with what it requires to run. */
  emit(c: SimpleCommand): void {
    const req = [...new Set([...this.inherited, ...this.chain, ...this.fatal])].toSorted(
      (a, b) => a - b,
    );
    this.out.push(req.length ? { ...c, requires: req } : c);
  }

  /** A list up to `stop` (")" or one of the reserved words, consumed and returned) or the end. */
  list(scope: Scope, stop: "close" | readonly string[] | null): string | null {
    const stopWord = (t: Tok | undefined) =>
      Array.isArray(stop) ? stop.find((w) => isWord(t, w)) : undefined;
    // Where the current pipeline's commands start in `out`.
    let pipeStart = this.out.length;
    let piped = false;
    // The && chain of the current item: what it requires from the commands before it in this list.
    let chain: number[] = [];
    const savedChain = this.chain;
    const savedInherited = this.inherited;
    // The command whose failure ends the shell after the next item (`X || exit`).
    let pendingFatal: number | null = null;
    let orSeen = false;
    // The next item starts an and-or list (the line's start, or after `;` or a newline).
    let andOrHead = true;
    // What an && chain around this list set stays pending there: this list ends only its own.
    const pendingBase = this.pendingTaint.length;
    let listStart = this.out.length;
    let listScope: Scope | null = null;
    for (;;) {
      let t = this.toks[this.pos];
      // Blank lines between items.
      if (!piped) {
        while (t?.t === "op" && t.nl) {
          t = this.toks[++this.pos];
        }
      }
      if (!t) {
        if (stop) {
          throw new Refusal("no-command", stop === "close" ? "(" : stop.join("/"));
        }
        return null;
      }
      if (stop === "close" && t.t === "close") {
        this.pos++;
        return ")";
      }
      const sw = stopWord(t);
      if (sw) {
        this.pos++;
        return sw;
      }
      // `time [-p] PIPELINE` (the reserved word, at a pipeline's start): the
      // pipeline runs as written, its times printed to standard error.
      if (!piped) {
        while (isWord(t, "time")) {
          this.pos++;
          if (isWord(this.toks[this.pos], "-p")) {
            this.pos++;
          }
          t = this.toks[this.pos];
          if (!t || (t.t !== "word" && t.t !== "open") || stopWord(t) !== undefined) {
            throw new Refusal("no-command", "time");
          }
        }
      }
      const first = this.out.length;
      if (!piped) {
        pipeStart = first;
      }
      // After `||` anywhere earlier in this and-or list, an item may run whether or not
      // the items before it did; after only `&&`s, it runs when all of them did.
      const conditional = andOrHead || !orSeen ? 0 : 1;
      const anded = !andOrHead && !orSeen ? 1 : 0;
      if (andOrHead) {
        this.sureChain = true;
        // Where this and-or list starts, and the shell as it was: a list run in the
        // background (`&`) runs in a subshell, which changes nothing after it.
        listStart = this.out.length;
        listScope = {
          cwd: scope.cwd,
          cwds: [...scope.cwds],
          bindings: new Map(scope.bindings),
          tainted: new Set(scope.tainted ?? []),
          pathChoices: scope.pathChoices,
        };
      }
      const sureBefore = this.sureChain;
      this.condItem += conditional;
      this.andItem += anded;
      this.chain = chain;
      // A compound's own commands require what the compound required.
      this.inherited = [...savedInherited, ...chain];
      const simpleItem =
        t.t !== "open" && !["while", "until", "for", "if", "{"].some((w) => isWord(t, w));
      // Where a compound's own commands start (a redirection after it applies to each).
      const itemStart = this.out.length;
      if (isWord(t, "{")) {
        if (piped) {
          throw new Refusal("shell-metacharacter", "a brace group in a pipeline");
        }
        this.pos++;
        this.braceGroup(scope);
        this.trailing(scope, itemStart);
      } else if (t.t === "open") {
        if (piped) {
          throw new Refusal("shell-metacharacter", "a subshell in a pipeline");
        }
        this.pos++;
        // A subshell: its `cd` does not reach the commands after it, nor its exit.
        this.noExit++;
        const fatal = this.fatal;
        const errexit = this.errexit;
        try {
          this.list(
            {
              cwd: scope.cwd,
              cwds: [...scope.cwds],
              bindings: new Map(scope.bindings),
              tainted: scope.tainted,
            },
            "close",
          );
        } finally {
          this.noExit--;
          this.fatal = fatal;
          this.errexit = errexit;
        }
        this.trailing(scope, itemStart);
      } else if ((isWord(t, "while") || isWord(t, "until")) && !piped) {
        this.conditionLoop(scope);
        this.trailing(scope, itemStart);
      } else if (isWord(t, "while")) {
        // `LISTING | while read NAME; do …; done`: NAME is each name of the listing.
        const set = piped ? filesetOf(this.out.slice(pipeStart)) : null;
        if (!set) {
          throw new Refusal("shell-metacharacter", "while");
        }
        this.whileRead(scope, set);
        this.trailing(scope, itemStart);
      } else if (isWord(t, "for")) {
        if (piped) {
          throw new Refusal("shell-metacharacter", "a loop in a pipeline");
        }
        this.forLoop(scope);
        this.trailing(scope, itemStart);
      } else if (isWord(t, "if")) {
        if (piped) {
          throw new Refusal("shell-metacharacter", "an if in a pipeline");
        }
        this.ifClause(scope);
        this.trailing(scope, itemStart);
      } else {
        this.simple(scope, piped);
      }
      this.condItem -= conditional;
      this.andItem -= anded;
      this.chain = savedChain;
      this.inherited = savedInherited;
      if (this.out.length === first) {
        throw new Refusal("no-command");
      }
      const main = this.out.length - 1;
      const n = this.toks[this.pos];
      const op = n?.t === "op" ? n.op : null;
      // This item cannot fail: one command, an assignment alone or `export NAME=VALUE`
      // words, no substitution (a command of its own) and no redirection.
      {
        const only = this.out.length === first + 1 ? this.out[first] : null;
        const infallible =
          simpleItem &&
          !piped &&
          only !== null &&
          !(only.redirects?.length ?? 0) &&
          !(only.writes?.length ?? 0) &&
          !(only.reads?.length ?? 0) &&
          ((only.argv.length === 1 && only.argv[0] === "true") ||
            (only.argv[0] === "export" &&
              only.argv.length > 1 &&
              only.argv.slice(1).every((a) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(a))));
        this.sureChain = sureBefore && infallible;
      }
      if (pendingFatal !== null) {
        // The `exit` after `X ||` has been read: X's failure ends the shell.
        this.fatal = [...this.fatal, pendingFatal];
        pendingFatal = null;
      }
      if (simpleItem && this.noExit === 0 && this.maybeSkipped === 0) {
        const argv = this.out[main].argv;
        // `X || exit [N]`: X's failure ends the shell; not when X is a pipeline's first parts.
        if (op === "||" && isWord(this.toks[this.pos + 1], "exit")) {
          pendingFatal = main;
        } else if (
          this.errexit &&
          this.inCond === 0 &&
          op !== "&&" &&
          op !== "||" &&
          op !== "|" &&
          op !== "&"
        ) {
          // set -e: a plain command not left in an && / || list, not in a condition.
          this.fatal = [...this.fatal, main];
        }
        if (
          argv[0] === "set" &&
          argv.slice(1).some((a) => /^-[a-z]*e/.test(a) || a === "errexit")
        ) {
          this.errexit = this.inCond === 0;
        }
      }
      andOrHead = op !== "&&" && op !== "||" && op !== "|";
      if (op === "&") {
        // The and-or list ran as a background job: in a subshell.
        for (let k = listStart; k < this.out.length; k++) {
          this.out[k] = { ...this.out[k], background: true };
        }
        if (listScope) {
          // In place: a loop around this list holds these very objects.
          scope.cwd = listScope.cwd;
          scope.cwds.splice(0, scope.cwds.length, ...listScope.cwds);
          scope.bindings.clear();
          for (const [k, v] of listScope.bindings) {
            scope.bindings.set(k, v);
          }
          if (scope.tainted) {
            scope.tainted.clear();
            for (const k of listScope.tainted ?? []) {
              scope.tainted.add(k);
            }
          }
          scope.pathChoices = listScope.pathChoices;
        }
        this.pendingTaint = this.pendingTaint.slice(0, pendingBase);
      }
      if (op !== "&&" && op !== "|" && this.pendingTaint.length > pendingBase) {
        for (const name of this.pendingTaint.slice(pendingBase)) {
          const now = scope.bindings.get(name);
          if (name === "PATH" && typeof now === "string" && this.pathBefore !== null) {
            scope.pathChoices = [now, this.pathBefore];
            this.pathBefore = null;
          }
          scope.tainted ??= new Set();
          scope.tainted.add(name);
          scope.bindings.delete(name);
        }
        this.pendingTaint = this.pendingTaint.slice(0, pendingBase);
      }
      // After a `||` the rest of this and-or list may run whichever side succeeded: it requires nothing from it.
      if (op === "||") {
        orSeen = true;
      } else if (op !== "&&" && op !== "|") {
        orSeen = false;
      }
      chain = orSeen
        ? []
        : op === "&&"
          ? [...chain, ...(simpleItem ? [main] : [])]
          : op === "|"
            ? chain
            : [];
      if (!n || (stop === "close" && n.t === "close") || stopWord(n)) {
        continue;
      }
      if (n.t !== "op") {
        throw new Refusal("shell-metacharacter", "(");
      }
      this.pos++;
      const last = this.out.length - 1;
      this.out[last] = { ...this.out[last], next: n.op === "&" ? ";" : n.op };
      piped = n.op === "|";
      if (n.op !== ";" && n.op !== "&") {
        // A line break may follow `&&`, `||` or `|`; the list goes on after it.
        while (this.toks[this.pos]?.t === "op" && (this.toks[this.pos] as { nl?: boolean }).nl) {
          this.pos++;
        }
        const after = this.toks[this.pos];
        if (!after || after.t === "op" || after.t === "close" || stopWord(after)) {
          throw new Refusal("no-command");
        }
      } else if (!n.nl) {
        const after = this.toks[this.pos];
        if (after?.t === "op" && !after.nl) {
          throw new Refusal("no-command");
        }
      }
    }
  }

  /**
   * `{ LIST; }`, a brace group: LIST runs in this shell, so its `cd` and its
   * assignments reach the commands after it, unless the group is a part of a
   * pipeline (a subshell there). Its exit and set -e are read as a subshell's
   * (nothing after it is counted as requiring them: never fewer commands run).
   */
  braceGroup(scope: Scope): void {
    const inner: Scope = {
      cwd: scope.cwd,
      cwds: [...scope.cwds],
      bindings: new Map(scope.bindings),
      tainted: scope.tainted ? new Set(scope.tainted) : undefined,
    };
    this.noExit++;
    const fatal = this.fatal;
    const errexit = this.errexit;
    try {
      this.list(inner, ["}"]);
    } finally {
      this.noExit--;
      this.fatal = fatal;
      this.errexit = errexit;
    }
    let k = this.pos;
    while (this.toks[k]?.t === "redir") {
      k++;
    }
    const n = this.toks[k];
    if (n?.t === "op" && n.op === "|") {
      return;
    }
    scope.cwd = inner.cwd;
    scope.cwds = inner.cwds;
    scope.bindings = inner.bindings;
    if (inner.tainted) {
      scope.tainted = inner.tainted;
    }
  }

  /**
   * After `)`, `}`, `done` or `fi`: redirections that change nothing and, when
   * file redirections are read, output written to files (`done > log 2>&1`):
   * the shell opens each file once for the whole compound, so every command of
   * it (from `start`) writes there, the first as written and the rest appending.
   */
  trailing(scope?: Scope, start?: number): void {
    const writes: FileWrite[] = [];
    for (;;) {
      const t = this.toks[this.pos];
      if (t?.t === "redir") {
        this.pos++;
        continue;
      }
      if (t?.t === "file" && this.o.fileRedirects && scope && start !== undefined) {
        const f = t.r;
        if (
          f.kind !== "write" ||
          !f.target ||
          f.target.some(
            (p) =>
              p.unknown ||
              (!p.quoted && /[*?[]/.test(p.s)) ||
              (p.variable !== undefined &&
                this.assignedNames.has(p.variable) &&
                (scope.tainted?.has(p.variable) ||
                  typeof scope.bindings.get(p.variable) !== "string" ||
                  (!p.quoted && /[\s*?[\]]/.test(scope.bindings.get(p.variable) as string)))),
          )
        ) {
          throw new Refusal("redirect", `${f.op} after a compound command`);
        }
        const target = wordText(f.target, this.ctx, scope);
        if (target === "") {
          throw new Refusal("redirect", f.op);
        }
        writes.push({
          path: target,
          append: f.append,
          stream: f.op.startsWith("2") ? "err" : f.op.startsWith("&") ? "both" : "out",
        });
        this.pos++;
        continue;
      }
      break;
    }
    if (writes.length && start !== undefined) {
      const body = this.out.slice(start);
      if (body.length === 0) {
        throw new Refusal("redirect", "a redirection after a compound command that runs nothing");
      }
      body.forEach((c, n) => {
        const own = c.writes ?? [];
        const added = writes.map((w) => (n === 0 ? w : { ...w, append: true }));
        this.out[start + n] = {
          ...c,
          writes: [...own, ...added],
          redirects: [
            ...c.redirects,
            ...added.map((w) => ({ text: `${w.append ? ">>" : ">"}${w.path}` })),
          ],
        };
      });
    }
    const t = this.toks[this.pos];
    if (t && t.t !== "op" && t.t !== "close" && !BODY_END.some((w) => isWord(t, w))) {
      throw new Refusal("shell-metacharacter", "after a compound command");
    }
  }

  /**
   * `if LIST; then LIST; [elif LIST; then LIST;]... [else LIST;] fi`: every
   * condition and every branch may run, so all are returned (each rule decides
   * each of them); a `cd` in any of them may or may not have happened after it.
   */
  ifClause(scope: Scope): void {
    this.pos++;
    // The parts run in order, each possibly not at all: every directory any
    // of them may leave the shell in is kept for what comes after.
    const seen = new Set(scope.cwds);
    const part = (stops: readonly string[]) => {
      const end = this.list(scope, stops) as string;
      for (const d of scope.cwds) {
        seen.add(d);
      }
      scope.cwds = [...seen];
      if (scope.cwds.length > 8) {
        throw new Refusal("argument-not-read-only", "too many cd");
      }
      return end;
    };
    // The first condition always runs (set -e does not apply in it); every other part may not run.
    const cond = (stops: readonly string[]) => {
      this.inCond++;
      try {
        return part(stops);
      } finally {
        this.inCond--;
      }
    };
    cond(["then"]);
    this.maybeSkipped++;
    try {
      for (;;) {
        const end = part(["elif", "else", "fi"]);
        if (end === "fi") {
          return;
        }
        if (end === "elif") {
          cond(["then"]);
          continue;
        }
        part(["fi"]);
        return;
      }
    } finally {
      this.maybeSkipped--;
    }
  }

  /** `while read [-r] NAME; do BODY; done`, its input a listing: BODY once, NAME bound to the listing's names. */
  whileRead(scope: Scope, set: Fileset): void {
    this.pos++;
    if (!isWord(this.toks[this.pos], "read")) {
      throw new Refusal("shell-metacharacter", "while");
    }
    this.pos++;
    if (isWord(this.toks[this.pos], "-r")) {
      this.pos++;
    }
    const nameTok = this.toks[this.pos++];
    const name =
      nameTok?.t === "word" && nameTok.parts.every((p) => !p.quoted && !p.variable && !p.unknown)
        ? nameTok.parts.map((p) => p.s).join("")
        : "";
    const sep = this.toks[this.pos];
    if (!NAME.test(name) || sep?.t !== "op" || sep.op !== ";") {
      throw new Refusal("shell-metacharacter", "while");
    }
    while (this.toks[this.pos]?.t === "op" && (this.toks[this.pos] as { op: Op }).op === ";") {
      this.pos++;
    }
    if (!isWord(this.toks[this.pos], "do")) {
      throw new Refusal("shell-metacharacter", "while without do");
    }
    this.pos++;
    const had = scope.bindings;
    scope.bindings = new Map(had).set(name, set);
    // The body runs once per name, maybe not at all.
    this.maybeSkipped++;
    try {
      this.list(scope, ["done"]);
    } finally {
      scope.bindings = had;
      this.maybeSkipped--;
    }
  }

  /**
   * `while LIST; do LIST; done` and `until LIST; do LIST; done`: the
   * condition runs at least once, the body any number of times, each part
   * again after the other; every command of both is returned (each rule
   * decides each of them). A variable set there has no one value after it
   * (read as a loop's); a `cd` there would leave the shell in a directory
   * that depends on how often it ran: refused.
   */
  conditionLoop(scope: Scope): void {
    this.pos++;
    const first = this.out.length;
    const assignedBefore = this.assignments;
    this.loopDepth++;
    try {
      this.inCond++;
      try {
        this.list(scope, ["do"]);
      } finally {
        this.inCond--;
      }
      this.maybeSkipped++;
      try {
        this.list(scope, ["done"]);
      } finally {
        this.maybeSkipped--;
      }
    } finally {
      this.loopDepth--;
    }
    if (this.out.slice(first).some((c) => c.argv[0] === "cd")) {
      throw new Refusal("shell-metacharacter", "a cd in a while or until loop");
    }
    // Each part runs again after the other: a variable either sets would hold
    // another value the next time a word reads it than the one read here.
    if (
      this.assignments !== assignedBefore ||
      this.out
        .slice(first)
        .some(
          (c) =>
            VARIABLE_SETTERS.has(c.argv[0] ?? "") ||
            (c.argv[0] === "printf" && c.argv.some((a) => /^-[A-Za-z]*v/.test(a))),
        )
    ) {
      throw new Refusal("shell-expansion", "a variable set in a while or until loop");
    }
  }

  /** The names an unquoted pattern of a for list matches now, or null (not such a pattern). */
  forGlob(parts: readonly Part[], scope: Scope): string[] | null {
    if (
      parts.some((p) => p.quoted || p.variable !== undefined || p.unknown || p.sub !== undefined) ||
      scope.cwds.length !== 1
    ) {
      return null;
    }
    const text = parts.map((p) => p.s).join("");
    if (!/[*?[]/.test(text) || /[*?[]/.test(path.dirname(text)) || text.includes("..")) {
      return null;
    }
    const quiet = new Set(["cd", "export", "true", ":", "echo", "printf", "test", "["]);
    if (!this.out.every((c) => quiet.has(c.argv[0] ?? "") && !(c.writes?.length ?? 0))) {
      return null;
    }
    const dir = path.resolve(scope.cwd, path.dirname(text));
    const re = new RegExp(
      `^${path
        .basename(text)
        .replace(/[.+^${}()|\\]/g, "\\$&")
        .replace(/\*/g, "[^/]*")
        .replace(/\?/g, "[^/]")}$`,
    );
    let names: string[];
    try {
      names = fs.readdirSync(dir).filter((n) => !n.startsWith(".") && re.test(n));
    } catch {
      return null;
    }
    if (names.length === 0 || names.length > 256) {
      return null;
    }
    const prefix =
      path.dirname(text) === "." && !text.startsWith("./") ? "" : `${path.dirname(text)}/`;
    return names.toSorted().map((n) => `${prefix}${n}`);
  }

  forLoop(scope: Scope): void {
    this.pos++;
    const nameTok = this.toks[this.pos++];
    const name =
      nameTok?.t === "word" && nameTok.parts.every((p) => !p.quoted && !p.variable && !p.unknown)
        ? nameTok.parts.map((p) => p.s).join("")
        : "";
    if (!NAME.test(name) || !isWord(this.toks[this.pos], "in")) {
      throw new Refusal("shell-expansion", "for without a word list");
    }
    // The loop variable is assigned as NAME=VALUE is, and exported when the name already is
    // (round 11: `for PATH in DIR; do cat a.py; done` ran DIR/cat, `for HOME in DIR; do git
    // status; done` read DIR/.gitconfig): only a name the line may set as its own shell variable.
    if (!loopVariableName(name, this.ctx)) {
      throw new Refusal("env-assignment", `for ${name}`);
    }
    this.assignedNames.add(name);
    this.pos++;
    const values: (string | Fileset)[] = [];
    while (this.toks[this.pos]?.t === "word") {
      const w = this.toks[this.pos++] as Extract<Tok, { t: "word" }>;
      const only = w.parts.length === 1 ? w.parts[0] : null;
      // `for i in $(seq [-w] [FIRST [STEP]] LAST)` over literal integers: the numbers it prints.
      const seqd = only?.sub !== undefined && !only.quoted ? seqValues(only.sub) : null;
      if (seqd) {
        values.push(...seqd);
        continue;
      }
      if (only?.sub !== undefined && !only.quoted) {
        // `for f in $(git ls-files ...)`: f is each name of the listing, unknown to the kit.
        const set = this.substitution(only.sub, scope);
        if (!set) {
          throw new Refusal("shell-expansion", "$(...)");
        }
        values.push(set);
        continue;
      }
      // An unquoted pattern (`for d in r*`): the names it matches now, sorted as the
      // shell sorts them, when nothing before it in the line can have made or removed any
      // (only cd, export, assignments and printing ran) and it names one directory.
      const globbed = this.forGlob(w.parts, scope);
      if (globbed) {
        values.push(...globbed);
        continue;
      }
      values.push(wordText(w.parts, this.ctx, scope));
    }
    const sep = this.toks[this.pos];
    if (sep?.t !== "op" || sep.op !== ";") {
      throw new Refusal("shell-metacharacter", "for");
    }
    while (this.toks[this.pos]?.t === "op" && (this.toks[this.pos] as { op: Op }).op === ";") {
      this.pos++;
    }
    if (!isWord(this.toks[this.pos], "do")) {
      throw new Refusal("shell-metacharacter", "for without do");
    }
    this.pos++;
    const body = this.pos;
    const had = scope.bindings;
    // A list of literal words, and no break, continue, return or exit anywhere
    // after the loop starts (a pass that ends early): the shell runs the passes
    // one after the other, as read here, so an assignment in a pass is known for
    // the rest of it (and after the loop, the last pass's). Otherwise a variable
    // set there has no one value (read as any loop's).
    const exact =
      values.every((v) => typeof v === "string") &&
      !this.toks
        .slice(body)
        .some((t) => ["break", "continue", "return", "exit"].some((w) => isWord(t, w)));
    try {
      if (values.length === 0) {
        // The body never runs: read once, to find its end, and drop what it holds.
        const sink = new Parser(this.toks, this.ctx, this.o, [], this.depth);
        sink.assignedNames = this.assignedNames;
        sink.pos = body;
        sink.list(
          {
            cwd: scope.cwd,
            cwds: [...scope.cwds],
            bindings: new Map(had).set(name, ""),
            tainted: scope.tainted,
          },
          ["done"],
        );
        this.pos = sink.pos;
        return;
      }
      for (const v of values) {
        this.pos = body;
        scope.bindings = new Map(exact ? scope.bindings : had).set(name, v);
        if (!exact) {
          this.loopDepth++;
        }
        try {
          this.list(scope, ["done"]);
        } finally {
          if (!exact) {
            this.loopDepth--;
          }
        }
        if (this.out.length > MAX_COMMANDS) {
          throw new Refusal("command-too-long", "too many commands");
        }
      }
    } finally {
      if (!exact) {
        scope.bindings = had;
      }
    }
  }

  /** find's argv with each `-exec sh -c SCRIPT NAME {} ;` read as SCRIPT's own commands (pushed to out) and dropped. */
  findShellScripts(argv: string[], scope: Scope, found: Fileset): string[] {
    const out: string[] = [];
    for (let i = 0; i < argv.length; i++) {
      const sh = argv[i + 1] ?? "";
      if (argv[i] === "-exec" && ["sh", "bash", "dash"].includes(sh) && argv[i + 2] === "-c") {
        const end = argv.findIndex((x, j) => j > i && (x === ";" || x === "+"));
        const after = argv.slice(i + 4, end);
        // Exactly: -exec sh -c SCRIPT NAME {} ;
        if (
          end < 0 ||
          argv[end] !== ";" ||
          after.length !== 2 ||
          after[1] !== "{}" ||
          this.depth >= MAX_NESTING
        ) {
          throw new Refusal(
            "argument-not-read-only",
            "find -exec sh -c in a form Enclawed does not read",
          );
        }
        const inner = new Parser(
          tokenize(argv[i + 3], this.o),
          this.ctx,
          this.o,
          this.out,
          this.depth + 1,
        );
        inner.inherited = [...this.inherited, ...this.chain, ...this.fatal];
        inner.list(
          {
            cwd: scope.cwd,
            cwds: [...scope.cwds],
            bindings: new Map<string, string | Fileset>([
              ["0", after[0]],
              ["1", found],
            ]),
          },
          null,
        );
        i = end;
        continue;
      }
      out.push(argv[i]);
    }
    return out;
  }

  /** Parse a $(...)'s commands (they run, so they are returned) and the files it lists, if it is a listing. */
  substitution(text: string, scope: Scope): Fileset | null {
    return this.substitute(text, scope).fileset;
  }

  /** A $(...)'s commands (returned, they run), and what the kit knows of its output: a listing, or the exact value. */
  substitute(text: string, scope: Scope): { fileset: Fileset | null; value: string | null } {
    if (this.depth >= MAX_NESTING) {
      throw new Refusal("shell-expansion", "nested too deep");
    }
    const first = this.out.length;
    const sub = new Parser(tokenize(text, this.o), this.ctx, this.o, this.out, this.depth + 1);
    sub.assignedNames = this.assignedNames;
    // It runs when the command it is in does: what that requires, nothing of its own.
    sub.inherited = [...this.inherited, ...this.chain, ...this.fatal];
    sub.list(
      {
        cwd: scope.cwd,
        cwds: [...scope.cwds],
        bindings: new Map(scope.bindings),
        tainted: new Set(scope.tainted),
      },
      null,
    );
    const last = this.out.length - 1;
    if (last >= first) {
      this.out[last] = { ...this.out[last], next: ";" };
    }
    // `git rev-parse --show-toplevel`: the work tree's top, which the kit can read.
    const top =
      /^\s*git\s+rev-parse\s+--show-toplevel\s*$/.test(text) && scope.cwds.length === 1
        ? (this.ctx.gitTop?.(scope.cwds[0]) ?? null)
        : null;
    return {
      fileset: filesetOf(this.out.slice(first)),
      value: top ?? pureValue(this.out.slice(first)),
    };
  }

  simple(scope: Scope, piped: boolean): void {
    const words: Extract<Tok, { t: "word" }>[] = [];
    const redirects: Redirect[] = [];
    const files: FileRedir[] = [];
    const docs: HereDoc[] = [];
    for (;;) {
      const t = this.toks[this.pos];
      if (!t || t.t === "op" || t.t === "close") {
        break;
      }
      if (t.t === "open") {
        throw new Refusal("shell-metacharacter", "(");
      }
      this.pos++;
      if (t.t === "word") {
        words.push(t);
      } else if (t.t === "redir") {
        redirects.push({ text: t.text });
      } else if (t.t === "file") {
        files.push(t.r);
      } else {
        docs.push(t.r);
      }
    }
    if (words.length === 0) {
      throw new Refusal("no-command");
    }
    const ctx = this.ctx;
    // The commands of each $(...) run first (in a subshell, where the command runs);
    // in a command that reads a pipe they would sit between it and its source: refused.
    const inPipeline =
      piped || (this.toks[this.pos]?.t === "op" && (this.toks[this.pos] as { op: Op }).op === "|");
    if (piped && words.some((w) => w.parts.some((p) => p.sub !== undefined))) {
      throw new Refusal("shell-expansion", "$(...) in a pipeline");
    }
    // The tokens are read again for every pass of a loop: what a substitution gives is this pass's own.
    const wparts = words.map((w) =>
      w.parts.map((p): Part => {
        if (p.arith !== undefined) {
          const v = arithValue(p.arith, scope);
          if (v === null) {
            throw new Refusal("shell-expansion", "$((...))");
          }
          return { s: v, quoted: p.quoted };
        }
        if (p.sub === undefined) {
          return p;
        }
        const r = this.substitute(p.sub, scope);
        // A count of processors: only where a literal number word would stand (digitWord);
        // anywhere else it stays a value not known, as before.
        if (r.value === OPAQUE_DIGITS && !digitWord(w.parts, p)) {
          return { ...p, fileset: r.fileset ?? undefined };
        }
        // A value the kit knows (quoted, or one with no blank or glob to split on).
        if (r.value !== null && (p.quoted || !/[\s*?[\]]/.test(r.value))) {
          return { s: r.value, quoted: p.quoted };
        }
        return { ...p, fileset: r.fileset ?? undefined };
      }),
    );
    // Tilde in an assignment's value, as bash and zsh expand it: right after
    // the first `=` and after each unquoted `:` (PATH=x:~/bin), when the `~`
    // stands alone or before `/` or `:`. ~user, ~+, ~- and a ~ before a quoted
    // part are not read. An assignment-shaped argument (`--opt=~/x`, `echo
    // a=~/x`) is expanded by bash and not by zsh (but for declaration
    // builtins): refused but after export, local, declare, readonly, typeset.
    {
      let lead = 0;
      while (lead < words.length && isAssignWord(words[lead])) {
        lead++;
      }
      const cmd0 =
        lead < words.length ? words[lead].parts.map((p) => (p.quoted ? "\0" : p.s)).join("") : "";
      const declares = /^(export|local|declare|readonly|typeset)$/.test(cmd0);
      for (let j = 0; j < wparts.length; j++) {
        if (!isAssignWord(words[j])) {
          continue;
        }
        const expanded = tildeAssignment(wparts[j], ctx);
        if (expanded === wparts[j]) {
          continue;
        }
        if (j >= lead && !declares) {
          throw new Refusal("shell-expansion", "~ in an argument shaped like an assignment");
        }
        wparts[j] = expanded;
      }
    }
    // ${NAME:-WORD}: NAME's value when it is the line's own or a known environment
    // value; WORD when NAME is set nowhere (not the line's, not in the session's
    // environment). Unquoted, a value with a blank or a glob character is refused.
    for (const parts of wparts) {
      for (let j = 0; j < parts.length; j++) {
        const p = parts[j];
        if (p.pexp && p.variable) {
          // A trim or length of the line's own variable (a for loop's name, an
          // assignment it made): computed exactly; of any other: not read.
          const name = p.variable;
          const b = scope.tainted?.has(name) ? undefined : scope.bindings.get(name);
          if (typeof b !== "string") {
            throw new Refusal("shell-expansion", `\${${name}...}`);
          }
          const out = paramOp(b, p.pexp);
          if (!p.quoted && /[\s*?[\]]/.test(out)) {
            throw new Refusal("shell-expansion", `\${${name}...}`);
          }
          parts[j] = { s: out, quoted: true };
          continue;
        }
        if (!p.dflt || !p.variable) {
          continue;
        }
        const name = p.variable;
        if (scope.tainted?.has(name)) {
          throw new Refusal("shell-expansion", `\${${name}-...} (set where it may not run)`);
        }
        let v: string | null;
        const b = scope.bindings.get(name);
        if (b !== undefined) {
          if (typeof b !== "string") {
            throw new Refusal("shell-expansion", `\${${name}-...}`);
          }
          v = b;
        } else if (name === "HOME" || name === "PWD") {
          v = name === "HOME" ? ctx.home : scope.cwds.length === 1 ? scope.cwds[0] : null;
          if (v === null) {
            throw new Refusal("shell-expansion", `\${${name}-...}`);
          }
        } else if (!ctx.exported || this.assignedNames.has(name)) {
          throw new Refusal("shell-expansion", `\${${name}-...}`);
        } else if (Object.hasOwn(ctx.exported, name)) {
          v = envValue(ctx, name);
          if (v === null) {
            throw new Refusal("shell-expansion", `\${${name}-...}`);
          }
        } else {
          v = null; // unset
        }
        const out = v === null || (p.dflt.colon && v === "") ? p.dflt.word : v;
        if (!p.quoted && /[\s*?[\]]/.test(out)) {
          throw new Refusal("shell-expansion", `\${${name}-...}`);
        }
        parts[j] = { s: out, quoted: true };
      }
    }
    // `$NAME` unquoted, NAME the line's own variable holding a literal with blanks:
    // the shell splits it into one word per field (bash; zsh passes it whole, which
    // the path rules read the same, as the words joined by a blank). Only as an
    // argument, never with a glob character in it, and only with IFS the default.
    const fieldsOf = (parts: readonly Part[]): string[] | null => {
      const solid = parts.filter((p) => !(p.s === "" && !p.variable && !p.unknown && !p.sub));
      const p = solid.length === 1 ? solid[0] : null;
      if (!p?.variable || !p.split || p.quoted || scope.tainted?.has(p.variable)) {
        return null;
      }
      const v = scope.bindings.get(p.variable);
      if (typeof v !== "string" || !/[ \t\n]/.test(v)) {
        return null;
      }
      if (ctx.zsh) {
        // zsh's reading: the value stays one word (wordText), when it holds no pattern character.
        if (ctx.zshNoSplit && !/[*?[\]]/.test(v)) {
          return null;
        }
        throw new Refusal("shell-expansion", `$${p.variable} (zsh does not split it)`);
      }
      // A field with a pattern character is expanded as a file pattern (bash), as the same
      // pattern written in place would be (`F="src/*.cpp x.h"; grep y $F`).
      if (/[\]]/.test(v.replace(/\[[^\]]*\]/g, "")) || Object.hasOwn(ctx.exported ?? {}, "IFS")) {
        throw new Refusal("shell-expansion", `$${p.variable}`);
      }
      const f = v.split(/[ \t\n]+/).filter(Boolean);
      if (f.length === 0) {
        throw new Refusal("shell-expansion", `$${p.variable} (empty)`);
      }
      return f;
    };
    const fields = wparts.map(fieldsOf);
    const infos = wparts.map((parts, j): WordInfo => {
      const f = fields[j];
      return f ? { text: f.join(" "), unknown: false, fileset: null } : wordInfo(parts, ctx, scope);
    });
    // `export PATH=DIR:...:$PATH` (or `$PATH:DIR`): the PATH before it with absolute
    // directories added in front or behind, a value the kit knows (linePathValue).
    const pathWords = new Set<number>();
    // `PATH=DIR:$PATH prog ...` (a prefix for one command): the same known value, for that command
    // only (its lookup, and what a wrapper it runs looks up). (Owner's openmc session, 2026-12-02:
    // `PATH=~/venvs/x/bin:$PATH OPENMC_LIB=... timeout 3000 python ...` was "an assignment of an
    // unknown value", so it could not run contained.)
    let prefixPath: string | null = null;
    {
      let lead = 0;
      while (lead < words.length && isAssignWord(words[lead]) && ASSIGN.test(infos[lead].text)) {
        lead++;
      }
      if (lead > 0 && lead < words.length) {
        for (let j = 0; j < lead; j++) {
          const v = linePathValue(wparts[j], ctx, scope);
          if (v !== null) {
            infos[j] = { text: `PATH=${v}`, unknown: false, fileset: null };
            prefixPath = v;
            pathWords.add(j);
          }
        }
      }
      if (
        lead === 0 &&
        infos[0]?.text === "export" &&
        words[0].parts.every((p) => !p.quoted && !p.variable && !p.unknown)
      ) {
        for (let j = 1; j < wparts.length; j++) {
          const v = isAssignWord(words[j]) ? linePathValue(wparts[j], ctx, scope) : null;
          if (v !== null) {
            infos[j] = { text: `PATH=${v}`, unknown: false, fileset: null };
            pathWords.add(j);
          }
        }
      }
    }
    const assigns: { name: string; value: string }[] = [];
    let k = 0;
    // A word is an assignment only when its name part is unquoted text.
    // NAME=$(...) alone: NAME's value is not known (it reads as unknown later: only
    // echo, printf and test take it). The substitution's commands are read as any.
    const unknownAssigns: string[] = [];
    // NAME="$(find DIR ... | head -N)" alone: NAME holds names of that listed set
    // (or nothing): bound to the set, so a later "$NAME" given to a command that
    // reads files is each file of it, checked as the set's files are.
    const setAssigns: { name: string; set: Fileset }[] = [];
    while (k < infos.length && ASSIGN.test(infos[k].text) && isAssignWord(words[k])) {
      const m = ASSIGN.exec(infos[k].text) as RegExpExecArray;
      const subs = wparts[k].filter((p) => p.sub !== undefined || p.fileset);
      const onlySet =
        subs.length === 1 &&
        subs[0].fileset !== undefined &&
        wparts[k].every(
          (p) => p === subs[0] || (!p.variable && !p.unknown && p.sub === undefined && !p.fileset),
        ) &&
        m[2] === "";
      if (infos[k].unknown && onlySet) {
        setAssigns.push({ name: m[1], set: subs[0].fileset as Fileset });
        k++;
        continue;
      }
      if (infos[k].unknown) {
        if (infos[k].fileset || !wparts[k].some((p) => p.sub !== undefined)) {
          throw new Refusal("shell-expansion", "an assignment of an unknown value");
        }
        unknownAssigns.push(m[1]);
      } else {
        // A PATH prefix as written (its value, the session's PATH spelled out, is the command's `path`).
        assigns.push({
          name: m[1],
          value: pathWords.has(k) ? shownWord(words[k].parts, 4000).slice(m[1].length + 1) : m[2],
        });
      }
      k++;
    }
    if ((unknownAssigns.length || setAssigns.length) && k < infos.length) {
      throw new Refusal("shell-expansion", "an assignment of an unknown value");
    }
    const texts = infos.map((x) => x.text);
    if (k < infos.length && infos[k].unknown) {
      throw new Refusal("shell-expansion", "an unknown command");
    }
    // A command word from a variable whose value has a blank (zsh's reading keeps it one
    // word, zshNoSplit): words bash would split, a name zsh would look up whole; not read.
    if (k < words.length && words[k].parts.some((p) => p.variable) && /\s/.test(texts[k])) {
      throw new Refusal("shell-expansion", "a variable as the command");
    }
    // The command word from a variable the line set: what runs is the line's own
    // text. Read only when that text is known exactly and is a path (`$b/bin/x`,
    // b the line's literal): no PATH lookup, alias, function or builtin then.
    if (
      k < words.length &&
      words[k].parts.some((p) => p.variable && this.assignedNames.has(p.variable)) &&
      !(
        texts[k].includes("/") &&
        !infos[k].unknown &&
        words[k].parts.every(
          (p) =>
            !p.variable ||
            (typeof scope.bindings.get(p.variable) === "string" && !scope.tainted?.has(p.variable)),
        )
      )
    ) {
      throw new Refusal("shell-expansion", "a variable as the command");
    }
    // The values the kit cannot know: an argument of a command that only prints
    // or compares it, or a file name from a listed set given to a command that reads files.
    const unknown = infos.slice(k + 1).filter((x) => x.unknown);
    const filesets: Fileset[] = [];
    if (unknown.length) {
      const name = texts[k] ?? "";
      // (A reader named by its path: its name; the classifier checks the path is the machine's own.)
      if (FILE_READERS.has(path.basename(name)) && unknown.every((x) => x.fileset)) {
        filesets.push(...unknown.map((x) => x.fileset as Fileset));
      } else if (
        !TAKES_UNKNOWN.has(name) ||
        // echo and printf print the names of a listed set; test and [ would read them as operands.
        (unknown.some((x) => x.fileset) && name !== "echo" && name !== "printf")
      ) {
        // Name the word whose value is not known ($VAR, $?, $(...)), as written.
        const j = infos.findIndex((x, i) => i > k && x.unknown);
        throw new Refusal("shell-expansion", j > k ? unknownWordDetail(wparts[j]) : "$(...)");
      } else if (name !== "echo") {
        const why = unknownOperandRisk(
          name,
          argSlots(wparts.slice(k + 1), infos.slice(k + 1), fields.slice(k + 1)),
          Boolean(ctx.zsh),
        );
        if (why) {
          throw new Refusal("shell-expansion", why);
        }
      }
    }
    const unknownArgs = unknown.length > 0;
    let argv = texts.slice(k).flatMap((t, j) => fields[k + j] ?? [t]);
    // Which words the shell expands as file patterns: an unquoted *, ? or [ (in
    // the text, or in an unquoted variable's value). A field-split value
    // is a pattern when one of its fields holds one.
    // (`[` is one only with a `]` after it in the word: `[` alone is the test command.)
    const PATTERN = /[*?]|\[[^\]]*\]/;
    const globbedWord = (parts: readonly Part[], text: string) =>
      PATTERN.test(text) &&
      parts.some((p) => !p.quoted && (p.variable !== undefined || /[*?[]/.test(p.s)));
    const globbed = texts
      .slice(k)
      .flatMap((t, j) =>
        fields[k + j]
          ? (fields[k + j] as string[]).map((f) => PATTERN.test(f))
          : [globbedWord(words[k + j].parts, t)],
      );
    const argvAsWords = argv;
    // export NAME=VALUE ...: an assignment the line's later programs also see.
    const exporting =
      argv[0] === "export" &&
      words[k].parts.every((p) => !p.quoted && !p.variable && !p.unknown) &&
      assigns.length === 0 &&
      unknownAssigns.length === 0;
    if (exporting) {
      // Every word NAME=VALUE with a literal value and a name exportedName allows,
      // none already exported by the session: the line's variables, also passed to
      // the programs after it. Any other export form stays the export builtin (not read-only).
      const rest = argv.slice(1);
      const ex: { name: string; value: string }[] = [];
      let ok =
        rest.length > 0 &&
        !files.length &&
        !docs.length &&
        !infos.slice(k + 1).some((x) => x.unknown) &&
        this.maybeSkipped === 0 &&
        this.condItem === 0 &&
        this.loopDepth === 0;
      for (let j = 0; ok && j < rest.length; j++) {
        const m = ASSIGN.exec(rest[j]);
        ok =
          Boolean(m) &&
          isAssignWord(words[k + 1 + j]) &&
          !fields[k + 1 + j] &&
          ((m as RegExpExecArray)[1] === "PATH"
            ? pathWords.has(k + 1 + j)
            : exportedName((m as RegExpExecArray)[1]) &&
              !Object.hasOwn(ctx.exported ?? {}, (m as RegExpExecArray)[1]));
        if (ok) {
          ex.push({ name: (m as RegExpExecArray)[1], value: (m as RegExpExecArray)[2] });
        }
      }
      if (ok) {
        for (const e of ex) {
          if (e.name === "PATH" && this.andItem > 0 && !this.sureChain) {
            const b = scope.bindings.has("PATH")
              ? scope.bindings.get("PATH")
              : ((ctx.exported ?? null)?.PATH ?? ctx.pathVar);
            this.pathBefore = typeof b === "string" && !scope.tainted?.has("PATH") ? b : null;
          }
          this.assignedNames.add(e.name);
          this.assignments++;
          scope.tainted?.delete(e.name);
          scope.bindings.set(e.name, e.value);
          if (this.andItem > 0 && !this.sureChain) {
            this.pendingTaint.push(e.name);
          }
        }
        this.emit({
          // A PATH word as written (`PATH=DIR:$PATH`): its value is in `exports` (the
          // session's PATH may name directories no rule should read as the line's words).
          argv: argv.map((a, i) =>
            pathWords.has(k + i) ? shownWord(words[k + i].parts, 4000) : a,
          ),
          assigns: [],
          exports: ex,
          redirects,
          cwd: scope.cwd,
          cwds: scope.cwds,
          piped,
          next: null,
        });
        return;
      }
    }
    // An export not taken as a binding: a PATH word stays as written (its value would
    // spell the session's PATH into the line's words).
    if (pathWords.size) {
      argv = argv.map((a, i) => (pathWords.has(k + i) ? shownWord(words[k + i].parts, 4000) : a));
    }
    // A declaration builtin or unset the reader does not take as a binding still
    // changes the variables it names for the rest of the line (export HOME=/x;
    // ls $HOME): their values after it are not known.
    if (
      /^(export|declare|typeset|local|readonly|unset|read|getopts|mapfile|readarray)$/.test(
        argv[0] ?? "",
      )
    ) {
      for (const a of argv.slice(1)) {
        const n = /^([A-Za-z_][A-Za-z0-9_]*)/.exec(a)?.[1];
        if (n) {
          scope.tainted ??= new Set();
          scope.tainted.add(n);
        }
      }
    }
    if (argv.length === 0) {
      // NAME=VALUE alone: a shell variable for what follows, when it is the shell's own
      // (lower case, not in the session's environment, so nothing exported changes).
      if (
        files.length ||
        docs.length ||
        [...assigns.map((a) => a.name), ...unknownAssigns, ...setAssigns.map((a) => a.name)].some(
          (n) =>
            // The session's environment known: a name it does not export (nothing exported
            // changes). Not known: only a name no program reads for its behavior, exported or not.
            ctx.env && ctx.exported
              ? !shellOwnName(n) || Object.hasOwn(ctx.exported, n)
              : !exportedName(n),
        )
      ) {
        throw new Refusal("env-assignment");
      }
      for (const n of unknownAssigns) {
        // Its value is not known: never bound (a later $NAME reads as unknown).
        this.assignedNames.add(n);
        this.assignments++;
        scope.bindings.delete(n);
        scope.tainted?.delete(n);
      }
      for (const a of setAssigns) {
        this.assignedNames.add(a.name);
        this.assignments++;
        if (this.maybeSkipped > 0 || this.loopDepth > 0 || this.condItem > 0) {
          scope.tainted?.add(a.name);
          scope.bindings.delete(a.name);
        } else {
          scope.tainted?.delete(a.name);
          scope.bindings.set(a.name, a.set);
          if (this.andItem > 0 && !this.sureChain) {
            this.pendingTaint.push(a.name);
          }
        }
      }
      for (const a of assigns) {
        this.assignedNames.add(a.name);
        this.assignments++;
        if (this.maybeSkipped > 0 || this.loopDepth > 0 || this.condItem > 0) {
          // It may not happen, or happens once per pass: its value after is not known.
          scope.tainted?.add(a.name);
          scope.bindings.delete(a.name);
        } else {
          scope.tainted?.delete(a.name);
          scope.bindings.set(a.name, a.value);
          if (this.andItem > 0 && !this.sureChain) {
            this.pendingTaint.push(a.name);
          }
        }
      }
      this.emit({
        argv: ["true"],
        assigns: [],
        redirects,
        cwd: scope.cwd,
        cwds: scope.cwds,
        piped,
        next: null,
      });
      return;
    }
    if (RESERVED.has(argv[0]) && words[k].parts.every((p) => !p.quoted)) {
      throw new Refusal("shell-metacharacter", argv[0]);
    }
    // `[` is the test command; any other glob in the command word is refused.
    if (argv[0] !== "[" && words[k].parts.some((p) => !p.quoted && /[*?[]/.test(p.s))) {
      throw new Refusal("shell-metacharacter", "glob in the command word");
    }
    // find -exec CMD reads the files find yields: every one below its starting points is
    // checked (a fileset); with links followed (-L, -H, -follow) they could be anywhere.
    if (argv[0] === "find" && argv.some((a) => a === "-exec" || a === "-execdir")) {
      if (argv.some((a) => a === "-L" || a === "-H" || a === "-follow")) {
        throw new Refusal("argument-not-read-only", "find following links with -exec");
      }
      const starts: string[] = [];
      let k0 = 1;
      // find's own options before the starting points.
      while (["-P", "-L", "-H", "-D", "-O"].includes(argv[k0])) {
        k0 += argv[k0] === "-D" || argv[k0] === "-O" ? 2 : 1;
      }
      for (const a of argv.slice(k0)) {
        if (a.startsWith("-") || ["!", "(", ")", ","].includes(a)) {
          break;
        }
        starts.push(a);
      }
      if (starts.some((a) => /[*?[]/.test(a))) {
        throw new Refusal(
          "argument-not-read-only",
          "find with a pattern as a starting point and -exec",
        );
      }
      const found: Fileset = {
        roots: [
          ...new Set(
            scope.cwds.flatMap((b) =>
              (starts.length ? starts : ["."]).map((r) => path.resolve(b, r)),
            ),
          ),
        ],
        source: "find",
        bases: scope.cwds,
      };
      filesets.push(found);
      // `-exec sh -c 'SCRIPT' NAME {} ;`: SCRIPT runs once per file found, $0 = NAME and
      // $1 = the file. Its commands are read with $1 bound to what find yields, returned
      // in place of the -exec (find itself then only prints names).
      argv = this.findShellScripts(argv, scope, found);
    }
    const writes: FileWrite[] = [];
    const reads: string[] = [];
    for (const f of files) {
      if (
        !f.target ||
        f.target.some(
          (p) =>
            p.unknown ||
            (!p.quoted && /[*?[]/.test(p.s)) ||
            // A target from a variable the line set: only a literal value it holds where it is
            // read (not set where it may not run), and unquoted, none the shell would split or
            // expand as a pattern (`L=dir; ... > $L/x.log`).
            (p.variable !== undefined &&
              this.assignedNames.has(p.variable) &&
              (scope.tainted?.has(p.variable) ||
                typeof scope.bindings.get(p.variable) !== "string" ||
                (!p.quoted && /[\s*?[\]]/.test(scope.bindings.get(p.variable) as string)))),
        )
      ) {
        throw new Refusal("redirect", `${f.op} ${shownWord(f.target ?? [])}`.trim());
      }
      const t = wordText(f.target, ctx, scope);
      if (f.kind === "herestring") {
        // Its text is input, not a file name (an empty word is an empty line).
        redirects.push({ text: "<<<" });
        docs.push({ delim: "<<<", expand: false, strip: false, body: `${t}\n` });
        continue;
      }
      if (t === "") {
        throw new Refusal("redirect", f.op);
      }
      // bash's network pseudo-files: a redirect from or to one opens a connection (and names the
      // host in DNS). `cat < /dev/tcp/HOST/80` was read as a file read: round 15.
      if (/^\/dev\/(?:tcp|udp)(?:\/|$)/.test(path.posix.normalize(t))) {
        throw new Refusal("network-redirect", `${f.op}${t}: a network connection`);
      }
      redirects.push({ text: `${f.op}${t}` });
      if (f.kind === "write") {
        writes.push({
          path: t,
          append: f.append,
          stream: f.op.startsWith("2") ? "err" : f.op.startsWith("&") ? "both" : "out",
        });
      } else {
        reads.push(t);
      }
    }
    if (docs.length > 1 || (docs.length && reads.length)) {
      throw new Refusal("redirect", "more than one input");
    }
    for (const d of docs) {
      if (d.delim !== "<<<") {
        redirects.push({ text: `<<${d.delim}` });
      }
    }
    // `find ... -print0 | xargs -0 CMD`: CMD gets exactly the names find lists
    // (NUL-separated, so no name is split or unquoted): a set every file of which is checked.
    let xargsListed = false;
    if (argv[0] === "xargs" && piped && argv.some((a) => a === "-0" || a === "--null")) {
      const prev = this.out[this.out.length - 1];
      if (
        prev &&
        !prev.piped &&
        prev.argv[0] === "find" &&
        prev.argv[prev.argv.length - 1] === "-print0" &&
        !(prev.writes?.length || prev.reads?.length)
      ) {
        const listed = filesetOf([{ ...prev, argv: prev.argv.slice(0, -1) }]);
        if (listed) {
          filesets.push(listed);
          xargsListed = true;
        }
      }
    }
    const extraSets = filesets.length
      ? { filesets, ...(xargsListed ? { xargsListed: true } : {}) }
      : {};
    const extra = this.o.fileRedirects
      ? { writes, reads, stdin: docs.length ? (docs[0].body ?? "") : null }
      : {};
    const inPipe = inPipeline;
    if (globbed.some(Boolean) && argv !== argvAsWords) {
      throw new Refusal("shell-metacharacter", "*");
    }
    // A pattern that starts with *, ? or [ may expand to a name that starts with `-`, which the
    // program takes as an option, not a name; every reader of the line sees the pattern as
    // written (round 9, F3: `git grep -e x *` beside a file `-Osh x.sh` ran x.sh, `nm *n`
    // beside a file `--plugin` loaded a library). Read only when no entry of the directory the
    // shell expands it in starts with `-`.
    if (argv.some((a, i) => i > 0 && globbed[i] && /^[*?[]/.test(a))) {
      for (const d of scope.cwds) {
        let names: string[];
        try {
          names = fs.readdirSync(d);
        } catch {
          // No such directory (a cd that may fail) or none the shell can list: nothing to expand.
          continue;
        }
        const dash = names.find((n) => n.startsWith("-"));
        if (dash !== undefined) {
          throw new Refusal(
            "shell-expansion",
            `a pattern that may expand to ${JSON.stringify(dash)}, which a program reads as an option`,
          );
        }
      }
    }
    const commandWord = {
      name: texts[k],
      aliasable: words[k].parts.every(
        (p) => !p.quoted && !p.variable && !p.unknown && p.sub === undefined && !p.brace,
      ),
    };
    // The line changed PATH: the command word as the shell finds it along that PATH, when it
    // is found first in a directory the line added (the program's path, as if written).
    const linePath =
      this.assignedNames.has("PATH") && !scope.tainted?.has("PATH")
        ? scope.bindings.get("PATH")
        : undefined;
    let pathOf: string | undefined = typeof linePath === "string" ? linePath : undefined;
    if (prefixPath !== null && argv.length) {
      // A PATH prefix of this command: its lookup and its wrapper's along that PATH.
      argv = [linePathCommand(argv[0], prefixPath, ctx), ...argv.slice(1)];
      pathOf = prefixPath;
    } else if (typeof linePath === "string" && argv.length) {
      argv = [linePathCommand(argv[0], linePath, ctx), ...argv.slice(1)];
    } else if (this.assignedNames.has("PATH") && argv.length && !argv[0].includes("/")) {
      // PATH is one of two values (an && chain that exported it ended): read only when both
      // find the same program.
      const choices = scope.pathChoices ?? [];
      const found = choices.map((p) => linePathCommand(argv[0], p, ctx));
      if (!scope.tainted?.has("PATH") || found.length !== 2 || found[0] !== found[1]) {
        throw new Refusal("shell-expansion", "PATH set by the line to a value not known here");
      }
      argv = [found[0], ...argv.slice(1)];
      pathOf = choices[0];
    }
    const base = {
      argv,
      ...(pathOf !== undefined ? { path: pathOf } : {}),
      ...(prefixPath !== null && argv.length ? { pathPrefix: true as const } : {}),
      ...(globbed.some(Boolean) ? { globbed } : {}),
      assigns,
      commandWord,
      redirects,
      cwd: scope.cwd,
      cwds: scope.cwds,
      piped,
      next: null,
      ...extra,
      ...extraSets,
      ...(unknownArgs ? { unknownArgs: true } : {}),
    };
    if (argv[0] === "cd") {
      // A redirection on cd changes nothing (only harmless ones parse); a pipeline or an assignment would.
      if (inPipe || assigns.length || files.length || docs.length) {
        throw new Refusal("shell-metacharacter", "cd in a pipeline");
      }
      const dirs = argv.slice(1).filter((a) => a !== "--");
      // `cd A B ...` fails ("too many arguments") and changes nothing; as the line's last
      // command nothing runs after it (zsh's two-word cd may move, and still nothing runs).
      const atEnd =
        this.depth === 0 && this.toks.slice(this.pos).every((t) => t.t === "op" && t.op === ";");
      if (argv.length > 2 && !argv[1].startsWith("-") && atEnd) {
        this.emit({ ...base, argv: ["false"] });
        return;
      }
      if (dirs.length > 1 || argv.slice(1).some((a) => a.startsWith("-") && a !== "--")) {
        throw new Refusal("argument-not-read-only", "cd takes one directory");
      }
      const target = dirs[0] ?? ctx.home;
      if (!target || /[*?[]/.test(target)) {
        throw new Refusal("argument-not-read-only", "cd to an unknown directory");
      }
      this.emit(base);
      const moved = scope.cwds.map((d) => path.resolve(d, target));
      scope.cwd = path.resolve(scope.cwd, target);
      // After `&&` the rest runs only where the cd succeeded; after `;` or `||` it may run in either.
      const nx = this.toks[this.pos];
      const and = nx?.t === "op" && nx.op === "&&";
      scope.cwds = [...new Set(and ? moved : [...moved, ...scope.cwds])];
      if (scope.cwds.length > 8) {
        throw new Refusal("argument-not-read-only", "too many cd");
      }
    } else {
      this.emit(base);
    }
    if (this.out.length > MAX_COMMANDS) {
      throw new Refusal("command-too-long", "too many commands");
    }
  }
}

/** A word whose name part (up to `=`) is unquoted literal text: an assignment, when in front. */
/**
 * The parts of an assignment word (NAME=VALUE) with each tilde-prefix of its
 * value expanded as the shells do (right after the first `=` and after each
 * unquoted `:`, a `~` alone or before `/` or `:`), the same array when it has
 * none; a tilde form not read (~user, ~+, ~-, a ~ before a quoted or
 * variable part) is refused.
 */
function tildeAssignment(parts: Part[], ctx: ShellContext): Part[] {
  // The word as a sequence of cells: each character of an unquoted literal
  // part (lit), or a whole other part (an opaque cell).
  type Cell = { part: number; at: number; c: string | null };
  const cells: Cell[] = [];
  parts.forEach((p, n) => {
    const lit =
      !p.quoted &&
      !p.variable &&
      !p.unknown &&
      p.sub === undefined &&
      !p.brace &&
      !p.dflt &&
      !p.pexp;
    if (lit) {
      for (let k = 0; k < p.s.length; k++) {
        cells.push({ part: n, at: k, c: p.s[k] });
      }
    } else {
      cells.push({ part: n, at: -1, c: null });
    }
  });
  const eq = cells.findIndex((x) => x.c === "=");
  if (eq < 0) {
    return parts;
  }
  const home: Map<number, Set<number>> = new Map();
  for (let i = eq + 1; i < cells.length; i++) {
    if (cells[i].c !== "~" || !(i === eq + 1 || cells[i - 1].c === ":")) {
      continue;
    }
    // The tilde-prefix: up to the next unquoted `/` or `:`, or the end.
    let e = i + 1;
    while (e < cells.length && cells[e].c !== "/" && cells[e].c !== ":") {
      e++;
    }
    if (e !== i + 1) {
      throw new Refusal(
        "shell-expansion",
        "~user, ~+, ~- or a ~ before a quoted part in an assignment",
      );
    }
    if (!ctx.home) {
      throw new Refusal("shell-expansion", "~");
    }
    const set = home.get(cells[i].part) ?? new Set<number>();
    set.add(cells[i].at);
    home.set(cells[i].part, set);
  }
  if (home.size === 0) {
    return parts;
  }
  return parts.map((p, n) => {
    const at = home.get(n);
    if (!at) {
      return p;
    }
    let s = "";
    for (let k = 0; k < p.s.length; k++) {
      s += at.has(k) ? (ctx.home as string) : p.s[k];
    }
    return { ...p, s };
  });
}

function isAssignWord(w: Extract<Tok, { t: "word" }>): boolean {
  let lead = "";
  for (const p of w.parts) {
    if (p.quoted || p.variable || p.unknown) {
      break;
    }
    lead += p.s;
    if (lead.includes("=")) {
      break;
    }
  }
  return /^[A-Za-z_][A-Za-z0-9_]*=/.test(lead);
}

/**
 * Parse `command` into the simple commands the shell runs, each with the
 * directory it runs in. A command outside the accepted grammar is refused
 * with the code the read-only classifier reports for it.
 */
export function parseCompound(
  command: unknown,
  ctx: ShellContext,
  o: CompoundOptions = {},
): CompoundParse {
  if (typeof command !== "string") {
    return refuse("no-command");
  }
  if (command.length > MAX_LEN) {
    return refuse("command-too-long");
  }
  const commands: SimpleCommand[] = [];
  // The session's environment, as far as the line leaves it alone.
  ctx = { ...ctx, env: lineEnv(command, ctx.env), exported: ctx.env ?? null };
  try {
    const p = new Parser(tokenize(command, o), ctx, o, commands, 0);
    p.list(
      {
        cwd: path.resolve(ctx.cwd),
        cwds: [path.resolve(ctx.cwd)],
        bindings: new Map(),
        tainted: new Set(),
      },
      null,
    );
  } catch (err) {
    return err instanceof Refusal ? refuse(err.code, err.detail) : refuse("unparseable");
  }
  if (commands.length === 0) {
    return refuse("no-command");
  }
  if (commands.length > MAX_COMMANDS) {
    return refuse("command-too-long", "too many commands");
  }
  return {
    ok: true,
    commands: commands.map((c, k) => (k === commands.length - 1 ? { ...c, next: null } : c)),
  };
}

const PLAIN_WORD = /^[A-Za-z0-9_@%+=:,./-]+$/;
const shQuote = (w: string) =>
  w !== "" && PLAIN_WORD.test(w) ? w : `'${w.replaceAll("'", "'\\''")}'`;

/**
 * One simple command of a parsed line as a line of its own that runs the same
 * program with the same words, assignments and file redirections where the
 * line ran it (its `cwd`; the line's variables are already expanded), for
 * deciding or remembering a part alone. A word the shell expands as a file
 * pattern stays unquoted. null when the part cannot stand alone: it reads a
 * here-document, takes an unknown value, names a listed set of files, or the
 * directory it runs in is not one known directory.
 */
export function simpleCommandText(c: SimpleCommand): string | null {
  if (c.stdin != null || c.unknownArgs || c.filesets?.length || c.cwds.length !== 1) {
    return null;
  }
  const words = c.argv.map((w, i) =>
    c.globbed?.[i] && /^[A-Za-z0-9_@%+=:,./*?[\]-]+$/.test(w) ? w : shQuote(w),
  );
  const redirs: string[] = [];
  for (const w of c.writes ?? []) {
    const op = w.stream === "both" ? "&>" : w.stream === "err" ? "2>" : ">";
    redirs.push(`${w.append ? op.replace(">", ">>") : op} ${shQuote(w.path)}`);
  }
  for (const r of c.reads ?? []) {
    redirs.push(`< ${shQuote(r)}`);
  }
  // Descriptor duplications and /dev/null (the redirections that change no file).
  for (const r of c.redirects) {
    if (/^(?:\d?>&\d|[0-9&]?>>?\s*\/dev\/null|<\s*\/dev\/null)$/.test(r.text.trim())) {
      redirs.push(r.text.trim());
    }
  }
  return [...c.assigns.map((a) => `${a.name}=${shQuote(a.value)}`), ...words, ...redirs].join(" ");
}
