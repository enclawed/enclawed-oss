import { mkdtempSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sealedSize } from "./history-seal.js";
import { HistoryStore } from "./history-store.js";
import { tightenPolicy } from "./policy-tighten.js";
import { DEFAULT_HISTORY_POLICY, defaultEnclavedPolicy } from "./policy.js";

// Settings audit #1 / item 12: a tiny history.maxAgeDays pruned the restore
// point a write admitted as reversible depends on.

const DAY = 24 * 60 * 60 * 1000;
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "history-retention-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function entry(hash: string) {
  return {
    path: "p",
    realPath: "/p",
    op: "write" as const,
    hash,
    size: 3,
    tool: "write",
    toolCallId: null,
    agentId: null,
  };
}

describe("history retention", () => {
  it("attack: limits below the floor still keep a restore point for 7 days", async () => {
    let now = Date.now();
    const s = new HistoryStore({
      dir,
      limits: { ...DEFAULT_HISTORY_POLICY, maxAgeDays: 1e-6 },
      now: () => now,
    });
    const put = await s.put(Buffer.from("old"));
    if (!put.ok) {
      throw new Error("put failed");
    }
    await s.record(entry(put.hash));
    now += 6 * DAY;
    expect(await s.prune()).toEqual({ removedEntries: 0, removedObjects: 0 });
    expect(await s.readVerified(put.hash)).toEqual(Buffer.from("old"));
    // FP: past the floor it is pruned as usual.
    now += 2 * DAY;
    expect(await s.prune()).toEqual({ removedEntries: 1, removedObjects: 1 });
  });

  it("attack: a snapshot stored but not yet indexed (pending write) is never pruned", async () => {
    let now = Date.now();
    const s = new HistoryStore({ dir, limits: DEFAULT_HISTORY_POLICY, now: () => now });
    const put = await s.put(Buffer.from("pending"));
    if (!put.ok) {
      throw new Error("put failed");
    }
    // Backdate the object past the unreferenced-object grace period.
    const objectPath = s.objectPath(put.hash);
    const old = new Date(Date.now() - 3600_000);
    utimesSync(objectPath, old, old);
    now += 3600_000;
    expect((await s.prune()).removedObjects).toBe(0);
    expect(await s.readVerified(put.hash)).toEqual(Buffer.from("pending"));
    // Once indexed, the entry keeps it; once the entry ages out it goes.
    await s.record(entry(put.hash));
    now += 40 * DAY;
    expect(await s.prune()).toEqual({ removedEntries: 1, removedObjects: 1 });
  });

  it("attack: the user config cannot shorten (or lengthen) maxAgeDays", () => {
    const base = defaultEnclavedPolicy();
    for (const maxAgeDays of [7, 365]) {
      const { policy, refused } = tightenPolicy(base, { history: { maxAgeDays } });
      expect(policy.history.maxAgeDays).toBe(base.history.maxAgeDays);
      expect(refused.join("\n")).toMatch(/history\.maxAgeDays/);
    }
  });

  it("FP: restating the base value, or the size caps going down, is accepted", () => {
    const base = defaultEnclavedPolicy();
    const { policy, refused } = tightenPolicy(base, {
      history: { maxAgeDays: base.history.maxAgeDays, maxTotalBytes: 1024 },
    });
    expect(refused).toEqual([]);
    expect(policy.history.maxTotalBytes).toBe(1024);
  });
});

describe("history pruned at acceptance (a commit the person approved)", () => {
  it("drops the accepted files' entries up to that moment, whatever their age, and reclaims their objects", async () => {
    let now = Date.now();
    const s = new HistoryStore({ dir, limits: DEFAULT_HISTORY_POLICY, now: () => now });
    const big = Buffer.alloc(256 * 1024, 1);
    const a = await s.put(big);
    const b = await s.put(Buffer.from("other file"));
    if (!a.ok || !b.ok) {
      throw new Error("put failed");
    }
    await s.record({ ...entry(a.hash), path: "/proj/a.cpp", realPath: "/proj/a.cpp" });
    await s.record({ ...entry(b.hash), path: "/proj/b.txt", realPath: "/proj/b.txt" });
    now += 1000;
    const accepted = now;
    now += 1000;
    const later = await s.put(Buffer.from("a.cpp after the commit"));
    if (!later.ok) {
      throw new Error("put failed");
    }
    await s.record({ ...entry(later.hash), path: "/proj/a.cpp", realPath: "/proj/a.cpp" });
    // Objects older than the grace period (another process may not have indexed a new one).
    const old = new Date(Date.now() - 10 * 60 * 1000);
    for (const h of [a.hash, b.hash, later.hash]) {
      utimesSync(s.objectPath(h), old, old);
    }
    const before = await s.usedBytes();
    const r = await s.pruneFor(["/proj/a.cpp"], accepted);
    // Stored sealed: each copy is its content plus SEAL_OVERHEAD bytes (history-seal.ts).
    expect(r).toMatchObject({
      removedEntries: 1,
      removedObjects: 1,
      freedBytes: sealedSize(big.length),
    });
    expect(before - (await s.usedBytes())).toBe(sealedSize(big.length));
    const left = await s.list();
    expect(left.map((e) => e.hash)).toEqual([b.hash, later.hash]);
    // Nothing named: nothing removed.
    expect(await s.pruneFor([], now)).toEqual({
      removedEntries: 0,
      removedObjects: 0,
      freedBytes: 0,
    });
  });
});

