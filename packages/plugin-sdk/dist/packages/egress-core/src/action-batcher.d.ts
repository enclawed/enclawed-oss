import { type EgressAction, type ToolRequestClient } from "./action.js";
import type { CapacityLedger, EgressMode, Finding } from "./types.js";
export declare const ACTION_BATCHER_STAGE_ID: "egress-action-batcher";
export type ActionBatcherOptions = {
    /** Length of one batching window. */
    windowMs: number;
    /** Release a window's independent actions sorted by canonical hash. */
    canonicalOrder: boolean;
    /** Collapse repeats of idempotent actions (window + recorded outcomes). */
    collapseIdempotentRepeats: boolean;
    /**
     * Cross-window answering of side-effect-free repeats: 0 turns it off (every
     * later-window repeat is re-sent; an explicit operator opt-out). Any
     * positive value turns it on for the scope's whole lifetime: the value no
     * longer expires records, because a time limit would let the sender
     * re-send a repeat by waiting.
     */
    cacheTtlMs: number;
    /** Constant-set padding with safe (GET/HEAD/OPTIONS) HTTP actions. */
    padding: {
        enabled: boolean;
        allowedSet: readonly EgressAction[];
    };
    /** Tool names the gateway tool-call chokepoint batches. */
    tools: readonly string[];
};
/** Tools whose calls are observable outside the host, plus file writes. */
export declare const DEFAULT_BATCHED_TOOLS: readonly string[];
export declare const DEFAULT_ACTION_BATCHER_OPTIONS: ActionBatcherOptions;
/**
 * Internal refresh tuning (not configuration): every recorded side-effect-free
 * outcome in a live scope is re-issued by the batcher itself in rounds whose
 * spacing is drawn from [intervalMs·(1−jitter), intervalMs·(1+jitter)], at most
 * `perInterval` refreshes per scope per round.
 */
export declare const REFRESH_DEFAULTS: {
    readonly intervalMs: 30000;
    readonly perInterval: 64;
    readonly jitter: 0.5;
};
export type RefreshTuning = {
    intervalMs: number;
    perInterval: number;
    jitter: number;
};
/** Bounds of `windowMs`: a shorter window collapses and reorders less. */
export declare const WINDOW_MS_RANGE: {
    readonly min: 250;
    readonly max: 10000;
};
/** Bounds of `cacheTtlMs`: 0 (cross-window answering off) is refused. */
export declare const CACHE_TTL_MS_RANGE: {
    readonly min: 1;
    readonly max: 600000;
};
/**
 * Resolve raw (plugin) config into batcher options, fail-closed: an unknown
 * key, a wrong type, an out-of-range value, or a value that would weaken the
 * batcher below its shipped guarantees throws, so the plugin config is
 * refused instead of running a weaker batcher. Accepted only:
 *   - `windowMs` in [250, 10000] (default 250);
 *   - `canonicalOrder` / `collapseIdempotentRepeats`: true (cannot be turned off);
 *   - `cacheTtlMs` in [1, 600000] (cross-window answering cannot be turned off);
 *   - `padding.allowedSet`: valid entries only (none dropped), non-empty when
 *     `padding.enabled` is true;
 *   - `tools`: the defaults plus any additions (none can be removed).
 */
