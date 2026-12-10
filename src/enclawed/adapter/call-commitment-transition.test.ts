// A policy change the person approves on the device mid-session: a signed
// (purpose policy-change) transition binds the old policy digest to the new
// one at a position in the chain; later calls commit to the new digest.
// Unsigned, forged, misplaced or reordered transitions fail verification.

import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  type CallCommitmentCall,
  type CommitmentLaunch,
  callCommitment,
  canonicalPolicy,
  policyDigestOf,
  policyTransitionCommitment,
  policyTransitionRecord,
  signatureLink,
  verifyCallChain,
} from "./call-commitment.js";

// Device stand-ins: one key per purpose (the device's verdict names its purpose).
const CALL_KEY = Buffer.alloc(32, 7);
const CHANGE_KEY = Buffer.alloc(32, 9);
const mac = (k: Buffer, c: string) => ({ sig: createHmac("sha256", k).update(c).digest("hex") });
const check = (c: string, s: unknown) =>
  (s as { sig?: string })?.sig === mac(CALL_KEY, c).sig ? null : "the device did not sign this";
const checkChange = (c: string, s: unknown) =>
  (s as { sig?: string })?.sig === mac(CHANGE_KEY, c).sig
    ? null
    : "the device did not approve this policy change";

const oldPolicy = canonicalPolicy({ enforceAllowlists: true, allowedTools: new Set(["read"]) });
const newPolicy = canonicalPolicy({
  enforceAllowlists: true,
  allowedTools: new Set(["read", "bash"]),
});
const OLD = policyDigestOf(oldPolicy);
const NEW = policyDigestOf(newPolicy);
const NONCE = "ab".repeat(16);
const launch: CommitmentLaunch = {
  sessionNonce: NONCE,
  required: true,
  policyDigest: OLD,
  measurementDigest: "cd".repeat(32),
  policy: oldPolicy,
};
const call = (id: string, tool = "Read", ids = ["read"]): CallCommitmentCall => ({
  callId: id,
  tool,
  inputDigest: "11".repeat(32),
  decision: "allow",
  answered: "allow",
  codes: ["read-only"],
  reversible: true,
  policyIds: ids,
  approvalRoute: "person",
  approvedBy: null,
});

/** A genuine launcher: two calls under the old policy, an approved change, two under the new. */
function session(o: { changeKey?: Buffer; laterDigest?: string } = {}) {
  let previous: string | null = null;
  let digest = OLD;
  const out: Record<string, unknown>[] = [];
  const commit = (c: CallCommitmentCall, seq: number) => {
    const part = {
      sessionNonce: NONCE,
      seq,
      policyDigest: digest,
      measurementDigest: launch.measurementDigest,
      previous,
    };
    const commitment = callCommitment({ ...c, ...part });
    const signature = mac(CALL_KEY, commitment);
    previous = signatureLink(signature);
    out.push({
      callId: c.callId,
      answered: c.answered,
      commitmentCall: c,
      commitment: { v: 1, ...part, commitment, signature },
    });
  };
  commit(call("c1"), 0);
  commit(call("c2"), 1);
  const fields = { sessionNonce: NONCE, atSeq: 2, previous, fromDigest: OLD, toDigest: NEW };
  const sig = mac(o.changeKey ?? CHANGE_KEY, policyTransitionCommitment(fields));
  out.push({ policyTransition: policyTransitionRecord(fields, sig, newPolicy) });
  digest = o.laterDigest ?? NEW;
  commit(call("c3", "Bash", ["bash"]), 2);
  commit(call("c4"), 3);
  return out;
}
const verify = (records: readonly Record<string, unknown>[], withChange = true) =>
  verifyCallChain({
    launch,
    records,
    checkSignature: check,
    ...(withChange ? { checkTransitionSignature: checkChange } : {}),
  });
const codes = (v: ReturnType<typeof verify>) => v.issues.map((i) => i.code);

describe("a device-approved policy change mid-session", () => {
  it("verifies, and later calls are replayed under the new policy", () => {
    const v = verify(session());
    expect(v.issues).toEqual([]);
    expect(v.committed).toBe(4);
  });
  it("without the transition, a later call under the new digest is a policy change", () => {
    const recs = session().filter((r) => !("policyTransition" in r));
    expect(codes(verify(recs))).toContain("policy-changed");
  });
  it("attack: unsigned, signed for a call, forged or with no check given fails", () => {
    const recs = session();
    const t = recs[2].policyTransition as Record<string, unknown>;
    // Unsigned.
    expect(
      codes(
        verify([
          ...recs.slice(0, 2),
          { policyTransition: { ...t, signature: null } },
          ...recs.slice(3),
        ]),
      ),
    ).toContain("bad-policy-transition");
    // Signed by the call purpose (a call's signature over the transition's commitment).
    expect(codes(verify(session({ changeKey: CALL_KEY })))).toContain("bad-policy-transition");
    // Another target digest than the one signed.
    expect(
      codes(
        verify([
          ...recs.slice(0, 2),
          { policyTransition: { ...t, toDigest: "ee".repeat(32) } },
          ...recs.slice(3),
        ]),
      ),
    ).toContain("bad-policy-transition");
    // No check of a policy change given: nothing verifies it.
    expect(codes(verify(recs, false))).toContain("bad-policy-transition");
    // The recorded new policy swapped for another.
    expect(
      codes(
        verify([
          ...recs.slice(0, 2),
          { policyTransition: { ...t, policy: canonicalPolicy({ enforceAllowlists: false }) } },
          ...recs.slice(3),
        ]),
      ),
    ).toContain("bad-policy-transition");
  });
  it("attack: a transition moved to another place, or replayed, fails", () => {
    const recs = session();
    // Moved before the first call (it was bound to call 2).
    expect(codes(verify([recs[2], recs[0], recs[1], recs[3], recs[4]]))).toContain(
      "bad-policy-transition",
    );
    // Moved after a later call.
    expect(codes(verify([recs[0], recs[1], recs[3], recs[2], recs[4]]))).toEqual(
      expect.arrayContaining(["policy-changed", "bad-policy-transition"]),
    );
    // Replayed a second time: it starts from a policy no longer in effect.
    expect(codes(verify([...recs.slice(0, 3), recs[2], ...recs.slice(3)]))).toContain(
      "bad-policy-transition",
    );
    // A transition of another session.
    const other = recs[2].policyTransition as Record<string, unknown>;
    expect(
      codes(
        verify([
          ...recs.slice(0, 2),
          { policyTransition: { ...other, sessionNonce: "ef".repeat(16) } },
          ...recs.slice(3),
        ]),
      ),
    ).toContain("bad-policy-transition");
  });
  it("attack: a later call committed to yet another digest still fails", () => {
    expect(codes(verify(session({ laterDigest: "ee".repeat(32) })))).toContain("policy-changed");
  });
  it("refuses a transition that changes nothing", () => {
    expect(() =>
      policyTransitionCommitment({
        sessionNonce: NONCE,
        atSeq: 0,
        previous: null,
        fromDigest: OLD,
        toDigest: OLD,
      }),
    ).toThrow();
  });
});
