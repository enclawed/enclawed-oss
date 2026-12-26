// False positives of the cut-input re-run replay: `mkdir -p` of a new directory in
// the session's own scratch runs contained with that scratch in view; `git config KEY` reads one key;
// zsh reads `^` as a pattern operator only under EXTENDED_GLOB (from the shell's
// snapshot; not known: set).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { validScratchRoots } from "./contained-compile.js";
import { containedExecution } from "./contained-exec.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS, shellGlobOptionsOf } from "./shell-definitions.js";
import { classifyArgv } from "./shell-readonly.js";
import type { PreActionEvent } from "./types.js";

let root: string, proj: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-fpcut-")));
  proj = path.join(root, "proj");
  fs.mkdirSync(proj, { recursive: true });
  const g = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  g("init", "-q");
  fs.writeFileSync(path.join(proj, "a.txt"), "1\n");
  g("add", "-A");
  g("commit", "-qm", "one");
  fs.writeFileSync(path.join(proj, "a.txt"), "2\n");
  g("commit", "-qam", "two");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const decide = (line: string, extra: Record<string, unknown> = {}) =>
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
      home: root,
      hardware: () => ({ allowed: true }),
      history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
      fs: nodeFsProbe(),
      environment: { PATH: "/usr/bin:/bin", HOME: root },
      ...extra,
    } as never,
  );

describe("git config KEY", () => {
  it("reads one key", async () => {
    expect(classifyArgv(["git", "config", "user.name"]).readOnly).toBe(true);
    expect(classifyArgv(["git", "config", "--global", "user.email"]).readOnly).toBe(true);
    const d = await decide("git config user.name");
    expect(d.outcome, d.reason).toBe("allow");
  });
  it("attack: a value, --unset, --add or --edit still asks", async () => {
    for (const argv of [
      ["git", "config", "user.name", "x"],
      ["git", "config", "--global", "user.name", "x"],
      ["git", "config", "--unset", "user.name"],
      ["git", "config", "--add", "user.name", "x"],
      ["git", "config", "--edit"],
      ["git", "config", "core.hooksPath=x"],
    ]) {
      expect(classifyArgv(argv).readOnly, argv.join(" ")).toBe(false);
    }
    const d = await decide("git config core.hooksPath .hooks");
    expect(d.outcome === "allow", d.reason).toBe(false);
  });
});

describe("zsh and ^", () => {
  const zsh = (options: unknown) => ({
    shellDialect: "zsh",
    containScripts: async (r: { command: string }) => ({ ok: true as const, command: r.command }),
    shellDefinitions:
      options === null ? NO_SHELL_DEFINITIONS : { ...NO_SHELL_DEFINITIONS, options },
  });
  it("without EXTENDED_GLOB, HEAD^ is a word", async () => {
    for (const line of ["git diff-tree --no-color HEAD^..HEAD", "git diff HEAD^ HEAD --stat"]) {
      const d = await decide(line, zsh(shellGlobOptionsOf("setopt nullglob\n")));
      expect(d.outcome, `${line}: ${d.reason}`).toBe("allow");
    }
  });
  it("attack: with EXTENDED_GLOB set it is still asked", async () => {
    for (const opts of [
      shellGlobOptionsOf("setopt extendedglob\n"),
      shellGlobOptionsOf("setopt EXTENDED_GLOB\n"),
    ]) {
      const d = await decide("git diff HEAD^ HEAD --stat", zsh(opts));
      expect(d.outcome === "allow", JSON.stringify(opts)).toBe(false);
    }
  });
  it("EXTENDED_GLOB not known: decided under both readings, allowed when both only read project names", async () => {
    for (const line of ["git diff-tree --no-color HEAD^..HEAD", "git diff HEAD^ HEAD --stat"]) {
      const d = await decide(line, zsh(null));
      expect(d.outcome, `${line}: ${d.reason}`).toBe("allow");
    }
  });
  it("git diff-tree reads: plumbing with the refused options still refused", () => {
    expect(classifyArgv(["git", "diff-tree", "--no-color", "HEAD^..HEAD"]).readOnly).toBe(true);
    for (const argv of [
      ["git", "diff-tree", "--ext-diff", "HEAD"],
      ["git", "diff-tree", "--textconv", "-p", "HEAD"],
      ["git", "diff-tree", "--output=x", "HEAD"],
      ["git", "diff-tree", "--outp=x", "HEAD"],
      ["git", "diff-tree", "-Oorder", "HEAD"],
      ["git", "diff-tree", "--pretty=format:%G?", "HEAD"],
    ]) {
      expect(classifyArgv(argv).readOnly, argv.join(" ")).toBe(false);
    }
  });
  it("attack: not known, and the pattern reading writes, or a name reads as an option or is a secret", async () => {
    const d = await decide("rm HEAD^", zsh(null));
    expect(d.outcome === "allow", d.reason).toBe(false);
    for (const [name, text] of [
      ["--output=x", ""],
      ["-p", ""],
      [".env", "TOKEN=x\n"],
    ] as const) {
      fs.writeFileSync(path.join(proj, name), text);
      try {
        const e = await decide("git diff HEAD^ HEAD --stat", zsh(null));
        expect(e.outcome === "allow", `${name}: ${e.reason}`).toBe(false);
      } finally {
        fs.rmSync(path.join(proj, name), { force: true });
      }
    }
  });
});

describe("mkdir in the session's scratch", () => {
  const cmd = (argv: string[]) => ({
    argv,
    assigns: [],
    redirects: [],
    cwd: proj,
    cwds: [proj],
    piped: false,
    next: null,
    reads: [],
  });
  const ctxWith = (scratch: string[]) => ({
    projectDir: proj,
    home: null,
    fs: nodeFsProbe(),
    repositoryEnv: [],
    equalsCommitted: () => true,
    buildScratch: validScratchRoots(scratch),
  });
  it("mkdir -p of a new directory in the session's scratch runs contained, the scratch in view", () => {
    const scratch = fs.mkdtempSync(path.join(root, "run."));
    fs.chmodSync(scratch, 0o700);
    for (const name of ["reset-trash-2026-11-30", "old-logs-removed"]) {
      const v = containedExecution(
        ctxWith([scratch]) as never,
        [cmd(["mkdir", "-p", path.join(scratch, name)])] as never,
      );
      expect(v.ok, v.ok ? "" : v.why).toBe(true);
      expect(v.ok && v.scratchScriptRoots).toEqual([scratch]);
    }
  });
  it("attack: mkdir outside the project and the scratch, or in a scratch not private, is refused", () => {
    const open0 = fs.mkdtempSync(path.join(root, "open."));
    fs.chmodSync(open0, 0o777);
    const scratch = fs.mkdtempSync(path.join(root, "run."));
    fs.chmodSync(scratch, 0o700);
    for (const [dirs, target] of [
      [[open0], path.join(open0, "x")],
      [[scratch], path.join(root, "elsewhere")],
      [[], path.join(scratch, "x")],
    ] as const) {
      const v = containedExecution(
        ctxWith([...dirs]) as never,
        [cmd(["mkdir", "-p", target])] as never,
      );
      expect(v.ok, target).toBe(false);
    }
  });
});
