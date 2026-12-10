import type { HostReadOnlyCommand } from "./host-readonly-forms.js";
export type Redirect = Readonly<{
    text: string;
}>;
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
    assigns: readonly Readonly<{
        name: string;
        value: string;
    }>[];
    /**
     * The word the shell looks up as the command (after the assignments), as
     * written: its text, and whether it is unquoted literal text (only such a
     * word is read as an alias). Absent: the command runs nothing (NAME=VALUE
     * alone). `argv[0]` may differ (`cd A B` is returned as `false`).
     */
    commandWord?: Readonly<{
        name: string;
        aliasable: boolean;
    }>;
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
    exports?: readonly Readonly<{
        name: string;
        value: string;
    }>[];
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
export type CompoundParse = Readonly<{
    ok: true;
    commands: readonly SimpleCommand[];
}> | Readonly<{
    ok: false;
    code: string;
    detail?: string;
}>;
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
export declare const OPAQUE = "\uE000";
/** The names an OPAQUE component may take. */
export declare const OPAQUE_NAMES: RegExp;
/** As OPAQUE, a lower-case hexadecimal object id (`git hash-object`): [0-9a-f]+. */
export declare const OPAQUE_HEX = "\uE001";
/**
 * As OPAQUE, a count of processors (`$(nproc)`, `$(getconf _NPROCESSORS_ONLN)`): a
 * digit string [0-9]+. Read only where a literal number word stands: the whole word,
 * or the value glued to an option (`-j$(nproc)`, `--jobs=$(nproc)`); see digitWord.
 */
export declare const OPAQUE_DIGITS = "\uE002";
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
type Part = {
    s: string;
    quoted: boolean;
    /** A variable: HOME, PWD or a `for` loop's name. */
    variable?: string;
    split?: boolean;
    /** A value the kit cannot know: `$?`, or `$(sub)` (whose commands still run). */
    unknown?: boolean;
    sub?: string;
    /** A brace expansion's alternatives (`{a,b}`): the word becomes one word per alternative. */
    brace?: readonly string[];
    /** The files a `$(git ls-files ...)` or `$(find ...)` lists (set when its commands are read). */
    fileset?: Fileset;
    /** `${NAME:-WORD}` / `${NAME-WORD}`: the literal WORD, and whether an empty value takes it too (`:-`). */
    dflt?: Readonly<{
        word: string;
        colon: boolean;
    }>;
    /**
     * `${NAME%PAT}` `${NAME%%PAT}` `${NAME#PAT}` `${NAME##PAT}` with a literal
     * pattern of * and ? (no class, quote, escape or expansion), or `${#NAME}`:
     * computed from NAME's known value (paramOp).
     */
    pexp?: Readonly<{
        kind: "trim";
        op: "%" | "%%" | "#" | "##";
        pattern: string;
    } | {
        kind: "len";
    }>;
    /**
     * `$((EXPR))`: an arithmetic expansion (also marked unknown: only where the command's words
     * are read with the line's bindings is it computed, arithValue; anywhere else it is not read).
     */
    arith?: string;
};
/** The value of a trim or length expansion of `v`, as bash and zsh compute it. */
export declare function paramOp(v: string, e: NonNullable<Part["pexp"]>): string;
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
    find?: Readonly<{
        starts: readonly string[];
        expr: readonly string[];
    }>;
    /** The directories the listing may run in (its names are relative to the one it ran in). */
    bases: readonly string[];
}>;
/**
 * A name a line may assign or export for a part an approval rule remembers
 * (./approval-parts.ts): one the line may set (shellOwnName: not one the shell
 * reads, not a family that changes what programs run or load) and none of the
 * names programs read for their behavior when exported (EXPORT_BEHAVIOR), but
 * OpenMP's thread controls.
 */
export declare function rememberableEnvName(name: string): boolean;
/**
 * Parse `command` into the simple commands the shell runs, each with the
 * directory it runs in. A command outside the accepted grammar is refused
 * with the code the read-only classifier reports for it.
 */
export declare function parseCompound(command: unknown, ctx: ShellContext, o?: CompoundOptions): CompoundParse;
/**
 * One simple command of a parsed line as a line of its own that runs the same
 * program with the same words, assignments and file redirections where the
 * line ran it (its `cwd`; the line's variables are already expanded), for
 * deciding or remembering a part alone. A word the shell expands as a file
 * pattern stays unquoted. null when the part cannot stand alone: it reads a
 * here-document, takes an unknown value, names a listed set of files, or the
 * directory it runs in is not one known directory.
 */
export declare function simpleCommandText(c: SimpleCommand): string | null;
export {};
