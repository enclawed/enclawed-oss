// The owner's CUDA project (a CMake project with several configured build trees, each with its
// FetchContent `_deps`, CMakeFiles and test binaries; a bench-runs directory of large run
// outputs; a baseline-logs directory the build's log is redirected into): an ordinary build of
// one tree runs contained. Its own tree's build output is regenerated (not snapshotted); the
// other build trees and the directories the line does not name are shown read-only (not
// snapshotted); only what the line can change counts against the snapshot's budget.
//
// The owner's trees were configured by the agent once (a contained configure, sessions ago)
// and reconfigured since outside the agent: their markers hold what the build system wrote,
// not what the agent's change left. Such a tree is still the build system's own.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { prepareFsWriteHistory } from "../fs-reversibility.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { projectSnapshotPlan } from "./contained-exec.js";
import { decidePreAction } from "./engine.js";
import {
  memoryFileIntegrityLedger,
  memoryTraceSink,
  type FileIntegrityLedger,
} from "./file-integrity.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { Decision, PreActionEvent } from "./types.js";

const tools = ["/usr/bin/cmake", "/usr/bin/make"].every((p) => fs.existsSync(p));
let root: string, proj: string, home: string;
let ledger: FileIntegrityLedger;
const put = (rel: string, text: string | Buffer) => {
  fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
  fs.writeFileSync(path.join(proj, rel), text);
};
// A sparse file of `bytes` (no disk used) starting with `head`.
const big = (rel: string, bytes: number, head: string | Buffer = "\0") => {
  fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
  const fd = fs.openSync(path.join(proj, rel), "w");
  fs.writeSync(fd, typeof head === "string" ? Buffer.from(head) : head);
  fs.ftruncateSync(fd, bytes);
  fs.closeSync(fd);
};
const ELF = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]);
const CACHE = (n: number) => `# This is the CMakeCache file.\nCMAKE_CUDA_FLAGS:STRING=-O${n}\n`;
const DEPS = ["catch2", "fmt", "pugixml"];

// One configured CMake build tree of the shape the owner's trees have (~2000 files, more bytes than one snapshot takes).
const buildTree = (t: string, scale: number) => {
  put(`${t}/CMakeCache.txt`, CACHE(0));
  for (const f of [
    "Makefile",
    "cmake_install.cmake",
    "CTestTestfile.cmake",
    "DartConfiguration.tcl",
    "compile_commands.json",
  ]) {
    put(`${t}/${f}`, `# ${f}\n`);
  }
  for (let i = 0; i < 100 * scale; i++) {
    big(`${t}/CMakeFiles/openmc.dir/src/f${i}.cpp.o`, 100 * 1024);
    put(`${t}/CMakeFiles/openmc.dir/src/f${i}.cpp.o.d`, "d");
    put(`${t}/CMakeFiles/openmc.dir/src/f${i}.txt`, "t");
  }
  for (const dep of DEPS) {
    for (let i = 0; i < 100 * scale; i++) {
      put(`${t}/_deps/${dep}-src/src/f${i}.hpp`, "h");
      put(`${t}/_deps/${dep}-src/docs/f${i}.md`, "m");
    }
    for (let i = 0; i < 30 * scale; i++) {
      put(`${t}/_deps/${dep}-build/CMakeFiles/f${i}.o`, "o");
    }
    // FetchContent's sub-build: a CMake build tree of its own inside the outer one.
    put(`${t}/_deps/${dep}-subbuild/CMakeCache.txt`, "# subbuild\n");
    put(`${t}/_deps/${dep}-subbuild/CMakeLists.txt`, "# subbuild\n");
    for (let i = 0; i < 12; i++) {
      put(`${t}/_deps/${dep}-subbuild/${dep}-populate-prefix/src/${dep}-populate-stamp/s${i}`, "");
    }
  }
  for (let i = 0; i < 18; i++) {
    big(`${t}/bin/test_${i}`, 256 * 1024, ELF);
  }
  for (const l of ["libCatch2.a", "libfmt.a", "libpugixml.a", "libopenmc_test.a"]) {
    big(`${t}/lib/${l}`, 1024 * 1024, "!<arch>\n");
  }
  put(`${t}/include/openmc/version.h`, "#define V 1\n");
  put(`${t}/tests/cpp_unit_tests/Makefile`, "# m\n");
  put(`${t}/tests/cpp_unit_tests/CTestTestfile.cmake`, "# c\n");
  put(`${t}/Testing/Temporary/LastTest.log`, "ok\n");
  put(`${t}/Testing/Temporary/CTestCostData.txt`, "1\n");
};
const TREES = [
  ["build-cuda", 2],
  ["build-cpu", 2],
  ["build-cuda-fma", 1],
  ["build-cpu-mpi", 1],
  ["build-simd-v2", 1],
  ["build-simd-v3", 1],
  ["build-simd-v4", 1],
] as const;

