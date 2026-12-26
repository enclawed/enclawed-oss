export { archiveMembers, fileDigest } from "./taint-measure.js";
/**
 * What the session remembers. `since` is a wall-clock time in ms: a tree
 * entry covers the files under it whose inode changed at or after it (ctime,
 * which no program can set back); a file entry's content is measured only
 * when it changed at or after it (so a file's earlier content is not taken
 * for the download).
 */
export type TaintEntry = Readonly<{
    kind: "file";
    path: string;
    since?: number;
}> | Readonly<{
    kind: "tree";
    path: string;
    since: number;
}> | Readonly<{
    kind: "digest";
    sha256: string;
    of?: string;
}> | Readonly<{
    kind: "extract";
    id: string;
    archive: string;
    dest: string;
    strip: number;
    since: number;
}> | Readonly<{
    kind: "settled";
    id: string;
}>;
/** Remembers network-origin files for a session. */
export interface TaintStore {
    add(entries: readonly (TaintEntry | string)[]): void | Promise<void>;
    list(): readonly TaintEntry[] | Promise<readonly TaintEntry[]>;
}
export declare function memoryTaintStore(): TaintStore;
/** A store in one file of the session directory (one JSON entry per line, mode 0600). */
export declare function fileTaintStore(file: string): TaintStore;
/** The tainted paths, trees and digests a decision consults. */
export declare class TaintView {
    readonly files: Set<string>;
    readonly trees: {
        path: string;
        since: number;
    }[];
    readonly digests: Set<string>;
    static of(entries: readonly TaintEntry[]): TaintView;
    /** A copy, so what one command line would taint does not leak into the original. */
    clone(): TaintView;
    include(e: TaintEntry): void;
    get empty(): boolean;
    /** Whether the file at an absolute path holds network-origin bytes. */
    has(p: string): boolean;
    /** Whether a directory holds tainted files (inside a tainted tree, or a tainted file under it). */
    hasUnder(dir: string): boolean;
}
/**
 * Settle what can be measured now: a downloaded file now on disk gets its
 * content digest remembered, and an unpacked archive its member list (or,
 * when it cannot be listed, the destination tree written since). Returns the
 * entries to add to the store.
 */
export declare function settleTaint(entries: readonly TaintEntry[]): TaintEntry[];
/** The view a decision consults: the store's entries, with settled extracts by their members only. */
export declare function taintViewOf(entries: readonly TaintEntry[]): TaintView;
type Effects = {
    adds: TaintEntry[];
    runs: string | null;
    /**
     * A downloaded file named in an interpreter's inline code (a here-document,
     * a here-string, -c/-e CODE): it may be run (exec(open(...))) or only read;
     * which is undecidable, so it is asked, not denied.
     */
    mayRun: string | null;
};
/**
 * Read one command line against the session's taint: the network-origin file
 * (or stream) it runs, and the entries it adds (downloads, unpacked archives,
 * copies, renames, decompressed output). `view` is extended in place with
 * what the line adds, so a later part of the same line sees it.
 */
export declare function taintEffects(command: string, dialect: "posix" | "powershell", cwd: string, view: TaintView, now?: number): Effects;
/** The files a command line fetches from the network, absolute (no earlier taint consulted). */
export declare function downloadedFiles(command: string, dialect: "posix" | "powershell", cwd: string): string[];
/** The network-origin file a command line runs (as a program, through an interpreter, or sourced), or null. */
export declare function runsTainted(command: string, dialect: "posix" | "powershell", cwd: string, tainted: ReadonlySet<string> | TaintView): string | null;
