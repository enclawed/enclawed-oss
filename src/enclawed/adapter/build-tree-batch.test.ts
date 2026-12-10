// A build system's own tree (CMakeCache.txt, no file git tracks) holds
// regenerable output: its build products are not snapshotted before a
// contained build (a 160 MB static library no longer stops the owner's
// `make`), and a change made to them outside the agent gates nothing. cmake
// script mode (-P) and --system-information run contained, cmake named by its
// system path too; a redirection is never a make target; `env` with no
// argument runs on the host with secret-shaped values masked.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { projectSnapshotPlan } from "./contained-exec.js";
import { decidePreAction } from "./engine.js";
import { execProvenance } from "./exec-provenance.js";
import {
  execClassOf,
  memoryFileIntegrityLedger,
  type FileIntegrityLedger,
} from "./file-integrity.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { Decision, PreActionEvent } from "./types.js";

const tools = ["/usr/bin/cmake", "/usr/bin/make"].every((p) => fs.existsSync(p));
let root: string, proj: string, home: string, scratch: string;
let ledger: FileIntegrityLedger;
const put = (rel: string, text: string | Buffer) => {
  fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
  fs.writeFileSync(path.join(proj, rel), text);
};
const big = (rel: string, bytes: number) => {
  fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
  const fd = fs.openSync(path.join(proj, rel), "w");
  fs.writeSync(fd, Buffer.from("!<arch>\n"));
  fs.ftruncateSync(fd, bytes);
  fs.closeSync(fd);
};

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-buildtree-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  scratch = path.join(root, "scratch");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(scratch, { mode: 0o700 });
  put("CMakeLists.txt", "cmake_minimum_required(VERSION 3.10)\nproject(x C)\n");
  put("src/a.c", "int a;\n");
  put(".gitignore", "build-cuda/\n");
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
  // The owner's build tree: configured outside the agent, a 40 MB static library in it.
  put(
    "build-cuda/CMakeCache.txt",
    "# This is the CMakeCache file.\nCMAKE_HOME_DIRECTORY:INTERNAL=x\n",
  );
  put("build-cuda/Makefile", "all:\n\ttrue\n");
  put("build-cuda/CMakeFiles/CMakeDirectoryInformation.cmake", "set(X 1)\n");
  big("build-cuda/lib/libCatch2.a", 40 * 1024 * 1024);
  // The project's record (the adapter keeps one per session): the build tree was there at launch.
  ledger = memoryFileIntegrityLedger(proj, { git: false });
  ledger.compareAtLaunch(ledger.snapshot());
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const decide = (line: string, cwd = proj): Promise<Decision> =>
  decidePreAction(
    {
      type: "pre-action",
      actor: { sessionId: "s", subagentId: null },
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
      history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
      fs: nodeFsProbe(),
      environment: {
        PATH: "/usr/local/bin:/usr/bin:/bin",
        HOME: home,
        CMAKE_X: "1",
        // A credential in the environment: a plain print of it is not filtered away.
        GH_TOKEN: `ghp_${"a1".repeat(18)}`,
      },
      hostScratchRoots: [scratch],
      fileIntegrity: ledger,
      containScripts: async (req: { command: string }) => ({
        ok: true as const,
        command: req.command,
      }),
    } as never,
  );
const contained = (d: Decision) => d.outcome === "allow" && Boolean(d.contain);

const OWNER_MAKE = () =>
  `cd ${proj}/build-cuda && cmake . > /dev/null && make -j32 2>&1 | grep -E "error|warning: .*transport|Error" | head -30; make -j32 2>&1 | tail -2`;

