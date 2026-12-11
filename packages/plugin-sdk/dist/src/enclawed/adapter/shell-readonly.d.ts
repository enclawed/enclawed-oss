import type { ShellClassifier } from "./contracts.js";
import { type ShellContext, type SimpleCommand } from "./shell-compound.js";
export { parseOptions, type OptionSpec, type ParseResult } from "./shell-options.js";
export type SplitResult = Readonly<{
    ok: true;
    argv: string[];
}> | Readonly<{
    ok: false;
    code: string;
    detail?: string;
}>;
/** Split one simple command into words; anything a shell would expand or chain is refused. */
export declare function splitSimpleCommand(command: unknown): SplitResult;
/**
 * git's parse-options accepts any unambiguous prefix of a long option, down
 * to one character after `--`, and an exact match of a real option name
 * always wins. So `git cat-file --te` runs --textconv. An option name that is
 * a prefix of a refused long option (or of its `no-` negation) is refused,
 * unless it is exactly a listed option of that subcommand. `--n`, `--no`,
 * `--no-` are prefixes of every negation and so are refused too (R1).
 */
export declare function abbreviatesRefused(name: string, exact?: ReadonlySet<string> | null): string | null;
export type ShellClassification = Readonly<{
    readOnly: true;
    argv: readonly string[];
    /** Words of wrappers (timeout, nice, stdbuf, env) before the command they run. */
    inner?: number;
    git?: Readonly<{
        sub: string;
        cdirs: readonly string[];
    }>;
    /** A program (gh) that runs git in the working directory itself: the git command it runs, for the repository-config check. */
    gitImplicit?: Readonly<{
        sub: string;
        args: readonly string[];
        global: readonly string[];
    }>;
}> | Readonly<{
    readOnly: false;
    code: string;
    detail?: string;
}>;
/**
 * Wrappers that run one command: timeout, nice, stdbuf, and env with no option
 * and no assignment. The wrapped command is classified as itself; how many
 * words the wrapper takes, or null when this is not such a wrapper form.
 */
export declare function wrapperWords(argv: readonly string[]): number | null;
/** Is one simple command (its words, quotes removed) on the strict read-only allowlist? */
export declare function classifyArgv(argv: readonly string[]): ShellClassification;
/** Is a POSIX shell command (one simple command) on the strict read-only allowlist? */
export declare function classifyShellCommand(command: unknown): ShellClassification;
/** One git command of a read-only line: where it runs and what it runs (for the repository-config check). */
export type GitCall = Readonly<{
    cwd: string;
    sub: string;
    args: readonly string[];
    /** The options before the subcommand (-C DIR, --no-pager). */
    global: readonly string[];
}>;
export type CompoundClassification = Readonly<{
    readOnly: true;
    commands: readonly SimpleCommand[];
    gits: readonly GitCall[];
}> | Readonly<{
    readOnly: false;
    code: string;
    detail?: string;
    /** The parsed commands, when the line parsed (for the rules that decide what is not read-only). */
    commands?: readonly SimpleCommand[];
    /** The simple command that is not read-only (its words joined by blanks), when the line parsed. */
    segment?: string;
}>;
/**
 * Is a POSIX command line read-only? It is when it parses (./shell-compound.ts:
 * lists, pipelines, harmless redirections, the known expansions, `cd`) and
 * every simple command in it is on the strict allowlist with no variable
 * assignment in front (an assignment can change what an allowlisted program
 * runs, such as GIT_EXTERNAL_DIFF or PAGER).
 */
export declare function classifyCompound(command: unknown, ctx: ShellContext): CompoundClassification;
/** Is a PowerShell command one of the read-only cmdlets, as one simple command? */
export declare function classifyPowerShellCommand(command: unknown): ShellClassification;
/**
 * The kit's default ShellClassifier: the strict allowlist above for POSIX
 * shells and PowerShell. A command it does not accept is not refused; it is
 * irreversible, so it waits for a person.
 */
export declare const strictShellClassifier: ShellClassifier;
