// Compilers as contained build tools (./contained-compile.ts): the owner's GPU
// workflow (session 7b2243a5: nvcc in the session's scratchpad, then the
// program it built) runs contained with no person; a compiler that is not the
// machine's own, an option that loads another program, a response file, an
// output outside the project and the scratch, a binary the line did not
// build, and a scratch directory that is not this user's private one do not.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { compilerProgram, readCompile, validScratchRoots } from "./contained-compile.js";
import { projectSnapshotPlan } from "./contained-exec.js";
import { decidePreAction, type EngineOptions } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { PreActionEvent } from "./types.js";

let root: string;
let proj: string;
let scratch: string;
const haveGcc = fs.existsSync("/usr/bin/gcc");
const haveNvcc = fs.existsSync("/usr/local/cuda/bin/nvcc");
let n = 0;

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-compile-")));
  proj = path.join(root, "proj");
  fs.mkdirSync(path.join(proj, "src"), { recursive: true });
  fs.writeFileSync(path.join(proj, "src", "h.c"), "int main(void){return 0;}\n");
  const g = (...a: string[]) =>
    spawnSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@e", "-c", "init.defaultBranch=main", ...a],
      {
        cwd: proj,
        env: { PATH: "/usr/bin:/bin", HOME: proj, GIT_CONFIG_NOSYSTEM: "1" },
      },
    );
  g("init", "-q");
  g("add", "-A");
  g("commit", "-qm", "i");
  // The session's scratch: this user's, below a 0700 directory (as Claude Code's /tmp/claude-<uid>).
  const top = path.join(root, "claude-scratch");
  fs.mkdirSync(top, { mode: 0o700 });
  fs.chmodSync(top, 0o700);
  scratch = path.join(top, "session", "scratchpad");
  fs.mkdirSync(path.join(scratch, "cudatest"), { recursive: true });
  fs.writeFileSync(path.join(scratch, "cudatest", "t.cu"), "int main(){return 0;}\n");
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

function opts(extra: Partial<EngineOptions> = {}): EngineOptions {
  const policy = createPolicy({
    enforceAllowlists: false,
    maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  });
  return {
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    shellDialect: "bash",
    policy,
    projectDir: proj,
    home: path.join(root, "home"),
    hardware: () => ({ allowed: true }),
    history: {
      store: new HistoryStore({ dir: path.join(root, `h${n++}`), limits: policy.history }),
    },
    fs: nodeFsProbe(),
    hostScratchRoots: [scratch],
    containScripts: async (req) => ({ ok: true, command: `ENCLAWED_CONTAIN=test ${req.command}` }),
    ...extra,
  };
}
const sh = (text: string, cwd = proj): PreActionEvent => ({
  type: "pre-action",
  actor: { sessionId: "s", subagentId: null },
  callId: `c${n++}`,
  tool: "Bash",
  policyIds: ["bash", "exec"],
  kind: "shell",
  params: { command: text },
  cwd,
  command: { text, dialect: "posix" },
  approvalRoute: "no-person",
});
const build = (d: Awaited<ReturnType<typeof decidePreAction>>) =>
  d.contain?.build as { tools: string[]; scratchRoots?: string[] } | undefined;

