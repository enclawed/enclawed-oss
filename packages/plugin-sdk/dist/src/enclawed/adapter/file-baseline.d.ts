/** Bounds of the copies kept for one project (internal constants, not settings). */
export declare const MAX_KEPT_FILE_BYTES: number;
export declare const MAX_KEPT_BYTES: number;
/** Where the recorded content of one path is: a blob of HEAD's commit, or a copy in the store. */
export type KeptRef = Readonly<{
    sha256: string;
    size: number;
    at: "git";
    blob: string;
    commit: string;
}> | Readonly<{
    sha256: string;
    size: number;
    at: "copy";
}>;
/** A content-addressed store of copies (by SHA-256 of the bytes). */
export interface ContentStore {
    /** Its directory, when it has one. */
    readonly dir: string | null;
    has(sha256: string): boolean;
    /** The bytes, checked against their name; null when absent or not matching. */
    get(sha256: string): Buffer | null;
    put(sha256: string, data: Buffer): boolean;
    remove(sha256: string): void;
    list(): string[];
    /** Bytes held now. */
    bytes(): number;
}
export declare const sha256Of: (b: Buffer) => string;
/** A store in a directory: objects/<sha256>, written through a temporary file and a rename. */
export declare function dirContentStore(dir: string): ContentStore;
/** A store in memory (tests, a single-process adapter). */
export declare function memoryContentStore(): ContentStore;
/** A repository Enclawed reads: its top directory and a runner of git plumbing in it. */
export type GitRepo = Readonly<{
    top: string;
    run(args: readonly string[], input?: string): {
        status: number | null;
        stdout: Buffer;
    } | null;
}>;
/** The git repository holding `dir`, or null (no repository, no trusted git). */
export declare function gitRepoOf(dir: string, o?: {
    gitBin?: string | null;
}): GitRepo | null;
/** HEAD's commit id, or null (no commit yet, unreadable). */
export declare function gitHeadOf(repo: GitRepo): string | null;
/** A commit's tree: path from the repository's top ("/") -> blob id; null when unreadable. */
export declare function gitTreeOf(repo: GitRepo, rev: string): Map<string, string> | null;
/** A blob's bytes (no filter, no conversion), or null. */
export declare function gitBlobOf(repo: GitRepo, blob: string): Buffer | null;
/** The paths (from the top) a commit changed against `from` (null: against nothing, a root commit). */
export declare function gitChangedPaths(repo: GitRepo, from: string | null, to: string): string[] | null;
/** Of these paths (from the top), the ones git ignores (not tracked, matched by an ignore rule). */
export declare function gitIgnoredOf(repo: GitRepo, paths: readonly string[]): Set<string>;
/** git's blob id of `content`, in the repository's object format (by the length of an id it uses). */
export declare function gitBlobId(content: Buffer, idLength: number): string;
/** A path from the repository's top, as the project's relative path; null outside the project. */
export declare function projectRelOf(repo: GitRepo, root: string, p: string): string | null;
/** The project's relative path as a path from the repository's top; null when the repository does not hold it. */
export declare function topRelOf(repo: GitRepo, root: string, rel: string): string | null;
/** A file's bytes, not through a link; null when it is not a regular file or over `max`. */
export declare function readPlainFile(abs: string, max: number): Buffer | null;
