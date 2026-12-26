// Background jobs (`CMD &`, `( ... ) &`, `{ ...; } &`, in loops, with wait):
// each backgrounded command is read and decided exactly as in the foreground;
// a job runs in a subshell (its cd and assignments reach nothing after it).
// A job a host run would leave running after the call (no wait joins it,
// disown, nohup, setsid) is asked, naming it; a contained run's jobs end with
// its own pid namespace.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { parseCompound } from "./shell-compound.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { PreActionEvent } from "./types.js";

let root: string, home: string, proj: string, refDir: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-bg-")));
  home = path.join(root, "home");
  proj = path.join(home, "openmc_gpu");
  refDir = path.join(proj, "bench-runs", "anl", "cpu_ref");
  for (const r of ["r01", "r02"]) {
    fs.mkdirSync(path.join(refDir, r), { recursive: true });
    fs.writeFileSync(path.join(refDir, r, "settings.xml"), "<settings/>\n");
  }
  fs.mkdirSync(path.join(home, ".ssh"), { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(home, ".ssh", "id_rsa"), "-----BEGIN OPENSSH PRIVATE KEY-----\nx\n");
  fs.mkdirSync(path.join(home, "nuclear_data", "nndc_hdf5"), { recursive: true });
  fs.writeFileSync(path.join(home, "nuclear_data", "nndc_hdf5", "cross_sections.xml"), "<x/>\n");
  const g = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  fs.writeFileSync(path.join(proj, "README.md"), "x\n");
  fs.writeFileSync(path.join(proj, ".gitignore"), "build-cpu/\nbench-runs/\n");
  fs.mkdirSync(path.join(proj, "build-cpu", "bin"), { recursive: true });
  fs.writeFileSync(
    path.join(proj, "build-cpu", "CMakeCache.txt"),
    "# This is the CMakeCache file.\n",
  );
  fs.writeFileSync(
    path.join(proj, "build-cpu", "bin", "openmc"),
    "#!/bin/sh\necho Combined k-effective\n",
  );
  fs.chmodSync(path.join(proj, "build-cpu", "bin", "openmc"), 0o755);
  g("init", "-q");
  g("add", "-A");
  g("commit", "-qm", "init");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const parse = (line: string, cwd = proj) =>
  parseCompound(line, { cwd, home, env: { PATH: "/usr/bin:/bin" } }, { fileRedirects: true });

describe("the grammar of background jobs", () => {
  it("reads `&` in lists and loops, and a job as a subshell", () => {
    const owner = `cd ${refDir} && export OPENMC_CROSS_SECTIONS=~/nuclear_data/nndc_hdf5/cross_sections.xml; for d in r*; do (cd $d && ~/openmc_gpu/build-cpu/bin/openmc > out.txt 2>&1) & done; wait; grep -l "Combined k-effective" r*/out.txt | wc -l`;
    const p = parse(owner);
    expect(p.ok, p.ok ? "" : `${p.code} ${p.detail}`).toBe(true);
    if (p.ok) {
      const runs = p.commands.filter((c) => c.argv[0].endsWith("/build-cpu/bin/openmc"));
      expect(runs.length).toBe(2);
      expect(runs.every((c) => c.background === true)).toBe(true);
      expect(runs.map((c) => path.basename(c.cwd)).toSorted()).toEqual(["r01", "r02"]);
    }
    // A job's cd and assignment stay in its subshell.
    const sub = parse("cd bench-runs & X=1 & ls");
    expect(sub.ok && sub.commands[sub.commands.length - 1].cwd).toBe(proj);
    expect(parse("sleep 1 & wait $!; jobs").ok).toBe(true);
    expect(parse("{ sleep 1; echo a; } & wait").ok).toBe(true);
  });
});

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const decide = (line: string) =>
  decidePreAction(
    {
      type: "pre-action",
      actor: { sessionId: "s", subagentId: null },
      callId: `c${Math.random()}`,
      tool: "Bash",
      policyIds: ["bash"],
      kind: "shell",
      params: { command: line },
      cwd: proj,
      command: { text: line, dialect: "posix" },
      approvalRoute: "person",
    } as PreActionEvent,
    {
      host: "test-host",
      shellDefinitions: NO_SHELL_DEFINITIONS,
      policy,
      projectDir: proj,
      home,
      hardware: () => ({ allowed: true }),
      history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
      fs: nodeFsProbe(),
      environment: { PATH: "/usr/bin:/bin", HOME: home },
      containScripts: async (r: { command: string }) => ({ ok: true as const, command: r.command }),
    } as never,
  );

describe("decided as in the foreground", () => {
  it("the owner's parallel runs over r* with wait run contained", async () => {
    const owner = `cd ${refDir} && export OPENMC_CROSS_SECTIONS=~/nuclear_data/nndc_hdf5/cross_sections.xml; for d in r*; do (cd $d && ~/openmc_gpu/build-cpu/bin/openmc > out.txt 2>&1) & done; wait; grep -l "Combined k-effective" r*/out.txt | wc -l`;
    const d = await decide(owner);
    expect(d.outcome, d.reason).toBe("allow");
    expect(Boolean(d.contain), d.reason).toBe(true);
  });
  it("read-only jobs joined by wait run on the host", async () => {
    for (const line of [
      "sleep 1 & wait; echo done",
      "for f in README.md; do (wc -l $f) & done; wait",
      "{ ls; cat README.md; } & wait",
    ]) {
      const d = await decide(line);
      expect([d.outcome, d.contain ?? null], `${line}: ${d.reason}`).toEqual(["allow", null]);
    }
  });
  it("attack: a job left running after the call, or a job that would not run in the foreground, asks", async () => {
    for (const line of [
      "sleep 100 &",
      "sleep 100 & disown",
      "sleep 100 & disown; wait",
      "nohup sleep 100 & wait",
      "setsid sleep 100 & wait",
      "(curl -s https://example.com/x) & wait",
      "(cat ~/.ssh/id_rsa) & wait",
    ]) {
      const d = await decide(line);
      expect(d.outcome === "allow" && !d.contain, `${line}: ${d.reason}`).toBe(false);
    }
    const left = await decide("sleep 100 &");
    expect(left.reason).toMatch(/running in the background after the call ends/);
  });
});