// The budget: 10 GiB by default (the old 1 GiB filled in two seconds when one
// rebuild relinked thirteen 72 MB test programs); a policy's number, however
// large (100 EB), is used exactly as given.
describe("the history budget", () => {
  it("defaults to 10 GiB", () => {
    expect(DEFAULT_HISTORY_POLICY.maxTotalBytes).toBe(10 * 1024 * 1024 * 1024);
    expect(defaultEnclavedPolicy().history.maxTotalBytes).toBe(10 * 1024 * 1024 * 1024);
  });

  it("a 100 EB budget stores what fits; attack: a 100-byte one refuses the 101st byte", async () => {
    const big = new HistoryStore({
      dir,
      limits: { ...DEFAULT_HISTORY_POLICY, maxTotalBytes: 1e20 },
    });
    expect((await big.put(Buffer.alloc(4096, 1))).ok).toBe(true);
    // A disk past 80% used: "extend" (the default) cannot grow the store, so the budget alone
    // decides (without it this test passed or failed with how full the machine's own disk was).
    const fits = 200;
    let over = fits;
    while (sealedSize(over) === sealedSize(fits)) {
      over++;
    }
    const small = new HistoryStore({
      dir: path.join(dir, "small"),
      // One copy of `fits` bytes; `over` is the first size that stores larger (sealed and padded).
      limits: { ...DEFAULT_HISTORY_POLICY, maxTotalBytes: sealedSize(fits) },
      disk: async () => ({ total: 100e9, available: 1e9 }),
    });
    expect(await small.put(Buffer.alloc(over, 2))).toEqual({
      ok: false,
      code: "over-retention-budget",
    });
    expect((await small.put(Buffer.alloc(fits, 3))).ok).toBe(true);
  });
});

// When the history is full (history.whenFull, the person's choice): "extend"
// (default) grows it while its filesystem stays at or under 80% used; "erase"
// erases the oldest history; "ask" refuses with history-full so the person
// chooses.
describe("when the history is full", () => {
  const GB = 1e9;
  const disk = (total: number, available: number) => async () => ({ total, available });
  const store = (whenFull: "extend" | "erase" | "ask", d = disk(100 * GB, 50 * GB)) =>
    new HistoryStore({
      dir,
      // Room for 100 bytes of content in one copy (stored sealed: SEAL_OVERHEAD more).
      limits: { ...DEFAULT_HISTORY_POLICY, maxTotalBytes: sealedSize(100), whenFull },
      disk: d,
    });

  it("extend (the default): stored past the budget while the filesystem stays at or under 80% used", async () => {
    expect(DEFAULT_HISTORY_POLICY.whenFull).toBe("extend");
    expect(defaultEnclavedPolicy().history.whenFull).toBe("extend");
    const s = store("extend", disk(100 * GB, 20 * GB + sealedSize(150)));
    expect((await s.put(Buffer.alloc(100, 1))).ok).toBe(true);
    expect((await s.put(Buffer.alloc(150, 2))).ok).toBe(true); // exactly 80% used after
  });

  it("attack: extend never takes the filesystem past 80% used, nor grows on a disk it cannot read", async () => {
    const s = store("extend", disk(100 * GB, 20 * GB + sealedSize(150) - 1));
    expect((await s.put(Buffer.alloc(100, 1))).ok).toBe(true);
    expect(await s.put(Buffer.alloc(150, 2))).toEqual({ ok: false, code: "over-retention-budget" });
    const blind = store("extend", async () => {
      throw new Error("EIO");
    });
    expect(await blind.put(Buffer.alloc(150, 3))).toEqual({
      ok: false,
      code: "over-retention-budget",
    });
  });

  it("erase: the oldest history goes first, so the new snapshot fits", async () => {
    let now = Date.now() - 3600_000;
    const s = new HistoryStore({
      dir,
      // Three 30-byte copies and room for 10 more bytes of content (each stored with SEAL_OVERHEAD).
      limits: { ...DEFAULT_HISTORY_POLICY, maxTotalBytes: 3 * sealedSize(30), whenFull: "erase" },
      now: () => now,
    });
    const hashes: string[] = [];
    for (const i of [1, 2, 3]) {
      const p = await s.put(Buffer.alloc(30, i));
      if (!p.ok) {
        throw new Error("put failed");
      }
      await s.record({ ...entry(p.hash), path: `/f${i}`, realPath: `/f${i}` });
      hashes.push(p.hash);
      now += 1000;
    }
    const old = new Date(Date.now() - 10 * 60 * 1000);
    for (const h of hashes) {
      utimesSync(s.objectPath(h), old, old);
    }
    now = Date.now();
    const p = await s.put(Buffer.alloc(40, 9));
    expect(p.ok).toBe(true);
    expect((await s.list()).map((e) => e.path)).toEqual(["/f2", "/f3"]);
    expect(await s.usedBytes()).toBe(3 * sealedSize(30));
  });

  it("attack: erase never removes a snapshot a pending write needs; what still does not fit is refused", async () => {
    const s = store("erase");
    const pending = await s.put(Buffer.alloc(80, 1)); // stored, not yet indexed: pinned
    expect(pending.ok).toBe(true);
    expect(await s.put(Buffer.alloc(40, 2))).toEqual({ ok: false, code: "over-retention-budget" });
    expect(await s.put(Buffer.alloc(101, 3))).toEqual({ ok: false, code: "over-retention-budget" });
  });

  it("ask: refused as history-full, whatever the disk; programs' prior content is still kept", async () => {
    const s = store("ask", disk(100 * GB, 90 * GB));
    expect((await s.put(Buffer.alloc(100, 1))).ok).toBe(true);
    expect(await s.put(Buffer.alloc(1, 2))).toEqual({ ok: false, code: "history-full" });
    expect((await s.put(Buffer.alloc(50, 3), { mandatory: true })).ok).toBe(true);
  });

  it("the setting: one of extend, erase, ask; over a base that keeps history, a user may not choose erase", () => {
    const base = defaultEnclavedPolicy();
    expect(tightenPolicy(base, { history: { whenFull: "ask" } }).policy.history.whenFull).toBe(
      "ask",
    );
    const e = tightenPolicy(base, { history: { whenFull: "erase" } });
    expect(e.policy.history.whenFull).toBe("extend");
    expect(e.refused.join()).toMatch(/whenFull=erase/);
    expect(() => tightenPolicy(base, { history: { whenFull: "grow" } })).toThrow(/whenFull/);
  });
});

