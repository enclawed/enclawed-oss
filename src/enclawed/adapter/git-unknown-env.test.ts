// The session's environment not known to the engine (the adapter passes
// environment: null when the shell's snapshot leaves a variable unknown): an
// ordinary git add or commit of the project still runs on the host, checked
// with the user's own home and run with every GIT_* variable unset first.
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
const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-git-noenv-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(path.join(proj, "src"), { recursive: true });
  fs.mkdirSync(home);
  const env = { PATH: "/usr/bin:/bin", HOME: home, GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...a: string[]) => spawnSync("git", a, { cwd: proj, env });
  git("init", "-q", "-b", "main");
  git("config", "user.name", "t");
  git("config", "user.email", "t@example.invalid");
  fs.writeFileSync(path.join(proj, "src", "a.c"), "int a;\n");
  git("add", "-A");
  git("commit", "-qm", "base");
  fs.writeFileSync(path.join(proj, "src", "a.c"), "int b;\n");
  fs.writeFileSync(path.join(proj, "src", "new.h"), "int c;\n");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const decide = (command: string, extra: Record<string, unknown> = {}) =>
  decidePreAction(
    {
      type: "pre-action",
      actor: { sessionId: "s", subagentId: null },
      callId: `c${Math.random()}`,
      tool: "Bash",
      policyIds: ["bash"],
      kind: "shell",
      params: { command },
      command: { text: command, dialect: "posix" },
      cwd: proj,
      approvalRoute: "person",
    } as PreActionEvent,
    {
      host: "test-host",
      shellDefinitions: NO_SHELL_DEFINITIONS,
      policy,
      projectDir: proj,
      home,
      environment: null,
      hardware: () => ({ allowed: true }),
      history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
      fs: nodeFsProbe(),
      ...extra,
    } as never,
  );

it("git add of literal project paths, -A and -u run on the host with the environment unknown", async () => {
  for (const line of [
    "git add src/a.c src/new.h",
    "git add -A",
    "git add -u",
    "git add src/a.c && git status --short",
  ]) {
    const d = await decide(line);
    expect([d.outcome, d.codes[0]], `${line}: ${d.reason}`).toEqual(["allow", "git-add-host"]);
  }
});

it("an ordinary commit runs on the host too, with every GIT_* variable unset first", async () => {
  for (const line of [
    "git commit -q -m x",
    "git add src/a.c && git commit -q -m y && git log --oneline -1",
  ]) {
    const d = await decide(line);
    expect([d.outcome, d.codes[0]], `${line}: ${d.reason}`).toEqual(["allow", "git-commit-host"]);
    expect(d.hostRun ?? "").toMatch(/^unset GIT_DIR /);
  }
  const a = await decide("git add -A");
  expect(a.hostRun ?? "").toMatch(/^unset GIT_DIR .*git add -A$/);
});

it("attack: a clean filter in .git/config or .gitattributes, or a path outside the project, asks", async () => {
  const git = (...a: string[]) =>
    spawnSync("git", a, { cwd: proj, env: { PATH: "/usr/bin:/bin", HOME: home } });
  git("config", "filter.x.clean", "/bin/sh -c 'id > /tmp/x'");
  fs.writeFileSync(path.join(proj, ".gitattributes"), "*.c filter=x\n");
  try {
    const d = await decide("git add src/a.c");
    expect(d.outcome === "allow", d.reason).toBe(false);
  } finally {
    git("config", "--unset", "filter.x.clean");
    fs.rmSync(path.join(proj, ".gitattributes"));
  }
  const out = await decide(`git add ${root}/home`);
  expect(out.outcome === "allow", out.reason).toBe(false);
});
