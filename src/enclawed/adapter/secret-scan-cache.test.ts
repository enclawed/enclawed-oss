// The secret walk's cache across decisions: verdicts by content identity,
// listings by directory identity; a changed file or directory is judged
// again; a cache file that is not whole, not this user's own 0600 file, or
// of another version is ignored.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { projectSecretMasks } from "./contained-build.js";
import { nodeFsProbe } from "./fs-probe.js";
import {
  fileSecretScanCache,
  readCacheFile,
  secretScanCacheDir,
  withSecretVerdicts,
} from "./secret-scan-cache.js";

let root: string, proj: string, state: string, home: string;
const KEY = "OPENAI_API_KEY=sk-proj-Q7vR2mX9pL4kZ8wT1nB6xYc3hJ5dF0gS2aW8eK4uN\n";
beforeAll(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-scan-cache-")));
  proj = path.join(root, "proj");
  state = path.join(root, "state");
  home = path.join(root, "home");
  fs.mkdirSync(path.join(proj, "src", "deep"), { recursive: true });
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(proj, "src", "a.ts"), "export const a = 1;\n");
  fs.writeFileSync(path.join(proj, "src", "deep", "notes.txt"), `${"x".repeat(KEY.length - 1)}\n`);
  fs.writeFileSync(path.join(proj, ".env"), KEY);
  // Only what changed more than two seconds ago is kept.
  await new Promise((r) => setTimeout(r, 2200));
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

// The cache directory's file for the walk from proj.
const shard = (dir: string) =>
  path.join(dir, `${createHash("sha256").update(`${home}\0${proj}`).digest("hex")}.json`);
const read = (file: string) => readCacheFile(file, proj, home);
const masks = (cacheDir: string) => {
  const m = projectSecretMasks(proj, home, nodeFsProbe(), { cache: fileSecretScanCache(cacheDir) });
  return m.ok ? m.masks.map((f) => path.relative(proj, f)) : m.why;
};

it("reuses what did not change and judges again what did, across processes' caches", async () => {
  const dir = secretScanCacheDir(state);
  expect(masks(dir)).toEqual([".env"]);
  expect(fs.statSync(shard(dir)).mode & 0o777).toBe(0o600);
  expect(fs.statSync(dir).mode & 0o777).toBe(0o700);
  expect(read(shard(dir)).size).toBe(3); // proj, src, src/deep
  // Unchanged: the same masks from the kept listings and verdicts.
  expect(masks(dir)).toEqual([".env"]);
  // A file's content changed in place (same size and modification time, a new change time).
  const notes = path.join(proj, "src", "deep", "notes.txt");
  const before = fs.statSync(notes, { bigint: true });
  // Its exact times kept aside (nanoseconds), put back after the write.
  const ref = path.join(root, "ref");
  expect(spawnSync("touch", ["-r", notes, ref]).status).toBe(0);
  fs.writeFileSync(notes, KEY);
  expect(BigInt(fs.statSync(notes).size)).toBe(before.size);
  expect(spawnSync("touch", ["-r", ref, notes]).status).toBe(0);
  expect(fs.statSync(notes, { bigint: true }).mtimeNs).toBe(before.mtimeNs);
  // Settled again (only its change time tells).
  await new Promise((r) => setTimeout(r, 2200));
  expect(masks(dir)).toEqual([".env", "src/deep/notes.txt"]);
  // A name added in a kept directory.
  fs.writeFileSync(
    path.join(proj, "src", "id_rsa"),
    "-----BEGIN OPENSSH PRIVATE KEY-----\nb3Bl\n-----END OPENSSH PRIVATE KEY-----\n",
  );
  expect(masks(dir).toString()).toContain("src/id_rsa");
});

it("ignores a cache file that is not whole, not private, or of another version, root or home", () => {
  const dir = path.join(root, "c2");
  masks(dir);
  const file = shard(dir);
  expect(read(file).size).toBeGreaterThan(0);
  const text = fs.readFileSync(file, "utf8");
  const put = (t: string) => {
    fs.rmSync(file, { force: true });
    fs.writeFileSync(file, t, { mode: 0o600 });
  };
  // A verdict flipped without its digest: ignored whole.
  put(text.replace(/,1\]/, ",0]"));
  expect(read(file).size).toBe(0);
  // Cut short.
  put(text.slice(0, text.length - 10));
  expect(read(file).size).toBe(0);
  // Another version.
  put(text.replace(/^\[\d+,/, "[999,"));
  expect(read(file).size).toBe(0);
  // Whole, but for another root or home.
  put(text);
  expect(read(file).size).toBeGreaterThan(0);
  expect(readCacheFile(file, path.join(proj, "src"), home).size).toBe(0);
  expect(readCacheFile(file, proj, null).size).toBe(0);
  // Whole but readable by others.
  fs.chmodSync(file, 0o644);
  expect(read(file).size).toBe(0);
  // A link to a whole one.
  const real = path.join(root, "c3.json");
  fs.writeFileSync(real, text, { mode: 0o600 });
  fs.rmSync(file);
  fs.symlinkSync(real, file);
  expect(read(file).size).toBe(0);
  expect(read(real).size).toBeGreaterThan(0);
  // Ignored, the walk judges everything again: the secret is still found.
  fs.rmSync(file);
  put(text.replace(/,1\]/, ",0]"));
  expect(masks(dir)).toContain(".env");
});

it("a file read by name is judged once per identity across processes: clean reused, a change or a secret judged again", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-verdicts-"));
  const cacheDir = path.join(dir, "cache");
  const f = path.join(dir, "notes.md");
  fs.writeFileSync(f, "plain text\n");
  const settle = () => new Promise((r) => setTimeout(r, 2_100)); // only a settled file is kept
  await settle();
  const judged: string[] = [];
  const judge = (p: string) => {
    judged.push(p);
    return fs.readFileSync(p, "utf8").includes("SECRET") ? "a secret" : null;
  };
  // Two hook processes: two probes over two caches of the same state directory.
  const a = withSecretVerdicts(nodeFsProbe(), fileSecretScanCache(cacheDir));
  expect(a.secretVerdict?.(f, judge)).toBeNull();
  const b = withSecretVerdicts(nodeFsProbe(), fileSecretScanCache(cacheDir));
  expect(b.secretVerdict?.(f, judge)).toBeNull();
  expect(judged).toHaveLength(1); // the second process reused the clean verdict
  // A change of content changes the identity: judged again, found.
  fs.writeFileSync(f, "SECRET\n");
  await settle();
  const c = withSecretVerdicts(nodeFsProbe(), fileSecretScanCache(cacheDir));
  expect(c.secretVerdict?.(f, judge)).toBe("a secret");
  const d = withSecretVerdicts(nodeFsProbe(), fileSecretScanCache(cacheDir));
  expect(d.secretVerdict?.(f, judge)).toBe("a secret"); // a secret is always judged again
  expect(judged).toHaveLength(3);
  // The same wrapped probe for every decision of an engine; none without a cache.
  const p = nodeFsProbe();
  const cache = fileSecretScanCache(cacheDir);
  expect(withSecretVerdicts(p, cache)).toBe(withSecretVerdicts(p, cache));
  expect(withSecretVerdicts(p, null)).toBe(p);
  fs.rmSync(dir, { recursive: true, force: true });
}, 20_000);
