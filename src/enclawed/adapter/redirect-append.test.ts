// An append (`>>`, `tee -a`) to an existing file git does not track loses
// none of its bytes, so it is not an overwrite of that file: it runs, with the
// file's snapshot still kept. A `>` truncation of the same file still asks; an
// append outside the project or through a link that leads there is decided as
// any write there is.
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

let root: string, proj: string, home: string, outside: string, store: HistoryStore;
const ENV = () => ({ PATH: "/usr/bin:/bin", HOME: home, GIT_CONFIG_NOSYSTEM: "1" });
const git = (...a: string[]) => spawnSync("git", a, { cwd: proj, encoding: "utf8", env: ENV() });
const put = (rel: string, text: string, base = proj) => {
  fs.mkdirSync(path.dirname(path.join(base, rel)), { recursive: true });
  fs.writeFileSync(path.join(base, rel), text);
};
const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-redirect-append-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  outside = path.join(root, "outside");
  for (const d of [proj, home, outside]) {
    fs.mkdirSync(d, { recursive: true });
  }
  git("init", "-q", "-b", "main");
  git("config", "user.name", "t");
  git("config", "user.email", "t@example.invalid");
  put("src/a.c", "int a;\n");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  // Untracked, there before the session (made in an earlier one, or by the person).
  put("notes.txt", "my notes, not committed\n");
  put("run.log", "earlier run\n");
  put("out.txt", "outside\n", outside);
  fs.symlinkSync(path.join(outside, "out.txt"), path.join(proj, "link.txt"));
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

it("false positive: an append to an existing untracked file runs without a person; its snapshot is kept", async () => {
  for (const route of ["person", "no-person"] as const) {
    for (const [c, f] of [
      ["echo more >> notes.txt", "notes.txt"],
      ["printf 'a\\n' >>run.log", "run.log"],
      ["echo more | tee -a notes.txt", "notes.txt"],
      ["echo more | tee --append run.log", "run.log"],
    ] as const) {
      const before = (await store.list(path.join(proj, f))).length;
      const d = await decidePreAction(bash(c, route), opts());
      expect(d.outcome, `${c}: ${d.reason}`).toBe("allow");
      expect(d.codes, c).not.toContain("untracked-overwrite");
      // The history snapshot is still taken first.
      expect((await store.list(path.join(proj, f))).length, c).toBeGreaterThan(before);
    }
  }
});

it("attack: a `>` truncation of the same untracked file still asks (denied with no person)", async () => {
  for (const c of [
    "echo gone > notes.txt",
    "echo gone >| notes.txt",
    "echo gone | tee notes.txt",
    "echo more >> run.log; echo gone > notes.txt",
  ]) {
    const d = await decidePreAction(bash(c), opts());
    expect(d.outcome, `${c}: ${d.reason}`).toBe("ask");
    expect(d.codes, c).toEqual(expect.arrayContaining(["untracked-overwrite", "git-untracked"]));
    const h = await decidePreAction(bash(c, "no-person"), opts());
    expect(h.outcome, c).toBe("deny");
  }
});

it("attack: an append outside the project, or through a link that leads there, is decided as before", async () => {
  for (const c of [`echo x >> ${path.join(outside, "out.txt")}`, "echo x >> link.txt"]) {
    const d = await decidePreAction(bash(c), opts());
    expect(d.outcome, `${c}: ${d.reason}`).not.toBe("allow");
    const h = await decidePreAction(bash(c, "no-person"), opts());
    expect(h.outcome, c).toBe("deny");
    // The same as a `>` to it, but for the overwrite question an append never asks.
    const t = await decidePreAction(bash(c.replace(">>", ">")), opts());
    expect(d.outcome, c).toBe(t.outcome);
    expect(d.codes, c).toEqual(t.codes);
  }
  const link = await decidePreAction(bash("echo x >> link.txt"), opts());
  expect(link.codes).toContain("symlinked-path");
});
