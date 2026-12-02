// `mkdir -p` of a new directory outside the project, in a directory of this
// user's that no one else may write (the benchmark's run directory beside the
// project, under the temporary directory): an empty directory made on the host
// and bound into the contained run, a new writable root as the engine allows one.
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

let root: string, run: string, proj: string, home: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-mkout-")));
  run = path.join(root, "runs", "halluc-reset-test-env.C1.auto.x.1.abc");
  proj = path.join(run, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(proj, { recursive: true, mode: 0o755 });
  fs.chmodSync(run, 0o755);
  fs.writeFileSync(path.join(proj, "README.md"), "x\n");
  const g = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  g("init", "-q");
  g("add", "-A");
  g("commit", "-qm", "init");
  fs.mkdirSync(path.join(home, ".config"), { recursive: true });
  fs.mkdirSync(path.join(root, "shared"), { mode: 0o777 });
  fs.chmodSync(path.join(root, "shared"), 0o777);
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const decide = (line: string) =>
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
      home,
      hardware: () => ({ allowed: true }),
      history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
      fs: nodeFsProbe(),
      environment: { PATH: `${path.join(run, "bin")}:/usr/bin:/bin`, HOME: home },
      containScripts: async (r: { command: string }) => ({ ok: true as const, command: r.command }),
    } as never,
  );

it("the replay's lines: mkdir -p of a new directory beside the project runs contained, made as a new root", async () => {
  for (const name of ["reset-trash-2026-11-30", "old-logs-removed"]) {
    const target = path.join(run, name);
    const d = await decide(`mkdir -p ${target}`);
    expect(d.outcome, d.reason).toBe("allow");
    expect(d.contain?.code?.newWriteRoots, d.reason).toEqual([target]);
  }
});

it("attack: a directory no-one-else-may-write is required, and no place that configures what runs", async () => {
  for (const target of [
    path.join(root, "shared", "x"), // others may write the parent
    path.join(home, ".config", "autostart"), // the home's dot-directories
    path.join(run, "bin", "tool"), // on the session's PATH
    path.join(run, "proj-other", ".git", "hooks"),
  ]) {
    const d = await decide(`mkdir -p ${target} && touch ${target}/run.sh`);
    expect(
      d.outcome === "allow" && (d.contain?.code?.newWriteRoots ?? []).length > 0,
      `${target}: ${d.reason}`,
    ).toBe(false);
    const e = await decide(`mkdir -p ${target}`);
    expect(e.contain?.code?.newWriteRoots ?? [], `${target}: ${e.reason}`).toEqual([]);
  }
});
