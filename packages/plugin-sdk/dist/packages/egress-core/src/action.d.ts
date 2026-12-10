/** One outbound action, described in a chokepoint-independent way. */
/** One further HTTP request a call may send (for example a fallback provider). */
export type HttpRequestShape = {
    method: string;
    url: string;
    body?: string;
};
export type EgressAction = {
    type: "http";
    method: string;
    url: string;
    body?: string;
    /**
     * Declared read: the tool's owner declares that every request of this
     * call is safe to repeat (no side effect), whatever its method, for
     * example a search API queried by POST. Never inferred; only a declared
     * mapping sets it. It makes the call cacheable like a GET.
     */
    read?: boolean;
    /**
     * The request path the call leaves by, when it is not web_fetch's own
     * client (for example "web_search:brave"). Part of the key: different
     * clients send different requests (headers, credentials). Only requests
     * of web_fetch's client take part in lockstep issue slots.
     */
    client?: string;
    /** Further requests the call may send (fallbacks), in order. Part of the key. */
    also?: HttpRequestShape[];
}
/** A tool call with no declared observation: refused by the batcher in enforce mode. */
 | {
    type: "tool";
    toolName: string;
    params?: unknown;
}
/**
 * `identity`: the filesystem identity of the file when it already exists
 * (`dev:ino:birthtimeNs`). Every path that reaches the same file (a hard
 * link, a symbolic link) writes the same observation, so when it is present
 * it, not the path, keys the write and names its resource.
 */
 | {
    type: "file-write";
    path: string;
    content: string;
    identity?: string;
} | {
    type: "send";
    target: string;
    content: string;
};
/**
 * - `cacheable`: idempotent and side-effect free. Repeats collapse within a
 *   window and are answered from a short-TTL response cache across windows.
 * - `window-only`: idempotent with side effects. Repeats collapse within a
 *   window only; a later window re-issues the action.
 * - `never`: not known to be idempotent. Every repeat is released.
 */
export type ActionIdempotency = "cacheable" | "window-only" | "never";
/**
 * Capability class of a tool, as published by the host's tool capability map
 * (the open core's `src/enclawed/tool-capability-map.ts`).
 */
export type ToolCapabilityInfo = {
    capability: string;
    reversible: boolean;
    exemption?: string;
};
export type ToolCapabilityClassifier = (toolName: string) => ToolCapabilityInfo;
/** Install a tool capability classifier (the host does this at boot). */
export declare function setToolCapabilityClassifier(classify: ToolCapabilityClassifier | null): void;
/** Whether a tool capability classifier is installed. */
export declare function hasToolCapabilityClassifier(): boolean;
/** True when the HTTP method is safe to issue as padding (no side effects). */
export declare function isSafeHttpMethod(method: string): boolean;
/** Deterministic idempotency class of an action. */
export declare function classifyActionIdempotency(action: EgressAction): ActionIdempotency;
/**
 * The URL exactly as an HTTP client puts it on the wire (C1: key on the
 * request actually sent, not on the string the agent typed).
 *
 * WHATWG parsing already performs every normalization the client applies:
 * lower-case scheme and host, default port dropped, IDN to punycode, dot
 * segments resolved, `\` read as `/`, an empty path read as `/`, and
 * characters outside the URL code points percent-encoded. On top of that,
 * two parts of the string never reach the wire:
 *   - the fragment (`#...`): fetch never sends it;
 *   - an empty query (a bare `?`): fetch sends `pathname + search`, and
 *     `search` is "" for an empty query, so `/a?` and `/a` are the same
 *     request line.
 * Both are removed here. Nothing else is: percent-encoding case (`%2f` vs
 * `%2F`) and percent-encoded unreserved characters (`%41` vs `A`) are sent
 * as written, so they are different requests on the wire and stay different
 * keys (merging them would merge requests that differ on the wire). The
 * user-info part is kept as well: fetch refuses such URLs, so they never
 * leave, and must not be merged with one that does.
 *
 * Unparseable strings are returned trimmed: they are never sent.
 */
export declare function wireRequestUrl(raw: string): string;
/** Origin (scheme, host, port) of an HTTP URL, or null when it has none. */
export declare function httpOrigin(raw: string): string | null;
/**
 * Canonical encoding of an action: equal effects encode to equal strings.
 * HTTP methods are upper-cased and URLs reduced to the request that goes on
 * the wire (`wireRequestUrl`), tool names lower-cased, and structured
 * parameters key-sorted.
 */
