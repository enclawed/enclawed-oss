import fs from "node:fs";
/**
 * The version of what a verdict means: raise it whenever the secret
 * classification (./credentials.ts credentialPathOf, hardLinkedCredential,
 * ./secret-content.ts) or the walk's listing rules change, so verdicts of an
 * older reading are not reused.
 */
export declare const SECRET_SCAN_CACHE_VERSION = 3;
/**
 * One entry of a directory as the walk judged it: its name, its kind
 * (directory, regular file, other: a link or a special file), and for a
 * regular file with one name its identity when judged and its verdict (an
 * empty identity: not to be reused).
 */
export type ScannedEntry = readonly [
    name: string,
    kind: "d" | "f" | "o",
    id: string,
    secret: 0 | 1
];
/** One walk's table: the directories below its root. */
export interface SecretScanTable {
    /** Directory `dir`'s entries as last judged, when its identity is still `id`. */
    dir(dir: string, id: string): readonly ScannedEntry[] | undefined;
    setDir(dir: string, id: string, entries: readonly ScannedEntry[]): void;
    /** Keep what changed (a file cache writes it; a memory one does nothing). */
    flush(): void;
}
export interface SecretScanCache {
    /** The table of a walk from `root` for `home` (a verdict by name depends on it). */
    walk(root: string, home: string | null): SecretScanTable;
}
/** A regular file's identity, or "" when it has another name or changed too recently to be kept. */
export declare function settledFileId(st: fs.BigIntStats): string;
/** A directory's identity, or "" when it changed too recently to be kept. */
export declare function settledDirId(st: fs.BigIntStats): string;
type Table = Map<string, readonly [string, readonly ScannedEntry[]]>;
/** A cache held in memory (a test, or a process that makes many decisions). */
export declare function memorySecretScanCache(): SecretScanCache;
/** Where an adapter keeps the cache: a directory in its containment state directory. */
export declare function secretScanCacheDir(stateDir: string): string;
/**
 * The cache in directory `dir` (of Enclawed's own state): one file per walked
 * root, read when that root is walked, written whole (atomically, 0600) by
 * flush when something changed.
 */
export declare function fileSecretScanCache(dir: string): SecretScanCache;
/**
 * The table in `file` for a walk from `root` with `home`, or an empty one when
 * it is missing, not whole, not this user's own private file, or of another
 * version, root or home.
 */
export declare function readCacheFile(file: string, root: string, home: string | null): Table;
/**
 * `probe` with secretVerdict over `cache`: a file judged clean before, with
 * the same identity (device, inode, size, change times; settled, one name),
 * is not read again. A secret verdict is judged again (its words are shown).
 * Without a cache, the probe as it is.
 */
export declare function withSecretVerdicts<P extends object>(probe: P, cache: SecretScanCache | null): P;
export {};
