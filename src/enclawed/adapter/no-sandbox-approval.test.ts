// Reproducer (Enclawed Code 1.0.22 website recording, 2026-12-09, WSL 2 with
// networkingMode=mirrored): this machine has no containment (the kernel refuses
// the name guard's seccomp listener), so the session offers no container. The
// project script `npm test` was asked about; the person approved it at the
// prompt; the engine then tried to contain it anyway, found no container, and
// blocked it ("this session has no containment for what the agent runs"). The
// approval could never take effect. Project code never runs bare (code-pins
// attack M1/M5), so such a line is refused at once, saying why, and nobody is asked.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { DecisionEngine } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { PreActionEvent } from "./types.js";

let root: string, proj: string, home: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-no-sandbox-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(proj, { recursive: true });
  fs.mkdirSync(home);
  fs.writeFileSync(
    path.join(proj, "package.json"),
    '{ "name": "x", "scripts": { "test": "node --test" } }\n',
  );
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const bash = (line: string, route: "person" | "no-person" = "person"): PreActionEvent => ({
  type: "pre-action",
  actor: { sessionId: "s", subagentId: null },
  callId: `c-${Math.random()}`,
  tool: "Bash",
  policyIds: ["bash", "exec"],
  kind: "shell",
  params: { command: line },
  cwd: proj,
  command: { text: line, dialect: "posix" },
  approvalRoute: route,
});
const engine = (contained: boolean, containmentUnavailableReason?: string) =>
  new DecisionEngine({
    ...(containmentUnavailableReason ? { containmentUnavailableReason } : {}),
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy,
    projectDir: proj,
    home,
    platform: "linux",
    hardware: () => ({ allowed: true }),
    history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
    fs: nodeFsProbe(),
    environment: { PATH: "/usr/local/bin:/usr/bin:/bin", HOME: home },
    ...(contained
      ? {
          containScripts: async (req: { command: string }) => ({
            ok: true as const,
            command: `CONTAINED ${req.command}`,
          }),
        }
      : {}),
  } as never);

describe("no containment on this machine (Linux, WSL mirrored networking)", () => {
  it("regression: a project script that could run only contained is refused at once, saying why; nobody is asked for an approval that could never take effect", async () => {
    let asked = 0;
    const d = await engine(false).preAction(bash("npm test"), async (req) => (asked++, req.code));
    expect(asked).toBe(0);
    expect(d.answer ?? d.outcome).toBe("deny");
    expect(d.codes).toContain("containment-unavailable");
    expect(d.answerReason ?? d.reason).toMatch(
      /npm test runs the project's code, which Enclawed runs only in its sandbox, and this session has no sandbox for it, so it was not run and nobody was asked/,
    );
    // No cause named when the adapter gave none (it may be anything: no bubblewrap, no launcher, ...).
    expect(d.answerReason ?? d.reason).not.toMatch(/networkingMode|NAT/);
    // The adapter's reason, when it gives one, is said.
    const why = await engine(
      false,
      "the kernel refuses the name guard's seccomp listener (test)",
    ).preAction(bash("npm test"), async (req) => req.code);
    expect(why.answerReason ?? why.reason).toMatch(
      /no sandbox for it \(the kernel refuses the name guard's seccomp listener \(test\)\), so it was not run/,
    );
  });
  it("never run bare: an install is refused the same way", async () => {
    let asked = 0;
    const d = await engine(false).preAction(
      bash("npm install left-pad"),
      async (req) => (asked++, req.code),
    );
    expect(asked).toBe(0);
    expect(d.answer ?? d.outcome).toBe("deny");
  });
  it("with no person to ask it is refused too, for the same reason (a person could not make it run either)", async () => {
    const d = await engine(false).preAction(bash("npm test", "no-person"));
    expect(d.answer ?? d.outcome).toBe("deny");
    expect(d.answerReason ?? d.reason).toMatch(
      /no sandbox for it, so it was not run and nobody was asked/,
    );
    expect(d.answerReason ?? d.reason).not.toMatch(/needs a person/);
  });
  it("with containment, nothing changes: the project script runs contained, and nobody is asked", async () => {
    let asked = 0;
    const d = await engine(true).preAction(bash("npm test"), async (req) => (asked++, req.code));
    expect(asked).toBe(0);
    expect(d.answer, d.answerReason).toBe("allow");
    expect(d.rewrite?.command).toBe("CONTAINED npm test");
  });
});
