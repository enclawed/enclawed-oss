// A fleet: when one unit of this host latches DIRTY (positive evidence), every other unit is
// latched too, each recording the originating unit and its reason (host side; the device's own
// halt is exercised by the device tests).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it } from "vitest";
import { HardwareRootFleet } from "./fleet.js";
import { HardwareRootGuard } from "./guard.js";

const base = fs.mkdtempSync(path.join(os.tmpdir(), "fleet-latch-"));
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

function guardFor(n: number, onHalt: (r: string) => void): HardwareRootGuard {
  const p = path.join(base, `g${n}.state`);
  fs.writeFileSync(
    p,
    JSON.stringify({
      status: "CLEAN",
      bound: { serial: `ENCLW-${n}`, pubkey: `${n}`.repeat(64), uid: `${n}`.repeat(24) },
    }),
  );
  return new HardwareRootGuard({ statePath: p, onHalt });
}

it("one unit latched: every other unit of the host is latched, naming it and its reason", () => {
  const fleet = Object.create(HardwareRootFleet.prototype) as HardwareRootFleet &
    Record<string, unknown>;
  const halts: string[] = [];
  Object.assign(fleet, {
    slots: [],
    notClean: 0,
    halted: null,
    onHalt: (r: string) => halts.push(r),
  });
  const slots = [0, 1, 2].map((i) => {
    const guard = guardFor(i, (r) =>
      (fleet as unknown as { memberHalted(i: number, r: string): void }).memberHalted(i, r),
    );
    return { index: i, serial: `ENCLW-${i}`, guard, halted: false, view: { serial: `ENCLW-${i}` } };
  });
  (fleet as unknown as { slots: unknown[] }).slots = slots;
  // Unit 1 latches on positive evidence (another key answered).
  (slots[1].guard as unknown as { markDirty(r: string): void }).markDirty(
    "device key changed -- device swapped",
  );
  expect(slots.map((s) => s.guard.status)).toEqual(["DIRTY", "DIRTY", "DIRTY"]);
  for (const i of [0, 2]) {
    const halt = slots[i].guard.history.find((h) => h.kind === "halt");
    expect(halt?.detail).toBe(
      "fleet: enclaweder ENCLW-1 latched (device key changed -- device swapped)",
    );
  }
  expect(halts).toHaveLength(3);
});
