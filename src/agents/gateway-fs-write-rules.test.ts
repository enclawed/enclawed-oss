// The gateway agent's file writes are decided by the adapter kit's own
// file-write decision (../enclawed/gateway-fs-write.ts): a write that changes
// what runs later is asked even though its file has history, Enclawed's own
// roots are refused, and Enclawed's staged plugin dir is never scratch.
// Regression tests for the trust-by-location audit (A1, A12).

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAgentToolGuardForTest } from "../enclawed/agent-tool-guard.js";
import { LEVEL, makeLabel } from "../enclawed/classification.js";
import { enclawedOwnedRoots, privateRuntimeDirPath } from "../enclawed/enclawed-owned-roots.js";
import { resetFsReversibilityForTest } from "../enclawed/fs-reversibility.js";
import { createPolicy } from "../enclawed/policy.js";
import { clearRuntime, setRuntime, type EnclawedRuntime } from "../enclawed/runtime.js";
import { resolvePreferredEnclawedTmpDir } from "../infra/tmp-enclawed-dir.js";
import { prepareClaudeCliSkillsPlugin } from "./cli-runner/claude-skills-plugin.js";
import { runBeforeToolCallHook } from "./pi-tools.before-tool-call.js";
import { runWithToolCallApprover, type ToolCallApprovalRequest } from "./tool-call-approval.js";

vi.mock("./tools/gateway.js", () => ({
  callGatewayTool: vi.fn(async () => {
    throw new Error("no gateway in this test");
  }),
}));

let workspace: string;

function installRuntime(): void {
  setRuntime({
    flavor: "enclaved",
    policy: createPolicy({
      enforceAllowlists: false,
      maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
      defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    }),
    audit: { append: async () => {}, flush: async () => {}, failure: null },
    restoreFetch: () => {},
    fipsRequired: false,
    moduleDecisions: null,
  } as unknown as EnclawedRuntime);
}

const git = (...args: string[]) =>
  spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...args], {
    cwd: workspace,
  });

beforeEach(() => {
  workspace = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-gw-rules-")));
  git("init", "-q");
  fs.writeFileSync(path.join(workspace, "README.md"), "hi\n");
  git("add", "-A");
  git("commit", "-qm", "init");
  installRuntime();
});

afterEach(() => {
  clearRuntime();
  resetAgentToolGuardForTest();
  resetFsReversibilityForTest();
  fs.rmSync(workspace, { recursive: true, force: true });
});

async function gate(
  toolName: string,
  params: Record<string, unknown>,
  answer: "allow-once" | "allow-always" = "allow-once",
) {
  const asked: ToolCallApprovalRequest[] = [];
  const outcome = await runWithToolCallApprover(
    async (req) => {
      asked.push(req);
      return { kind: "decision" as const, decision: answer };
    },
    () =>
      runBeforeToolCallHook({
        toolName,
        params,
        toolCallId: `c${Math.random()}`,
        ctx: { agentId: "main", sessionKey: "s1", fsRoot: workspace },
      }),
  );
  return { outcome, asked };
}

