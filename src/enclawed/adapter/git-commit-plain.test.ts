// The owner's standing policy (2026-11-30): ordinary commits never ask. A plain
// `git add <files> && git commit -m msg` in a repository with no hooks and no
// configuration that starts a program runs on the host without a person.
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

let root: string, proj: string, home: string, store: HistoryStore;
const ENV = () => ({ PATH: "/usr/bin:/bin", HOME: home, GIT_CONFIG_NOSYSTEM: "1" });
const git = (...a: string[]) => spawnSync("git", a, { cwd: proj, encoding: "utf8", env: ENV() });
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
  fs.writeFileSync(path.join(proj, rel), text);
};
const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-commit-plain-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(proj, { recursive: true });
  fs.mkdirSync(home);
  git("init", "-q", "-b", "main");
  git("config", "user.name", "t");
  git("config", "user.email", "t@example.invalid");
  put("a.c", "int a;\n");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  // a.c changed, b.c new: what the agent wrote this session.
  put("a.c", "int a2;\n");
  put("b.c", "int b;\n");
  store = new HistoryStore({ dir: path.join(root, "hist"), limits: policy.history });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const opts = () =>
  ({
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy,
    projectDir: proj,
    home,
    environment: ENV(),
    hardware: () => ({ allowed: true }),
    history: { store },
    fs: nodeFsProbe(),
  }) as never;
const bash = (
  command: string,
  approvalRoute: "person" | "no-person" = "person",
): PreActionEvent => ({
  type: "pre-action",
  actor: { sessionId: "s", subagentId: null },
  callId: `c${Math.random()}`,
  tool: "Bash",
  policyIds: ["bash"],
  kind: "shell",
  params: { command },
  command: { text: command, dialect: "posix" },
  cwd: proj,
  approvalRoute,
});

it("plain add-and-commit lines run on the host without a person", async () => {
  for (const route of ["person", "no-person"] as const) {
    for (const c of [
      'git add a.c b.c && git commit -q -m "x" && git log --oneline -1',
      "git add -A && git commit -m x",
      'git commit -am "x"',
    ]) {
      const d = await decidePreAction(bash(c, route), opts());
      expect(d.outcome, `${c}: ${d.reason}`).toBe("allow");
      expect(d.codes[0], c).toBe("git-commit-host");
      expect(d.contain, c).toBeFalsy();
    }
  }
});

it("a rewrite or a signed commit is not decided as a plain commit", async () => {
  for (const c of [
    "git add a.c && git commit --amend -m x",
    "git commit -am x -S",
    "git add -A && git commit -m x && git rebase -i HEAD~1",
  ]) {
    const d = await decidePreAction(bash(c), opts());
    expect(d.outcome, `${c}: ${d.reason}`).not.toBe("allow");
  }
});
