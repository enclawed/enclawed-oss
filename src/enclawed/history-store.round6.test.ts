// Red team round 6 on the sealed history (rt-C): each reproduction, now held.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newHistoryKey } from "./history-seal.js";
import { HistoryStore } from "./history-store.js";
import { DEFAULT_HISTORY_POLICY } from "./policy.js";

let dir: string;
const key = newHistoryKey();
const store = () =>
  new HistoryStore({ dir: path.join(dir, "h"), limits: DEFAULT_HISTORY_POLICY, key: () => key });
const entry = (p: string) => ({
  path: p,
  realPath: p,
  op: "write" as const,
  hash: null,
  size: 1,
  tool: "write",
  toolCallId: null,
  agentId: null,
});

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "history-r6-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("red team round 6", () => {
  it("#3 an empty or partial key-id (a crash, a full disk) is not another key: the history binds this one and works", async () => {
    for (const planted of ["", "7c4f", "not a key\n"]) {
      fs.rmSync(path.join(dir, "h"), { recursive: true, force: true });
      fs.mkdirSync(path.join(dir, "h"), { recursive: true });
      fs.writeFileSync(path.join(dir, "h", "key-id"), planted);
      const p = await store().put(Buffer.from(`x${planted}\n`));
      expect(p.ok).toBe(true);
      await store().record(entry("/p/a"));
      expect(fs.readFileSync(path.join(dir, "h", "key-id"), "utf8").trim()).toMatch(
        /^[0-9a-f]{64}$/,
      );
      expect(fs.readdirSync(path.join(dir, "h")).filter((n) => n.startsWith("key-id."))).toEqual(
        [],
      );
    }
  });

  it.skipIf(process.platform !== "linux")(
    "#1/#2/#4 the lock is the kernel's file lock: a connection or a bound socket name holds nothing",
    async () => {
      const net = await import("node:net");
      const { createHash } = await import("node:crypto");
      fs.mkdirSync(path.join(dir, "h"), { recursive: true });
      const name = `\0enclawed-history-${createHash("sha256")
        .update(fs.realpathSync(path.join(dir, "h")))
        .digest("hex")
        .slice(0, 40)}`;
      const squat = net.createServer(() => undefined);
      await new Promise<void>((r) => squat.listen(name, () => r()));
      try {
        const t = Date.now();
        await store().record(entry("/p/b"));
        await store().record(entry("/p/c"));
        expect(Date.now() - t).toBeLessThan(3000);
        expect(fs.statSync(path.join(dir, "h", "index.flock")).mode & 0o777).toBe(0o600);
      } finally {
        squat.close();
      }
    },
  );
});