describe("compilers as contained build tools", () => {
  it.skipIf(!haveGcc)(
    "legit: gcc builds in the project and the program it built runs, contained",
    async () => {
      const d = await decidePreAction(sh("gcc -O2 -o build/h src/h.c && ./build/h"), opts());
      expect([d.outcome, d.codes], d.reason).toEqual(["allow", ["contained-build"]]);
      expect(build(d)?.tools).toEqual(["gcc"]);
    },
  );

  it.skipIf(!haveNvcc)(
    "legit: the owner's line, nvcc in the session's scratchpad and the program it built: contained, the scratch read-write",
    async () => {
      const line = `cd ${scratch}/cudatest && /usr/local/cuda/bin/nvcc -arch=sm_120 -o t t.cu 2>&1 | tail -5 && ./t`;
      const d = await decidePreAction(sh(line), opts());
      expect([d.outcome, d.codes], d.reason).toEqual(["allow", ["contained-build"]]);
      expect(build(d)?.scratchRoots).toEqual([scratch]);
    },
  );

  it.skipIf(!haveGcc)("legit: gcc with -c in the scratch, then linking there", async () => {
    const d = await decidePreAction(
      sh(`cd ${scratch}/cudatest && gcc -c ${proj}/src/h.c && gcc -o h h.o && ./h`),
      opts(),
    );
    expect(d.outcome, d.reason).toBe("allow");
  });

  it.skipIf(!haveGcc)(
    "legit: a native program a build of the project made earlier (build-cpu/bin/openmc --version) runs contained",
    async () => {
      fs.mkdirSync(path.join(proj, "build-cpu", "bin"), { recursive: true });
      fs.copyFileSync("/usr/bin/true", path.join(proj, "build-cpu", "bin", "openmc"));
      fs.chmodSync(path.join(proj, "build-cpu", "bin", "openmc"), 0o755);
      const d = await decidePreAction(
        sh("./build-cpu/bin/openmc --version 2>&1 | head -12"),
        opts(),
      );
      expect([d.outcome, d.codes], d.reason).toEqual(["allow", ["contained-build"]]);
      // A script there is still read as the script it is (its interpreter decides).
      fs.writeFileSync(path.join(proj, "build-cpu", "bin", "s"), "#!/usr/bin/perl\nprint 1;\n", {
        mode: 0o755,
      });
      const s = await decidePreAction(sh("./build-cpu/bin/s"), opts());
      expect(s.codes).not.toContain("contained-build");
    },
  );

  it.skipIf(!haveGcc)(
    "legit: the owner's benchmark line: g++ builds, the built binary runs, tee writes a project file, python -c imports",
    async () => {
      fs.mkdirSync(path.join(proj, "tools", "bench"), { recursive: true });
      fs.writeFileSync(
        path.join(proj, "tools", "bench", "ceilings.cpp"),
        "int main(){return 0;}\n",
      );
      fs.mkdirSync(path.join(proj, "baseline-logs"), { recursive: true });
      const d = await decidePreAction(
        sh(
          'mkdir -p build-bench && g++ -O3 -march=native -std=c++17 -o build-bench/ceilings tools/bench/ceilings.cpp && build-bench/ceilings | tee baseline-logs/ceilings-cpu.json; python3 -c "import json; print(json.__name__)" 2>&1 | tail -1',
        ),
        opts(),
      );
      expect([d.outcome, d.codes], d.reason).toEqual(["allow", ["contained-build"]]);
      // tee outside the project, or into a file that configures what runs later: not so.
      for (const t of [
        "g++ -o build-bench/c tools/bench/ceilings.cpp && build-bench/c | tee /etc/x.json",
        "g++ -o build-bench/c tools/bench/ceilings.cpp && build-bench/c | tee .git/hooks/pre-commit",
        "g++ -o build-bench/c tools/bench/ceilings.cpp && build-bench/c | tee .vscode/tasks.json",
      ]) {
        const r = await decidePreAction(sh(t), opts());
        expect([t, r.outcome]).not.toEqual([t, "allow"]);
      }
    },
  );

  it.skipIf(!haveGcc)(
    "attack: options that load other programs, response files, outputs elsewhere",
    async () => {
      const ctx = {
        cwd: proj,
        projectDir: proj,
        realpathNearest: (p: string) => p,
        scratch: [scratch],
      };
      for (const args of [
        ["-B/tmp/evil", "src/h.c"],
        ["-fplugin=./p.so", "src/h.c"],
        ["-wrapper", "/tmp/w", "src/h.c"],
        ["-specs=./x.specs", "src/h.c"],
        ["@args.txt"],
        ["-Wl,-plugin,/tmp/p.so", "src/h.c"],
        ["-Xclang", "-load", "src/h.c"],
        ["-o", "/home/elsewhere/x", "src/h.c"],
        ["-o", "/etc/x", "src/h.c"],
      ]) {
        expect([args.join(" "), readCompile("gcc", args, ctx).ok]).toEqual([args.join(" "), false]);
      }
      for (const args of [
        ["-ccbin", "/tmp/cc", "t.cu"],
        ["--compiler-bindir=/home/x/bin", "t.cu"],
        ["-Xcompiler", "-fplugin=./p.so", "t.cu"],
        ["--options-file", "o.txt", "t.cu"],
      ]) {
        expect([args.join(" "), readCompile("nvcc", args, ctx).ok]).toEqual([
          args.join(" "),
          false,
        ]);
      }
      expect(readCompile("gcc", ["-O2", "-o", "build/h", "src/h.c"], ctx).ok).toBe(true);
      expect(
        readCompile("nvcc", ["-ccbin", "/usr/bin/g++", "-o", `${scratch}/t`, "t.cu"], ctx).ok,
      ).toBe(true);
    },
  );

  it.skipIf(!haveGcc)(
    "attack: a compiler found outside the system's directories is not one",
    () => {
      const fake = path.join(proj, "bin", "gcc");
      fs.mkdirSync(path.dirname(fake), { recursive: true });
      fs.writeFileSync(fake, "#!/bin/sh\n", { mode: 0o755 });
      expect(compilerProgram(fake, proj).ok).toBe(false);
      expect(compilerProgram("./bin/gcc", proj).ok).toBe(false);
      expect(compilerProgram("gcc", proj).ok).toBe(true);
      // A link to the system's gcc from a directory the agent writes: not a system program.
      const link = path.join(proj, "bin2", "gcc");
      fs.mkdirSync(path.dirname(link), { recursive: true });
      fs.symlinkSync("/usr/bin/gcc", link);
      expect(compilerProgram(link, proj).ok).toBe(false);
      // A system-owned program outside the system's program and toolchain directories.
      const odd = "/usr/share/debconf/frontend";
      if (fs.existsSync(odd)) {
        const named = path.join(proj, "bin3", "cc");
        fs.mkdirSync(path.dirname(named), { recursive: true });
        expect(compilerProgram(odd, proj).ok).toBe(false);
      }
    },
  );

  it.skipIf(!haveGcc)(
    "attack: a binary the line did not build, or one built elsewhere, is not run",
    async () => {
      fs.writeFileSync(path.join(scratch, "cudatest", "old"), "\x7fELF", { mode: 0o755 });
      const d = await decidePreAction(
        sh(`cd ${scratch}/cudatest && gcc -o t ${proj}/src/h.c && ./old`),
        opts(),
      );
      expect(d.outcome).not.toBe("allow");
    },
  );

  it("attack: a scratch directory of another user, or one others may enter or write, is not mounted", () => {
    // Under /tmp with no private (0700) directory of this user above it.
    const open = fs.mkdtempSync("/tmp/enclawed-compile-open-");
    try {
      fs.chmodSync(open, 0o755);
      fs.mkdirSync(path.join(open, "s"), { mode: 0o755 });
      // Group- or world-writable, even below a private directory.
      const ww = path.join(root, "claude-scratch", "ww");
      fs.mkdirSync(ww, { recursive: true });
      fs.chmodSync(ww, 0o777);
      expect(validScratchRoots([scratch])).toEqual([scratch]);
      expect(
        validScratchRoots([
          path.join(open, "s"),
          ww,
          "/tmp",
          "/",
          "/etc",
          "/usr/bin",
          "relative/x",
        ]),
      ).toEqual([]);
    } finally {
      fs.rmSync(open, { recursive: true, force: true });
    }
  });

  it.skipIf(!haveGcc)(
    "attack: without a valid scratch, a build there is not contained with the scratch",
    async () => {
      const d = await decidePreAction(
        sh(`cd ${scratch}/cudatest && gcc -o t ${proj}/src/h.c && ./t`),
        opts({ hostScratchRoots: [] }),
      );
      expect(build(d)?.scratchRoots).toBeUndefined();
      // Its output is then outside the project and any scratch: not run as a build.
      expect(d.codes).not.toContain("contained-build");
    },
  );
});

