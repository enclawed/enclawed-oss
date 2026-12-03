import type { CapacityLedger } from "./types.js";
export type LedgerOptions = {
    /** Bucket size — peak burst of covert bits tolerated. */
    capacityBits: number;
    /** Steady-state refill rate. */
    refillBitsPerSec: number;
    /** Injectable clock. */
    now?: () => number;
};
export declare function createCapacityLedger(opts: LedgerOptions): CapacityLedger;
/**
 * Bounded store of per-sink ledgers. Capped to defend against unbounded growth
 * from attacker-chosen sink ids (CWE-400) — the same concern the gateway
 * control-plane rate limiter guards against.
 *
 * At the cap the store never resets a ledger that still holds spend: that
 * would hand a drained sink a fresh budget. It first evicts ledgers whose
 * bucket is full again (they carry no spend history). If none can go, new
 * sinks share one overflow ledger, so flooding the store with fresh sink ids
 * buys no extra capacity.
 */
export declare function createLedgerStore(opts: LedgerOptions & {
    maxSinks?: number;
}): {
    get(sinkId: string): CapacityLedger;
    size(): number;
    clear(): void;
};
