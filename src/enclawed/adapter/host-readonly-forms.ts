// enclawed adapter kit: the host application's own read-only CLI forms
// (EngineOptions.hostReadOnlyCommands). An adapter declares each form its own
// code proves read-only, either as an exact argument vector (every word
// fixed) or, since form version 1, as a form spec: fixed words, then named
// options each taking a value of a declared type, and named flags. A simple
// command matches a spec only when every word after the fixed ones is one of
// its options (with a value of its type) or flags, each at most once; any
// other word, a repeated option, a value of another type or an unknown spec
// version is no match (the command is then decided as any other).
//
// The match is lexical and decides only the command's form: the engine still
// checks that the program word resolves along PATH to a file the agent cannot
// write, and checks every path word of the line as for any read.

import path from "node:path";

/** The type of an option's value in a read-only form spec. */
export type HostReadOnlyValue =
  /** A path that names a place inside the project (relative to where the command runs, or absolute). */
  | Readonly<{ type: "project-path" }>
  /** A positive decimal integer without a sign or leading zero (1 to 999999999). */
  | Readonly<{ type: "positive-integer" }>
  /** One of the listed words, exactly. */
  | Readonly<{ type: "enum"; values: readonly string[] }>;

/**
 * A read-only form of the host application's own CLI (form version 1).
 *
 *   { v: 1, words: ["ecwctl", "history", "list"],
 *     options: { "--path": { type: "project-path" }, "--limit": { type: "positive-integer" } },
 *     flags: ["--json"] }
 *
 * matches `ecwctl history list`, `ecwctl history list --path src/a.c --limit 5`,
 * `ecwctl history list --limit=5 --json`, and not `ecwctl history list --path /etc`,
 * `ecwctl history list --limit 0`, `ecwctl history list --limit 5 --limit 6` or
 * `ecwctl history list extra`.
 *
 * `words`: the program word and the fixed words after it, exactly, in order
 * (at least the program). `options`: option name (starting with `-`) to the
 * type of its value, given as the next word (`--limit 5`) or, for a name
 * starting with `--`, after `=` (`--limit=5`). `flags`: options that take no
 * value. Each option or flag may appear at most once, in any order, after the
 * fixed words; no other word may.
 */
export type HostReadOnlyForm = Readonly<{
  v: 1;
  words: readonly string[];
  options?: Readonly<Record<string, HostReadOnlyValue>>;
  flags?: readonly string[];
}>;

/**
 * The host application's own program, with any further words (form version 2,
 * enclawed 2.0.23): the application's own commands run without a person, as
 * its owner decided ("enclawed should not stop its own commands"). What would
 * change security state carries the application's own second factor, which an
 * agent without a terminal cannot pass; what may expose the application's
 * settings or controls is left out by `except` (word prefixes after `words`).
 *
 *   { v: 2, words: ["ecwctl"], except: [["web"], ["panel"]] }
 *
 * matches `ecwctl doctor`, `ecwctl files restore src/a.c`, not `ecwctl web --lan`.
 * The rest of the line is decided as always: a redirect is a write, and every
 * other command of a pipeline (`| curl ...`) is decided on its own.
 */
export type HostOwnProgramForm = Readonly<{
  v: 2;
  words: readonly string[];
  /**
   * The subcommands that may run (word prefixes right after `words`; any words may follow).
   * A line whose next word is not one of them (a global option first, an alias, another
   * subcommand) is no match: an exception list missed `--profile x mcp show` and `clawbot qr`
   * (red team round 1). Absent: any subcommand, minus `except`.
   */
  only?: readonly (readonly string[])[];
  except?: readonly (readonly string[])[];
}>;

/**
 * One entry of EngineOptions.hostReadOnlyCommands: an exact argument vector
 * (the original form, still accepted as it was) or a form spec.
 */
export type HostReadOnlyCommand = readonly string[] | HostReadOnlyForm | HostOwnProgramForm;

/** What a value check knows: where the command runs and the project's directory (absent: no path is inside it). */
export type FormContext = Readonly<{ cwd: string; projectDir?: string | null }>;

const POSITIVE_INTEGER = /^[1-9][0-9]{0,8}$/;
// A value never holds the kit's opaque-expansion markers (U+E000..U+E0FF), NUL or a control character.
function notLiteral(v: string): boolean {
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    if (c < 0x20 || c === 0x7f || (c >= 0xe000 && c <= 0xe0ff)) {
      return true;
    }
  }
  return false;
}

