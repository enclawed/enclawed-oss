export type CompileCtx = Readonly<{
    cwd: string;
    projectDir: string;
    realpathNearest: (p: string) => string;
    /** The session's scratch directories (validated: ./contained-exec.ts validScratchRoots). */
    scratch: readonly string[];
}>;
export type CompileRead = Readonly<{
    ok: true;
    /** The compiler's name (its basename). */
    tool: string;
    /** Files it writes (absolute, as named): a later command of the line may run one. */
    outputs: readonly string[];
    /** Scratch directories it runs in or writes to (mounted read-write in the run). */
    scratch: readonly string[];
}> | Readonly<{
    ok: false;
    why: string;
}>;
/** Is this program word a compiler name (or a path ending in one)? */
export declare function compilerName(prog: string): boolean;
/**
 * The compiler `prog` runs, when it is the machine's own (see the header), as
 * its real path; why not otherwise.
 */
export declare function compilerProgram(prog: string, cwd: string): {
    ok: true;
    real: string;
} | {
    ok: false;
    why: string;
};
/**
 * Read a compiler's command line (see the header). `tool` is the compiler's
 * basename; `args` its arguments. Never throws.
 */
export declare function readCompile(tool: string, args: readonly string[], ctx: CompileCtx): CompileRead;
/**
 * The session's scratch directories a contained build may mount read-write:
 * existing directories (real paths) owned by this user, writable by no one
 * else, below a directory of this user's that no one else may enter (Claude
 * Code's /tmp/claude-<uid> is 0700). Anything else is left out.
 */
export declare function validScratchRoots(dirs: readonly string[]): string[];
