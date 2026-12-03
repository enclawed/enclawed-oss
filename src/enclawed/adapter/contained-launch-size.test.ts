// The contained launch line carries the containment configuration's path and
// digest, never the configuration itself: it stays short however many secret
// files the project masks and programs it pins, and the run still works.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { containmentSupport } from "../containment/host.js";
import { scriptContainer } from "./contained-launch.js";
import type { ContainedCode } from "./types.js";

const live = containmentSupport().ok;

it.skipIf(!live)(
  "a project with 2,000 secret files and 500 pinned files launches with a line under 8 KiB, and runs",
  async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-launch-size-")));
    const proj = path.join(root, "proj");
    fs.mkdirSync(path.join(proj, "secrets"), { recursive: true });
    fs.mkdirSync(path.join(proj, "lib"), { recursive: true });
    spawnSync("git", ["init", "-q"], { cwd: proj });
    const masks: string[] = [];
    for (let i = 0; i < 2000; i++) {
      const f = path.join(proj, "secrets", `s${i}.env`);
      fs.writeFileSync(f, `API_TOKEN=Qx7vR2mX9pL4kZ8wT1nB${i}\n`);
      masks.push(f);
    }
    const files: { path: string; sha256: string; exec: boolean }[] = [];
    for (let i = 0; i < 500; i++) {
      const f = path.join(proj, "lib", `m${i}.sh`);
      const text = `echo m${i}\n`;
      fs.writeFileSync(f, text);
      files.push({
        path: f,
        sha256: createHash("sha256").update(text).digest("hex"),
        exec: false,
      } as never);
    }
    const code = { files, masks } as unknown as ContainedCode;
    const sc = scriptContainer({ stateDir: path.join(root, "state") });
    try {
      const r = await sc.contain({
        kind: "project-script",
        label: "echo",
        command: "echo launched-ok",
        dialect: "posix",
        cwd: proj,
        projectDir: proj,
        code,
      });
      expect(r.ok, r.ok ? "" : r.message).toBe(true);
      if (!r.ok) {
        return;
      }
      expect(Buffer.byteLength(r.command)).toBeLessThan(8 * 1024);
      const p = spawnSync("/bin/sh", ["-c", r.command], { encoding: "utf8", timeout: 120_000 });
      expect(`${p.stdout}${p.stderr}`).toContain("launched-ok");
      // The configuration file is gone once read.
      expect(
        fs.readdirSync(path.join(root, "state", "contain")).filter((n) => n.endsWith(".json")),
      ).toEqual([]);
    } finally {
      await sc.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
  300_000,
);
