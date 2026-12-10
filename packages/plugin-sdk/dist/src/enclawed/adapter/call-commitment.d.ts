import type { Outcome } from "./types.js";
export declare const CALL_COMMITMENT_DOMAIN = "enclawed.call-commitment.v1";
export declare const CALL_COMMITMENT_VERSION = 1;
/** What the engine knows about the call it decided (the adapter's committer adds the session's part). */
export type CallCommitmentCall = Readonly<{
    callId: string;
    tool: string;
    inputDigest: string | null;
    decision: Outcome;
    answered: Outcome;
    codes: readonly string[];
    reversible: boolean | null;
    policyIds: readonly string[];
    approvalRoute: string;
    /** Who answered an ask: Enclawed's own prompt, the host's prompt, or nobody. */
    approvedBy: "enclawed-prompt" | "host-prompt" | null;
}>;
/** The session's part, assigned by whoever holds the device (the launcher), never by the deciding process. */
export type CallCommitmentSession = Readonly<{
    sessionNonce: string;
    seq: number;
    policyDigest: string;
    measurementDigest: string;
    /** sha256 (hex) of the previous call's signature (canonical JSON), null for the first call. */
    previous: string | null;
}>;
export type CallCommitmentFields = CallCommitmentCall & CallCommitmentSession;
/**
 * What a committed call carries into its audit record: the session's part,
 * the commitment (hex) and the device's signature over it (opaque to the kit:
 * the adapter's device answer, checked by the adapter's `checkSignature`).
 */
export type CommitmentEvidence = Readonly<CallCommitmentSession & {
    v: 1;
    commitment: string;
    signature: unknown;
}>;
/** The adapter's committer: sends the call to the device holder and returns the signed evidence (or throws). */
export type CallCommitter = (call: CallCommitmentCall) => Promise<CommitmentEvidence>;
export declare class CommitmentFieldError extends Error {
}
/** Check and copy the fields (unknown input from a socket or a log). Throws CommitmentFieldError. */
export declare function commitmentFields(v: unknown): CallCommitmentFields;
/** The exact bytes the commitment hashes (exported for test vectors and other implementations). */
export declare function encodeCallCommitment(input: CallCommitmentFields): Buffer;
/** The commitment: SHA-256 (hex) of the encoding. This is the 32-byte nonce the device signs. */
export declare function callCommitment(fields: CallCommitmentFields): string;
/** What the next call's `previous` names: sha256 (hex) of a signature's canonical JSON. */
export declare function signatureLink(signature: unknown): string;
/**
 * Check that `evidence` commits to exactly `call`: the commitment recomputed
 * from the call and the evidence's session part equals the one signed.
 * null when it does, else why not. (The signature itself is the adapter's.)
 */
export declare function evidenceCovers(call: CallCommitmentCall, evidence: unknown): string | null;
/** The effective policy (and the adapter's options) in canonical plain form: sets as sorted lists. */
export declare function canonicalPolicy(policy: unknown, options?: unknown): Record<string, unknown>;
/** sha256 (hex) of the canonical policy: what is approved at launch and committed per call. */
export declare function policyDigestOf(canonical: Record<string, unknown>): string;
export type ReplayIssue = Readonly<{
    code: "decision-mismatch";
    detail: string;
}>;
/**
 * Re-derive, from the recorded policy (canonical form), what it allows for a
 * committed call, and compare with what was decided and answered. Only the
 * policy's own rules are re-derived (the allowlist, pre-approved irreversible
 * tools, who may answer an ask); see the header for what is attested instead.
 * null when consistent.
 */
export declare function replayDecision(canonical: Record<string, unknown>, call: CallCommitmentCall): ReplayIssue | null;
export declare const POLICY_TRANSITION_DOMAIN = "enclawed.policy-transition.v1";
/**
 * A policy change the person approved on the device mid-session: from the
 * digest the calls so far were committed under to the new one, at a position
 * in the chain (the next call's sequence number and the link of the last
 * call's signature, null before the first call). The device signs the
 * transition's commitment with the purpose policy-change (activateSession's
 * purpose), never a call's: the adapter's `checkTransitionSignature` checks
 * that purpose. Every later call commits to `toDigest`.
 */
export type PolicyTransitionFields = Readonly<{
    sessionNonce: string;
    atSeq: number;
    previous: string | null;
    fromDigest: string;
    toDigest: string;
}>;
/** What the adapter writes into the session's log at the transition (`policyTransition` of a record). */
export type PolicyTransitionRecord = Readonly<PolicyTransitionFields & {
    v: 1;
    purpose: "policy-change";
    commitment: string;
    signature: unknown;
    /** The new effective policy's canonical form (to replay later decisions), when recorded. */
    policy?: Record<string, unknown> | null;
}>;
/** The exact bytes a policy transition's commitment hashes. */
export declare function encodePolicyTransition(input: PolicyTransitionFields): Buffer;
/**
 * The commitment (hex SHA-256) the device signs, with the purpose
 * policy-change, when the person approves a policy change mid-session. The
 * adapter then writes `policyTransitionRecord(...)` into the log before the
 * next call and commits every later call to `toDigest`.
 */
export declare function policyTransitionCommitment(fields: PolicyTransitionFields): string;
/** The record of an approved transition, as the session's log carries it. Throws CommitmentFieldError. */
export declare function policyTransitionRecord(fields: PolicyTransitionFields, signature: unknown, policy?: Record<string, unknown> | null): PolicyTransitionRecord;
/** What the launch recorded for the session's commitments. */
export type CommitmentLaunch = Readonly<{
    sessionNonce: string;
    /** The root was held: every call must be committed. */
    required: boolean;
    policyDigest: string;
    measurementDigest: string;
    /** The effective policy's canonical form, recorded at launch (to replay decisions). */
    policy: Record<string, unknown> | null;
}>;
/** One call record of the session (the audit payload of its pre-action record). */
export type CommittedRecord = Readonly<Record<string, unknown>>;
export type ChainIssueCode = "launch-policy-mismatch" | "uncommitted-call" | "malformed-commitment" | "commitment-mismatch" | "bad-signature" | "sequence-gap" | "chain-broken" | "foreign-session" | "policy-changed" | "bad-policy-transition" | "measurement-changed" | "decision-mismatch" | "end-mismatch";
export type ChainIssue = Readonly<{
    index: number;
    callId: string | null;
    code: ChainIssueCode;
    detail: string;
}>;
export type ChainVerdict = Readonly<{
    ok: boolean;
    committed: number;
    issues: readonly ChainIssue[];
}>;
/** The call part of a pre-action record, as the engine writes it (null when absent). */
export declare function recordCall(rec: CommittedRecord): CallCommitmentCall | null;
/**
 * Verify a session's committed calls, in log order. `checkSignature(commitment,
 * signature)` is the adapter's device check (null when the device signed this
 * commitment). `end`, when the session's end was recorded by the launcher: how
 * many calls it committed and the last signature's link.
 */
export declare function verifyCallChain(o: {
    launch: CommitmentLaunch;
    records: readonly CommittedRecord[];
    checkSignature: (commitment: string, signature: unknown) => string | null;
    /**
     * The adapter's check of a policy-change signature (null when the device
     * signed this commitment with the purpose policy-change). Absent: no policy
     * transition verifies, and a record carrying one is an issue.
     */
    checkTransitionSignature?: ((commitment: string, signature: unknown) => string | null) | null;
    end?: Readonly<{
        count: number;
        last: string | null;
    }> | null;
}): ChainVerdict;
