import type { SimpleCommand } from "./shell-compound.js";
/** The aliases and functions defined in the shell the agent's commands run in. */
export type ShellDefinitions = Readonly<{
    /** Alias name -> the text it stands for. */
    aliases: Readonly<Record<string, string>>;
    /** Function names (those exported as BASH_FUNC_NAME%% included). */
    functions: readonly string[];
    /**
     * The shell's options that change what a file pattern matches, as its snapshot
     * sets them (shellGlobOptionsOf): `dotGlob` is bash's dotglob or zsh's
     * GLOB_DOTS, under which `*` matches a name's leading dot. Absent: off (the
     * shells' default), as adapters before this field read it.
     */
    options?: Readonly<{
        dotGlob?: boolean;
        extendedGlob?: boolean;
    }>;
}>;
/**
 * The glob options a shell snapshot (the file the agent CLI sources before each
 * command: `shopt -s ...`, `setopt ...`, `set -o ...` lines) leaves set:
 * the last setting wins. Reads bash's `shopt -s|-u dotglob` and zsh's
 * `setopt|unsetopt globdots` (any case, underscores ignored, `noglobdots`).
 */
export declare function shellGlobOptionsOf(snapshot: string): {
    dotGlob: boolean;
    extendedGlob: boolean;
};
/** A shell with no aliases and no functions (exported ones in the environment are still added). */
export declare const NO_SHELL_DEFINITIONS: ShellDefinitions;
/** What the kit decides against: the definitions, or unknown. */
export type ResolvedDefinitions = Readonly<{
    known: false;
    why: string;
}> | Readonly<{
    known: true;
    aliases: ReadonlyMap<string, string>;
    functions: ReadonlySet<string>;
    /** An alias named after a reserved word, or command_not_found_handle: every word is shadowed. */
    everyWord: string | null;
}>;
/** The function names an environment exports to every bash it starts (BASH_FUNC_NAME%%). */
export declare function exportedFunctionNames(env: Readonly<Record<string, string | undefined>> | null | undefined): string[];
/**
 * The definitions the kit decides against: the adapter's (absent, null or
 * "unknown": unknown), with the functions `env` exports added.
 */
export declare function resolveShellDefinitions(defs: ShellDefinitions | "unknown" | null | undefined, env: Readonly<Record<string, string | undefined>> | null | undefined): ResolvedDefinitions;
/** True when the shell has no definitions at all (nothing can shadow a word). */
export declare function definesNothing(d: ResolvedDefinitions): boolean;
/**
 * Why the command `c` runs something other than the program or builtin its
 * command word names (an alias, a function, unknown definitions), or null.
 */
export declare function shadowOf(c: SimpleCommand, d: ResolvedDefinitions): string | null;
/** The first shadowed command of a line, as a reason, or null. */
export declare function shadowedCommandIn(commands: readonly SimpleCommand[], d: ResolvedDefinitions): string | null;
/**
 * For a line the kit does not split into commands: may it invoke any alias
 * or function (unknown definitions; or a defined name appearing as any word,
 * quotes removed)? A superset of the line's command words.
 */
export declare function lineMayInvokeDefinition(text: string, d: ResolvedDefinitions): boolean;
/**
 * Do the aliases leave how a line is lexed unchanged? An alias's text is read
 * in place of its word, so one holding a quote, an escape, a comment or a
 * here-document could open or close a quote of the line. Unknown: no.
 */
export declare function aliasesLexNeutral(d: ResolvedDefinitions): boolean;
/**
 * How a contained command line starts in the host's shell. `POSIXLY_CORRECT=1`
 * is an assignment, never a command word (no alias or function is looked up
 * for it); in bash it turns POSIX mode on, in which a POSIX special builtin
 * such as `exec` is found before any function, and the backslash keeps
 * `exec` from being read as an alias (`&&`: when the assignment fails, a
 * readonly POSIXLY_CORRECT, nothing runs). So in bash the line reaches its
 * containment whatever aliases and functions the shell defines (known or
 * not); `/usr/bin/env` is named by its path (no PATH lookup). In another
 * shell the assignment is inert and the line is decided against the shell's
 * definitions as any line is.
 */
export declare const CONTAINED_LAUNCH_PREFIX = "POSIXLY_CORRECT=1 && \\exec /usr/bin/env -i";
/**
 * The command line the host's shell runs for a contained command
 * (./contained-launch.ts scriptContainer): CONTAINED_LAUNCH_PREFIX with the
 * containment's environment and argv, each one single-quoted word.
 */
export declare function containedCommandLine(env: Readonly<Record<string, string>>, argv: readonly string[]): string;
/**
 * Is `text` exactly a line containedCommandLine makes? Run by bash, such a
 * line goes through none of the shell's aliases or functions (see
 * CONTAINED_LAUNCH_PREFIX), so it needs no knowledge of them.
 */
export declare function isContainedLaunchLine(text: string): boolean;
/**
 * The line with its aliases expanded as the shell expands them, or null when
 * it holds none (or they cannot be expanded with certainty: definitions not
 * known, an alias whose text could change how the line is lexed). The shell
 * replaces an unquoted literal command word that names an alias by its text,
 * then reads the first word of that text again (never the alias being
 * expanded: no self-recursion), and when the text ends with a blank the next
 * word too; bounded depth.
 */
export declare function expandAliases(text: string, d: ResolvedDefinitions): string | null;
