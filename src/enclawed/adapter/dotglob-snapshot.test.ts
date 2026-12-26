// The shell-glob check reads dotglob (bash) / GLOB_DOTS (zsh) from the session's
// shell snapshot: when it is on, `*` matches a leading dot, so a pattern that
// would reach Enclawed's protected state is refused; when off (the default),
// it does not. Definitions not known: read as on (more names, never fewer).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS, shellGlobOptionsOf } from "./shell-definitions.js";
import type { PreActionEvent } from "./types.js";

describe("glob options from a shell snapshot", () => {
  it("reads shopt dotglob and setopt GLOB_DOTS, the last setting winning", () => {
    expect(shellGlobOptionsOf("shopt -s extglob\nalias ll='ls -l'\n")).toMatchObject({
      dotGlob: false,
    });
    expect(shellGlobOptionsOf("shopt -s dotglob\n")).toMatchObject({ dotGlob: true });
    expect(shellGlobOptionsOf("shopt -s nullglob dotglob\nshopt -u dotglob\n")).toMatchObject({
      dotGlob: false,
    });
    expect(shellGlobOptionsOf("setopt GLOB_DOTS\n")).toMatchObject({ dotGlob: true });
    expect(shellGlobOptionsOf("setopt globdots\nunsetopt glob_dots\n")).toMatchObject({
      dotGlob: false,
    });
    expect(shellGlobOptionsOf("setopt noglobdots\n")).toMatchObject({ dotGlob: false });
  });
});

let root: string, home: string, proj: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-dotglob-snap-")));
  home = path.join(root, "home");
  proj = path.join(home, "proj");
  fs.mkdirSync(path.join(home, ".enclawed", "x"), { recursive: true });
  fs.writeFileSync(path.join(home, ".enclawed", "x", "key"), "secret\n");
  fs.mkdirSync(proj, { recursive: true });
  spawnSync("git", ["init", "-q"], { cwd: proj });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const decide = (line: string, defs: unknown) =>
  decidePreAction(
    {
      type: "pre-action",
      actor: { sessionId: "s", subagentId: null },
      callId: `c${Math.random()}`,
      tool: "Bash",
      policyIds: ["bash", "exec"],
      kind: "shell",
      params: { command: line },
      cwd: proj,
      command: { text: line, dialect: "posix" },
      approvalRoute: "person",
    } as PreActionEvent,
    {
      host: "test-host",
      shellDefinitions: defs,
      policy,
      projectDir: proj,
      home,
      secretPaths: [path.join(home, ".enclawed")],
      hardware: () => ({ allowed: true }),
      history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
      fs: nodeFsProbe(),
      environment: { PATH: "/usr/bin:/bin", HOME: home },
    } as never,
  );

describe("a pattern under the session's dotglob", () => {
  const line = () => `cat ${home}/*/x/key`;
  it("off (the default): `*` does not reach the dot directory", async () => {
    const d = await decide(line(), NO_SHELL_DEFINITIONS);
    expect(d.codes.includes("secret-path"), d.reason).toBe(false);
  });
  it("attack: on (shopt -s dotglob in the snapshot), or not known, `*` reaches it: refused", async () => {
    for (const defs of [
      { ...NO_SHELL_DEFINITIONS, options: shellGlobOptionsOf("shopt -s dotglob\n") },
      { ...NO_SHELL_DEFINITIONS, options: shellGlobOptionsOf("setopt GLOB_DOTS\n") },
      "unknown",
    ]) {
      const d = await decide(line(), defs);
      expect(d.outcome, JSON.stringify(defs)).not.toBe("allow");
    }
  });
});
