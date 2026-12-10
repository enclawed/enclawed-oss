import { approvalCode, type ApprovalEffect } from "./approval-effect.js";
import type { ReasonCode, ApprovalAnswer, ApprovalRequest, Outcome } from "./types.js";
export { approvalCode };
/**
 * How long a person has to answer an approval prompt. An internal constant,
 * never a setting: an unanswered question denies, so a longer timeout only
 * widens the window in which a call waits on an unattended terminal.
 */
export declare const APPROVAL_TIMEOUT_MS: number;
/** @deprecated the same constant under its earlier name. */
export declare const DEFAULT_APPROVAL_TTL_MS: number;
/** What the host's pre-tool hook timeout must exceed the approval timeout by (the hook waits for the answer). */
export declare const APPROVAL_HOOK_MARGIN_S = 30;
/** Path keys whose value a host may rewrite to an absolute form before the hook sees it. */
export declare const PATH_KEYS: readonly string[];
export type CallBinding = Readonly<{
    /** key -> SHA-256 of the canonical JSON of its value. */
    keys: Readonly<Record<string, string>>;
    /** The raw value of the path keys (capped), for the absolute-form comparison. */
    paths: Readonly<Record<string, string>>;
}>;
/** What a decision is bound to: a digest per top-level key, and the raw path keys. */
export declare function bindingOf(params: unknown): CallBinding;
/** One digest over the tool and the whole input: what an approval is for. */
export declare function callDigest(tool: string, params: unknown): string;
export type BindingCheck = {
    ok: true;
} | {
    ok: false;
    code: "tool-name-mismatch" | "tool-input-mismatch";
    reason: string;
};
/**
 * Does a reported decision match the call the transcript shows? Every key the
 * transcript's input has must be in the decided input with an equal value; a
 * path key may instead be the absolute form of the transcript's path. Extra
 * keys in the decided input are allowed (hosts add derived fields).
 */
export declare function bindingMatches(reported: {
    tool: string | null;
    binding: CallBinding | null;
}, seen: {
    name: string | null;
    input: unknown;
    cwd?: string | null;
}, ctx?: {
    cwd?: string | null;
    home?: string | null;
}): BindingCheck;
export type ApprovalVerdict = Readonly<{
    approved: boolean;
    code: "approved" | "unknown-request" | "already-answered" | "expired" | "no-answer" | "wrong-code" | "other-call" | "other-tool" | "input-changed";
    reason: string;
}>;
/**
 * The approvals of one session: each request is answered at most once, by
 * its code, for the call it was issued for, before it expires.
 */
export declare class ApprovalLedger {
    private readonly opts;
    private readonly open;
    private readonly answered;
    constructor(opts?: {
        now?: () => number;
        code?: () => string;
    });
    /**
     * Issue a request for a call the engine decided "ask". The answer is
     * derived from the call's effect (./approval-effect.ts): the word of what it
     * acts on, then a random code; with no effect given, the tool is what it
     * acts on.
     */
    request(call: {
        callId: string | null;
        tool: string;
        params: unknown;
        reason: string;
        effect?: ApprovalEffect | null;
        codes?: readonly ReasonCode[];
    }): ApprovalRequest;
    /** Check an answer. The request is spent whatever the verdict (one try per prompt). */
    answer(a: ApprovalAnswer): ApprovalVerdict;
    /** Requests still waiting for an answer. */
    pending(): ApprovalRequest[];
}
/**
 * The pre-tool hook timeout the adapter writes into the host's settings when
 * the hook waits for the launcher's prompt: at least the host's own minimum,
 * and longer than the approval timeout, so the prompt's deny (not the host's
 * hook timeout) ends an unanswered question.
 */
export declare function approvalHookTimeoutS(hostMinimumS: number): number;
/** What the adapter's prompt read: the typed text, or null with why nothing was read. */
export type PromptRead = Readonly<{
    answer: string | null;
    reason?: string;
}>;
export type TimedApproval = Readonly<{
    approved: boolean;
    code: "approved" | "timeout" | "no-answer" | "wrong-code" | "prompt-failed";
    reason: string;
}>;
/**
 * Ask once, with the kit's timeout: only `code` (trimmed, any case) approves;
 * no answer within APPROVAL_TIMEOUT_MS, no terminal, a prompt that throws, or
 * any other text denies. A late answer never approves: the verdict is final at
 * the deadline. `read` is the adapter's prompt (it gets an AbortSignal that
 * fires at the deadline so it can close its terminal). `setTimer` is a seam
 * for tests; it gets the constant's milliseconds.
 */
export declare function askWithinTimeout(o: {
    code: string;
    read: (signal: AbortSignal) => Promise<PromptRead>;
    setTimer?: (fn: () => void, ms: number) => () => void;
}): Promise<TimedApproval>;
/**
 * Did a call that ran break the decision made for it? null: no; "wait": not
 * decidable yet; otherwise what it ran against. `final` turns "wait" into a
 * verdict (the session is ending).
 */
export declare function decisionViolation(decision: Outcome | null, o: {
    approvalByEnclawedPrompt: boolean;
    approved?: boolean;
    personReachable: boolean;
    final?: boolean;
}): null | "wait" | "deny" | "ask" | "ask-without-person" | "no-decision";
