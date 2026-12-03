// `hardware-root status` names the unused recovery-code numbers (as printed on the paper copy)
// only when this computer knows the whole current set: it issued that set (its size) and every
// code spent since was spent here. Otherwise it gives only the device's count.
import { expect, it } from "vitest";
import type { DeviceLatchState } from "./device-latch.js";
import {
  diagnoseHardwareRoot,
  renderHardwareRootDiagnosis,
  type StatusDeviceInput,
} from "./status-report.js";

const UID = "a0a1a2a3a4a5a6a7a8a9aaab";
const PUB = "11".repeat(32);
const latch = (over: Partial<DeviceLatchState>): DeviceLatchState =>
  ({
    state: "CLEAR",
    reason: 0,
    reasonText: "none",
    hostCode: 0,
    flags: 0x02,
    operatorAuthority: false,
    factorsValid: true,
    twoFactorLocked: false,
    armed: false,
    sessionLive: false,
    custodyHandedOver: false,
    codesLeft: 3,
    failedAttempts: 0,
    lastEvent: 0,
    seq: 4n,
    setSeq: 0n,
    sid: 0n,
    sinceMs: null,
    codeEpoch: 3,
    custody: 0,
    codeWaitMs: 0,
    factorKind: "authenticator-app",
    uid: Buffer.from(UID, "hex"),
    ...over,
  }) as DeviceLatchState;
const device = (l: DeviceLatchState): StatusDeviceInput => ({
  path: "/dev/hidraw3",
  serial: `ENCLW-${UID.toUpperCase()}`,
  uid: UID,
  pubkey: PUB,
  state: 3,
  cert: "valid",
  sku: "base",
  keyProof: true,
  latch: l,
  latchError: null,
  latchErrorCode: null,
  failures: { total: 0n, pending: 0, entries: [] },
  custody: null,
});
const host = (recoveryCodes: unknown) => ({
  path: "/x/.enclawed-hw-root.state",
  status: "CLEAN",
  bound: { uid: UID, pubkey: PUB, serial: `ENCLW-${UID.toUpperCase()}` },
  dirty: null,
  recoveryCodes,
});
const run = (l: DeviceLatchState, rc: unknown) => {
  const dx = diagnoseHardwareRoot({
    hostLatches: [host(rc) as never],
    owner: null,
    devices: [device(l)],
  });
  return { rec: dx.devices[0].recovery, text: renderHardwareRootDiagnosis(dx) };
};

it("a set this computer issued, every spent code spent here: the unused numbers", () => {
  const { rec, text } = run(latch({}), { epoch: 3, count: 8, used: [1, 2, 3, 4, 5] });
  expect(rec?.unusedNumbers).toEqual([6, 7, 8]);
  expect(text).toContain("3 recovery code(s) left (numbers 6, 7, 8)");
});

it("otherwise only the count: another set, a size not known here, or a code spent elsewhere", () => {
  for (const rc of [
    { epoch: 2, count: 8, used: [1, 2, 3, 4, 5] },
    { epoch: 3, count: null, used: [1, 2, 3, 4, 5] },
    { epoch: 3, count: 8, used: [1, 2, 3, 4] },
    { epoch: 3, count: 8, used: "1,2,3,4,5" },
    null,
  ]) {
    const { rec, text } = run(latch({}), rc);
    expect(rec?.unusedNumbers, JSON.stringify(rc)).toBeNull();
    expect(text).toContain("3 recovery code(s) left");
    expect(text).not.toContain("numbers");
  }
});
