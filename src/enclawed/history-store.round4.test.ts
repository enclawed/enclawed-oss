// Red team round 4 on the sealed history (rt-C): each reproduction, now held.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newHistoryKey } from "./history-seal.js";
import { HistoryStore } from "./history-store.js";
import { DEFAULT_HISTORY_POLICY } from "./policy.js";

let dir: string;
const key = newHistoryKey();
const store = (k = key, limits = DEFAULT_HISTORY_POLICY) =>
  new HistoryStore({ dir: path.join(dir, "h"), limits, key: () => k });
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
const objects = () => fs.readdirSync(path.join(dir, "h", "objects"));
const age = (ms: number) => {
  const t = new Date(Date.now() - ms);
  for (const o of objects()) {
    fs.utimesSync(path.join(dir, "h", "objects", o), t, t);
  }
};
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "history-r4-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("red team round 4", () => {
  it("#1 upgrading from 2.0.22, a new file first: the old history is sealed, not set aside, and its copies stay", async () => {
    fs.mkdirSync(path.join(dir, "h", "objects"), { recursive: true });
    const old = Buffer.from("kept by 2.0.22\n");
    fs.writeFileSync(path.join(dir, "h", "objects", sha(old)), old);
    fs.writeFileSync(
      path.join(dir, "h", "index.jsonl"),
      `${JSON.stringify({ v: 1, ts: Date.now(), ...entry(sha(old), "/x/old") })}\n`,
    );
    const s = store();
    await s.record(entry(null, "/x/new"));
    age(10 * 60 * 1000);
    await s.put(Buffer.from("next\n"));
    await s.prune();
    expect((await s.list()).map((e) => e.path)).toEqual(["/x/old", "/x/new"]);
    expect((await s.readVerified(sha(old))).equals(old)).toBe(true);
  });

  it("#2 opened with another computer's key: nothing of the history is deleted", async () => {
    const a = store();
    for (let i = 0; i < 5; i++) {
      const p = await a.put(Buffer.from(`a${i}\n`));
      await a.record(entry(p.ok ? p.hash : null, `/p/${i}`));
    }
    age(10 * 24 * 60 * 60 * 1000);
    const b = store(newHistoryKey());
    await b.put(Buffer.from("b\n"));
    await b.prune();
    expect(objects().length).toBeGreaterThanOrEqual(5);
    expect((await store().list()).length).toBe(5);
  });

  it("#3 a copy another process reuses is touched, so a prune elsewhere leaves it for the grace period", async () => {
    const s = store();
    const content = Buffer.from("same bytes\n");
    const p = await s.put(content);
    await s.record(entry(p.ok ? p.hash : null, "/p/a.conf"));
    age(40 * 24 * 60 * 60 * 1000);
    const name = p.ok ? p.hash : "";
    const before = fs.statSync(path.join(dir, "h", "objects", name)).mtimeMs;
    const again = await store().put(content);
    expect(again).toMatchObject({ ok: true, stored: false });
    const after = fs.statSync(path.join(dir, "h", "objects", name)).mtimeMs;
    expect(after - before).toBeGreaterThan(39 * 24 * 60 * 60 * 1000);
    expect(Date.now() - after).toBeLessThan(60_000);
  });

  it("#4 many writers at a dead lock: every record kept, no error", async () => {
    fs.mkdirSync(path.join(dir, "h", "objects"), { recursive: true });
    const lock = path.join(dir, "h", "index.lock");
    fs.mkdirSync(lock);
    fs.writeFileSync(path.join(lock, "owner"), "999999999:dead");
    fs.writeFileSync(path.join(lock, "beat"), "0");
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, (_, i) => store().record(entry(null, `/p/${i}`))),
    );
    expect(results.filter((r) => r.status === "rejected")).toEqual([]);
    expect((await store().list()).length).toBe(8);
  });

  it("#5 a holder that works long keeps the lock (its heartbeat), the next writer waits, nothing is lost", async () => {
    const s = store();
    fs.mkdirSync(path.join(dir, "h", "objects"), { recursive: true });
    let waited = 0;
    const holder = (
      s as unknown as { withIndexLock: (f: () => Promise<void>) => Promise<void> }
    ).withIndexLock(async () => {
      await new Promise((r) => setTimeout(r, 17_000));
    });
    await new Promise((r) => setTimeout(r, 100));
    const t = Date.now();
    // Another process (another instance of the store in its own lock queue).
    const writer = new HistoryStore({
      dir: path.join(dir, "h"),
      limits: DEFAULT_HISTORY_POLICY,
      key: () => key,
    });
    const done = writer.record(entry(null, "/p/after")).then(() => {
      waited = Date.now() - t;
    });
    await holder;
    await done;
    expect(waited).toBeGreaterThan(16_000);
    expect((await store().list()).map((e) => e.path)).toEqual(["/p/after"]);
  }, 40_000);

  it("#7 a conversation of 300 parts reassembles quickly", async () => {
    const s = store();
    let whole = Buffer.alloc(0);
    for (let i = 0; i < 300; i++) {
      whole = Buffer.concat([whole, Buffer.alloc(2000, i % 251)]);
      await s.keepContext("/p/t.jsonl", whole, "c");
    }
    const t = Date.now();
    expect((await s.context("/p/t.jsonl")).equals(whole)).toBe(true);
    expect(Date.now() - t).toBeLessThan(3000);
  }, 120_000);
});
