import { type HistoryPolicy } from "./policy.js";
export declare const SNAPSHOT_HASH_RE: RegExp;
export type HistoryOp = "write" | "edit" | "delete" | "restore";
export type HistoryEntry = Readonly<{
    v: 1;
    ts: number;
    /** The path the tool was asked to write. */
    path: string;
    /** Its resolved location on disk (symlinks followed). */
    realPath: string;
    op: HistoryOp;
    /** Content hash of the prior content; null when the file did not exist. */
    hash: string | null;
    size: number;
    tool: string;
    toolCallId: string | null;
    agentId: string | null;
    /**
     * Not a file's history: this session copied `source` (content hash
     * `contentHash`, sha256) to a path whose name has a part unknown when it was
     * decided (`pattern`, a regular expression over real paths; nothing matched
     * it then). hash stays null and path names no file, so restore ignores it.
     */
    copyPattern?: Readonly<{
        pattern: string;
        source: string;
        contentHash: string;
    }>;
    /**
     * The prior state was a symbolic link, not a file: the snapshot (hash) holds
     * the link's own target text, and restore makes the link again (it never
     * follows it).
     */
    kind?: "symlink";
    /** The prior content is executable content (../executable-content.ts): kept with no cap or opt-out. */
    executable?: "exec-bit" | "shebang" | "binary" | "script-type" | "build-file" | "tool-config" | "package-entry" | "agent-instructions";
    /** The prior file's permission bits (0o777 mask), kept with executable content: restore puts them back. */
    mode?: number;
    /** Set when the file lives in a sandbox: restore writes back through it. */
    sandbox?: Readonly<{
        backendId: string;
        runtimeId: string;
        sessionKey: string;
        containerPath: string;
        /** The path and cwd the file tool handed the bridge, replayed on restore. */
        bridgePath: string;
        bridgeCwd: string;
    }>;
}>;
export type PutResult = {
    ok: true;
    hash: string;
    stored: boolean;
} | {
    ok: false;
    code: "over-retention-budget" | "history-full" | "store-failed";
    detail?: string;
};
/** A filesystem's size and what is available on it, in bytes (fs.statfs). */
export type DiskSpace = (dir: string) => Promise<{
    total: number;
    available: number;
}>;
export declare class HistoryTamperedError extends Error {
    readonly code: "tampered";
    constructor(hash: string);
}
export declare function resolveHistoryDir(env?: NodeJS.ProcessEnv): string;
export declare function sha256Hex(data: Buffer): string;
export declare class HistoryStore {
    readonly dir: string;
    private readonly limits;
    private readonly now;
    private totalBytes;
    private lastPrune;
    private readonly disk;
    constructor(opts: {
        dir?: string;
        limits: HistoryPolicy;
        now?: () => number;
        /** Tests: the filesystem's size and free space. */
        disk?: DiskSpace;
    });
    /**
     * "extend": the filesystem the store is on stays at or under 80% used with
     * `bytes` more on it. Unknown space: not extended.
     */
    private diskAllows;
    /**
     * "erase": drop the oldest entries until `bytes` more fit in the budget.
     * A snapshot a write of this process still needs (pinned), or one another
     * process may not have indexed yet, is never erased. True when it fits.
     */
    private eraseFor;
    private get objectsDir();
    private get indexPath();
    objectPath(hash: string): string;
    private ensureDirs;
    private scanTotal;
    /** Bytes the store holds now. */
    usedBytes(): Promise<number>;
    /**
     * Store content under its hash, unless that would exceed the budget.
     * mandatory: executable content (../executable-content.ts), kept whatever
     * the budget; only a failure to write it refuses.
     */
    put(content: Buffer, o?: {
        mandatory?: boolean;
    }): Promise<PutResult>;
    record(entry: Omit<HistoryEntry, "v" | "ts">): Promise<HistoryEntry>;
    list(filterPath?: string): Promise<HistoryEntry[]>;
    /** The content of a snapshot, after checking it still hashes to its name. */
    readVerified(hash: string): Promise<Buffer>;
    private maybePrune;
    /**
     * The person accepted these files as they are (a commit they approved, an
     * acceptance outside the agent): drop every entry of theirs recorded at or
     * before `upTo` (matched by path or real path, resolved), whatever its age,
     * and the objects no entry references any more. The retention floor does
     * not apply: the accepted content is held elsewhere (git, or the file
     * itself as accepted). Returns what it removed and the bytes freed.
     */
    pruneFor(paths: readonly string[], upTo: number): Promise<{
        removedEntries: number;
        removedObjects: number;
        freedBytes: number;
    }>;
    private writeIndex;
    private removeUnreferenced;
    /** Drop entries older than maxAgeDays and the objects nothing references. */
    prune(): Promise<{
        removedEntries: number;
        removedObjects: number;
    }>;
}
