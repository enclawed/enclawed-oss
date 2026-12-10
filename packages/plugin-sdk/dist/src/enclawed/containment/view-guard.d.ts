/** A watched path. `dev`/`ino` are its current identity: updated when the host changes it. */
export type WatchedPath = {
    readonly path: string;
    readonly origin: "original" | "placeholder";
    readonly file: boolean;
    dev: number;
    ino: number;
    /** sha256 of a file's content at start (null for directories). */
    readonly digest: string | null;
};
export type Anchor = {
    readonly path: string;
    dev: number;
    ino: number;
};
/** Paths among `protect` and `anchors` whose identity differs from the recorded one. */
export declare function changedIdentities(protect: readonly WatchedPath[], anchors: readonly Anchor[]): string[];
/**
 * Freeze every process of the containment but `keep` (the name guard's
 * supervisor), synchronously: SIGSTOP to each, then wait until /proc shows
 * each one stopped (or gone). Returns false when one did not stop in time
 * (the caller kills).
 */
export declare function freezeSandbox(keep?: readonly number[], timeoutMs?: number): boolean;
export declare function thawSandbox(keep?: readonly number[]): void;
export declare function killSandbox(keep?: readonly number[]): void;
/** Move `p` into the quarantine; never deleted unless it cannot be moved or copied. */
export declare function quarantine(p: string, dir: string): string | null;
export type LossOutcome = {
    /** Protected paths whose identity changed. */
    changed: string[];
    quarantined: Array<{
        path: string;
        to: string | null;
    }>;
    /** Original exec-config files to put back (the launcher holds their bytes). */
    restore: string[];
};
/**
 * With the sandbox frozen: decide each changed protected path with the
 * journal of what the contained process wrote. What it wrote is
 * quarantined; what the host did becomes the new identity.
 */
export declare function handleViewLoss(protect: WatchedPath[], anchors: Anchor[], quarantineDir: string, written: ReadonlySet<string>, 
/** Paths the name guard let the contained git (or an approval) write: checked by ./guard-writes.ts. */
excepted?: ReadonlySet<string>): LossOutcome;
/**
 * Watch the host side of every protected path and anchor. `onLoss` is
 * called (once) synchronously from the inotify event that shows an identity
 * change. Throws when a watch cannot be set up (the caller refuses to start).
 */
export declare function watchProtected(protect: readonly WatchedPath[], anchors: readonly Anchor[], onLoss: (changed: string[]) => boolean): () => void;
