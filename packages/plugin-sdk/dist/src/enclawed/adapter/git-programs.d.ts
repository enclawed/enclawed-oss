export type GitProgramKind = "fsmonitor" | "filter" | "lfs" | "textconv" | "diff-command" | "hook" | "pager" | "gpg" | "include" | "config";
export type GitProgram = Readonly<{
    kind: GitProgramKind;
    line: string;
}>;
/** One configuration entry as git lists it (git config --list --show-scope). */
export type GitOuterEntry = Readonly<{
    scope: string;
    key: string;
    value: string | null;
}>;
export type GitProgramsOptions = Readonly<{
    /**
     * The environment the git command runs with (the session's): where the
     * global and system configuration are, and its GIT_* variables. Default:
     * this process's environment.
     */
    env?: Readonly<Record<string, string | undefined>> | null;
    /**
     * The entries git reads for `gitDir` (null: no repository) from every
     * scope, includes followed, as `git config --list --show-scope --includes`
     * lists them with `env`; only the system, global and command scopes are
     * used here (the repository's own files are read directly). null: could
     * not be listed. Default: the global and system files read here, an
     * include in them counting as a risk.
     */
    outer?: ((gitDir: string | null, env: Readonly<Record<string, string | undefined>>) => readonly GitOuterEntry[] | null) | null;
    /**
     * Whether the program at this real path is the system's own (it and every
     * directory above it owned by root, writable by no one else). Default:
     * that check on this host's filesystem.
     */
    systemProgram?: ((real: string) => boolean) | null;
}>;
/** The real path's file and every directory above it: root's, writable by no one else, no link. */
export declare function systemOwnedProgram(real: string): boolean;
/**
 * What the session's environment makes a git command start or read beyond
 * what read-only git may (a pager, a GIT_* variable outside READ_SAFE_GIT_ENV
 * but the shell prompt's GIT_PS1_*): one entry per variable.
 */
export declare function sessionGitEnvPrograms(env: Readonly<Record<string, string | undefined>>): GitProgram[];
/**
 * The programs git can start for a read-only command run in `cwd`, with the
 * session's environment (opts.env): the session's GIT_* variables and pager,
 * the global and system configuration git reads with it, the repository's
 * own configuration files, its hooks (core.hooksPath from any scope, else
 * the git and common directories' hooks), the same in each submodule. null:
 * something could not be read (callers treat that as a risk).
 */
export declare function gitProgramsOf(cwd: string, opts?: GitProgramsOptions): GitProgram[] | null;
/**
 * The gitlink paths (submodules, mode 160000) of the repository's index
 * (index versions 2, 3, 4). A reason string: an index Enclawed does not read
 * whole (a split index, a sparse directory entry, an unknown version, a
 * malformed entry). No index: none.
 */
export declare function indexGitlinks(gitDir: string): string[] | string;
/** The git directories of a repository's submodules (.git/modules/**), bounded; null past the bound. */
export declare function moduleDirsOf(gitDir: string): string[] | null;
/**
 * The first configured program this read-only git command would start, or
 * null. `global`: the options before the subcommand (only -C and --no-pager
 * pass the allowlist).
 */
export declare function gitCommandStarts(call: Readonly<{
    sub: string;
    args: readonly string[];
    global?: readonly string[];
}>, programs: readonly GitProgram[]): GitProgram | null;
