// History copies sealed post-quantum (history-seal.ts) and the store that keeps them so.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  HistoryKeyMissingError,
  copyName,
  historyKeyAt,
  isSealed,
  newHistoryKey,
  openCopy,
  sealCopy,
} from "./history-seal.js";
import { HistoryStore, HistoryTamperedError } from "./history-store.js";
import { DEFAULT_HISTORY_POLICY } from "./policy.js";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "history-seal-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("a sealed copy", () => {
  const key = newHistoryKey();
  const plain = Buffer.from("API_URL=https://internal.example\nretries = 3\n".repeat(50));

  it("opens to its content, and holds none of it in the clear", () => {
    const blob = sealCopy(plain, key);
    expect(isSealed(blob)).toBe(true);
    expect(blob.includes(Buffer.from("internal.example"))).toBe(false);
    expect(openCopy(blob, key).equals(plain)).toBe(true);
    // A fresh encapsulation each time: the same content never seals to the same bytes.
    expect(sealCopy(plain, key).equals(blob)).toBe(false);
  });

  it("attack: a change anywhere (ML-KEM ciphertext, X25519 key, nonce, tag, body) is refused", () => {
    const blob = sealCopy(plain, key);
    for (const at of [3, 10, 600, 1100, 1095 + 20, 1125 + 3, 1137 + 5, 1153 + 9, blob.length - 1]) {
      const bad = Buffer.from(blob);
      bad[at] ^= 0x01;
      expect(() => openCopy(bad, key), `byte ${at}`).toThrow();
    }
  });

  it("attack: another computer's key cannot open it; a key holding only the public half cannot either", () => {
    const blob = sealCopy(plain, key);
    expect(() => openCopy(blob, newHistoryKey())).toThrow();
    expect(() => openCopy(blob, { ...key, dk: null, xPriv: null })).toThrow(
      /seal copies, not open/,
    );
    // The public half alone seals (what a writer needs).
    expect(openCopy(sealCopy(plain, { ...key, dk: null, xPriv: null }), key).equals(plain)).toBe(
      true,
    );
  });
});

