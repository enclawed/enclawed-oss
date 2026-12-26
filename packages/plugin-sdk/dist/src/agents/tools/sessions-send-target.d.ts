import type { EnclawedConfig } from "../../config/types.enclawed.js";
import { callGateway } from "../../gateway/call.js";
import { type GatewayMessageChannel } from "../../utils/message-channel.js";
import type { ToolObservation } from "../tool-replay.js";
import { resolveSessionToolContext } from "./sessions-helpers.js";
type GatewayCaller = typeof callGateway;
export type SessionsSendToolOptions = {
    agentSessionKey?: string;
    agentChannel?: GatewayMessageChannel;
    sandboxed?: boolean;
    config?: EnclawedConfig;
    callGateway?: GatewayCaller;
};
export type SessionsSendTarget = {
    ok: true;
    /** The key execute sends to the gateway (as resolved, not store-canonical). */
    key: string;
    /** The name the prompts and the result use for the target. */
    displayKey: string;
    /** The gateway's session store key: the session that receives the message. */
    canonicalKey: string;
} | {
    ok: false;
    status: "error" | "forbidden";
    error: string;
    /** Present when the failure names the resolved target. */
    sessionKey?: string;
};
/**
 * Resolve the session a sessions_send call targets, exactly as execute does:
 * sessionKey or label (+ agentId), sessionId inputs, the `main`/`current`
 * aliases, sandbox (spawned-only) restrictions, the agent-to-agent policy and
 * the session visibility guard. A failure here means execute sends nothing.
 */
export declare function resolveSessionsSendTarget(params: Record<string, unknown>, opts: SessionsSendToolOptions | undefined, ctx: ReturnType<typeof resolveSessionToolContext>): Promise<SessionsSendTarget>;
/** `timeoutSeconds` as execute uses it: floored, at least 0, 30 when absent. */
export declare function resolveSessionsSendTimeoutSeconds(params: Record<string, unknown>): number;
/** The gateway `agent` request execute sends, without its per-call idempotency key. */
export declare function buildSessionsSendRequest(params: {
    message: string;
    target: Extract<SessionsSendTarget, {
        ok: true;
    }>;
    opts: SessionsSendToolOptions | undefined;
}): {
    message: string;
    sessionKey: string;
    deliver: boolean;
    channel: "webchat";
    lane: import("../../process/lanes.ts").CommandLane;
    extraSystemPrompt: string;
    inputProvenance: {
        kind: string;
        sourceSessionKey: string | undefined;
        sourceChannel: (string & {
            readonly __enclawedChannelIdBrand?: never;
        }) | undefined;
        sourceTool: string;
    };
};
/**
 * The observation of a sessions_send call: `{ type: "send", target, content }`.
 *
 * target: the gateway's session store key of the receiving session
 * (`resolveSessionStoreKey`, the key the gateway's `agent` method files the
 * run under), so sessionKey vs label, sessionId vs key, `main` vs the
 * configured main key, `current` vs the requester's own key and surrounding
 * whitespace all name one target.
 *
 * content: the canonical (key-sorted) JSON of
 *   - `request`: the gateway `agent` request exactly as execute sends it,
 *     minus the random idempotency key (a fresh UUID per call that only
 *     de-duplicates transport retries; the receiving session never sees
 *     it). It carries the message as delivered (trimmed by readStringParam),
 *     the system-prompt context the receiver reads (requester session and
 *     channel, and the target's display name), the input provenance, and the
 *     resolved key spelling. The spelling stays because it leaves: the
 *     context line names the target by it (`main` and `agent:main:main` are
 *     one session but give the receiver different text), and the follow-up
 *     flow compares it with the requester key and derives the announce
 *     target from it.
 *   - `followUp.timeoutSeconds`, normalized as execute does (floor, at least
 *     0, default 30). It does not only bound the sender's wait; it changes
 *     what is sent afterwards:
 *       0   fire and forget. No baseline read; the follow-up flow waits up to
 *           30 s for the run, then runs the ping-pong and announce steps with
 *           30 s step timeouts.
 *       T>0 the call waits T s. If the run does not finish in time (or
 *           fails) no follow-up is sent at all: no ping-pong into the
 *           requester's session, no announce step into the target session,
 *           no post to the target's channel. Otherwise the flow runs with
 *           step timeouts of min(T, 60) s, which decide whether each reply
 *           arrives and so whether the exchange continues and is announced.
 *     So every normalized value can change the follow-up messages; none are
 *     merged. The 10 s gateway transport timeouts are constants.
 *   - `followUp.maxPingPongTurns` (config `session.agentToAgent`), which
 *     bounds the follow-up exchange.
 *
 * What cannot be in the key: the follow-up messages' text (ping-pong turns,
 * the announce prompt, the channel post) is the agents' replies, produced at
 * run time by the receiving and requesting sessions, not chosen by the
 * call's parameters. Everything the caller chooses is in the key, so two
 * calls with one key differ only in what other agents answer; keying on it
 * never merges calls whose caller-chosen sends differ.
 *
 * Never null: every call execute accepts sends the request. Throws where
 * execute fails before sending (missing message, both sessionKey and label,
 * an unresolvable or forbidden target).
 */
export declare function observeSessionsSend(params: Record<string, unknown>, opts: SessionsSendToolOptions | undefined): Promise<ToolObservation>;
export {};
