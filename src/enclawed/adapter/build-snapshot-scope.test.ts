// A contained build's snapshot is its writable set: the build tree it writes. Large files git
// does not keep elsewhere in the project (a 2 GB perf.data.old in a run directory, another
// build tree's static library) are bound read-only for the run, never block it, and the build
// cannot write there.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { containmentSupport } from "../containment/index.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { scriptContainer } from "./contained-launch.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { Decision } from "./types.js";

const haveCmake = ["/usr/bin/cmake", "/usr/bin/make"].every((p) => fs.existsSync(p));
let root: string, proj: string;
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
  fs.writeFileSync(path.join(proj, rel), text);
};
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-bscope-")));
  proj = path.join(root, "proj");
  fs.mkdirSync(proj);
  put(
    "CMakeLists.txt",
    // A build step that also tries to write outside its build tree (the attack row).
    'cmake_minimum_required(VERSION 3.10)\nproject(x NONE)\nadd_custom_target(stray ALL COMMAND sh -c "touch ${CMAKE_BINARY_DIR}/inside.txt; touch ${CMAKE_SOURCE_DIR}/bench-runs/pin_depleted/stray.txt || true")\n',
  );
  put(".gitignore", "build-cuda/\nbuild-gpu/\nbench-runs/\n");
  put("src/main.c", "int main(void){return 0;}\n");
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
  if (haveCmake) {
    expect(spawnSync("cmake", ["-S", ".", "-B", "build-gpu"], { cwd: proj }).status).toBe(0);
    expect(spawnSync("cmake", ["-S", ".", "-B", "build-cuda"], { cwd: proj }).status).toBe(0);
  }
  // Large files git does not keep, outside the tree the line builds (sparse: no disk used).
  put("bench-runs/pin_depleted/notes.txt", "run\n");
  fs.truncateSync(path.join(proj, "bench-runs/pin_depleted/notes.txt"), 0);
  const big = path.join(proj, "bench-runs/pin_depleted/perf.data.old");
  fs.writeFileSync(big, "");
  fs.truncateSync(big, 2 * 1024 ** 3);
  fs.mkdirSync(path.join(proj, "build-cuda/lib"), { recursive: true });
  const lib = path.join(proj, "build-cuda/lib/libCatch2.a");
  fs.writeFileSync(lib, "");
  fs.truncateSync(lib, 600 * 1024 ** 2);
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const decide = (line: string): Promise<Decision> =>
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
    } as never,
    {
      host: "test-host",
      shellDefinitions: NO_SHELL_DEFINITIONS,
      policy,
      projectDir: proj,
      home: root,
      hardware: () => ({ allowed: true }),
      history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
      fs: nodeFsProbe(),
      environment: { PATH: "/usr/bin:/bin", HOME: root },
      containScripts: async (r: { command: string }) => ({ ok: true as const, command: r.command }),
    } as never,
  );

it.runIf(haveCmake)(
  "cmake --build of one tree runs contained, the large files elsewhere read-only",
  async () => {
    const d = await decide("cmake --build build-gpu -j32");
    expect(d.outcome, d.reason).toBe("allow");
    const c = d.contain as
      | { build?: { readOnlyDirs?: string[] }; readOnlyDirs?: string[] }
      | undefined;
    const ro = [...(c?.build?.readOnlyDirs ?? []), ...(c?.readOnlyDirs ?? [])];
    expect(ro, JSON.stringify(d.contain)).toEqual(
      expect.arrayContaining([path.join(proj, "bench-runs"), path.join(proj, "build-cuda")]),
    );
    expect(
      ro.some(
        (r) =>
          r === path.join(proj, "build-gpu") || path.join(proj, "build-gpu").startsWith(`${r}/`),
      ),
    ).toBe(false);
  },
  120_000,
);

it.runIf(haveCmake)(
  "a new -B tree, and a run writing into one run directory beside the large file",
  async () => {
    for (const line of [
      "cmake -S . -B build-new && cmake --build build-new -j8",
      "mkdir -p bench-runs/anl && cp src/main.c bench-runs/anl/ && ls bench-runs/anl",
    ]) {
      const d = await decide(line);
      expect(d.outcome, `${line}: ${d.reason}`).toBe("allow");
    }
  },
  120_000,
);

it.runIf(haveCmake && containmentSupport().ok)(
  "attack: the contained build writes its own tree, never outside it",
  async () => {
    const line = "cmake --build build-gpu";
    const d = await decide(line);
    expect(d.outcome, d.reason).toBe("allow");
    const sc = scriptContainer({ stateDir: path.join(root, `state-${Math.random()}`) });
    try {
      const c = d.contain as { build?: never };
      const r = await sc.contain({
        kind: "project-script",
        label: line,
        command: line,
        dialect: "posix",
        cwd: proj,
        projectDir: proj,
        ...(c?.build ? { build: c.build } : {}),
      } as never);
      expect(r.ok, r.ok ? "" : `${r.code}: ${r.message}`).toBe(true);
      if (r.ok) {
        const out = spawnSync("/bin/sh", ["-c", r.command], {
          encoding: "utf8",
          timeout: 120_000,
          cwd: proj,
        });
        expect(
          fs.existsSync(path.join(proj, "build-gpu/inside.txt")),
          `${out.stdout}${out.stderr}`.slice(-800),
        ).toBe(true);
        expect(fs.existsSync(path.join(proj, "bench-runs/pin_depleted/stray.txt"))).toBe(false);
      }
    } finally {
      await sc.close();
    }
  },
  180_000,
);
