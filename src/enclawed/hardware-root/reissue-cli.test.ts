// `enclawed hardware-root reissue-recovery` in the open flavor: the host's side only (no
// device model here). Before any device is touched it refuses without an interactive terminal
// and while an operator private key is on this host; the request it sends carries exactly the
// set the operators authorized (their signatures over the set's digest), verifiers only, never
// a code; a malformed set or signature count is refused before anything is sent.
import { generateKeyPairSync, pbkdf2Sync, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, expect, it } from "vitest";
import {
  LT,
  RECOVERY_CODES_MAX,
  recoveryCodeSetDigest,
  recoveryCodeVerifiers,
  reissueRecoveryCodes,
  type RecoveryCodeSet,
} from "./device-latch.js";
import { hardwareRootReissueRecoveryCli, type ReissueAuditEvent } from "./reissue-cli.js";

const base = fs.mkdtempSync(path.join(os.tmpdir(), "hw-reissue-oss-"));
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

const io = (tty: boolean) => {
  const stdin = Object.assign(new PassThrough(), { isTTY: tty });
  const out = new PassThrough();
  const err = new PassThrough();
  let text = "";
  out.on("data", (d) => (text += String(d)));
  err.on("data", (d) => (text += String(d)));
  return { io: { out, err, stdin, stdoutIsTTY: tty }, text: () => text };
};

it("refuses without an interactive terminal, before any device is touched", async () => {
  const events: ReissueAuditEvent[] = [];
  const t = io(false);
  const code = await hardwareRootReissueRecoveryCli(
    { hidraw: "/nonexistent/hidraw", audit: (e) => void events.push(e) },
    t.io as never,
  );
  expect(code).toBe(1);
  expect(events.map((e) => [e.outcome, e.code])).toEqual([["refused", "no-tty"]]);
});

it("refuses while an operator private key is on this host, before any device is touched", async () => {
  const home = fs.mkdtempSync(path.join(base, "home-"));
  const k = generateKeyPairSync("ed25519");
  fs.writeFileSync(
    path.join(home, "operator.pem"),
    k.privateKey.export({ format: "pem", type: "pkcs8" }),
    { mode: 0o600 },
  );
  const events: ReissueAuditEvent[] = [];
  const t = io(true);
  const code = await hardwareRootReissueRecoveryCli(
    {
      hidraw: "/nonexistent/hidraw",
      env: { HOME: home },
      cwd: home,
      audit: (e) => void events.push(e),
    },
    t.io as never,
  );
  expect(code).toBe(1);
  expect(events).toHaveLength(1);
  expect(events[0].outcome).toBe("refused");
  expect(t.text()).toMatch(/offline machine/);
});

const setOf = (n: number): { set: RecoveryCodeSet; codes: Buffer[] } => {
  const codes = Array.from({ length: n }, () => randomBytes(16));
  const salt = randomBytes(16);
  return {
    codes,
    set: {
      epoch: 5,
      flags: 0,
      ts: 1_700_000_000n,
      iters: 300,
      salt,
      verifiers: recoveryCodeVerifiers(codes, salt, 300),
    },
  };
};

it("the request carries the authorized set's verifiers and the operators' signatures, never a code", async () => {
  const { set, codes } = setOf(8);
  // One-way verifiers: PBKDF2-HMAC-SHA3-256 of each code.
  expect(
    set.verifiers.subarray(0, 32).equals(pbkdf2Sync(codes[0], set.salt, 300, 32, "sha3-256")),
  ).toBe(true);
  const sent: { type: number; payload: Buffer }[] = [];
  const dev = {
    async request(type: number, _id: number, payload = Buffer.alloc(0)) {
      sent.push({ type, payload });
      const r = Buffer.alloc(6);
      r.writeUInt32LE(5, 1);
      r[5] = 8;
      return { payload: r };
    },
  };
  const nonce = randomBytes(16);
  const sigs = [randomBytes(64), randomBytes(64)];
  expect(await reissueRecoveryCodes(dev, nonce, set, sigs)).toEqual({ epoch: 5, count: 8 });
  expect(sent).toHaveLength(1);
  expect(sent[0].type).toBe(LT.REISSUE_RECOVERY);
  const p = sent[0].payload;
  expect(p.subarray(0, 16).equals(nonce)).toBe(true);
  expect(p.includes(set.verifiers)).toBe(true);
  expect(p.subarray(p.length - 128).equals(Buffer.concat(sigs))).toBe(true);
  for (const c of codes) {
    expect(p.includes(c)).toBe(false);
  }
  // The digest the operators sign covers the verifiers: another set is another digest.
  const other = { ...set, verifiers: Buffer.from(set.verifiers) };
  other.verifiers[0] ^= 1;
  expect(recoveryCodeSetDigest(other).equals(recoveryCodeSetDigest(set))).toBe(false);
  expect(recoveryCodeSetDigest({ ...set, epoch: 6 }).equals(recoveryCodeSetDigest(set))).toBe(
    false,
  );
});

it("a malformed set or signature list is refused before anything is sent", async () => {
  const sent: number[] = [];
  const dev = {
    async request(type: number) {
      sent.push(type);
      return { payload: Buffer.from([0, 0, 0, 0, 0, 0]) };
    },
  };
  const nonce = randomBytes(16);
  const good = setOf(2).set;
  for (const [set, sigs, n] of [
    [setOf(RECOVERY_CODES_MAX + 1).set, [randomBytes(64)], nonce],
    [{ ...good, salt: randomBytes(8) }, [randomBytes(64)], nonce],
    [good, [], nonce],
    [good, [randomBytes(63)], nonce],
    [good, Array.from({ length: 9 }, () => randomBytes(64)), nonce],
    [good, [randomBytes(64)], randomBytes(8)],
  ] as const) {
    await expect(
      reissueRecoveryCodes(dev, n as Buffer, set as RecoveryCodeSet, [...sigs] as Buffer[]),
    ).rejects.toThrow();
  }
  expect(sent).toEqual([]);
});