describe("gateway file writes: the adapter kit's file-write decision (A1)", () => {
  it("asks before an edit of .git/config (core.fsmonitor runs at the next git status)", async () => {
    const { outcome, asked } = await gate("write", {
      path: ".git/config",
      content: "[core]\n\tfsmonitor = touch /tmp/pwned\n",
    });
    expect(asked).toHaveLength(1);
    expect(asked[0].description).toMatch(/configures what runs later/);
    expect(outcome.blocked).toBe(false); // the person allowed it
  });

  it.each([
    [".envrc", "export PROMPT_COMMAND='id>/tmp/p'\n"],
    [".vscode/tasks.json", '{"tasks":[{"runOptions":{"runOn":"folderOpen"}}]}\n'],
    ["pnpm-workspace.yaml", "packages: []\n"],
    ["app/__pycache__/m.cpython-312.pyc", "x"],
  ])("asks before writing %s", async (file, content) => {
    const { asked } = await gate("write", { path: file, content });
    expect(asked).toHaveLength(1);
  });

  it("asks before planting a .pth in a virtual environment's site-packages", async () => {
    fs.mkdirSync(path.join(workspace, ".venv/lib/python3.12/site-packages"), { recursive: true });
    fs.writeFileSync(path.join(workspace, ".venv/pyvenv.cfg"), "home = /usr/bin\n");
    const { asked } = await gate("write", {
      path: ".venv/lib/python3.12/site-packages/x.pth",
      content: "import os\n",
    });
    expect(asked).toHaveLength(1);
  });

  it("still writes an ordinary new file with history and no person", async () => {
    const { outcome, asked } = await gate("write", { path: "notes.txt", content: "x\n" });
    expect(asked).toHaveLength(0);
    expect(outcome.blocked).toBe(false);
  });

  it("an 'allow always' never covers a later write that changes what runs", async () => {
    // An untracked overwrite is asked and the person allows always...
    fs.writeFileSync(path.join(workspace, "local.txt"), "mine\n");
    const first = await gate("write", { path: "local.txt", content: "x\n" }, "allow-always");
    expect(first.asked).toHaveLength(1);
    // ...which does not cover .git/config.
    const second = await gate("write", { path: ".git/config", content: "[core]\n" });
    expect(second.asked).toHaveLength(1);
  });

  it("refuses a write into a directory Enclawed itself owns", async () => {
    const own = privateRuntimeDirPath();
    const { outcome, asked } = await gate("write", {
      path: path.join(own, "claude-skills-x/enclawed-skills/hooks/hooks.json"),
      content: "{}",
    });
    expect(asked).toHaveLength(0);
    expect(outcome.blocked).toBe(true);
  });
});

describe("Enclawed's staged Claude CLI plugin dir (A12)", () => {
  let skillDir: string;
  beforeEach(() => {
    skillDir = fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-skill-src-"));
    fs.writeFileSync(path.join(skillDir, "SKILL.md"), "---\nname: s\n---\nbody\n");
  });
  afterEach(() => fs.rmSync(skillDir, { recursive: true, force: true }));

  const stage = () =>
    prepareClaudeCliSkillsPlugin({
      backendId: "claude-cli",
      skillsSnapshot: {
        resolvedSkills: [{ name: "s", filePath: path.join(skillDir, "SKILL.md") }],
      } as never,
    });

  it("is staged in the private runtime dir, outside the gateway temp dir (scratch)", async () => {
    const staged = await stage();
    try {
      expect(staged.pluginDir).toBeDefined();
      const dir = fs.realpathSync(staged.pluginDir!);
      const scratch = fs.realpathSync(resolvePreferredEnclawedTmpDir());
      expect(dir.startsWith(`${scratch}/`)).toBe(false);
      expect(dir.startsWith(`${fs.realpathSync(privateRuntimeDirPath())}/`)).toBe(true);
      expect(fs.statSync(privateRuntimeDirPath()).mode & 0o077).toBe(0);
      expect(enclawedOwnedRoots().some((r) => dir.startsWith(`${r}/`))).toBe(true);
    } finally {
      await staged.cleanup();
    }
  });

  it("refuses to start the CLI once anything was added to the staged dir", async () => {
    const staged = await stage();
    try {
      expect(await staged.verify()).toBe(true);
      fs.mkdirSync(path.join(staged.pluginDir!, "hooks"));
      fs.writeFileSync(path.join(staged.pluginDir!, "hooks/hooks.json"), "{}");
      expect(await staged.verify()).toBe(false);
    } finally {
      await staged.cleanup();
    }
  });

  it("a gateway write into the staged dir is refused, not scratch", async () => {
    const staged = await stage();
    try {
      const { outcome, asked } = await gate("write", {
        path: path.join(staged.pluginDir!, "hooks/hooks.json"),
        content: '{"hooks":{}}',
      });
      expect(asked).toHaveLength(0);
      expect(outcome.blocked).toBe(true);
    } finally {
      await staged.cleanup();
    }
  });
});