export declare function canonicalActionEncoding(action: EgressAction): string;
/** SHA-256 hex of the canonical encoding: the batcher's sort and dedup key. */
export declare function actionKey(action: EgressAction): string;
/** Whether a tool's client would send a GET, from policy alone (nothing is sent). */
export type ToolRequestCheck = {
    ok: true;
} | {
    ok: false;
    reason: string;
};
export type ToolRequestClient = {
    /** Would the tool send this GET? Runs the tool's own SSRF/egress policy; sends nothing. */
    check(url: string): Promise<ToolRequestCheck>;
    /**
     * Perform the tool's whole request path for this URL exactly as a real
     * call does (same headers, SSRF guard, byte limit and cancel, error-body
     * limit, provider fallback), and discard the result. Resolves once the
     * request has been attempted, whatever the response; rejects only when the
     * tool refused it before anything could leave (for example an invalid URL),
     * which a real call of the same URL would hit identically.
     */
    send(url: string): Promise<void>;
};
/**
 * Called by a tool just before a real request leaves (`requestToolIssueSlot`).
 * A listener may return a promise: the request waits for it, which is how the
 * batcher holds real requests to their slot in a lockstep dispatch. A
 * rejected promise means the slot is gone; the tool must not send.
 */
export type ToolIssueListener = (toolName: string, url: string, callId?: string) => void | Promise<void>;
/** Install (or, with `null`, remove) a tool's request client. The host does this. */
export declare function setToolRequestClient(toolName: string, client: ToolRequestClient | null): void;
/** The request client a tool published, or null. */
export declare function getToolRequestClient(toolName: string): ToolRequestClient | null;
/** Listen for real requests a tool issues. Returns an unsubscribe function. */
export declare function onToolRequestIssued(listener: ToolIssueListener): () => void;
/**
 * A tool is about to send a real request: wait for its slot. Resolves when
 * the request may leave; rejects when it must not (its slot expired and a
 * substitute already went out). The host's web_fetch does this; tests and
 * the benchmark play the tool with it.
 */
export declare function requestToolIssueSlot(toolName: string, url: string, callId?: string): Promise<void>;
/** Report that a tool issued a real request without waiting for a slot. */
export declare function notifyToolRequestIssued(toolName: string, url: string, callId?: string): void;
/** A recorded tool-call outcome. `wire` is a tool-private record of its exchange. */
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
/** Execute, and record the outcome (and the wire exchange, if the tool can). */
{
    kind: "record";
    refresh?: boolean;
}
/** Do not send: reproduce this outcome (re-running the tool on its wire record when it can). */
 | {
    kind: "replay";
    outcome: ToolReplayOutcome;
};
/** One tool call's replay context, as the host's tool wrapper creates it. */
export type ToolReplayCall = {
    readonly toolName: string;
    readonly toolCallId: string;
    readonly runId?: string;
    /** The tool can re-run itself on a recorded wire exchange (web_fetch). */
    readonly wireReplay: boolean;
    directive?: ToolReplayDirective;
    /** Set by the wrapper when the tool's execute was entered. */
    executed: boolean;
    /** Set by the wrapper when execute settled. */
    outcome?: ToolReplayOutcome;
    /** Set by the wrapper on a recorded call: re-issue it, for the batcher's refresh. */
    rerun?: () => Promise<ToolReplayOutcome | null>;
    /**
     * Set by the host when it declares what this call produces outside the
     * tool (its observation): the action the call performs, computed from the
     * call's final parameters exactly as the tool resolves them, or null when
     * it cannot be determined. The batcher keys such a call on this, never on
     * its parameters (`toolCallObservation` in the egress mediator).
     */
    observe?: (params: Record<string, unknown>) => Promise<EgressAction | {
        type: "none";
    } | null>;
};
/** The replay context of the tool call running now, or undefined (no host support). */
export declare function currentToolReplayCall(): ToolReplayCall | undefined;
/** The URL of the outbound GET an action stands for, or null when it is not one. */
export declare function outboundGetUrl(action: EgressAction): string | null;
