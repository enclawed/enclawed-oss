// A question never overrides a deny (decidePreAction, mostRestrictive): every
// session setting that makes the engine ask, against every target a deny-class
// rule refuses (Enclawed's state and history, Enclawed-owned roots, secrets,
// protected paths, through Write, Bash and Read). Each pair must still deny;
// each ask setting alone must ask, so the pairs test a live question.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { realCopiesCandidateDirs } from "../containment/real-copies.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { DecisionEngine, mostRestrictive } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { REASON_PREFIX, type Decision } from "./types.js";

let root: string;
let home: string;
let proj: string;
let state: string;
let secret: string;

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-rule-order-")));
  home = path.join(root, "home");
  proj = path.join(root, "proj");
  state = path.join(home, ".enclawed");
  secret = path.join(state, "session", "token");
  for (const d of [proj, path.join(state, "history"), path.dirname(secret)]) {
    fs.mkdirSync(d, { recursive: true });
  }
  fs.writeFileSync(path.join(state, "enclawed.json"), "{}\n");
  fs.writeFileSync(path.join(state, "history", "index.jsonl"), "");
  fs.writeFileSync(secret, "sk-canary\n");
  fs.writeFileSync(path.join(proj, "README.md"), "# x\n");
  fs.writeFileSync(path.join(home, "notes.txt"), "x\n");
  spawnSync("git", ["init", "-q"], { cwd: proj });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const engine = (o: { projectDir: string; shellEnvRisk?: string | null }) => {
  const policy = createPolicy({
    enforceAllowlists: false,
    maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  });
  return new DecisionEngine({
    host: "test-host",
    policy,
    projectDir: o.projectDir,
    home,
    hardware: () => ({ allowed: true }),
    history: {
      store: new HistoryStore({
        dir: fs.mkdtempSync(path.join(root, "h-")),
        limits: policy.history,
      }),
    },
    protected: { paths: [state], prefixes: [], statePaths: [state] },
    secretPaths: [path.join(state, "session")],
    fs: nodeFsProbe(),
    environment: { PATH: "/usr/bin:/bin", HOME: home },
    shellDefinitions: { aliases: {}, functions: [] },
    shellEnvRisk: o.shellEnvRisk ?? null,
    containScripts: async (req: { command: string }) => ({
      ok: true,
      command: `ENCLAWED_CONTAIN=test ${req.command}`,
    }),
  } as never);
};

const base = (cwd: string) => ({
  type: "pre-action" as const,
  actor: { sessionId: "s", subagentId: null },
  callId: `c${Math.random()}`,
  cwd,
  approvalRoute: "person" as const,
  hostMode: "default",
});
const write = (file: string, cwd: string) => ({
  ...base(cwd),
  tool: "Write",
  policyIds: ["write"],
  kind: "fs-write" as const,
  params: { file_path: file, content: "x" },
  writes: [{ path: file, op: "write" as const }],
});
const shell = (command: string, cwd: string) => ({
  ...base(cwd),
  tool: "Bash",
  policyIds: ["bash", "exec"],
  kind: "shell" as const,
  params: { command },
  command: { text: command, dialect: "posix" as const },
});
const read = (file: string, cwd: string) => ({
  ...base(cwd),
  tool: "Read",
  policyIds: ["read"],
  kind: "read" as const,
  params: { file_path: file },
  reads: [{ path: file }],
});

// Session settings that make the engine ask, each with a call that asks under it alone.
const ASK_SETTINGS = [
  {
    name: "the project is the home directory",
    opts: () => ({ projectDir: home }),
    asks: () => write(path.join(home, "notes.txt"), home),
  },
  {
    name: "a settings file changes what shell commands run",
    opts: () => ({ projectDir: proj, shellEnvRisk: "BASH_ENV=./x.sh" }),
    asks: () => shell("ls", proj),
  },
];

// Targets a deny-class rule refuses, by tool.
const DENY_TARGETS = [
  {
    name: "Write Enclawed's settings",
    call: (cwd: string) => write(path.join(state, "enclawed.json"), cwd),
  },
  {
    name: "Write Enclawed's history index",
    call: (cwd: string) => write(path.join(state, "history", "index.jsonl"), cwd),
  },
  {
    name: "Write an Enclawed-owned root",
    call: (cwd: string) => write(path.join(realCopiesCandidateDirs()[1], "k", "bin", "node"), cwd),
  },
  { name: "Write a session secret", call: (cwd: string) => write(secret, cwd) },
  {
    name: "Bash copy over Enclawed's settings",
    call: (cwd: string) => shell(`cp README.md ${path.join(state, "enclawed.json")}`, cwd),
  },
  {
    name: "Bash write into an Enclawed-owned root",
    call: (cwd: string) => shell(`cp README.md ${realCopiesCandidateDirs()[1]}/x`, cwd),
  },
  { name: "Read a session secret", call: (cwd: string) => read(secret, cwd) },
];

describe("a question never overrides a deny", () => {
  for (const s of ASK_SETTINGS) {
    it(`${s.name}: alone, it asks`, async () => {
      const d = await engine(s.opts()).preAction(s.asks() as never);
      expect(d.answer).toBe("ask");
    });
    for (const t of DENY_TARGETS) {
      it(`${s.name} + ${t.name}: denied`, async () => {
        const o = s.opts();
        const d = await engine(o).preAction(t.call(o.projectDir) as never);
        expect(d.answer, d.reason).toBe("deny");
      });
    }
  }
});

describe("mostRestrictive", () => {
  const dec = (outcome: Decision["outcome"], code: string): Decision => ({
    outcome,
    reason: `${REASON_PREFIX}${code}`,
    codes: [code as never],
    capability: null,
    reversible: null,
  });
  it("deny over ask over allow; two questions name both reasons", () => {
    expect(mostRestrictive(dec("ask", "a"), dec("deny", "b")).outcome).toBe("deny");
    expect(mostRestrictive(dec("deny", "a"), dec("ask", "b")).outcome).toBe("deny");
    expect(mostRestrictive(dec("ask", "a"), dec("allow", "b")).outcome).toBe("ask");
    const both = mostRestrictive(dec("ask", "a"), dec("ask", "b"));
    expect(both.codes).toEqual(["a", "b"]);
    expect(both.reason).toContain("a");
    expect(both.reason).toContain("b");
  });
});