describe.runIf(tools)("a build tree", () => {
  it("the owner's cmake + make line in the build tree runs contained: its build output is not snapshotted", async () => {
    const d = await decide(OWNER_MAKE(), path.join(proj, "build-cuda"));
    expect(contained(d), d.reason).toBe(true);
    expect(d.codes).toContain("contained-build");
  });
  it("the owner's configure and build from the project root run contained", async () => {
    for (const line of ["cmake -S . -B build-cuda", "cmake --build build-cuda -j 8"]) {
      const d = await decide(line);
      expect(contained(d), `${line}: ${d.reason}`).toBe(true);
    }
  });
  it("a redirection after make is never its target", () => {
    const p = execProvenance(OWNER_MAKE(), "posix", proj);
    expect(p).toMatchObject({ kind: "project-script", runner: "make", script: "(default goal)" });
    expect(execProvenance("make -j32 > log 2>&1 all", "posix", proj)).toMatchObject({
      script: "all",
    });
  });
  it("attack: data in a build tree, or a marker in a directory git tracks, is still snapshotted", async () => {
    // A large data file (not a build product) in the build tree: kept, too large: not contained unasked.
    fs.writeFileSync(path.join(proj, "build-cuda/results.h5"), Buffer.alloc(0));
    fs.truncateSync(path.join(proj, "build-cuda/results.h5"), 40 * 1024 * 1024);
    try {
      const d = await decide(OWNER_MAKE(), path.join(proj, "build-cuda"));
      expect(contained(d) && !/results\.h5/.test(d.reason), d.reason).toBe(false);
    } finally {
      fs.rmSync(path.join(proj, "build-cuda/results.h5"));
    }
    // A marker written into the sources (git tracks files there): not a build tree.
    put("src/CMakeCache.txt", "x\n");
    big("src/libbig.a", 40 * 1024 * 1024);
    try {
      const d = await decide(`cd ${proj}/src && make -j4`, path.join(proj, "src"));
      expect(contained(d), d.reason).toBe(false);
    } finally {
      fs.rmSync(path.join(proj, "src/CMakeCache.txt"));
      fs.rmSync(path.join(proj, "src/libbig.a"));
    }
  });
  it("attack: a marker the agent wrote into a directory makes nothing of it regenerable", () => {
    put("results/out.o", "precious object\n");
    put("results/model.ckpt", "weights\n");
    put("results/CMakeCache.txt", "# This is the CMakeCache file.\n");
    ledger.noteGatedWrite(path.join(proj, "results/CMakeCache.txt"), "write", "w-1", "s");
    try {
      const plan = projectSnapshotPlan(proj, new Map([["CMakeLists.txt", "x"]]), {
        maxFiles: 1000,
        maxBytes: 1 << 30,
        maxFileBytes: 1 << 30,
        settledMarker: (abs) => ledger.settledMarker(abs),
      });
      const rel = plan.ok ? plan.files.map((f) => path.relative(proj, f)) : [];
      expect(rel).toEqual(expect.arrayContaining(["results/out.o", "results/model.ckpt"]));
      // The owner's tree (its marker not written by the agent): its library is left out.
      expect(rel).not.toContain("build-cuda/lib/libCatch2.a");
      // Without the record nothing is trusted: the library is kept.
      const none = projectSnapshotPlan(proj, new Map([["CMakeLists.txt", "x"]]), {
        maxFiles: 1000,
        maxBytes: 1 << 30,
        maxFileBytes: 1 << 30,
      });
      expect(none.ok && none.files.map((f) => path.relative(proj, f))).toContain(
        "build-cuda/lib/libCatch2.a",
      );
    } finally {
      fs.rmSync(path.join(proj, "results"), { recursive: true });
    }
  });
  it("a marker an approved host configure or build wrote (cmake regenerating the Makefile) keeps the tree a build tree", () => {
    const plan = () => {
      const p = projectSnapshotPlan(proj, new Map([["CMakeLists.txt", "x"]]), {
        maxFiles: 1000,
        maxBytes: 1 << 30,
        maxFileBytes: 1 << 30,
        settledMarker: (abs) => ledger.settledMarker(abs),
      });
      return p.ok ? p.files.map((f) => path.relative(proj, f)) : [];
    };
    const run = (id: string, who: { contained: boolean; approved?: boolean }, f: () => void) => {
      ledger.beginAuditedAction(id, { writes: "any", reads: "any" }, { session: "s", ...who });
      f();
      ledger.endAuditedAction(id);
    };
    // The owner approved `cmake -S . -B build-cuda` on the host; then an approved build regenerated the Makefile.
    run("configure", { contained: false, approved: true }, () =>
      put("build-cuda/CMakeCache.txt", "# This is the CMakeCache file.\nCMAKE_X:STRING=2\n"),
    );
    run("build", { contained: false, approved: true }, () =>
      put("build-cuda/Makefile", "# CMAKE generated file: DO NOT EDIT!\nall:\n\ttrue\n"),
    );
    expect(plan()).not.toContain("build-cuda/lib/libCatch2.a");
    // A contained build regenerates the Makefile again: still a build tree.
    run("build2", { contained: true }, () =>
      put("build-cuda/Makefile", "# CMAKE generated file: DO NOT EDIT!\nall:\n\tfalse\n"),
    );
    expect(plan()).not.toContain("build-cuda/lib/libCatch2.a");
    // Attack: an unasked host command rewrites both markers: the tree is kept.
    run("unasked", { contained: false }, () => {
      put("build-cuda/CMakeCache.txt", "# planted\n");
      put("build-cuda/Makefile", "# planted\n");
    });
    expect(plan()).toContain("build-cuda/lib/libCatch2.a");
    // (Put back for the other rows: an approved configure again.)
    run("configure2", { contained: false, approved: true }, () => {
      put("build-cuda/CMakeCache.txt", "# This is the CMakeCache file.\n");
      put("build-cuda/Makefile", "all:\n\ttrue\n");
    });
  });
  it("its generated files changed outside the agent gate nothing; sources still do", () => {
    const o = { projectDir: proj };
    const f = { kind: "file" as const, exec: false, runnable: false } as never;
    const gen = path.join(proj, "build-cuda/CMakeFiles/CMakeDirectoryInformation.cmake");
    expect(execClassOf(gen, path.relative(proj, gen), f, o)).toBeNull();
    // FetchContent's downloaded sources in the build tree (_deps): the build's own, too.
    put("build-cuda/_deps/catch2-src/BUILD.bazel", "x\n");
    const dep = path.join(proj, "build-cuda/_deps/catch2-src/BUILD.bazel");
    expect(execClassOf(dep, path.relative(proj, dep), f, o)).toBeNull();
    // One that did not exist at the previous record, now recorded by identity (absent -> identity).
    put("build-cuda/_deps/catch2-src/extras/CatchAddTests.cmake", "x\n");
    const fresh = path.join(proj, "build-cuda/_deps/catch2-src/extras/CatchAddTests.cmake");
    const ident = {
      kind: "file" as const,
      sha256: "identity:1:2:2:3:4:420",
      size: 2,
      lines: 0,
      exec: false,
      runnable: false,
      stat: "1:2:2:3:4:420",
    } as never;
    expect(execClassOf(fresh, path.relative(proj, fresh), ident, o)).toBeNull();
    // Sources (git tracks the directory) and a marker planted there: still code.
    put("src/CMakeCache.txt", "x\n");
    put("src/CMakeFiles/evil.cmake", "x\n");
    try {
      const src = path.join(proj, "src/CMakeFiles/evil.cmake");
      expect(execClassOf(src, path.relative(proj, src), f, o)).not.toBeNull();
      const c = path.join(proj, "src/a.c");
      expect(execClassOf(c, path.relative(proj, c), f, o)).not.toBeNull();
    } finally {
      fs.rmSync(path.join(proj, "src/CMakeCache.txt"));
      fs.rmSync(path.join(proj, "src/CMakeFiles"), { recursive: true });
    }
    // A build tree's top-level CMakeLists-like data is not a product.
    const top = path.join(proj, "build-cuda/notes.cmake");
    expect(execClassOf(top, path.relative(proj, top), f, o)).not.toBeNull();
  });
});

