// Red team round 3 on the sealed history (rt-C): each reproduction, now held.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { restoreSnapshot } from "./history-restore.js";
import { newHistoryKey, sealedSize } from "./history-seal.js";
import { HistoryStore } from "./history-store.js";
import { DEFAULT_HISTORY_POLICY } from "./policy.js";
import { clearRuntime, setRuntime } from "./runtime.js";

let dir: string;
const key = newHistoryKey();
const store = (limits = DEFAULT_HISTORY_POLICY) =>
  new HistoryStore({ dir: path.join(dir, "h"), limits, key: () => key });
const entry = (hash: string, p: string) => ({
  path: p,
  realPath: p,
  op: "write" as const,
  hash,
  size: 1,
  tool: "write",
  toolCallId: null,
  agentId: null,
});
const index = () => path.join(dir, "h", "index.jsonl");

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "history-r3-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("red team round 3", () => {
  it("#1 attack: a plain line planted in a sealed index sends no restore anywhere, and is never sealed", async () => {
    const s = store();
    const target = path.join(dir, "notes.md");
    fs.writeFileSync(target, "mine\n");
    const p = await s.put(Buffer.from("mine\n"));
    const hash = p.ok ? p.hash : "";
    await s.record(entry(hash, target));
    const bashrc = path.join(dir, "bashrc");
    fs.appendFileSync(
      index(),
      `${JSON.stringify({ ...entry(hash, bashrc), v: 1, ts: Date.now() + 1000, mode: 0o777 })}\n`,
    );
    await s.prune();
    // Set aside, not sealed into the index; the index names only the real copy's place.
    expect(fs.readFileSync(index(), "utf8")).not.toContain("{");
    expect(fs.readFileSync(path.join(dir, "h", "index.unreadable"), "utf8")).toContain("bashrc");
    expect((await s.list()).map((e) => e.realPath)).toEqual([target]);
  });

  it("#2 a prune runs once per interval for every process, not in each one", async () => {
    const a = store();
    await a.put(Buffer.from("a\n"));
    const mark = path.join(dir, "h", ".pruned");
    expect(fs.existsSync(mark)).toBe(true);
    const before = fs.statSync(mark).mtimeMs;
    await new Promise((r) => setTimeout(r, 20));
    await store().put(Buffer.from("b\n"));
    expect(fs.statSync(mark).mtimeMs).toBe(before);
  });

  it("#3 attack: a planted lock (future time, a dead owner) does not stop the history", async () => {
    const s = store();
    fs.mkdirSync(path.join(dir, "h", "objects"), { recursive: true });
    const lock = path.join(dir, "h", "index.lock");
    fs.mkdirSync(lock);
    fs.writeFileSync(path.join(lock, "owner"), "999999999:planted");
    const future = new Date(Date.now() + 3600_000);
    fs.utimesSync(lock, future, future);
    const t = Date.now();
    const p = await s.put(Buffer.from("x\n"));
    await s.record(entry(p.ok ? p.hash : "", "/p/x"));
    expect(Date.now() - t).toBeLessThan(5000);
    expect((await s.list()).map((e) => e.path)).toEqual(["/p/x"]);
  }, 30_000);

  it("#4 no record is lost: many writers at once, and a record during a prune in the same process", async () => {
    const s = store();
    const p = await s.put(Buffer.from("y\n"));
    const h = p.ok ? p.hash : "";
    await Promise.all(Array.from({ length: 8 }, (_, i) => store().record(entry(h, `/p/${i}`))));
    await Promise.all([s.prune(), s.record(entry(h, "/p/same")), s.prune()]);
    const paths = (await s.list()).map((e) => e.path).toSorted();
    expect(paths).toEqual(
      [...Array.from({ length: 8 }, (_, i) => `/p/${i}`), "/p/same"].toSorted(),
    );
  });

  it("#5 #6 a torn line swallows nothing, stops no deletion, and is set aside", async () => {
    const s = store({
      ...DEFAULT_HISTORY_POLICY,
      maxTotalBytes: 2 * sealedSize(10),
      whenFull: "erase",
    });
    const a = await s.put(Buffer.from("torn a\n"));
    await s.record(entry(a.ok ? a.hash : "", "/p/a"));
    fs.appendFileSync(index(), "ECWH2:torn-by-a-crash");
    const b = await s.put(Buffer.from("torn b\n"));
    await s.record(entry(b.ok ? b.hash : "", "/p/b"));
    expect((await s.list()).map((e) => e.path)).toEqual(["/p/a", "/p/b"]);
    const old = new Date(Date.now() - 10 * 60 * 1000);
    for (const o of fs.readdirSync(path.join(dir, "h", "objects"))) {
      fs.utimesSync(path.join(dir, "h", "objects", o), old, old);
    }
    const c = await s.put(Buffer.from("torn c\n"));
    expect(c.ok).toBe(true);
    expect(fs.readFileSync(path.join(dir, "h", "index.unreadable"), "utf8")).toContain(
      "torn-by-a-crash",
    );
  });

  it("#7 conversations kept at once (two hooks) stay restorable, later versions too", async () => {
    const file = "/p/t.jsonl";
    const v1 = Buffer.from("one\n");
    const v2 = Buffer.from("one\ntwo\n");
    const v3 = Buffer.from("one\ntwo\nthree\n");
    await store().keepContext(file, v1, "c");
    await Promise.all([store().keepContext(file, v2, "c"), store().keepContext(file, v2, "c")]);
    await store().keepContext(file, v3, "c");
    expect((await store().context(file)).equals(v3)).toBe(true);
  });

  it("#9 the engine's restore of a conversation part writes the whole conversation", async () => {
    const s = store();
    const t = path.join(dir, "t.jsonl");
    await s.keepContext(t, Buffer.from('{"turn":1}\n'), "c");
    const k = await s.keepContext(t, Buffer.from('{"turn":1}\n{"turn":2}\n'), "c");
    expect(k.kept).toBe(true);
    const tail = (await s.list()).at(-1)!;
    fs.writeFileSync(t, "later\n");
    setRuntime({
      policy: { history: DEFAULT_HISTORY_POLICY },
      audit: { append: async () => ({}) },
    } as never);
    try {
      await restoreSnapshot({ store: s, hash: tail.hash! } as never);
    } finally {
      clearRuntime();
    }
    expect(fs.readFileSync(t, "utf8")).toBe('{"turn":1}\n{"turn":2}\n');
  });

  it("a folder the person chose must exist: an unplugged disk's mount point takes no copy", async () => {
    const chosen = path.join(dir, "ssd", "history");
    const s = new HistoryStore({
      dir: chosen,
      limits: DEFAULT_HISTORY_POLICY,
      key: () => key,
      dirMustExist: true,
    });
    expect((await s.put(Buffer.from("z\n"))).ok).toBe(false);
    expect(fs.existsSync(chosen)).toBe(false);
  });
});
