// A keepalive that gets no answer (a loaded host) is never a lost session: the host does not
// call it lost (and so never halts the device for it); only a definite refusal is a loss.
import { afterEach, expect, it, vi } from "vitest";
import { DeviceLatchError, LatchSession } from "./device-latch.js";
import { DeviceTransientError } from "./enclaweder-hid.js";

afterEach(() => vi.useRealTimers());

/** A session over a device whose every request fails with `err` (the constructor is private). */
function sessionFailing(err: () => Error): LatchSession {
  const dev = {
    async request(): Promise<never> {
      throw err();
    },
  };
  const Ctor = LatchSession as unknown as new (
    d: unknown,
    k: Buffer,
    sid: bigint,
    uid: Buffer,
  ) => LatchSession;
  return new Ctor(dev, Buffer.alloc(32, 1), 7n, Buffer.alloc(12, 2));
}

it("keepalives unanswered for many renewals in a row: the session is not called lost", async () => {
  vi.useFakeTimers();
  const s = sessionFailing(
    () => new DeviceTransientError("no-answer", "the device did not answer"),
  );
  const lost: Error[] = [];
  s.startKeepalive(1_000, (e) => lost.push(e));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(lost).toEqual([]);
  expect(s.isOpen).toBe(true);
  s.closeSync();
});

it("attack: a definite refusal is a lost session at once", async () => {
  vi.useFakeTimers();
  const s = sessionFailing(() => new DeviceLatchError("LATCH_KEEPALIVE", "locked"));
  const lost: Error[] = [];
  s.startKeepalive(1_000, (e) => lost.push(e));
  await vi.advanceTimersByTimeAsync(1_500);
  expect(lost.length).toBe(1);
  s.closeSync();
});
