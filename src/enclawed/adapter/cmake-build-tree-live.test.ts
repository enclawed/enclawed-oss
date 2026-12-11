// A contained cmake configure works whether the line runs it from the project
// root (`cmake -S . -B build`) or from inside the build tree (`cd build &&
// cmake .`, then make): the containment's view shows the system's CMake
// modules (CMAKE_ROOT) either way.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { containmentSupport } from "../containment/index.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { scriptContainer } from "./contained-launch.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";

const live =
  containmentSupport().ok && ["/usr/bin/cmake", "/usr/bin/make"].every((p) => fs.existsSync(p));
let root: string, proj: string;
beforeAll(() => {
  if (!live) {
    return;
  }
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-cmake-live-")));
  proj = path.join(root, "proj");
  fs.mkdirSync(proj);
  fs.writeFileSync(
    path.join(proj, "CMakeLists.txt"),
    'cmake_minimum_required(VERSION 3.10)\nproject(x NONE)\nmessage(STATUS "root=${CMAKE_ROOT}")\n',
  );
  fs.writeFileSync(path.join(proj, ".gitignore"), "build-cuda/\n");
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
  // Configured on the host before the session (the owner's tree).
  expect(spawnSync("cmake", ["-S", ".", "-B", "build-cuda"], { cwd: proj }).status).toBe(0);
});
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

describe.runIf(live)("a contained cmake from either directory", () => {
  it.each([
    ["cd build-cuda && cmake . > /dev/null && make 2>&1 | tail -2", "proj"],
    ["cmake . && make", "build"],
    ["cmake -S . -B build-cuda && cmake --build build-cuda", "proj"],
  ])("%s finds CMAKE_ROOT", async (line, at) => {
    const cwd = at === "build" ? path.join(proj, "build-cuda") : proj;
    const d = await decidePreAction(
      {
        type: "pre-action",
        actor: { sessionId: "s", subagentId: null },
        callId: `c${Math.random()}`,
        tool: "Bash",
        policyIds: ["bash"],
        kind: "shell",
        params: { command: line },
        cwd,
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
        containScripts: async (r: { command: string }) => ({
          ok: true as const,
          command: r.command,
        }),
      } as never,
    );
    expect(d.codes, d.reason).toContain("contained-build");
    const sc = scriptContainer({ stateDir: path.join(root, `state-${Math.random()}`) });
    try {
      const c = d.contain as { build?: never };
      const r = await sc.contain({
        kind: "project-script",
        label: line,
        command: line,
        dialect: "posix",
        cwd,
        projectDir: proj,
        ...(c?.build ? { build: c.build } : {}),
      } as never);
      expect(r.ok, r.ok ? "" : `${r.code}: ${r.message}`).toBe(true);
      if (r.ok) {
        const out = spawnSync("/bin/sh", ["-c", r.command], {
          encoding: "utf8",
          timeout: 120_000,
          cwd,
        });
        const text = `${out.stdout}${out.stderr}`;
        expect(text).not.toMatch(/Could not find CMAKE_ROOT/);
        expect(out.status, text.slice(-800)).toBe(0);
      }
    } finally {
      await sc.close();
    }
  });
});