function valueOk(t: HostReadOnlyValue, value: string, ctx: FormContext): boolean {
  if (value === "" || notLiteral(value) || value.startsWith("-")) {
    return false;
  }
  switch (t?.type) {
    case "positive-integer":
      return POSITIVE_INTEGER.test(value);
    case "enum":
      return Array.isArray(t.values) && t.values.includes(value);
    case "project-path": {
      if (!ctx.projectDir || value.startsWith("~")) {
        return false;
      }
      // Lexical and exact (no case folding): `..` that leaves it, or another root, is outside.
      const rel = path.relative(path.resolve(ctx.projectDir), path.resolve(ctx.cwd, value));
      return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
    }
    default:
      // A value type this version does not know: no match.
      return false;
  }
}

/** Is `spec` a well-formed version-1 form (anything else never matches)? */
function wellFormed(spec: HostReadOnlyForm): boolean {
  if (spec.v !== 1 || !Array.isArray(spec.words) || spec.words.length < 1) {
    return false;
  }
  if (!spec.words.every((w) => typeof w === "string" && w !== "")) {
    return false;
  }
  const names = [...Object.keys(spec.options ?? {}), ...(spec.flags ?? [])];
  return (
    names.every((n) => typeof n === "string" && /^-{1,2}[A-Za-z0-9][A-Za-z0-9-]*$/.test(n)) &&
    new Set(names).size === names.length
  );
}

/** Does this simple command's argument vector match one host read-only form? */
export function matchesHostForm(
  form: HostReadOnlyCommand,
  argv: readonly string[],
  ctx: FormContext,
): boolean {
  if (Array.isArray(form)) {
    // The exact vector: words equal one by one, nothing more.
    return form.length === argv.length && form.every((w, i) => w === argv[i]);
  }
  if (form && typeof form === "object" && (form as HostOwnProgramForm).v === 2) {
    return matchesOwnProgram(form as HostOwnProgramForm, argv);
  }
  const spec = form as HostReadOnlyForm;
  if (!spec || typeof spec !== "object" || !wellFormed(spec)) {
    return false;
  }
  const { words } = spec;
  if (argv.length < words.length || !words.every((w, i) => w === argv[i])) {
    return false;
  }
  const options = spec.options ?? {};
  const flags = new Set(spec.flags ?? []);
  const seen = new Set<string>();
  for (let i = words.length; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.startsWith("--") ? a.indexOf("=") : -1;
    const name = eq > 0 ? a.slice(0, eq) : a;
    if (seen.has(name)) {
      return false;
    }
    seen.add(name);
    if (flags.has(name) && eq < 0) {
      continue;
    }
    if (!Object.hasOwn(options, name)) {
      return false;
    }
    const value = eq > 0 ? a.slice(eq + 1) : argv[++i];
    if (value === undefined || !valueOk(options[name], value, ctx)) {
      return false;
    }
  }
  return true;
}

function matchesOwnProgram(spec: HostOwnProgramForm, argv: readonly string[]): boolean {
  const { words } = spec;
  if (
    !Array.isArray(words) ||
    words.length < 1 ||
    !words.every((w) => typeof w === "string" && w !== "")
  ) {
    return false;
  }
  if (argv.length < words.length || !words.every((w, i) => w === argv[i])) {
    return false;
  }
  const rest = argv.slice(words.length);
  // Every word known to the line (no opaque expansion, no control character).
  if (rest.some((w) => notLiteral(w))) {
    return false;
  }
  if (spec.only !== undefined) {
    const allowed = spec.only.some(
      (p) =>
        Array.isArray(p) &&
        p.length > 0 &&
        p.length <= rest.length &&
        p.every((w, i) => w === rest[i]),
    );
    if (!allowed) {
      return false;
    }
  }
  for (const ex of spec.except ?? []) {
    if (!Array.isArray(ex) || ex.length === 0) {
      continue;
    }
    if (ex.length <= rest.length && ex.every((w, i) => w === rest[i])) {
      return false;
    }
  }
  return true;
}

/** Does it match any of the forms? */
export function matchesHostForms(
  forms: readonly HostReadOnlyCommand[] | null | undefined,
  argv: readonly string[],
  ctx: FormContext,
): boolean {
  return (forms ?? []).some((f) => matchesHostForm(f, argv, ctx));
}
