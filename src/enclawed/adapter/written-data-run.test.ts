// A line that writes a data file with content not known here (sed ... >
// settings.xml) and then runs a program that reads it is decided as any line:
// a data file a program reads is data (the contained run keeps its snapshot).
// Only a file a later command executes, sources, gives to a program that runs
// files, imports as code, or that configures what runs (a Makefile,
// CMakeLists.txt) keeps "it writes a file and then runs it".
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { PreActionEvent } from "./types.js";

let root: string, home: string, proj: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-wdata-")));
  home = path.join(root, "home");
  proj = path.join(home, "openmc_gpu");
  const put = (rel: string, text: string, mode = 0o644) => {
    fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
    fs.writeFileSync(path.join(proj, rel), text, { mode });
  };
  for (const f of ["geometry.xml", "materials.xml", "settings.xml"]) {
    put(`bench-runs/anl/medium/${f}`, `<${f}/>\n`);
  }
  put(".gitignore", "build-cuda/\nbench-runs/\n");
  put("build-cuda/CMakeCache.txt", "# This is the CMakeCache file.\n");
  put("build-cuda/bin/openmc", "#!/bin/sh\necho TIMING STATISTICS\n", 0o755);
  put("CMakeLists.txt", "cmake_minimum_required(VERSION 3.10)\nproject(x NONE)\n");
  fs.mkdirSync(path.join(home, "nuclear_data", "nndc_hdf5"), { recursive: true });
  fs.writeFileSync(path.join(home, "nuclear_data", "nndc_hdf5", "cross_sections.xml"), "<x/>\n");
  const g = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  g("init", "-q");
  g("add", "-A");
  g("commit", "-qm", "init");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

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

it("the owner's benchmark setup: a settings file written by sed, read by a build-tree binary, runs contained", async () => {
  const line = `cd ~/openmc_gpu/bench-runs/anl && mkdir -p fmt_check && cp medium/geometry.xml medium/materials.xml fmt_check/ && sed -e 's#<settings/>#<settings><particles>1000</particles></settings>#' medium/settings.xml > fmt_check/settings.xml && cd fmt_check && OPENMC_CROSS_SECTIONS=~/nuclear_data/nndc_hdf5/cross_sections.xml ~/openmc_gpu/build-cuda/bin/openmc 2>&1 | sed -n '/TIMING STATISTICS/,$p'`;
  const d = await decide(line);
  expect(d.reason).not.toMatch(/writes a file and then runs or imports it/);
  expect([d.outcome, Boolean(d.contain)], d.reason).toEqual(["allow", true]);
});

it("attack: a script, a module or a build file written and then run, imported or built still asks", async () => {
  for (const line of [
    "sed -e 's/x/y/' bench-runs/anl/medium/settings.xml > run.sh && ./run.sh",
    "sed -e 's/x/y/' bench-runs/anl/medium/settings.xml > run.sh && sh run.sh",
    "sed -e 's/x/y/' bench-runs/anl/medium/settings.xml > m.py && python3 -c 'import m'",
    "sed -e 's/x/y/' bench-runs/anl/medium/settings.xml > CMakeLists.txt && cmake -S . -B build-x",
  ]) {
    const d = await decide(line);
    expect(d.reason, line).toMatch(/writes a file and then runs or imports it/);
  }
});