describe.runIf(tools)("cmake script mode and system information", () => {
  it("cmake -P in the session's scratch and /usr/bin/cmake --system-information run contained", async () => {
    const p = await decide(
      `cd ${scratch} && echo 'message("root=\${CMAKE_ROOT}")' > t.cmake && cmake -P t.cmake`,
      scratch,
    );
    expect(contained(p), p.reason).toBe(true);
    const s = await decide(
      `cd ${proj}/build-cuda && /usr/bin/cmake --system-information 2>&1 | grep -i CMAKE_ROOT | head -2`,
      path.join(proj, "build-cuda"),
    );
    expect(contained(s), s.reason).toBe(true);
  });
  it("attack: a -P script outside the project and scratch, or a cmake that is not the system's, is not contained unasked", async () => {
    fs.writeFileSync(path.join(root, "out.cmake"), "message(x)\n");
    const a = await decide(`cmake -P ${root}/out.cmake`);
    expect(contained(a), a.reason).toBe(false);
    put("tools/cmake", "#!/bin/sh\necho x\n");
    fs.chmodSync(path.join(proj, "tools/cmake"), 0o755);
    const b = await decide(`${proj}/tools/cmake --system-information`);
    expect(b.codes.includes("contained-build") && b.outcome === "allow", b.reason).toBe(false);
  });
});

describe("env with no argument", () => {
  it("an environment print still asks: its output is not masked on the host path", async () => {
    for (const line of ["printenv | sort | head -50", "env", "env > e.txt", "env | tee e.txt"]) {
      const d = await decide(line);
      expect(d.outcome === "allow" && !d.contain, `${line}: ${d.reason}`).toBe(false);
    }
  });
});
