// A virtual environment anywhere (outside the project, any name) is trusted
// by its content: once a person approved it (its fingerprint recorded), a run
// of its interpreter is contained with no person until it changes. It is
// mounted read-only; an interpreter made with --copies is started as the home
// interpreter it copies, guarded.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { containmentSupport, lookupProgram } from "../containment/index.js";
import { fakeHome } from "../containment/test-helpers.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { scriptContainer } from "./contained-launch.js";
import { DecisionEngine, decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { ContainedCode, PreActionEvent } from "./types.js";
import { memoryVenvTrustStore, venvFingerprint, type VenvTrustStore } from "./venv-trust.js";

const python = lookupProgram("python3") !== null;
const live = containmentSupport().ok && python;
const RT = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? 0}`;
const usable = python && fs.existsSync(RT);

let root: string;
let proj: string;
let home: string;
let envs: string;

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-venv-any-")));
  proj = path.join(root, "proj");
  fs.mkdirSync(proj);
  fakeHome(root);
  home = path.join(root, "home");
  fs.writeFileSync(path.join(proj, "README.md"), "x\n");
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
  if (usable) {
    envs = fs.realpathSync(fs.mkdtempSync(path.join(RT, "enclawed-venv-any-")));
    expect(
      spawnSync("python3", ["-m", "venv", "--without-pip", path.join(envs, "linked")]).status,
    ).toBe(0);
    expect(
      spawnSync("python3", ["-m", "venv", "--copies", "--without-pip", path.join(envs, "copied")])
        .status,
    ).toBe(0);
  }
});
afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
  if (envs) {
    fs.rmSync(envs, { recursive: true, force: true });
  }
});

function decide(line: string, venvTrust: VenvTrustStore) {
  const policy = createPolicy({
    enforceAllowlists: false,
    maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  });
  const ev: PreActionEvent = {
    type: "pre-action",
    actor: { sessionId: "s", subagentId: null },
    callId: `c-${Math.random()}`,
    tool: "Bash",
    policyIds: ["bash", "exec"],
    kind: "shell",
    params: { command: line },
    cwd: proj,
    command: { text: line, dialect: "posix" },
    approvalRoute: "no-person",
  };
  return decidePreAction(ev, {
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy,
    projectDir: proj,
    home,
    hardware: () => ({ allowed: true }),
    history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
    fs: nodeFsProbe(),
    environment: { PATH: "/usr/local/bin:/usr/bin:/bin", HOME: home },
    venvTrust,
    containScripts: async (req: { command: string }) => ({
      ok: true as const,
      command: req.command,
    }),
  } as never);
}

async function runContained(line: string, code: ContainedCode) {
  const sc = scriptContainer({ stateDir: path.join(root, "state") });
  try {
    const r = await sc.contain({
      kind: "project-script",
      label: line,
      command: line,
      dialect: "posix",
      cwd: proj,
      projectDir: proj,
      code,
    } as never);
    expect(r.ok ? "ok" : r.message).toBe("ok");
    if (!r.ok) {
      return "";
    }
    const p = spawnSync("/bin/sh", ["-c", r.command], { encoding: "utf8", timeout: 120_000 });
    return `${p.stdout}\n${p.stderr}`;
  } finally {
    await sc.close();
  }
}

const trusted = (dir: string) => {
  const s = memoryVenvTrustStore();
  s.trust(fs.realpathSync(dir), venvFingerprint(fs.realpathSync(dir))!);
  return s;
};

describe.skipIf(!usable)("a virtual environment outside the project", () => {
  it.each(["linked", "copied"])(
    "%s: not trusted yet, it asks (no person here: refused) and offers to trust it",
    async (name) => {
      const d = await decide(
        `${path.join(envs, name, "bin", "python3")} -c "print(1)"`,
        memoryVenvTrustStore(),
      );
      expect(d.outcome).not.toBe("allow");
      expect(String((d as { reason?: string }).reason)).toMatch(/not been trusted yet/);
    },
  );

  it.each(["linked", "copied"])("%s: trusted by content, it runs contained", async (name) => {
    const dir = path.join(envs, name);
    const d = await decide(
      `${path.join(dir, "bin", "python3")} -c "import sys; print(sys.prefix)"`,
      trusted(dir),
    );
    expect(d.outcome, String((d as { reason?: string }).reason)).toBe("allow");
    const code = d.contain?.code as ContainedCode;
    expect(code.pythonVenv?.dir).toBe(fs.realpathSync(dir));
    if (name === "copied") {
      expect(code.pythonVenv?.copies?.length).toBeGreaterThan(0);
    }
  });

  it("one approval at the host's prompt trusts it (the decision and the completion in different processes)", async () => {
    const dir = fs.realpathSync(path.join(envs, "linked"));
    // The trust store a session keeps on disk, read anew by each process.
    const { fileVenvTrustStore } = await import("./venv-trust.js");
    const file = path.join(root, `trust-${Math.random()}.json`);
    const policy = createPolicy({
      enforceAllowlists: false,
      maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
      defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    });
    const guardDir = fs.mkdtempSync(path.join(root, "hp-"));
    const opts = () => ({
      host: "test-host",
      shellDefinitions: NO_SHELL_DEFINITIONS,
      policy,
      projectDir: proj,
      home,
      hardware: () => ({ allowed: true }),
      history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
      fs: nodeFsProbe(),
      environment: { PATH: "/usr/local/bin:/usr/bin:/bin", HOME: home },
      venvTrust: fileVenvTrustStore(file),
      hostPrompt: {
        dir: guardDir,
        quarantineDir: path.join(guardDir, "q"),
        promptAnswerer: null,
        host: {
          personModes: ["default", "plan"],
          kinds: ["read"],
          otherModeKinds: ["fs-write"],
          shellPrefixes: ["ls"],
          shellDialects: [],
          fetchHosts: [],
          ruleTools: [],
          ruleToolPrefixes: [],
        },
      },
      containScripts: async (req: { command: string }) => ({
        ok: true as const,
        command: req.command,
      }),
    });
    const line = `${path.join(dir, "bin", "python3")} -c "print(1)"`;
    const ev = (callId: string) => ({
      type: "pre-action" as const,
      actor: { sessionId: "s", subagentId: null },
      callId,
      tool: "Bash",
      policyIds: ["bash", "exec"],
      kind: "shell" as const,
      params: { command: line },
      cwd: proj,
      command: { text: line, dialect: "posix" as const },
      approvalRoute: "person" as const,
      hostMode: "default",
    });
    // Asked at the host's prompt (one process) ...
    const first = await new DecisionEngine(opts() as never).preAction(ev("call-1") as never);
    expect(first.answer, first.reason).toBe("ask");
    // ... the person approves and the host runs it (another process: its completion) ...
    await new DecisionEngine(opts() as never).postAction({
      type: "post-action",
      actor: { sessionId: "s", subagentId: null },
      callId: "call-1",
      tool: "Bash",
      kind: "shell",
      params: { command: line },
      result: "1\n",
      modelReads: true,
      hostMode: "default",
    } as never);
    // ... and the next run of it is contained with no person.
    const next = await new DecisionEngine(opts() as never).preAction({
      ...ev("call-2"),
      approvalRoute: "no-person",
    } as never);
    expect(next.answer, next.reason).toBe("allow");
  });

  it("changed after it was trusted: asks again", async () => {
    const dir = path.join(envs, "linked");
    const store = trusted(dir);
    const site = fs.readdirSync(path.join(dir, "lib"))[0];
    fs.writeFileSync(path.join(dir, "lib", site, "site-packages", "planted.py"), "x = 1\n");
    try {
      const d = await decide(`${path.join(dir, "bin", "python3")} -c "print(1)"`, store);
      expect(d.outcome).not.toBe("allow");
      expect(String((d as { reason?: string }).reason)).toMatch(
        /changed since they were last trusted/,
      );
    } finally {
      fs.rmSync(path.join(dir, "lib", site, "site-packages", "planted.py"));
    }
  });

  it.skipIf(!live).each(["linked", "copied"])(
    "%s: the contained run runs as the environment (its site-packages on sys.path), which it cannot write",
    async (name) => {
      const dir = fs.realpathSync(path.join(envs, name));
      const line = `${path.join(dir, "bin", "python3")} -c "import sys; print('SITE', sys.path); print('PREFIX', sys.prefix)"`;
      const d = await decide(line, trusted(dir));
      expect(d.outcome).toBe("allow");
      const out = await runContained(line, d.contain?.code as ContainedCode);
      expect(out).toMatch(new RegExp(`SITE .*${dir}/lib/python[0-9.]+/site-packages`));
      if (name === "copied") {
        // Started at the copy's own path: python finds the environment from it.
        expect(out).toContain(`PREFIX ${dir}`);
      }
    },
    120_000,
  );
});
