export declare const SKIP_DIRS: ReadonlySet<string>;
export type TreeDigest = Readonly<{
    digest: string;
    files: number;
    bytes: number;
}>;
/** A cache of file hashes keyed by stat identity. */
export interface TreeHashCache {
    get(file: string, identity: string): string | undefined;
    set(file: string, identity: string, sha256: string): void;
}
/** The SHA-256 of a file, read in chunks (no whole-file buffer). */
export declare function sha256File(p: string): string;
/**
 * A file's SHA-256 through the cache: a hit only for the same stat identity;
 * a fresh hash is recorded only when the file did not change while it was read.
 */
export declare function cachedSha256(p: string, cache: TreeHashCache | undefined): string;
/**
 * A hash cache, optionally loaded from and saved to `file` (in the adapter's
 * protected state). `refresh` (pin time): nothing is loaded, so every file is
 * hashed again, once, and the cache refilled.
 */
export declare function treeHashCache(file: string | null, o?: Readonly<{
    refresh?: boolean;
}>): TreeHashCache & {
    save(): void;
};
/** The digest of every file below `root` (or of `root` itself when it is a file). Throws over the bounds. */
export declare function treeDigest(root: string, o?: Readonly<{
    skip?: (rel: string) => boolean;
    cache?: TreeHashCache;
}>): TreeDigest;
/** The digest of an explicit file list (a distribution's files), by absolute path. */
export declare function filesDigest(paths: readonly string[], o?: Readonly<{
    cache?: TreeHashCache;
}>): TreeDigest;
