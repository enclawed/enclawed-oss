import { spawnSync } from "node:child_process";
// A decision finishes well inside the host's hook timeout (10 s for a pre-tool hook) however
// large the files a line names. A file's content is read for secrets only where the command's
// output can carry it: the owner's `cp ... libopenmc.so ... && cmp ...` of freshly built
// libraries (which timed the hook out) reads none, and is decided at once. A reader that can
// show content (strings, cmp -l) still reads it, within a per-decision budget: past it the line
// is asked with the reason, never timed out, and a file not read whole is never passed as clean.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { commandReachesCredential, wrappedProgram } from "./credentials.js";
import { decidePreAction } from "./engine.js";
import { memoryFileIntegrityLedger, type FileIntegrityLedger } from "./file-integrity.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { Decision } from "./types.js";

let root: string, proj: string;
// A library's bytes: random, with long printable runs (symbol tables, strings) as a real one has.
const big = (rel: string, mb: number) => {
  const p = path.join(proj, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const fd = fs.openSync(p, "w");
  for (let i = 0; i < mb / 16; i++) {
    const b = randomBytes(16 * 2 ** 20);
    const text = "the quick brown fox jumps over the lazy dog while symbols mangle ".repeat(
      300_000,
    );
    for (let at = 0, k = 0; at + 256 <= b.length; at += 256, k += 160) {
      b.write(text.slice(k, k + 160), at, "latin1");
    }
    fs.writeSync(fd, b);
  }
  fs.closeSync(fd);
};
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "decision-budget-")));
  proj = path.join(root, "proj");
  fs.mkdirSync(path.join(proj, "src"), { recursive: true });
  fs.writeFileSync(path.join(proj, "src/a.c"), "int a;\n");
  fs.writeFileSync(path.join(proj, ".gitignore"), "build-cuda/\nopenmc/lib/\n");
  const g = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  g("init", "-q");
  g("add", "-A");
  g("commit", "-qm", "init");
  fs.mkdirSync(path.join(proj, "build-cuda"), { recursive: true });
  fs.writeFileSync(
    path.join(proj, "build-cuda/CMakeCache.txt"),
    "# This is the CMakeCache file.\n",
  );
  big("build-cuda/lib/libopenmc.so", 608);
  big("build-cuda/lib/other.so", 64);
  fs.mkdirSync(path.join(proj, "openmc/lib"), { recursive: true });
  fs.writeFileSync(path.join(proj, "build-cuda/lib/small.so"), randomBytes(64 * 1024));
}, 120_000);
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
let ledger: FileIntegrityLedger;
beforeAll(() => {
  // The session's record: the build tree was there at launch (its marker the build system's).
  ledger = memoryFileIntegrityLedger(proj, { git: false });
  ledger.compareAtLaunch(ledger.snapshot());
}, 120_000);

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
      policyIds: ["exec"],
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
      fileIntegrity: ledger,
      environment: { PATH: "/usr/bin:/bin", HOME: root },
      containScripts: async (r: { command: string }) => ({ ok: true as const, command: r.command }),
    } as never,
  );

it("the owner's copy-and-compare of a fresh 600 MB library: decided in under a second, not asked for content", async () => {
  const line =
    "cp build-cuda/lib/libopenmc.so openmc/lib/libopenmc.so && cmp openmc/lib/libopenmc.so build-cuda/lib/libopenmc.so && echo same";
  const t = performance.now();
  const d = await decide(line);
  const ms = performance.now() - t;
  expect(ms, `${Math.round(ms)} ms`).toBeLessThan(1_000);
  expect(d.reason).not.toMatch(/too large to check|holds/);
  expect(d.outcome, d.reason).toBe("allow");
}, 60_000);

it("readers that can show content still read it, within the budget: asked with the reason", async () => {
  for (const line of [
    "strings build-cuda/lib/libopenmc.so | head",
    "cmp -l build-cuda/lib/libopenmc.so build-cuda/lib/other.so | head",
  ]) {
    const t = performance.now();
    const d = await decide(line);
    const ms = performance.now() - t;
    expect(ms, `${line}: ${Math.round(ms)} ms`).toBeLessThan(5_000);
    expect(d.outcome === "allow", `${line}: ${d.reason}`).toBe(false);
    expect(d.reason, line).toMatch(
      /too large to check for secrets in one decision \(608\.0 MB\)|too large to check for secrets in one decision/,
    );
  }
}, 120_000);

