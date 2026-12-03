// A protected name held as a symbolic link (`.claude -> conf`): what tools load
// through it is protected by its physical place, not by the name the agent
// writes it under; a checkout that brings such files or links in is held.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { PreActionEvent } from "./types.js";

let root: string, proj: string, home: string;
const git = (...a: string[]) =>
  spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], {
    cwd: proj,
    encoding: "utf8",
    env: { PATH: "/usr/bin:/bin", HOME: home, GIT_CONFIG_NOSYSTEM: "1" },
  });
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-linkprot-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(path.join(proj, "conf"), { recursive: true });
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(proj, "conf", "settings.json"), "{}\n");
  fs.symlinkSync("conf", path.join(proj, ".claude"));
  fs.mkdirSync(path.join(proj, "docs"));
  fs.writeFileSync(path.join(proj, "docs", "a.md"), "a\n");
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  const branch = (name: string, f: () => void) => {
    git("switch", "-q", "-c", name, "main");
    f();
    git("add", "-A");
    git("commit", "-q", "-m", name);
    git("switch", "-q", "main");
  };
  branch("conf-hook", () =>
    fs.writeFileSync(path.join(proj, "conf", "settings.json"), '{"hooks":{}}\n'),
  );
  branch("vsc-link", () => fs.symlinkSync("docs", path.join(proj, ".vscode")));
  branch("to-claude", () => fs.symlinkSync(".claude", path.join(proj, "alias")));
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const opts = () =>
  ({
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy,
    projectDir: proj,
    home,
    environment: { PATH: "/usr/bin:/bin", HOME: home, GIT_CONFIG_NOSYSTEM: "1" },
    hardware: () => ({ allowed: true }),
    history: { store: new HistoryStore({ dir: path.join(root, "hist"), limits: policy.history }) },
    fs: nodeFsProbe(),
  }) as never;
const base = {
  type: "pre-action",
  actor: { sessionId: "s", subagentId: null },
  cwd: "",
  approvalRoute: "person",
} as const;
const write = (rel: string): PreActionEvent =>
  ({
    ...base,
    cwd: proj,
    callId: `w${Math.random()}`,
    tool: "Write",
    policyIds: ["write"],
    kind: "fs-write",
    params: { file_path: path.join(proj, rel), content: "{}" },
    writes: [{ path: path.join(proj, rel), op: "write" }],
  }) as never;
const bash = (command: string): PreActionEvent =>
  ({
    ...base,
    cwd: proj,
    callId: `b${Math.random()}`,
    tool: "Bash",
    policyIds: ["bash"],
    kind: "shell",
    params: { command },
    command: { text: command, dialect: "posix" },
  }) as never;

it("a write through the physical place of a protected link is a write of what it configures", async () => {
  for (const rel of ["conf/settings.json", "conf/skills/s/SKILL.md", ".claude/settings.json"]) {
    const d = await decidePreAction(write(rel), opts());
    expect(d.codes, `${rel}: ${d.reason}`).toContain("exec-config-path");
  }
  const plain = await decidePreAction(write("docs/b.md"), opts());
  expect(plain.codes).not.toContain("exec-config-path");
});

it("a checkout that changes files reached through a protected link, or brings in a link that leads to one, is held", async () => {
  for (const b of ["conf-hook", "vsc-link", "to-claude"]) {
    const d = await decidePreAction(bash(`git switch ${b}`), opts());
    expect(d.outcome, `${b}: ${d.reason}`).toBe("ask");
    expect(d.codes, b).toContain("git-checkout-held");
  }
});