describe.skipIf(process.platform !== "linux")("red team round 7", () => {
  it("#2 a FIFO or a device at key-id, the index or a copy: the write fails at once, nothing waits on it", async () => {
    const { execFileSync } = await import("node:child_process");
    for (const at of ["key-id", "index.jsonl"]) {
      fs.rmSync(path.join(dir, "h"), { recursive: true, force: true });
      fs.mkdirSync(path.join(dir, "h", "objects"), { recursive: true });
      execFileSync("mkfifo", [path.join(dir, "h", at)]);
      const t = Date.now();
      const p = await store().put(Buffer.from("y\n"));
      const r = await store()
        .record(entry("/p/f"))
        .then(
          () => "ok",
          () => "refused",
        );
      expect(Date.now() - t).toBeLessThan(3000);
      expect(!p.ok || r === "refused").toBe(true);
    }
    fs.rmSync(path.join(dir, "h"), { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, "h"), { recursive: true });
    fs.symlinkSync("/dev/zero", path.join(dir, "h", "key-id"));
    const t = Date.now();
    expect((await store().put(Buffer.from("z\n"))).ok).toBe(false);
    expect(Date.now() - t).toBeLessThan(1000);
  });

  it("#3 a lock lost while held (its file replaced) writes nothing more", async () => {
    const s = store();
    await s.record(entry("/p/first"));
    const lockOf = s as unknown as { withIndexLock: (f: () => Promise<void>) => Promise<void> };
    await expect(
      lockOf.withIndexLock(async () => {
        fs.renameSync(path.join(dir, "h", "index.flock"), path.join(dir, "h", "index.flock.old"));
        await s.record(entry("/p/after-loss"));
      }),
    ).rejects.toThrow(/lost while held/);
    expect((await store().list()).map((e) => e.path)).toEqual(["/p/first"]);
  });

  it("#5 after one wait for a held lock, the next tries once without waiting (a command keeping two copies stays within the hook's limit); free again, it is taken", async () => {
    const { spawn } = await import("node:child_process");
    fs.mkdirSync(path.join(dir, "h"), { recursive: true });
    const holder = spawn("/usr/bin/flock", [
      "-o",
      "-x",
      path.join(dir, "h", "index.flock"),
      "/bin/sh",
      "-c",
      "echo held; exec /bin/sleep 12",
    ]);
    await new Promise<void>((r) => holder.stdout.once("data", () => r()));
    let t = Date.now();
    await expect(store().record(entry("/p/1"))).rejects.toThrow(
      /another process holds the history/,
    );
    expect(Date.now() - t).toBeGreaterThan(7000);
    t = Date.now();
    await expect(store().record(entry("/p/2"))).rejects.toThrow(
      /another process holds the history/,
    );
    expect(Date.now() - t).toBeLessThan(1500);
    holder.kill();
    await new Promise((r) => holder.once("exit", r));
    await store().record(entry("/p/3"));
    expect((await store().list()).map((e) => e.path)).toEqual(["/p/3"]);
  }, 40_000);

  it("#1 a spawn of flock that fails (no process left) fails the write; the next one works", async () => {
    const script = path.join(dir, "eagain.mts");
    fs.writeFileSync(
      script,
      `import { HistoryStore } from ${JSON.stringify(path.resolve("src/enclawed/history-store.ts"))};
import { newHistoryKey } from ${JSON.stringify(path.resolve("src/enclawed/history-seal.ts"))};
import { DEFAULT_HISTORY_POLICY } from ${JSON.stringify(path.resolve("src/enclawed/policy.ts"))};
const s = new HistoryStore({ dir: ${JSON.stringify(path.join(dir, "h"))}, limits: DEFAULT_HISTORY_POLICY, key: () => newHistoryKey() });
const e = (p: string) => ({ path: p, realPath: p, op: "write" as const, hash: null, size: 1, tool: "write", toolCallId: null, agentId: null });
process.stdout.write("ready\\n");
await new Promise((r) => process.stdin.once("data", r));
const a = await Promise.race([s.record(e("/p/a")).then(() => "ok", (x) => "refused: " + x.message), new Promise((r) => setTimeout(() => r("hung"), 9000))]);
process.stdout.write(a + "\\n");
await new Promise((r) => process.stdin.once("data", r));
const b = await Promise.race([s.record(e("/p/b")).then(() => "ok", (x) => "refused: " + x.message), new Promise((r) => setTimeout(() => r("hung"), 9000))]);
process.stdout.write(b + "\\n");
process.exit(0);
`,
    );
    const { spawn, execFileSync } = await import("node:child_process");
    const child = spawn(process.execPath, ["--import", "tsx", script], {
      stdio: ["pipe", "pipe", "inherit"],
    });
    const lines: string[] = [];
    const next = () =>
      new Promise<string>((r) => {
        const poll = () => (lines.length ? r(lines.shift()!) : setTimeout(poll, 20));
        poll();
      });
    let buf = "";
    child.stdout.on("data", (d: Buffer) => {
      buf += d.toString();
      const parts = buf.split("\n");
      buf = parts.pop()!;
      lines.push(...parts);
    });
    expect(await next()).toBe("ready");
    const soft = execFileSync(
      "prlimit",
      ["--nproc", "--pid", String(child.pid), "--output=SOFT", "--noheadings"],
      { encoding: "utf8" },
    ).trim();
    execFileSync("prlimit", ["--nproc=1:", "--pid", String(child.pid)]);
    child.stdin.write("go\n");
    expect(await next()).toMatch(/^refused/);
    execFileSync("prlimit", [`--nproc=${soft}:`, "--pid", String(child.pid)]);
    child.stdin.write("go\n");
    expect(await next()).toBe("ok");
  }, 40_000);
});

