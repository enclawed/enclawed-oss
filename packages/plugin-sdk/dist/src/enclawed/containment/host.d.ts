import type { EgressRunner } from "@enclawed/egress-core";
import { type ContainmentPlan } from "./plan.js";
import { type InFlightCall, type RelayEvent, type UpstreamTarget } from "./relay.js";
export type ContainmentSupport = Readonly<{
    ok: true;
}> | Readonly<{
    ok: false;
    code: "containment-unavailable";
    reason: string;
}>;
/** Can this host contain a process? Probed once (cached): the same nesting the real start uses. */
export declare function containmentSupport(platform?: NodeJS.Platform): ContainmentSupport;
/** For tests: forget the cached probe. */
export declare function resetContainmentSupportForTest(): void;
export declare class ContainmentUnavailableError extends Error {
    readonly reason: string;
    name: string;
    readonly code = "containment-unavailable";
    constructor(reason: string);
}
/** The message shown when a process that must be contained is not started. */
export declare function uncontainedRefusal(label: string, kind: ContainmentPlan["kind"], reason: string): string;
/** Remove placeholders left by containments whose process is gone (crash). */
export declare function sweepPlaceholders(stateDir: string): void;
export type ContainmentEvent = RelayEvent | Readonly<{
    type: "attempt" | "ready" | "notice" | "refused";
    [k: string]: unknown;
}>;
export type OpenContainmentOptions = Readonly<{
    /** Secret id -> value (from the host's credential store); never enters the container. */
    secretValues?: ReadonlyMap<string, string>;
    /** Enclawed's egress pipeline for outbound request bodies. */
    egressRunner?: EgressRunner | null;
    /** Where to connect for a destination (tests: a local stand-in). */
    upstream?: (host: string, port: number) => UpstreamTarget;
    /** Directory for the placeholder journal (Enclawed's own state dir). */
    stateDir: string;
    onEvent?: (event: ContainmentEvent) => void;
}>;
export type Containment = {
    /** Spawn this; stdio is passed through to the contained command. */
    readonly argv: readonly string[];
    readonly env: Readonly<Record<string, string>>;
    /** The handle a secret's variable carries inside (for audit and tests). */
    readonly handles: ReadonlyMap<string, string>;
    /**
     * Run one tool call: waits until no other call to this process is in
     * flight, puts `call` in flight while `run` runs, then ends it. Every
     * outbound request is bound to exactly that call. The way to call a
     * contained server.
     */
    runCall<T>(call: InFlightCall, run: () => Promise<T>): Promise<T>;
    /** The same, in two halves: resolves (with the function that ends the call) when the call is in flight. */
    acquireCall(call: InFlightCall): Promise<() => void>;
    /**
     * Put a call in flight at once. With two calls in flight their requests
     * cannot be attributed and are refused (call-ambiguous): use runCall.
     */
    beginCall(call: InFlightCall): void;
    endCall(callId: string): void;
    /**
     * Let the contained process write `path`, a file the contained git left
     * conflicted (reported as containment-repo-config-changed, state
     * "conflicted"), once a person approved the resolution. The write is
     * reported again (state "resolved") for admission and the approval then
     * ends. Throws for any other path.
     */
    approveRepoConfigWrite(path: string): void;
    revokeRepoConfigWrite(path: string): void;
    close(): Promise<void>;
};
export declare function openContainment(plan: ContainmentPlan, opts: OpenContainmentOptions): Promise<Containment>;
