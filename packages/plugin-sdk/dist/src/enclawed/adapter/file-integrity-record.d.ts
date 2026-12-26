import type { LedgerState } from "./file-integrity.js";
/** A lazily loaded map: the paths (relative) under these roots, without loading every shard. */
export declare const KEYS_UNDER: unique symbol;
/** The paths under these roots of a record map (all of them for null), loading only the shards needed. */
export declare function keysOf(map: Readonly<Record<string, unknown>>, roots: readonly string[] | null): string[];
/**
 * The record's storage (load, save, invalidate) for the ledger's file
 * backend; the lock is the caller's. `validate` checks and completes a main
 * record (version, required maps).
 */
export declare function shardedRecord(file: string, validate: (s: LedgerState) => LedgerState): {
    load(o?: {
        shared?: boolean;
    }): LedgerState | null;
    save(s: LedgerState): void;
    invalidate(): void;
};
