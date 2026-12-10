/**
 * The hidden files and directories (a name starting with ".") a contained run
 * created in `roots`: each whose inode the journal holds with a birth time at
 * or after `sinceNs`, the topmost of a new hidden tree only. Not inside .git.
 */
export declare function hiddenCreations(roots: readonly string[], written: ReadonlySet<string>, sinceNs: bigint): {
    files: string[];
    more: number;
};
/**
 * The files (real paths, sorted) inside a dependency tree of `roots` whose
 * inode is in `written` (the journal's keys). Capped: `more` counts the rest.
 */
export declare function dependencyChanges(roots: readonly string[], written: ReadonlySet<string>): {
    files: string[];
    more: number;
};
/**
 * The mark a virtual environment carries after a contained run (not an
 * install) changed its installed packages anyway: a contained run of that
 * environment's Python no longer trusts them (./contained-exec.ts projectVenv)
 * until a decided install into it, or the person, clears it. No contained run
 * writes it (the name guard refuses it, like the environment's packages).
 */
export declare const VENV_TAINT_MARK = ".enclawed-tainted";
/** Mark the virtual environments whose packages `files` (changed by a run) belong to. */
export declare function markVenvTaint(files: readonly string[], roots: readonly string[]): string[];
/** The virtual environments `files` belong to. */
export declare function venvsOf(files: readonly string[], roots: readonly string[]): string[];
/** The virtual environments (directories holding pyvenv.cfg) in `roots`, a few levels down. */
export declare function venvsUnder(roots: readonly string[]): string[];
/** A decided install wrote these environments' packages: their marks are cleared. */
export declare function clearVenvTaint(files: readonly string[], roots: readonly string[]): void;
/**
 * Was every file of the environment `dir` written by this run (each regular
 * file and link, its pyvenv.cfg included, an inode the name guard journaled
 * as created or opened for writing)? Bytecode caches are passed over (python
 * writes them). False past MAX_ENTRIES or on anything unreadable.
 */
export declare function everyFileWritten(dir: string, written: ReadonlySet<string>): boolean;