export declare function resolveActionBatcherOptions(raw: unknown): ActionBatcherOptions;
export type ActionSubmission = {
    /** Unique id (for example the tool call id); used by `complete`/`fail`/`abandon`. */
    id: string;
    action: EgressAction;
    /** Batching scope, for example the agent run. Windows and records are per scope. */
    scope?: string;
    /**
     * Explicit ordering dependencies: ids of actions this one must be released
     * after. Each makes a barrier. Must be declared by the host, never derived
     * from agent-controlled input (the egress mediator never sets it); the
     * batcher charges log2 C(m, d) + log2 d! regardless (see header).
     */
    dependsOn?: readonly string[];
    /**
     * Data-flow provenance: ids of earlier actions whose results this action's
     * input contains. Audit only; it does not make a barrier (see header).
     */
    dataFlowFrom?: readonly string[];
    /**
     * Set by the host for a side-effecting action whose exact observation is
     * not declared (a channel send whose channel declares none): it has no
     * key that may order it, so it is released after the window's sorted
     * block, in arrival order, as an ordering barrier, and its order is
     * charged to the capacity ledger like any barrier. Never collapsed.
     */
    afterWindow?: boolean;
    /** Resolved stage mode; `off` passes through, `audit` releases at once. */
    mode?: EgressMode;
    /** Ledger barrier order and out-of-set identities are charged to. */
    ledger?: CapacityLedger;
};
/** The outcome of the one request that left, as recorded for its repeats. */
export type RecordedOutcome = {
    ok: boolean;
    response: unknown;
};
/** Re-issue a recorded request through the tool's own path; null when it was skipped. */
export type RefreshFn = () => Promise<RecordedOutcome | null>;
export type ActionRelease = 
/**
 * Perform the action now. `position` is its index in the window's release
 * order. `tracked`: its outcome answers repeats, so report it with
 * `complete`/`fail` (or `abandon` if it never executed).
 */
{
    outcome: "execute";
    key: string;
    position: number;
    windowSize: number;
    tracked: boolean;
}
/**
 * An identical idempotent action was released instead (this window, or one
 * still in flight); reuse its outcome. Resolves to undefined when that
 * action never executed (blocked downstream).
 */
 | {
    outcome: "collapsed";
    key: string;
    leaderId: string;
    response: Promise<RecordedOutcome | undefined>;
}
/** Answered from the recorded outcome of the identical request, error included. */
 | {
    outcome: "cached";
    key: string;
    ok: boolean;
    response: unknown;
}
/** Not released (capacity ledger, budget, padding undeliverable, or repeat state dropped). */
 | {
    outcome: "blocked";
    key: string;
    reason: string;
};
export type ActionBatcherDeps = {
    now?: () => number;
    setTimer?: (fn: () => void, ms: number) => unknown;
    clearTimer?: (handle: unknown) => void;
    /** Delay primitive for budget holds. */
    sleep?: (ms: number) => Promise<void>;
    /**
     * Uniform integer in [min, max) for the refresh spacing, for every scope.
     * Tests inject a seeded source here. By default each scope has its own
     * stream keyed by a per-scope seed (`refresh-entropy.ts`: the host CSPRNG,
     * with optional extra entropy from the hardware root mixed in). It is only
     * ever called with the internal interval bounds; nothing the agent controls
     * reaches it.
     */
    randomInt?: (min: number, max: number) => number;
    /** Developer/test override of the internal refresh tuning. */
    refresh?: Partial<RefreshTuning>;
    /** Developer/test override of a scope's seed derivation (see `refresh-entropy.ts`). */
    scopeSeed?: (scope: string) => Promise<Uint8Array>;
    /**
     * Request client padding goes through. Defaults to the client the padded
     * tool published (`getToolRequestClient(PADDING_TOOL)`), looked up per window.
     */
    paddingClient?: () => ToolRequestClient | null;
    /** How long a lockstep window waits for a released real GET to reach its slot. */
    issuedTimeoutMs?: number;
    audit?: (scope: string, finding: Finding) => void;
    /**
     * Directory for spill files (outcomes moved out of memory); null disables
     * spilling. Default: a private directory under the OS temp directory,
     * created on first use.
     */
    spillDir?: string | null;
};
export type ActionBatcher = {
    readonly options: ActionBatcherOptions;
    submit(submission: ActionSubmission): Promise<ActionRelease>;
    /**
     * Record a released action's result: answers its repeats. `bytes` sizes
     * the record. `refresh` re-issues the identical request through the tool's
     * own path and returns the new outcome (null: skipped); with it the record
     * is refreshed on the batcher's fixed schedule.
     */
    complete(id: string, response: unknown, bytes?: number, refresh?: RefreshFn): void;
    /** Record that a released action failed: its repeats get the same failure until a refresh. */
    fail(id: string, error?: unknown, bytes?: number, refresh?: RefreshFn): void;
    /** The scope (agent run) ended: drop its records and stop its refreshes. */
    endScope(scope: string): void;
    /** Run one refresh tick now (the batcher's own timer calls this on its grid). */
    refreshTick(): Promise<void>;
    /** A released action never executed (blocked downstream): forget it as if never sent. */
    abandon(id: string): void;
    /**
     * A side-effecting action released without batching (a tool whose requests
     * are chosen at run time, such as a browser action or a network shell
     * command): it is not ordered or collapsed, but every origin its parameters
     * name may have been written, so their records are cleared now and again
     * when it settles (`complete`/`fail`/`abandon` with the same id).
     */
    noteUnbatched(submission: Pick<ActionSubmission, "id" | "action" | "scope">): void;
    /** Close the open window(s) now. */
    flush(scope?: string): void;
    /** Actions buffered in open windows. */
    pending(scope?: string): number;
    /** Close every window and drop all state. */
    dispose(): void;
    /**
     * Kept for API compatibility; always null. A dummy that fails in flight
     * fails as a real request would, so it no longer latches padding closed.
     */
    paddingFault(): string | null;
};
/** Tool whose request client carries padding (its calls are plain GETs). */
export declare const PADDING_TOOL = "web_fetch";
/**
 * Upper bound on the identity information of one request outside the padding
 * set: 9 bits per byte of its wire form (a prefix-free code for any byte
 * string) plus one continuation bit.
 */
export declare function outsideSetBits(action: EgressAction): number;
/**
 * Origins whose recorded reads an action may change, so must re-open:
 *   - an HTTP request with an unsafe method: its own origin;
 *   - a side-effecting action whose target the batcher cannot see (a send,
 *     or a tool that is not read-only, such as a browser or a network shell
 *     command): every HTTP origin its parameters name;
 *   - a read, or a local file write: none (it cannot change a remote origin).
 */
/** Refusal text for a tool call that has no declared observation. */
export declare function unmappedToolReason(toolName: string): string;
export declare function createActionBatcher(options?: ActionBatcherOptions, deps?: ActionBatcherDeps): ActionBatcher;
/** Register the action batcher. Returns an unregister function. */
export declare function registerActionBatcher(batcher: ActionBatcher): () => void;
/** The registered action batcher, or null. */
export declare function getActionBatcher(): ActionBatcher | null;
/** Test-only: drop the registered batcher. */
export declare function resetActionBatcher(): void;