// 2026-12-02: a store given limits without maxAgeDays (a test spread an
// export that did not exist) pruned with a NaN cutoff and erased every entry
// and stored version of a real store. A limit or clock that is not a number,
// or an entry whose time is not, now deletes nothing.
describe("attack: pruning with a limit, clock or time that is not a number deletes nothing", () => {
  async function filled(limits: Record<string, unknown>, now: () => number = Date.now) {
    const s = new HistoryStore({ dir, limits: limits as never, now });
    const p = await s.put(Buffer.from("restore point"));
    if (!p.ok) {
      throw new Error("put failed");
    }
    await s.record(entry(p.hash));
    const old = new Date(Date.now() - 10 * 60 * 1000);
    utimesSync(s.objectPath(p.hash), old, old);
    return { s, hash: p.hash };
  }

  it("no maxAgeDays, or not a number", async () => {
    for (const maxAgeDays of [undefined, Number.NaN, "30", Number.POSITIVE_INFINITY]) {
      rmSync(dir, { recursive: true, force: true });
      const { s, hash } = await filled({ maxTotalBytes: 1e9, maxAgeDays });
      expect([maxAgeDays, await s.prune()]).toEqual([
        maxAgeDays,
        { removedEntries: 0, removedObjects: 0 },
      ]);
      expect(await s.readVerified(hash)).toEqual(Buffer.from("restore point"));
    }
  });

  it("a clock that is not a number, a pruneFor time that is not, an entry whose time is not", async () => {
    let now = Date.now();
    const { s, hash } = await filled(DEFAULT_HISTORY_POLICY, () => now);
    now = Number.NaN;
    expect(await s.prune()).toEqual({ removedEntries: 0, removedObjects: 0 });
    // pruneFor drops the entries it names, but on a clock that is not a number no stored version goes.
    const before = (await s.list()).length;
    expect(await s.pruneFor(["/p"], Date.now() + 1000)).toEqual({
      removedEntries: before,
      removedObjects: 0,
      freedBytes: 0,
    });
    expect(await s.readVerified(hash)).toEqual(Buffer.from("restore point"));
    now = Date.now();
    await s.record(entry(hash));
    expect(await s.pruneFor(["/p"], Number.NaN)).toEqual({
      removedEntries: 0,
      removedObjects: 0,
      freedBytes: 0,
    });
    await s.record({ ...entry(hash), path: "/q", realPath: "/q", ts: "x" } as never);
    now += 400 * 24 * 60 * 60 * 1000;
    await s.prune();
    expect((await s.list()).map((e) => e.path)).toEqual(["/q"]);
    expect(await s.readVerified(hash)).toEqual(Buffer.from("restore point"));
  });
});
