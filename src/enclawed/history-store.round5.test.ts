// Red team round 5 on the sealed history (rt-C): each reproduction, now held.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newHistoryKey, sealedSize } from "./history-seal.js";
import { HistoryStore } from "./history-store.js";
import { DEFAULT_HISTORY_POLICY } from "./policy.js";

let dir: string;
/** Another process holding the history's index lock (flock) for ms milliseconds. */
function holdLock(h: string, ms: number) {
  fs.mkdirSync(h, { recursive: true });
  return spawn("/usr/bin/flock", [
    "-x",
    path.join(h, "index.flock"),
    "/bin/sh",
    "-c",
    `echo held; exec /bin/sleep ${ms / 1000}`,
  ]);
}
const key = newHistoryKey();
const store = (k = key, o: { limits?: typeof DEFAULT_HISTORY_POLICY; now?: () => number } = {}) =>
  new HistoryStore({
    dir: path.join(dir, "h"),
    limits: o.limits ?? DEFAULT_HISTORY_POLICY,
    key: () => k,
    ...(o.now ? { now: o.now } : {}),
  });
const entry = (hash: string | null, p: string) => ({
  path: p,
  realPath: p,
  op: "write" as const,
  hash,
  size: 1,
  tool: "write",
  toolCallId: null,
  agentId: null,
});
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "history-r5-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe.skipIf(process.platform !== "linux")("red team round 5 (Linux: the kernel's lock)", () => {
  it("#1 a holder paused for longer than any timeout keeps the lock: no second holder; the waiter fails closed, nothing is lost", async () => {
    fs.mkdirSync(path.join(dir, "h", "objects"), { recursive: true });
    await store().record(entry(null, "/w/before"));
    // Another process holds the lock, then is stopped (a laptop asleep) for 12 s.
    const child = holdLock(path.join(dir, "h"), 1000);
    await new Promise<void>((r) => child.stdout.once("data", () => r()));
    child.kill("SIGSTOP");
    const t = Date.now();
    await expect(store().record(entry(null, "/w/during"))).rejects.toThrow(
      /another process holds the history/,
    );
    expect(Date.now() - t).toBeGreaterThan(7_000);
    await new Promise((r) => setTimeout(r, 4_000));
    child.kill("SIGCONT");
    await new Promise((r) => child.once("exit", r));
    await store().record(entry(null, "/w/after"));
    expect((await store().list()).map((e) => e.path)).toEqual(["/w/before", "/w/after"]);
  }, 60_000);

  it("#1c a connection to nothing, a planted socket name, another network namespace: none holds the lock", async () => {
    fs.mkdirSync(path.join(dir, "h", "objects"), { recursive: true });
    const real = fs.realpathSync(path.join(dir, "h"));
    const name = `\0enclawed-history-${sha(Buffer.from(real)).slice(0, 40)}`;
    const squatter = spawn(process.execPath, [
      "-e",
      `require("net").createServer(()=>{}).listen(${JSON.stringify(name)},()=>console.log("up"))`,
    ]);
    await new Promise<void>((r) => squatter.stdout.once("data", () => r()));
    try {
      const t = Date.now();
      await store().record(entry(null, "/p/x"));
      expect(Date.now() - t).toBeLessThan(3000);
    } finally {
      squatter.kill();
    }
  });

  it("#1b a planted lock folder (a live pid, a future time) holds nothing", async () => {
    fs.mkdirSync(path.join(dir, "h", "index.lock"), { recursive: true });
    fs.writeFileSync(path.join(dir, "h", "index.lock", "owner"), "1:planted");
    fs.mkdirSync(path.join(dir, "h", "index.lock.takeover"));
    const future = new Date(Date.now() + 365 * 24 * 3600_000);
    fs.utimesSync(path.join(dir, "h", "index.lock.takeover"), future, future);
    const t = Date.now();
    await store().record(entry(null, "/p/x"));
    expect(Date.now() - t).toBeLessThan(3000);
  });
});

describe("red team round 5", () => {
  it("#2 a history sealed with another key takes no copy from this one (no mixed keys), and keeps all of its own", async () => {
    const a = store();
    const p = await a.put(Buffer.from("a\n"));
    await a.record(entry(p.ok ? p.hash : null, "/p/a"));
    const b = store(newHistoryKey());
    expect((await b.put(Buffer.from("b\n"))).ok).toBe(false);
    await expect(b.record(entry(null, "/p/b"))).rejects.toThrow(/sealed with another key/);
    expect((await a.list()).map((e) => e.path)).toEqual(["/p/a"]);
  });

  it("#5 erase on an upgraded history counts a pre-sealing copy's real size and drops only what it must", async () => {
    fs.mkdirSync(path.join(dir, "h", "objects"), { recursive: true });
    const legacy = Array.from({ length: 5 }, (_, i) => Buffer.from(`legacy ${i} `.repeat(20)));
    fs.writeFileSync(
      path.join(dir, "h", "index.jsonl"),
      legacy
        .map((b, i) =>
          JSON.stringify({ v: 1, ts: Date.now() - 1000 + i, ...entry(sha(b), `/p/l${i}`) }),
        )
        .join("\n") + "\n",
    );
    for (const b of legacy) {
      fs.writeFileSync(path.join(dir, "h", "objects", sha(b)), b);
    }
    const s0 = store();
    await s0.prune(); // seals and renames the legacy copies
    const per = sealedSize(legacy[0].length);
    const s = store(key, {
      limits: { ...DEFAULT_HISTORY_POLICY, maxTotalBytes: 5 * per + 10, whenFull: "erase" },
    });
    const old = new Date(Date.now() - 10 * 60 * 1000);
    for (const o of fs.readdirSync(path.join(dir, "h", "objects"))) {
      fs.utimesSync(path.join(dir, "h", "objects", o), old, old);
    }
    const n = await s.put(Buffer.from("new ".repeat(50)));
    expect(n.ok).toBe(true);
    expect((await s.list()).length).toBe(4);
  });

  it("#6 the clock set back between two keeps: the newest conversation still reassembles", async () => {
    let now = Date.now();
    const s = store(key, { now: () => now });
    const v1 = Buffer.from("one\n");
    const v2 = Buffer.from("one\ntwo\n");
    await s.keepContext("/p/t.jsonl", v1, "c");
    now -= 5 * 60 * 1000;
    await s.keepContext("/p/t.jsonl", v2, "c");
    expect((await s.context("/p/t.jsonl")).equals(v2)).toBe(true);
    expect((await s.context("/p/t.jsonl", sha(v2))).equals(v2)).toBe(true);
  });
});
