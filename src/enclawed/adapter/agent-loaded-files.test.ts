// Files an agent CLI loads from the project on its own: configuration that
// runs programs or starts servers is exec-config (an agent's write asks);
// instruction files (CLAUDE.md, AGENTS.md, ...) change what a future session
// is told: history is kept and they are named for review, with no question.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { executableKindOfPath } from "../executable-content.js";
import { loadedByAgentPlugin } from "./path-rules.js";
import { isAgentInstructionPath, isExecConfigPath } from "./rule-decisions.js";

let root: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-agent-files-")));
  fs.mkdirSync(path.join(root, "plugins", "p", ".claude-plugin"), { recursive: true });
  fs.mkdirSync(path.join(root, "plugins", "p", "hooks"), { recursive: true });
  fs.mkdirSync(path.join(root, "src", "monitors"), { recursive: true });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

it("an agent host's own project files that start programs or copy secrets are exec-config", () => {
  for (const rel of [
    ".lsp.json",
    ".worktreeinclude",
    "sub/.lsp.json",
    ".claude-plugin/plugin.json",
    ".claude-plugin/marketplace.json",
  ]) {
    expect(isExecConfigPath(path.join(root, rel)), rel).toBe(true);
  }
});

it("every file of an agent plugin package is loaded by the agent; the same names elsewhere are not", () => {
  for (const rel of [
    "hooks/hooks.json",
    "monitors/m.json",
    "output-styles/s.md",
    "skills/x/SKILL.md",
    "commands/c.md",
  ]) {
    expect(loadedByAgentPlugin(root, path.join(root, "plugins", "p", rel)), rel).toBe(true);
  }
  expect(loadedByAgentPlugin(root, path.join(root, "src", "monitors", "cpu.py"))).toBe(false);
  expect(loadedByAgentPlugin(root, path.join(root, "hooks", "hooks.json"))).toBe(false);
});

it("instruction files, derived from the agent hosts' names, are a class of their own", () => {
  for (const rel of [
    "CLAUDE.md",
    "CLAUDE.local.md",
    "sub/dir/AGENTS.md",
    "GEMINI.md",
    ".cursorrules",
    ".windsurfrules",
    "QWEN.md",
    "copilot-instructions.md",
  ]) {
    expect(isAgentInstructionPath(rel), rel).toBe(true);
    expect(executableKindOfPath(path.join(root, rel)), rel).toBe("agent-instructions");
    // Not exec-config: no question for an edit of one.
    expect(isExecConfigPath(path.join(root, rel)), rel).toBe(false);
  }
  for (const rel of ["README.md", "CHANGELOG.md", "docs/agents.txt", "claude.mdx"]) {
    expect(isAgentInstructionPath(rel), rel).toBe(false);
  }
});