beforeAll(() => {
  if (!tools) {
    return;
  }
  root = fs.realpathSync(
    fs.mkdtempSync(path.join(process.env.TMPDIR ?? os.tmpdir(), "enclawed-cuda-scope-")),
  );
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(home, { recursive: true });
  put("CMakeLists.txt", "cmake_minimum_required(VERSION 3.10)\nproject(x C)\n");
  put(".gitignore", "build*/\n*.h5\n*.log\ntallies.out\n__pycache__/\n*.egg-info/\n");
  for (let i = 0; i < 40; i++) {
    put(`src/f${i}.cpp`, `int f${i};\n`);
    put(`include/openmc/f${i}.h`, `int f${i};\n`);
    put(`tests/regression_tests/t${i}/test.py`, "x = 1\n");
  }
  put("openmc/__init__.py", "x = 1\n");
  put("tools/ci/run.sh", "#!/bin/sh\ntrue\n");
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
  fs.appendFileSync(path.join(proj, ".git/info/exclude"), "bench-runs/\nbaseline-logs/\n");
  for (const [t, s] of TREES) {
    buildTree(t, s);
  }
  // A build directory without a marker (hand-built benchmarks).
  for (let i = 0; i < 6; i++) {
    big(`build-bench/bench_${i}`, 1024 * 1024, ELF);
  }
  // Run outputs: ~290 files, a file larger than history keeps, some of them large.
  for (let d = 0; d < 22; d++) {
    for (let i = 0; i < 12; i++) {
      put(`bench-runs/run${d}/out${i}.json`, `{"i":${i}}\n`);
    }
    big(`bench-runs/run${d}/perf.data`, 512 * 1024);
  }
  big("bench-runs/pin_depleted/perf.data.old", 20 * 1024 * 1024);
  for (let i = 0; i < 54; i++) {
    put(`baseline-logs/log${i}.log`, `log ${i}\n`);
  }
  put("baseline-logs/cuda-build.log", "old build log\n");
  for (let i = 0; i < 30; i++) {
    put(`baseline-logs/roofline-cpu/r${i}.json`, "{}\n");
  }
  for (let i = 0; i < 40; i++) {
    put(`tests/regression_tests/t${i}/__pycache__/test.cpython-312.pyc`, "pyc");
  }
  put("openmc.egg-info/PKG-INFO", "x\n");
  for (const f of ["statepoint.1.h5", "statepoint.10.h5", "summary.h5", "tallies.out"]) {
    put(f, "data\n");
  }
  put("build-cpu.build.log", "log\n");
  ledger = memoryFileIntegrityLedger(proj, { git: false, trace: memoryTraceSink() });
  ledger.compareAtLaunch(ledger.snapshot());
  // Sessions ago the agent configured every tree (contained)...
  ledger.beginAuditedAction(
    "configure",
    { writes: "any", reads: "any" },
    { session: "earlier", contained: true },
  );
  for (const [t] of TREES) {
    put(`${t}/CMakeCache.txt`, CACHE(1));
    for (const dep of DEPS) {
      put(`${t}/_deps/${dep}-subbuild/CMakeCache.txt`, "# subbuild 1\n");
    }
  }
  ledger.endAuditedAction("configure");
  // ... and the owner reconfigured them since, outside the agent (new flags).
  for (const [t] of TREES) {
    put(`${t}/CMakeCache.txt`, CACHE(3));
    for (const dep of DEPS) {
      put(`${t}/_deps/${dep}-subbuild/CMakeCache.txt`, "# subbuild 3\n");
    }
  }
}, 600_000);
afterAll(() => {
  if (root) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
// What the last decision snapshotted first (absolute paths).
let snapshotted: string[] = [];
const decide = (line: string, cwd = proj): Promise<Decision> => {
  snapshotted = [];
  return decidePreAction(
    {
      type: "pre-action",
      actor: { sessionId: "now", subagentId: null },
      callId: `c-${Math.random()}`,
      tool: "Bash",
      policyIds: ["bash", "exec"],
      kind: "shell",
      params: { command: line },
      cwd,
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
      history: {
        store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }),
        prepare: (p: Parameters<typeof prepareFsWriteHistory>[0]) => {
          snapshotted.push(...p.targets.map((t) => t.absPath ?? t.path));
          return prepareFsWriteHistory(p);
        },
      },
      fs: nodeFsProbe(),
      environment: { PATH: "/usr/local/bin:/usr/bin:/bin", HOME: home },
      fileIntegrity: ledger,
      containScripts: async (req: { command: string }) => ({
        ok: true as const,
        command: req.command,
      }),
    } as never,
  );
};
const contained = (d: Decision) => d.outcome === "allow" && Boolean(d.contain);
type Build = { readOnlyDirs?: string[]; readOnlyFiles?: string[] };
const buildOf = (d: Decision) => (d.contain as { build?: Build } | undefined)?.build ?? {};
const readOnly = (d: Decision, rel: string) =>
  (buildOf(d).readOnlyDirs ?? []).some(
    (r) => r === path.join(proj, rel) || path.join(proj, rel).startsWith(`${r}/`),
  );
