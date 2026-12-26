/** Marks a tool that can re-run itself on a recorded wire exchange. */
export declare const TOOL_WIRE_REPLAY: unique symbol;
/**
 * A tool's own declaration of what a call produces outside it: a function
 * from the call's parameters to its observation (`ToolObservation`), or null
 * when it cannot be determined. Set on the tool object by the tool's owner,
 * which knows exactly what the tool sends; the wrapper puts it on each call's
 * replay context as `observe`. It must keep exactly what leaves the tool and
 * drop only what never does.
 */
export declare const TOOL_OBSERVATION: unique symbol;
export type ToolReplayOutcome = {
    ok: true;
    result: unknown;
    wire?: unknown;
} | {
    ok: false;
    error: unknown;
    wire?: unknown;
};
export type ToolReplayDirective = 
/** `refresh`: a batcher-scheduled re-issue of a recorded call (no issue slot). */
{
    kind: "record";
    refresh?: boolean;
} | {
    kind: "replay";
    outcome: ToolReplayOutcome;
};
export type ToolReplayCall = {
    readonly toolName: string;
    readonly toolCallId: string;
    readonly runId?: string;
    readonly wireReplay: boolean;
    directive?: ToolReplayDirective;
    executed: boolean;
    outcome?: ToolReplayOutcome;
    /** Set by a wire-replay tool while it records. */
    wire?: unknown;
    /**
     * Set by the wrapper on a recorded call: re-issue the identical call
     * through the tool's own path (same parameters) and return its new
     * outcome, or null when a gate halts it. The batcher's refresh uses it.
     */
    rerun?: () => Promise<ToolReplayOutcome | null>;
    /**
     * The host's declared observation of this call (`tool-observation.ts`):
     * the action it performs outside the tool, from its final parameters, or
     * null when that cannot be determined. The egress action batcher keys the
     * call on it; a batched tool with no declaration is refused, never keyed
     * on its parameters.
     */
    readonly observe?: (params: Record<string, unknown>) => Promise<ToolObservation | null>;
};
/** An observation, in the egress action shape (`@enclawed/egress-core` EgressAction). */
export type ToolObservation = {
    type: "http";
    method: string;
    url: string;
    body?: string;
} | {
    type: "file-write";
    path: string;
    content: string;
    identity?: string;
} | {
    type: "send";
    target: string;
    content: string;
}
/** The call sends nothing at all (it answers locally or fails before sending). */
 | {
    type: "none";
};
/** Run `fn` as one tool call's replay context. */
export declare function runInToolReplayContext<T>(call: ToolReplayCall, fn: () => Promise<T>): Promise<T>;
/** The replay context of the tool call running now, if any. */
export declare function currentToolReplayCall(): ToolReplayCall | undefined;
/**
 * The context of `toolCallId` for a wire-replay tool: what to do with its
 * network exchange. `replay` carries the recorded exchange; `record` asks the
 * tool to store it on the call (`call.wire`).
 */
export declare function wireReplayFor(toolName: string, toolCallId: string): {
    mode: "replay";
    wire: unknown;
} | {
    mode: "record";
    call: ToolReplayCall;
    refresh: boolean;
} | undefined;
/**
 * A recorded outcome the wrapper reproduces itself (no execute), or null when
 * the tool must run (no replay directive, or a wire replay the tool performs).
 */
export declare function resolveDirectReplay(call: ToolReplayCall): ToolReplayOutcome | null;
/** A copy of a recorded result, so a consumer mutating it cannot alter the record. */
export declare function cloneReplayResult<T>(value: T): T;