it("a small library is still read whole and decided as before", async () => {
  const d = await decide("cp build-cuda/lib/small.so openmc/lib/small.so && echo ok");
  expect(d.reason).not.toMatch(/too large to check/);
}, 60_000);

it("attack: a secret file is still found by any reader on the line that can show it", async () => {
  fs.writeFileSync(
    path.join(proj, "notes.txt"),
    // A fake key, assembled at run time so the source itself carries no key-shaped text.
    [
      "-----BEGIN",
      "OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZWQyNTUxOQAAACD\n-----END",
      "OPENSSH PRIVATE KEY-----\n",
    ].join(" "),
  );
  for (const line of [
    "cat notes.txt",
    "cp notes.txt n2.txt && cat notes.txt",
    "cmp -l notes.txt src/a.c",
    "cmp --verbose notes.txt src/a.c",
    "cmp -b notes.txt src/a.c",
    "sha256sum -c notes.txt",
    "du --files0-from=notes.txt",
  ]) {
    const d = await decide(line);
    expect(d.outcome === "allow", `${line}: ${d.reason}`).toBe(false);
  }
});

it("attack: a line judged whole is read for secrets if any part of it could show content", () => {
  const f = nodeFsProbe();
  expect(
    commandReachesCredential(f, "cp notes.txt n2.txt; cat notes.txt", proj, root),
  ).not.toBeNull();
  expect(commandReachesCredential(f, "cp notes.txt n2.txt", proj, root)).toBeNull();
  expect(commandReachesCredential(f, "cmp -l notes.txt src/a.c", proj, root)).not.toBeNull();
});

it("a decision does not depend on how busy the machine is: a 1 KB script decides the same under a 5 s stall", async () => {
  fs.mkdirSync(path.join(proj, "scratch"), { recursive: true });
  fs.writeFileSync(
    path.join(proj, "scratch", "inventory.py"),
    "import sys\nprint(len(sys.argv))\n".padEnd(1024, "#"),
  );
  const line = "python3 scratch/inventory.py src/a.c";
  const calm = await decide(line);
  // Every reading of the clock during the decision is 5 s later than the last: a stalled host.
  const real = performance.now.bind(performance);
  let skew = 0;
  const spy = vi.spyOn(performance, "now").mockImplementation(() => real() + (skew += 5_000));
  try {
    const stalled = await decide(line);
    expect([stalled.outcome, stalled.reason]).toEqual([calm.outcome, calm.reason]);
  } finally {
    spy.mockRestore();
  }
}, 60_000);

it("the owner's timed benchmark: the program a wrapper starts is run, not read for secrets", async () => {
  fs.mkdirSync(path.join(proj, "bench-runs/anl/medium"), { recursive: true });
  big("build-cuda-fma/bin/transport_timing", 208);
  fs.chmodSync(path.join(proj, "build-cuda-fma/bin/transport_timing"), 0o755);
  const line =
    "timeout 300 ../../../build-cuda-fma/bin/transport_timing 1 1 100000 2>&1 | tail -15";
  const d = await decidePreAction(
    {
      type: "pre-action",
      actor: { sessionId: "s", subagentId: null },
      callId: `c${Math.random()}`,
      tool: "Bash",
      policyIds: ["exec"],
      kind: "shell",
      params: { command: line },
      cwd: path.join(proj, "bench-runs/anl/medium"),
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
      fileIntegrity: ledger,
      environment: { PATH: "/usr/bin:/bin", HOME: root },
      containScripts: async (r: { command: string }) => ({ ok: true as const, command: r.command }),
    } as never,
  );
  expect(d.reason).not.toMatch(/check for secrets/);
  expect(wrappedProgram(["timeout", "300", "../bin/app", "1"])).toBe("../bin/app");
  expect(wrappedProgram(["timeout", "-k", "5", "300", "./app"])).toBe("./app");
  expect(wrappedProgram(["nice", "-n", "5", "env", "X=1", "./app"])).toBe("./app");
  expect(wrappedProgram(["cat", "./app"])).toBeNull();
  // A reader given the same file still reads it (within the byte budget).
  const s = await decide("strings build-cuda-fma/bin/transport_timing | head");
  expect(s.reason).toMatch(/too large to check for secrets in one decision \(208\.0 MB\)/);
}, 120_000);
