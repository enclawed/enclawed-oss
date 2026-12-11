/** The type of an option's value in a read-only form spec. */
export type HostReadOnlyValue = 
/** A path that names a place inside the project (relative to where the command runs, or absolute). */
Readonly<{
    type: "project-path";
}>
/** A positive decimal integer without a sign or leading zero (1 to 999999999). */
 | Readonly<{
    type: "positive-integer";
}>
/** One of the listed words, exactly. */
 | Readonly<{
    type: "enum";
    values: readonly string[];
}>;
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
 * One entry of EngineOptions.hostReadOnlyCommands: an exact argument vector
 * (the original form, still accepted as it was) or a form spec.
 */
export type HostReadOnlyCommand = readonly string[] | HostReadOnlyForm;
/** What a value check knows: where the command runs and the project's directory (absent: no path is inside it). */
export type FormContext = Readonly<{
    cwd: string;
    projectDir?: string | null;
}>;
/** Does this simple command's argument vector match one host read-only form? */
export declare function matchesHostForm(form: HostReadOnlyCommand, argv: readonly string[], ctx: FormContext): boolean;
/** Does it match any of the forms? */
export declare function matchesHostForms(forms: readonly HostReadOnlyCommand[] | null | undefined, argv: readonly string[], ctx: FormContext): boolean;
