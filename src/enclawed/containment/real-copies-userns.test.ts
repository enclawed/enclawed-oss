// The /var/tmp fallback for the real-program copies is keyed by the uid outside any user
// namespace: under `unshare -r` (a test runner's namespace) the uid inside is 0 for every
// user, so a name keyed by it collided between users (/var/tmp/enclawed-real-0 owned by one
// user broke the next one's contained runs). The ownership, 0700 and no-link checks are kept.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it } from "vitest";
import { outsideUid } from "./real-copies.js";

const HERE = new URL("./real-copies.ts", import.meta.url).pathname;
const base = fs.mkdtempSync(path.join(os.tmpdir(), "real-copies-userns-"));
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const userns = spawnSync("unshare", ["-r", "true"]).status === 0;

it("the uid outside the namespace, from the uid map", () => {
  const uid = process.getuid?.() ?? 0;
  expect(outsideUid(`         0       1000          1\n`)).toBe(uid === 0 ? 1000 : uid);
  expect(outsideUid(`         0          0 4294967295\n`)).toBe(uid);
  expect(outsideUid(null)).toBe(uid);
});

it.runIf(userns)(
  "inside unshare -r the copies' fallback is the real user's own, and passes its checks",
  () => {
    const real = process.getuid?.() ?? 0;
    const r = spawnSync(
      "unshare",
      [
        "-r",
        process.execPath,
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        `const m = await import(${JSON.stringify(HERE)});
       process.stdout.write(JSON.stringify({ uid: process.getuid(), fallback: m.realCopiesFallbackDir(), dir: m.realCopiesDir() }));`,
      ],
      {
        encoding: "utf8",
        // The cache in a scratch place: the /var/tmp fallback is used.
        env: { ...process.env, XDG_CACHE_HOME: path.join("/tmp", path.basename(base)) },
        timeout: 60_000,
      },
    );
    expect(r.status, r.stderr).toBe(0);
    const o = JSON.parse(r.stdout) as { uid: number; fallback: string; dir: string };
    expect(o.uid).toBe(0);
    expect(o.fallback).toBe(`/var/tmp/enclawed-real-${real}`);
    expect(o.dir).toBe(o.fallback);
  },
);
