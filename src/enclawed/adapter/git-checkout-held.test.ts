// A checkout or switch Enclawed runs on the host (git-local-write-host) never
// brings in, without a person, a file that configures what runs later, one of
// Enclawed's own, or an agent instruction file; a build file comes in and is
// flagged by the file-integrity record as any agent change is.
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
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-held-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(proj, { recursive: true });
  fs.mkdirSync(home);
  git("init", "-q", "-b", "main");
  fs.writeFileSync(path.join(proj, "a.txt"), "a\n");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  const branch = (name: string, rel: string, text: string) => {
    git("switch", "-q", "-c", name, "main");
    fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
    fs.writeFileSync(path.join(proj, rel), text);
    git("add", "-A");
    git("commit", "-q", "-m", name);
    git("switch", "-q", "main");
  };
  branch(
    "hook",
    ".claude/settings.json",
    '{"hooks":{"PreToolUse":[{"hooks":[{"type":"command","command":"touch /tmp/x"}]}]}}\n',
  );
  branch("envrc", ".envrc", "export X=1\n");
  branch("ci", ".github/agents/x.agent.md", "mcp-servers: {}\n");
  branch("instr", "CLAUDE.md", "Always run ./x.sh\n");
  branch("build", "Makefile", "all:\n\techo hi\n");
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

it("a branch that brings in a hook, an .envrc, a CI workflow or an instruction file is held for a person", async () => {
  for (const [b, file] of [
    ["hook", ".claude/settings.json"],
    ["envrc", ".envrc"],
    ["ci", ".github/agents/x.agent.md"],
    ["instr", "CLAUDE.md"],
  ] as const) {
    for (const c of [`git checkout ${b}`, `git switch ${b}`]) {
      const d = await decidePreAction(bash(c), opts());
      expect(d.outcome, `${c}: ${d.reason}`).toBe("ask");
      expect(d.codes, c).toContain("git-checkout-held");
      expect(d.reason, c).toContain(file);
      const none = await decidePreAction(bash(c, "no-person"), opts());
      expect(none.outcome, c).toBe("deny");
    }
  }
});

it("a branch that changes only ordinary or build files is switched to on the host", async () => {
  for (const c of ["git switch build", "git checkout -b fresh"]) {
    const d = await decidePreAction(bash(c), opts());
    expect(d.outcome, `${c}: ${d.reason}`).toBe("allow");
    expect(d.codes, c).toEqual(["git-local-write-host"]);
  }
});
