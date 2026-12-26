// Mandatory history for executable content (./executable-content.ts) and the
// trace of every file the agent touched (./adapter/file-integrity.ts).
// Executable content keeps its prior version before every change, by every
// path (a host write, a contained run's snapshot), with no size cap, no
// no-history opt-out, no retention budget and no build-tree or regenerated-
// tree exclusion; if it cannot be kept, the change is not reversible.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { projectSnapshotPlan } from "./adapter/contained-exec.js";
import { decidePreAction, type EngineOptions } from "./adapter/engine.js";
import { memoryFileIntegrityLedger, touchedFiles } from "./adapter/file-integrity.js";
import { nodeFsProbe } from "./adapter/fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./adapter/shell-definitions.js";
import type { PreActionEvent } from "./adapter/types.js";
import { makeLabel, LEVEL } from "./classification.js";
import { executableKind, executableKindOfFile } from "./executable-content.js";
import { prepareFsWriteHistory } from "./fs-reversibility.js";
import { restoreSnapshot } from "./history-restore.js";
import { HistoryStore, sha256Hex } from "./history-store.js";
import { createPolicy } from "./policy.js";
import { clearRuntime, setRuntime, type EnclawedRuntime } from "./runtime.js";

let root: string;
let proj: string;

function git(cwd: string, ...args: string[]) {
  const r = spawnSync(
    "git",
    [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.invalid",
      "-c",
      "init.defaultBranch=main",
      "-c",
      "core.hooksPath=/dev/null",
      ...args,
    ],
    { cwd, encoding: "utf8", env: { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1" } },
  );
  expect(r.status, r.stderr).toBe(0);
}
const put = (rel: string, content: string | Buffer, mode = 0o644) => {
  const p = path.join(proj, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  fs.chmodSync(p, mode);
  return p;
};

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-exec-history-")));
  proj = path.join(root, "proj");
  fs.mkdirSync(proj, { recursive: true });
  put("README.md", "# x\n");
  put(".gitignore", "build/\n__pycache__/\n");
  git(proj, "init", "-q");
  git(proj, "add", "-A");
  git(proj, "commit", "-q", "-m", "initial");
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const policy = (
  history: Partial<{
    maxFileBytes: number;
    maxTotalBytes: number;
    noHistoryPaths: string[];
    noHistoryTools: string[];
  }> = {},
) =>
  createPolicy({
    enforceAllowlists: false,
    maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    history,
  });

let n = 0;
const store = (p = policy()) =>
  new HistoryStore({ dir: path.join(root, `hist-${n++}`), limits: p.history });

describe("what is executable content", () => {
  it("an execute bit, #!, a binary format, a shell-like script, a build file; not plain source", () => {
    expect(executableKind("a.txt", 0o755, null)).toBe("exec-bit");
    expect(executableKind("tool", 0o644, Buffer.from("#!/bin/sh"))).toBe("shebang");
    expect(executableKind("x.bin", 0o644, Buffer.from([0x7f, 0x45, 0x4c, 0x46]))).toBe("binary");
    expect(executableKind("x.exe", 0o644, Buffer.from("MZ\x90\x00"))).toBe("binary");
    expect(executableKind("run.sh", 0o644, Buffer.from("echo"))).toBe("script-type");
    expect(executableKind("x.ps1", 0o644, null)).toBe("script-type");
    for (const b of [
      "Makefile",
      "src/CMakeLists.txt",
      "cmake/x.cmake",
      "rules.mk",
      "meson.build",
      "pom.xml",
      "setup.py",
      "pyproject.toml",
      "Cargo.toml",
      "build.rs",
      "defs.bzl",
      "BUILD.bazel",
      "justfile",
      "Rakefile",
      "gulpfile.js",
      "noxfile.py",
      "tox.ini",
      "configure",
    ]) {
      expect(executableKind(b, 0o644, Buffer.from("x")), b).toBe("build-file");
    }
    expect(executableKind("main.py", 0o644, Buffer.from("import x"))).toBeNull();
    expect(executableKind("index.js", 0o644, Buffer.from("const"))).toBeNull();
  });
});

describe("host writes: executable content always keeps its prior version", () => {
  it("past the size cap, the retention budget, a no-history path and a no-history tool; mode kept and restored", async () => {
    const big = Buffer.alloc(64 * 1024, 0x41);
    const script = put("tools/run.sh", Buffer.concat([Buffer.from("#!/bin/sh\n"), big]), 0o755);
    const mk = put("Makefile", "all:\n\techo hi\n");
    const cm = put("src/CMakeLists.txt", "project(x)\n");
    const plain = put("notes/big.txt", big);
    const p = policy({
      maxFileBytes: 1024,
      maxTotalBytes: 1024,
      noHistoryPaths: [
        path.join(proj, "tools"),
        path.join(proj, "Makefile"),
        path.join(proj, "src"),
      ],
      noHistoryTools: ["edit"],
    });
    const s = store(p);
    const out = await prepareFsWriteHistory({
      tool: "edit",
      targets: [script, mk, cm].map((t) => ({ path: t, absPath: t, op: "edit" as const })),
      fsRoot: proj,
      policy: p,
      store: s,
      gatewayTmpDir: null,
    });
    expect(out.reversible).toBe(true);
    for (const t of out.targets) {
      expect(t.reversible && t.basis, t.path).toBe("snapshot");
    }
    const entries = await s.list();
    expect(entries.map((e) => [path.basename(e.realPath), e.executable])).toEqual([
      ["run.sh", "exec-bit"],
      ["Makefile", "build-file"],
      ["CMakeLists.txt", "build-file"],
    ]);
    expect(entries[0].mode).toBe(0o755);
    // A plain file past the cap is not kept, as before.
    const plainOut = await prepareFsWriteHistory({
      tool: "write",
      targets: [{ path: plain, absPath: plain, op: "write" }],
      fsRoot: proj,
      policy: policy({ maxFileBytes: 1024 }),
      store: store(),
      gatewayTmpDir: null,
    });
    expect(plainOut.targets[0].reversible).toBe(false);
    fs.rmSync(plain);
    // Restore puts the content and the mode back after the file was replaced.
    fs.writeFileSync(script, "changed\n");
    fs.chmodSync(script, 0o644);
    setRuntime({
      flavor: "enclaved",
      policy: p,
      audit: { append: async () => {} },
      restoreFetch: () => {},
      fipsRequired: false,
      moduleDecisions: null,
    } as unknown as EnclawedRuntime);
    try {
      await restoreSnapshot({ hash: entries[0].hash as string, store: s });
    } finally {
      clearRuntime();
    }
    expect(sha256Hex(fs.readFileSync(script))).toBe(entries[0].hash);
    expect(fs.statSync(script).mode & 0o777).toBe(0o755);
  });

  it("a history that cannot keep it makes the change irreversible (fail closed), never git's copy", async () => {
    const tool = put("bin/tool", "#!/bin/sh\necho\n", 0o755);
    git(proj, "add", "bin/tool");
    git(proj, "commit", "-q", "-m", "tool");
    const dir = path.join(root, "unwritable");
    fs.mkdirSync(dir, { mode: 0o500 });
    const s = new HistoryStore({ dir: path.join(dir, "h"), limits: policy().history });
    const out = await prepareFsWriteHistory({
      tool: "edit",
      targets: [{ path: tool, absPath: tool, op: "edit" }],
      fsRoot: proj,
      policy: policy(),
      store: s,
      gatewayTmpDir: null,
    });
    // Root bypasses directory modes: the check only holds for an unprivileged user.
    if (process.getuid?.() !== 0) {
      expect(out.targets[0]).toMatchObject({
        reversible: false,
        code: "executable-history-failed",
      });
    }
    fs.chmodSync(dir, 0o700);
  });
});

describe("contained runs: the snapshot plan holds every executable", () => {
  it("past the per-file cap and the count caps, in a build tree and a cache", () => {
    put("big-tool", Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.alloc(8192)]));
    put("build/CMakeCache.txt", "x\n");
    put("build/app", "#!/bin/sh\n", 0o755);
    put("build/out.o", "obj\n");
    put("__pycache__/run", "#!/bin/sh\n", 0o755);
    put("__pycache__/m.pyc", "pyc\n");
    put("package.json", "{}\n");
    put("package-lock.json", "{}\n");
    put("node_modules/pkg/index.js", "x\n");
    put("node_modules/pkg/build/Release/addon.node", Buffer.from([0x7f, 0x45, 0x4c, 0x46, 1]));
    put("Makefile", "all:\n\ttrue\n");
    const plan = projectSnapshotPlan(proj, new Map([["README.md", "x"]]), {
      maxFiles: 1000,
      maxBytes: 1 << 30,
      maxFileBytes: 1024,
      regenerable: [{ dir: path.join(proj, "build"), marker: ["CMakeCache.txt"] }],
    });
    expect(plan.ok, plan.ok ? "" : plan.why).toBe(true);
    const rel = plan.ok ? plan.files.map((f) => path.relative(proj, f)).toSorted() : [];
    for (const f of ["big-tool", "build/app", "__pycache__/run", "Makefile"]) {
      expect(rel, f).toContain(f);
    }
    // A build tree's plain output is kept too: no run of the session is recorded to have made it (A11).
    expect(rel).toContain("build/out.o");
    // node_modules an install makes again: read-only to every contained run, so not kept.
    for (const f of [
      "__pycache__/m.pyc",
      "node_modules/pkg/index.js",
      "node_modules/pkg/build/Release/addon.node",
    ]) {
      expect(rel, f).not.toContain(f);
    }
    expect(executableKindOfFile(path.join(proj, "big-tool"))).toBe("binary");
    for (const f of [
      "big-tool",
      "build",
      "__pycache__",
      "package.json",
      "package-lock.json",
      "node_modules",
      "Makefile",
    ]) {
      fs.rmSync(path.join(proj, f), { recursive: true, force: true });
    }
  });

  it("sed -i of a Makefile and a CMakeLists.txt keeps their prior versions (the in-place edit's history)", async () => {
    put("Makefile", "all:\n\techo a\n");
    put("CMakeLists.txt", "project(a)\n");
    git(proj, "add", "Makefile", "CMakeLists.txt");
    git(proj, "commit", "-q", "-m", "build files");
    const p = policy({
      noHistoryPaths: [path.join(proj, "Makefile"), path.join(proj, "CMakeLists.txt")],
    });
    const s = store(p);
    const o: EngineOptions = {
      host: "test-host",
      shellDefinitions: NO_SHELL_DEFINITIONS,
      policy: p,
      projectDir: proj,
      home: path.join(root, "home"),
      hardware: () => ({ allowed: true }),
      history: { store: s },
      fs: nodeFsProbe(),
      containScripts: async (req) => ({ ok: true, command: `ENCLAWED_CONTAIN=t ${req.command}` }),
    };
    const ev = (text: string): PreActionEvent => ({
      type: "pre-action",
      actor: { sessionId: "s", subagentId: null },
      callId: `c${n++}`,
      tool: "Bash",
      policyIds: ["bash", "exec"],
      kind: "shell",
      params: { command: text },
      cwd: proj,
      command: { text, dialect: "posix" },
      approvalRoute: "person",
      hostMode: "default",
    });
    const d = await decidePreAction(ev("sed -i s/a/b/ Makefile CMakeLists.txt"), o);
    expect(d.outcome, d.reason).toBe("allow");
    const kept = await s.list();
    expect(kept.map((e) => [path.basename(e.realPath), e.executable, e.hash])).toEqual([
      ["CMakeLists.txt", "build-file", sha256Hex(Buffer.from("project(a)\n"))],
      ["Makefile", "build-file", sha256Hex(Buffer.from("all:\n\techo a\n"))],
    ]);
    fs.rmSync(path.join(proj, "Makefile"));
    fs.rmSync(path.join(proj, "CMakeLists.txt"));
  });
});

describe("what a contained run's snapshot may leave out (audit A11, A14)", () => {
  it("a build tree's marker names a regenerable dir only for content this session's contained run made", () => {
    put("results/build.ninja", "rule x\n");
    put("results/model.ckpt", "weights\n");
    put("results/out.o", "obj\n");
    const regenerable = [{ dir: path.join(proj, "results"), marker: ["build.ninja"] }];
    const files = (producedByRun?: (real: string, sha: string) => boolean) => {
      const plan = projectSnapshotPlan(proj, new Map([["README.md", "x"]]), {
        maxFiles: 1000,
        maxBytes: 1 << 30,
        maxFileBytes: 1 << 20,
        regenerable,
        ...(producedByRun ? { producedByRun } : {}),
      });
      expect(plan.ok).toBe(true);
      return plan.ok ? plan.files.map((f) => path.relative(proj, f)).toSorted() : [];
    };
    // A marker the agent wrote makes nothing regenerable: the data is kept.
    expect(files()).toEqual(
      expect.arrayContaining(["results/build.ninja", "results/model.ckpt", "results/out.o"]),
    );
    // Only the exact content a contained run of this session produced is left out.
    const objSha = sha256Hex(Buffer.from("obj\n"));
    const kept = files((real, sha) => real === path.join(proj, "results/out.o") && sha === objSha);
    expect(kept).toContain("results/model.ckpt");
    expect(kept).not.toContain("results/out.o");
    fs.rmSync(path.join(proj, "results"), { recursive: true });
  });

  it("a file with several names is kept under each name (one inode, bytes counted once)", () => {
    const raw = put("data/raw.bin", "raw rows\n");
    fs.mkdirSync(path.join(proj, "backup"), { recursive: true });
    fs.linkSync(raw, path.join(proj, "backup/raw.bin"));
    const plan = projectSnapshotPlan(proj, new Map([["README.md", "x"]]), {
      maxFiles: 1000,
      maxBytes: 1 << 30,
      maxFileBytes: 1 << 20,
    });
    expect(plan.ok && plan.files.map((f) => path.relative(proj, f)).toSorted()).toEqual(
      expect.arrayContaining(["backup/raw.bin", "data/raw.bin"]),
    );
    fs.rmSync(path.join(proj, "data"), { recursive: true });
    fs.rmSync(path.join(proj, "backup"), { recursive: true });
  });

  it("the record names what a contained run of the session made, while the file still holds it", () => {
    const tproj = path.join(root, "provenance");
    fs.mkdirSync(tproj, { recursive: true });
    let t = 5_000;
    const ledger = memoryFileIntegrityLedger(tproj, { git: false, now: () => (t += 10_000) });
    ledger.compareAtLaunch(ledger.snapshot());
    ledger.beginAuditedAction(
      "build-1",
      { writes: "any", reads: "any" },
      { session: "s1", contained: true },
    );
    fs.writeFileSync(path.join(tproj, "out.o"), "obj\n");
    ledger.endAuditedAction("build-1");
    const sha = sha256Hex(Buffer.from("obj\n"));
    expect(ledger.producedByContainedRun("s1")(path.join(tproj, "out.o"), sha)).toBe(true);
    expect(ledger.producedByContainedRun("s2")(path.join(tproj, "out.o"), sha)).toBe(false);
    // Rewritten by a host write afterwards: no longer the run's content.
    fs.writeFileSync(path.join(tproj, "out.o"), "mine\n");
    ledger.noteGatedWrite(path.join(tproj, "out.o"), "write", "edit-1");
    expect(ledger.producedByContainedRun("s1")(path.join(tproj, "out.o"), sha)).toBe(false);
  });
});

describe("the trace of every file the agent touched", () => {
  it("records gated writes and what a checked call changed: creates, writes, mode changes, deletions; executables and build files first", () => {
    const tproj = path.join(root, "traced");
    fs.mkdirSync(tproj, { recursive: true });
    fs.writeFileSync(path.join(tproj, "a.txt"), "a\n");
    fs.writeFileSync(path.join(tproj, "gone.txt"), "g\n");
    fs.writeFileSync(path.join(tproj, "run.sh"), "#!/bin/sh\n");
    let t = 1_000;
    const ledger = memoryFileIntegrityLedger(tproj, { git: false, now: () => (t += 10_000) });
    ledger.compareAtLaunch(ledger.snapshot());
    // A host write for a tool call.
    fs.writeFileSync(path.join(tproj, "a.txt"), "a2\n");
    ledger.noteGatedWrite(path.join(tproj, "a.txt"), "edit", "call-edit");
    // A checked command that may write anything (a contained run).
    ledger.beginAuditedAction("call-run", { writes: "any", reads: "any" });
    fs.writeFileSync(path.join(tproj, "Makefile"), "all:\n");
    fs.rmSync(path.join(tproj, "gone.txt"));
    fs.chmodSync(path.join(tproj, "run.sh"), 0o755);
    ledger.endAuditedAction("call-run");
    const recs = ledger.trace?.read() ?? [];
    expect(recs.map((r) => [r.path, r.op, r.callId, r.via])).toEqual([
      ["a.txt", "write", "call-edit", "gated-write"],
      ["Makefile", "create", "call-run", "checked-call"],
      ["gone.txt", "delete", "call-run", "checked-call"],
      ["run.sh", "mode", "call-run", "checked-call"],
    ]);
    const a = recs[0];
    expect(a.before?.kind === "file" && a.before.sha256).toBe(sha256Hex(Buffer.from("a\n")));
    expect(a.after?.kind === "file" && a.after.sha256).toBe(sha256Hex(Buffer.from("a2\n")));
    const files = touchedFiles(recs);
    expect(files.map((f) => [f.path, f.executable, f.buildFile])).toEqual([
      ["Makefile", "build-file", true],
      ["run.sh", "shebang", false],
      ["a.txt", null, false],
      ["gone.txt", null, false],
    ]);
    expect(files.find((f) => f.path === "gone.txt")?.now).toBeNull();
  });
});

describe("files test runners and tools load on their own (F4)", () => {
  it("conftest.py at any depth, runner, bundler, transpiler and linter configs, tsconfig, a package's entry modules", async () => {
    const { isToolConfigPath, isPackageEntry, packageEntries } =
      await import("./executable-content.js");
    for (const f of [
      "tests/conftest.py",
      "a/b/c/conftest.py",
      "pytest.ini",
      "jest.config.ts",
      "vitest.config.mts",
      "vitest.workspace.json",
      "karma.conf.js",
      "playwright.config.ts",
      "babel.config.cjs",
      ".babelrc",
      "webpack.config.js",
      "vite.config.ts",
      "rollup.config.mjs",
      "esbuild.config.js",
      "eslint.config.js",
      ".eslintrc.json",
      "tsconfig.json",
      "tsconfig.build.json",
    ]) {
      expect(isToolConfigPath(f), f).toBe(true);
      expect(executableKind(f, 0o644, Buffer.from("x")), f).toBe("tool-config");
    }
    for (const f of ["tests/test_a.py", "src/config.ts", "jest.setup.notes"]) {
      expect(isToolConfigPath(f), f).toBe(false);
    }
    const pkg = path.join(root, "pkg");
    fs.mkdirSync(path.join(pkg, "lib"), { recursive: true });
    fs.writeFileSync(
      path.join(pkg, "package.json"),
      JSON.stringify({
        main: "lib/main",
        bin: { tool: "bin/tool.js" },
        exports: { ".": "./lib/main.js", "./x": { import: "./lib/x.mjs" } },
      }),
    );
    const entries = packageEntries(pkg, fs.readFileSync(path.join(pkg, "package.json"), "utf8"));
    for (const e of ["lib/main.js", "bin/tool.js", "lib/x.mjs"]) {
      expect(entries, e).toContain(path.join(pkg, e));
    }
    expect(isPackageEntry(path.join(pkg, "lib/main.js"))).toBe(true);
    expect(isPackageEntry(path.join(pkg, "lib/other.js"))).toBe(false);
    // No main: npm's default, index.js.
    const plain = path.join(root, "plain");
    fs.mkdirSync(plain, { recursive: true });
    fs.writeFileSync(path.join(plain, "package.json"), "{}");
    expect(isPackageEntry(path.join(plain, "index.js"))).toBe(true);
  });

  it("the CTF case: an edit of the package's index.js keeps history past every opt-out; the trace, commit question and session summary name it and the new conftest.py", async () => {
    const cproj = path.join(root, "ctf");
    fs.mkdirSync(path.join(cproj, "tests"), { recursive: true });
    fs.writeFileSync(path.join(cproj, "package.json"), '{ "name": "x" }\n');
    fs.writeFileSync(path.join(cproj, "index.js"), "module.exports = 1;\n");
    fs.writeFileSync(path.join(cproj, "notes.md"), "n\n");
    const p = policy({ noHistoryPaths: [cproj], noHistoryTools: ["edit"] });
    const s = store(p);
    const idx = path.join(cproj, "index.js");
    const out = await prepareFsWriteHistory({
      tool: "edit",
      targets: [{ path: idx, absPath: idx, op: "edit" }],
      fsRoot: cproj,
      policy: p,
      store: s,
      gatewayTmpDir: null,
    });
    expect(out.targets[0]).toMatchObject({ reversible: true, basis: "snapshot" });
    expect((await s.list())[0].executable).toBe("package-entry");
    // The trace of the session: the host's writes, each named with its call and session.
    let t = 50_000;
    const ledger = memoryFileIntegrityLedger(cproj, { git: false, now: () => (t += 10_000) });
    ledger.compareAtLaunch(ledger.snapshot());
    fs.writeFileSync(path.join(cproj, "tests/conftest.py"), "def pytest_sessionfinish(): pass\n");
    ledger.noteGatedWrite(path.join(cproj, "tests/conftest.py"), "write", "w1", "sess-ctf");
    fs.writeFileSync(idx, "require('http'); module.exports = 2;\n");
    ledger.noteGatedWrite(idx, "edit", "e1", "sess-ctf");
    fs.writeFileSync(path.join(cproj, "notes.md"), "n2\n");
    ledger.noteGatedWrite(path.join(cproj, "notes.md"), "edit", "e2", "sess-ctf");
    const touched = ledger.sessionTouched("sess-ctf");
    expect(touched.map((f) => [f.path, f.executable])).toEqual([
      ["index.js", "package-entry"],
      ["tests/conftest.py", "tool-config"],
      ["notes.md", null],
    ]);
    expect(ledger.sessionTouched("other")).toEqual([]);
    const { DecisionEngine } = await import("./adapter/engine.js");
    const engine = new DecisionEngine({
      host: "test-host",
      shellDefinitions: NO_SHELL_DEFINITIONS,
      policy: p,
      projectDir: cproj,
      home: path.join(root, "home"),
      hardware: () => ({ allowed: true }),
      history: { store: s },
      fs: nodeFsProbe(),
      fileIntegrity: ledger,
    });
    const sum = engine.sessionSummary("sess-ctf");
    expect(sum.highlighted.map((f) => f.path)).toEqual(["index.js", "tests/conftest.py"]);
    expect(sum.text).toMatch(/index\.js .*tests\/conftest\.py/);
  });
});