describe("the snapshot before a contained run that is not a build (python -m venv, a script)", () => {
  it("leaves out a build tree's files a contained run of this session made, by content; keeps every other untracked tree, fail closed over the limit", () => {
    const tree = nodeFsProbe().committedTree?.(proj);
    const b = path.join(proj, "build-tree");
    fs.mkdirSync(b, { recursive: true });
    fs.writeFileSync(path.join(b, "CMakeCache.txt"), "# cache\n");
    for (let i = 0; i < 30; i++) {
      fs.writeFileSync(path.join(b, `o${i}.o`), `object ${i}\n`);
    }
    const lim = { maxFiles: 10, maxBytes: 1e6, maxFileBytes: 1e6 };
    // No regenerable list (not a build line): the marker finds the tree; the trace decides.
    const ok = projectSnapshotPlan(proj, tree?.blobs ?? null, {
      ...lim,
      producedByRun: (real) => real.startsWith(b),
    });
    expect(ok.ok, ok.ok ? "" : ok.why).toBe(true);
    // Without the trace the marker makes nothing regenerable: over the limit, refused.
    expect(projectSnapshotPlan(proj, tree?.blobs ?? null, lim).ok).toBe(false);
    // An untracked tree with no build marker, over the limit: refused even with the trace.
    const d = path.join(proj, "data-tree");
    fs.mkdirSync(d, { recursive: true });
    for (let i = 0; i < 30; i++) {
      fs.writeFileSync(path.join(d, `r${i}.csv`), `row ${i}\n`);
    }
    expect(
      projectSnapshotPlan(proj, tree?.blobs ?? null, { ...lim, producedByRun: () => true }).ok,
    ).toBe(false);
    fs.rmSync(d, { recursive: true, force: true });
    fs.rmSync(b, { recursive: true, force: true });
  });
});