describe.skipIf(process.platform !== "linux")("red team round 8", () => {
  const old = (p: string) => {
    const t = new Date(Date.now() - 3600_000);
    fs.utimesSync(p, t, t);
  };

  it("#1 a link planted at .pruned empties nothing (the history key, any file): the mark is never followed", async () => {
    fs.mkdirSync(path.join(dir, "h"), { recursive: true });
    const victim = path.join(dir, "history-key.json");
    fs.writeFileSync(victim, "precious\n");
    old(victim);
    fs.symlinkSync(victim, path.join(dir, "h", ".pruned"));
    expect((await store().put(Buffer.from("p1\n"))).ok).toBe(true);
    expect(fs.readFileSync(victim, "utf8")).toBe("precious\n");
    expect(fs.lstatSync(path.join(dir, "h", ".pruned")).isFile()).toBe(true);
  });

  it("#2/#3 a FIFO at .pruned, or at a plain copy the old index names: nothing waits on it", async () => {
    const { execFileSync } = await import("node:child_process");
    fs.mkdirSync(path.join(dir, "h", "objects"), { recursive: true });
    execFileSync("mkfifo", [path.join(dir, "h", ".pruned")]);
    old(path.join(dir, "h", ".pruned"));
    let t = Date.now();
    expect((await store().put(Buffer.from("p2\n"))).ok).toBe(true);
    expect(Date.now() - t).toBeLessThan(3000);
    const x = "a".repeat(64);
    fs.writeFileSync(
      path.join(dir, "h", "index.jsonl"),
      `${JSON.stringify({ v: 1, ts: Date.now(), ...entry("/p/old"), hash: x })}\n`,
    );
    fs.rmSync(path.join(dir, "h", "key-id"), { force: true });
    execFileSync("mkfifo", [path.join(dir, "h", "objects", x)]);
    t = Date.now();
    await store().record(entry("/p/new"));
    expect(Date.now() - t).toBeLessThan(3000);
  });

  it("#5 after a full wait failed, a brief holder is waited for (a short wait), not refused at once", async () => {
    const { spawn } = await import("node:child_process");
    fs.mkdirSync(path.join(dir, "h"), { recursive: true });
    const hold = (s: number) =>
      spawn("/usr/bin/flock", [
        "-o",
        "-x",
        path.join(dir, "h", "index.flock"),
        "/bin/sh",
        "-c",
        `echo held; exec /bin/sleep ${s}`,
      ]);
    const long = hold(9);
    await new Promise<void>((r) => long.stdout.once("data", () => r()));
    await expect(store().record(entry("/p/1"))).rejects.toThrow(
      /another process holds the history/,
    );
    await new Promise((r) => long.once("exit", r));
    const brief = hold(0.3);
    await new Promise<void>((r) => brief.stdout.once("data", () => r()));
    await store().record(entry("/p/2"));
    expect((await store().list()).map((e) => e.path)).toEqual(["/p/2"]);
  }, 40_000);
});

describe("red team round 9", () => {
  it("#2 an index past the cap (planted) is refused at once, not read on every call", async () => {
    fs.mkdirSync(path.join(dir, "h"), { recursive: true });
    const fd = fs.openSync(path.join(dir, "h", "index.jsonl"), "w");
    fs.ftruncateSync(fd, 300 * 1024 * 1024);
    fs.closeSync(fd);
    const t = Date.now();
    await expect(store().list()).rejects.toThrow(/larger than/);
    await expect(store().record(entry("/p/x"))).rejects.toThrow(/larger than/);
    expect((await store().put(Buffer.from("q\n"))).ok).toBe(false);
    expect(Date.now() - t).toBeLessThan(2000);
  });
});
