// Red team round 2 on the sealed history (rt-C): each reproduction, now held.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newHistoryKey, sealCopy, sealedSize } from "./history-seal.js";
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
const store = (limits = DEFAULT_HISTORY_POLICY) =>
  new HistoryStore({ dir: path.join(dir, "h"), limits, key: () => key });
const entry = (hash: string, p = "/p/a") => ({
  path: p,
  realPath: p,
  op: "write" as const,
  hash,
  size: 1,
  tool: "write",
  toolCallId: null,
  agentId: null,
});

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "history-r2-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("red team round 2", () => {
  it("#1 an index line that does not open (torn, planted) blocks no copy, is kept, and makes nothing deleted", async () => {
    const s = store();
    const a = await s.put(Buffer.from("a\n"));
    await s.record(entry(a.ok ? a.hash : ""));
    fs.appendFileSync(path.join(dir, "h", "index.jsonl"), "ECWH2:AAAA\n");
    const b = await s.put(Buffer.from("b\n"));
    expect(b.ok).toBe(true);
    await s.record(entry(b.ok ? b.hash : "", "/p/b"));
    expect((await s.list()).map((e) => e.path)).toEqual(["/p/a", "/p/b"]);
    await s.prune();
    expect(fs.readFileSync(path.join(dir, "h", "index.jsonl"), "utf8")).toContain("ECWH2:AAAA");
  });

  it("#2 a line recorded while another process holds the index is not lost: it waits for the lock", async () => {
    const s = store();
    const p = await s.put(Buffer.from("kept by B\n"));
    const idx = path.join(dir, "h", "index.jsonl");
    const linesBefore = fs.existsSync(idx)
      ? fs.readFileSync(idx, "utf8").split("\n").filter(Boolean).length
      : 0;
    // Another process holds the history's lock for 600 ms.
    const child = holdLock(path.join(dir, "h"), 600);
    await new Promise<void>((r) => child.stdout.once("data", () => r()));
    const t = Date.now();
    await s.record(entry(p.ok ? p.hash : "", "/p/b"));
    if (process.platform === "linux") {
      expect(Date.now() - t).toBeGreaterThan(400);
    }
    expect(fs.readFileSync(idx, "utf8").split("\n").filter(Boolean).length).toBe(linesBefore + 1);
    expect((await s.list()).map((e) => e.path)).toEqual(["/p/b"]);
  });

  it("#3 erasing for room removes a conversation's parts together; keepContext then keeps it whole", async () => {
    const file = "/p/t.jsonl";
    const v1 = Buffer.alloc(1000, 0x61);
    const v2 = Buffer.concat([v1, Buffer.alloc(100, 0x62)]);
    const v3 = Buffer.concat([v2, Buffer.alloc(100, 0x63)]);
    const s = store({
      ...DEFAULT_HISTORY_POLICY,
      maxTotalBytes: sealedSize(1000) + sealedSize(100),
      whenFull: "erase",
    });
    await s.keepContext(file, v1, "c");
    await s.keepContext(file, v2, "c");
    const objs = fs.readdirSync(path.join(dir, "h", "objects"));
    const old = new Date(Date.now() - 10 * 60 * 1000);
    for (const o of objs) {
      fs.utimesSync(path.join(dir, "h", "objects", o), old, old);
    }
    const k3 = await s.keepContext(file, v3, "c");
    expect(k3.kept).toBe(true);
    expect((await s.context(file)).equals(v3)).toBe(true);
  });

  it("#4 listing a long index stays fast (one cipher per line, not a key encapsulation)", async () => {
    const s = store();
    const p = await s.put(Buffer.from("x\n"));
    for (let i = 0; i < 3000; i++) {
      await s.record(entry(p.ok ? p.hash : "", `/p/f${i}`));
    }
    const t = Date.now();
    expect((await s.list()).length).toBe(3000);
    expect(Date.now() - t).toBeLessThan(1500);
  }, 120_000);

  it("#6 a copy's stored size does not tell small contents apart", () => {
    const sizes = new Set(
      [0, 1, 7, 50, 120, 200].map((n) => sealCopy(Buffer.alloc(n), key).length),
    );
    expect(sizes.size).toBe(1);
    expect(sealCopy(Buffer.alloc(0), key).length).toBe(sealedSize(0));
  });

  it("#7 a link at the index or the objects folder: no copy is kept, nothing is written through it", async () => {
    fs.mkdirSync(path.join(dir, "h"), { recursive: true });
    const victim = path.join(dir, "victim.txt");
    fs.symlinkSync(victim, path.join(dir, "h", "index.jsonl"));
    const s = store();
    const p = await s.put(Buffer.from("y\n"));
    await expect(s.record(entry(p.ok ? p.hash : ""))).rejects.toThrow();
    expect(fs.existsSync(victim)).toBe(false);
    const d2 = path.join(dir, "h2");
    fs.mkdirSync(d2);
    fs.mkdirSync(path.join(dir, "elsewhere"));
    fs.symlinkSync(path.join(dir, "elsewhere"), path.join(d2, "objects"));
    const s2 = new HistoryStore({ dir: d2, limits: DEFAULT_HISTORY_POLICY, key: () => key });
    expect((await s2.put(Buffer.from("z\n"))).ok).toBe(false);
    expect(fs.readdirSync(path.join(dir, "elsewhere"))).toEqual([]);
  });
});