const snapshottedUnder = (rel: string) =>
  snapshotted.filter((f) => f.startsWith(`${path.join(proj, rel)}/`));

const ROOT_LINE =
  'cmake --build build-cuda --parallel 32 > baseline-logs/cuda-build.log 2>&1; echo "build exit=$?"; grep -E " error|error:" baseline-logs/cuda-build.log | head -3';
const CD_LINE = () =>
  `cd ${proj}/build-cuda && cmake . > /dev/null && make -j32 2>&1 | grep -E "error|Error" | head -30; make -j32 2>&1 | tail -2`;

describe.runIf(tools)("the owner's CUDA project", () => {
  it("cmake --build of one tree from the project root runs contained, the rest read-only", async () => {
    const d = await decide(ROOT_LINE);
    expect(contained(d), d.reason).toBe(true);
    expect(d.codes).toContain("contained-build");
    for (const rel of ["build-cpu", "build-cuda-fma", "bench-runs", "src", "build-bench"]) {
      expect(readOnly(d, rel), `${rel}: ${JSON.stringify(buildOf(d).readOnlyDirs)}`).toBe(true);
    }
    expect(readOnly(d, "build-cuda")).toBe(false);
    // Only what the line can change is snapshotted: the log it redirects into (a file it
    // names, outside its build tree), never its tree's build output.
    expect(snapshotted).toContain(path.join(proj, "baseline-logs/cuda-build.log"));
    for (const rel of [
      "build-cuda/CMakeFiles",
      "build-cuda/_deps",
      "build-cuda/bin",
      "bench-runs",
    ]) {
      expect(snapshottedUnder(rel), rel).toEqual([]);
    }
    // Data in its build tree that is not build output is still kept.
    expect(snapshotted).toContain(path.join(proj, "build-cuda/Testing/Temporary/LastTest.log"));
  });
  it("cd into the build tree, cmake . and make run contained, the rest read-only", async () => {
    for (const cwd of [proj, path.join(proj, "build-cuda")]) {
      const d = await decide(CD_LINE(), cwd);
      expect(contained(d), d.reason).toBe(true);
      expect(d.codes).toContain("contained-build");
      for (const rel of ["build-cpu", "bench-runs", "src", "baseline-logs"]) {
        expect(readOnly(d, rel), `${rel}: ${JSON.stringify(buildOf(d).readOnlyDirs)}`).toBe(true);
      }
      expect(readOnly(d, "build-cuda")).toBe(false);
      expect(snapshottedUnder("build-cuda/_deps"), cwd).toEqual([]);
    }
  });
  it("attack: a line naming a file outside its build tree still snapshots it", async () => {
    const d = await decide(
      "cmake --build build-cuda -j8 && cp build-cuda/bin/test_0 bench-runs/run0/out0.json",
    );
    expect(contained(d), d.reason).toBe(true);
    expect(readOnly(d, "bench-runs/run0/out0.json")).toBe(false);
    expect(snapshotted).toContain(path.join(proj, "bench-runs/run0/out0.json"));
    expect(readOnly(d, "build-cpu")).toBe(true);
    expect(readOnly(d, "src")).toBe(true);
  });
  it("attack: a marker holding what an unasked agent write left makes nothing regenerable", async () => {
    // The agent writes a marker into a directory of results git ignores, beside data shaped
    // like build output (an object file, an executable), and builds "it".
    ledger.beginAuditedAction(
      "plant",
      { writes: "any", reads: "any" },
      { session: "now", contained: false },
    );
    put("build-results/CMakeCache.txt", CACHE(0));
    ledger.endAuditedAction("plant");
    put("build-results/CMakeFiles/run.o", "precious\n");
    put("build-results/solver", ELF);
    try {
      expect(ledger.settledMarker(path.join(proj, "build-results/CMakeCache.txt"), "now")).toBe(
        false,
      );
      const d = await decide("cmake --build build-results -j8");
      expect(contained(d), d.reason).toBe(true);
      expect(snapshotted).toEqual(
        expect.arrayContaining([
          path.join(proj, "build-results/CMakeFiles/run.o"),
          path.join(proj, "build-results/solver"),
        ]),
      );
      // A marker planted into the sources (git tracks files there): never a build tree.
      put("src/CMakeCache.txt", CACHE(0));
      put("src/f0.o", "o\n");
      const s = projectSnapshotPlan(proj, new Map([["src/f0.cpp", "x"]]), {
        maxFiles: 100_000,
        maxBytes: 2 ** 50,
        maxFileBytes: 2 ** 40,
        readOnlyDirs: TREES.map(([t]) => path.join(proj, t)),
        settledMarker: () => true,
      });
      expect(s.ok && s.files.map((f) => path.relative(proj, f))).toContain("src/f0.o");
    } finally {
      fs.rmSync(path.join(proj, "build-results"), { recursive: true, force: true });
      fs.rmSync(path.join(proj, "src/CMakeCache.txt"), { force: true });
      fs.rmSync(path.join(proj, "src/f0.o"), { force: true });
    }
  });
});