describe("the history store keeps every copy sealed", () => {
  const limits = DEFAULT_HISTORY_POLICY;

  it("stores sealed under a keyed name that says nothing of the content; reads it back verified; the index is sealed too", async () => {
    const key = newHistoryKey();
    const store = new HistoryStore({ dir: path.join(dir, "h"), limits, key: () => key });
    const plain = Buffer.from("PIN=4839\n");
    const put = await store.put(plain);
    const hash = put.ok ? put.hash : "";
    expect(hash).toBe(copyName(plain, key));
    // Red team round 1 (rt-C #1): a plain hash let the folder's holder confirm a guessed PIN.
    expect(hash).not.toBe(createHash("sha256").update(plain).digest("hex"));
    const raw = fs.readFileSync(store.objectPath(hash));
    expect(isSealed(raw)).toBe(true);
    expect((await store.readVerified(hash)).equals(plain)).toBe(true);
    await store.record({
      path: "/p/.env",
      realPath: "/p/.env",
      op: "write",
      hash,
      size: plain.length,
      tool: "write",
      toolCallId: null,
      agentId: null,
    });
    const index = fs.readFileSync(path.join(dir, "h", "index.jsonl"), "utf8");
    expect(index).not.toMatch(/\.env|\/p\//);
    expect((await store.list()).map((e) => e.path)).toEqual(["/p/.env"]);
  });

  it("attack: an object planted at a copy's name is replaced, not trusted (rt-C #2)", async () => {
    const key = newHistoryKey();
    const store = new HistoryStore({ dir: path.join(dir, "h"), limits, key: () => key });
    const plain = Buffer.from("real content\n");
    const name = copyName(plain, key);
    fs.mkdirSync(path.join(dir, "h", "objects"), { recursive: true });
    fs.writeFileSync(store.objectPath(name), "planted\n");
    const put = await store.put(plain);
    expect(put).toMatchObject({ ok: true, stored: true });
    expect((await store.readVerified(name)).equals(plain)).toBe(true);
  });

  it("copies kept before sealing are sealed in place by the next prune, and still read (rt-C #2)", async () => {
    const key = newHistoryKey();
    const store = new HistoryStore({ dir: path.join(dir, "h"), limits, key: () => key });
    const legacy = Buffer.from("AWS_SECRET_ACCESS_KEY=example-only\n");
    const lh = createHash("sha256").update(legacy).digest("hex");
    fs.mkdirSync(path.join(dir, "h", "objects"), { recursive: true });
    fs.writeFileSync(store.objectPath(lh), legacy, { mode: 0o600 });
    fs.writeFileSync(
      path.join(dir, "h", "index.jsonl"),
      `${JSON.stringify({ v: 1, ts: Date.now(), path: "/p/x", realPath: "/p/x", op: "write", hash: lh, size: legacy.length, tool: "write", toolCallId: null, agentId: null })}\n`,
      { mode: 0o600 },
    );
    expect((await store.readVerified(lh)).equals(legacy)).toBe(true);
    await store.prune();
    // Stored sealed under its keyed name; its plain name (a guessable one) is gone from the
    // folder, and still opens through the sealed alias map (red team round 2).
    expect(fs.existsSync(store.objectPath(lh))).toBe(false);
    expect(isSealed(fs.readFileSync(store.objectPath(copyName(legacy, key))))).toBe(true);
    expect(fs.readFileSync(path.join(dir, "h", "index.jsonl"), "utf8")).not.toMatch(/\/p\/x/);
    expect(fs.readFileSync(path.join(dir, "h", "aliases.jsonl"), "utf8")).not.toContain(lh);
    expect((await store.readVerified(lh)).equals(legacy)).toBe(true);
  });

  it("attack: history on a second disk, read on a computer with another key, does not open", async () => {
    const store = new HistoryStore({
      dir: path.join(dir, "ssd"),
      limits,
      key: () => newHistoryKey(),
    });
    const put = await store.put(Buffer.from("secret-ish settings\n"));
    const hash = put.ok ? put.hash : "";
    const elsewhere = new HistoryStore({
      dir: path.join(dir, "ssd"),
      limits,
      key: () => newHistoryKey(),
    });
    await expect(elsewhere.readVerified(hash)).rejects.toBeInstanceOf(HistoryTamperedError);
  });

  it("a lost key: reading says the key is missing (never 'tampered'), no new key is made, and nothing new counts as undoable (rt-C #3)", async () => {
    const state = path.join(dir, "state");
    const saved = process.env.ENCLAWED_STATE_DIR;
    process.env.ENCLAWED_STATE_DIR = state;
    try {
      const store = new HistoryStore({ dir: path.join(dir, "h"), limits });
      const put = await store.put(Buffer.from("kept\n"));
      const hash = put.ok ? put.hash : "";
      await store.record({
        path: "/p/a",
        realPath: "/p/a",
        op: "write",
        hash,
        size: 5,
        tool: "write",
        toolCallId: null,
        agentId: null,
      });
      fs.rmSync(path.join(state, "history-key.json"));
      const after = new HistoryStore({ dir: path.join(dir, "h"), limits });
      await expect(after.readVerified(hash)).rejects.toBeInstanceOf(HistoryKeyMissingError);
      expect(fs.existsSync(path.join(state, "history-key.json"))).toBe(false);
      expect((await after.put(Buffer.from("new\n"))).ok).toBe(false);
      expect(fs.existsSync(path.join(state, "history-key.json"))).toBe(false);
    } finally {
      if (saved === undefined) {
        delete process.env.ENCLAWED_STATE_DIR;
      } else {
        process.env.ENCLAWED_STATE_DIR = saved;
      }
    }
  });

  it("a conversation is kept in parts: only what it gained; reassembled and checked; within the budget (rt-C #4)", async () => {
    const key = newHistoryKey();
    const store = new HistoryStore({ dir: path.join(dir, "h"), limits, key: () => key });
    const file = "/p/t.jsonl";
    const v1 = Buffer.from("line 1\n".repeat(1000));
    const v2 = Buffer.concat([v1, Buffer.from("line 2\n".repeat(1000))]);
    const k1 = await store.keepContext(file, v1, "pre-compact");
    const k2 = await store.keepContext(file, v2, "pre-compact");
    expect(k1).toMatchObject({ kept: true, offset: 0, partBytes: v1.length });
    expect(k2).toMatchObject({ kept: true, offset: v1.length, partBytes: v2.length - v1.length });
    expect((await store.context(file)).equals(v2)).toBe(true);
    expect(
      (await store.context(file, createHash("sha256").update(v1).digest("hex"))).equals(v1),
    ).toBe(true);
    // A rewritten conversation starts a new chain; the old versions still reassemble.
    const v3 = Buffer.from("rewritten\n");
    expect(await store.keepContext(file, v3, "session-end")).toMatchObject({
      kept: true,
      offset: 0,
    });
    expect((await store.context(file)).equals(v3)).toBe(true);
    // The budget applies (no longer kept at any cost).
    const tight = new HistoryStore({
      dir: path.join(dir, "t"),
      limits: { ...limits, maxTotalBytes: 100, whenFull: "ask" },
      key: () => key,
    });
    expect(await tight.keepContext(file, v2, "pre-compact")).toEqual({
      kept: false,
      why: "history-full",
    });
  });

  it("the key: made once in the state folder (600), the same for every process, refused when others can read it", () => {
    const state = path.join(dir, "state2");
    const a = historyKeyAt(state);
    const b = historyKeyAt(state);
    expect(a.ek.equals(b.ek)).toBe(true);
    const file = path.join(state, "history-key.json");
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    fs.chmodSync(file, 0o644);
    expect(() => historyKeyAt(state)).toThrow(/readable by other users/);
  });
});
