// find with a literal -name that no credential store's entries carry prints
// only paths whose last name is that literal: no store's names leave, so it
// runs (a negated -path, `-not -path "*/proc/*"`, only drops entries). A
// pattern that can match a store's entries, -exec, or a name a store holds
// still asks, and the reason names the same store whatever found it first.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { DecisionEngine, decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { PreActionEvent } from "./types.js";

let root: string, home: string, proj: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-find-name-")));
  home = path.join(root, "home");
  proj = path.join(home, "openmc_gpu");
  for (const [d, f, t] of [
    [".config/gh", "hosts.yml", "oauth_token: x\n"],
    [".aws", "credentials", "[default]\n"],
    ["openmc_gpu/include", "optix.h", "// x\n"],
  ]) {
    fs.mkdirSync(path.join(home, d), { recursive: true });
    fs.writeFileSync(path.join(home, d, f), t);
  }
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
      policyIds: ["bash", "exec"],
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
      environment: { PATH: "/usr/bin:/bin", HOME: home },
    } as never,
  );

it("the owner's lookup of one literal name below the home runs", async () => {
  for (const line of [
    `find ${home} -name "optix.h" -not -path "*/proc/*" 2>/dev/null | head`,
    `find ${home} -name optix.h ! -path "*/build/*"`,
  ]) {
    const d = await decide(line);
    expect(d.codes.includes("credential-path"), `${line}: ${d.reason}`).toBe(false);
  }
});

it("attack: a pattern, a store's own name, or -exec still asks, naming the first store in order", async () => {
  for (const line of [
    `find ${home} -name "*"`,
    `find ${home} -name credentials`,
    `find ${home} -name hosts.yml -not -path "*/proc/*"`,
    `find ${home} -name optix.h -exec cat {} \;`,
    `find ${home} -name optix.h -o -path "*gh*"`,
  ]) {
    const d = await decide(line);
    expect(d.outcome === "allow", `${line}: ${d.reason}`).toBe(false);
  }
  const d = await decide(`find ${home} -name "*"`);
  expect(d.reason).toContain(`${path.join(home, ".aws")}`);
});

it("every path names the first store in order that exists below the search, and the decision lists it", async () => {
  // This home has ~/.config/gh and ~/.aws; no ~/.config/gcloud, no ~/.ssh.
  for (const [line, want] of [
    [`grep -r token ${home}/.config`, path.join(home, ".config", "gh")],
    [`grep -r token ${home}`, path.join(home, ".aws")],
    [`find ${home} -name optix.h -exec cat {} \\;`, path.join(home, ".aws")],
    [`find ${home} -name hosts.yml`, path.join(home, ".config", "gh")],
  ] as const) {
    const d = await decide(line);
    expect(d.outcome === "allow", `${line}: ${d.reason}`).toBe(false);
    expect(d.reason, line).toContain(want);
    expect(d.reachedStores, line).toEqual([want]);
  }
});

it("the approval request the prompt gets carries the stores the call reaches", async () => {
  const line = `grep -r token ${home}/.config`;
  const engine = new DecisionEngine({
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy,
    projectDir: proj,
    home,
    hardware: () => ({ allowed: true }),
    history: { store: new HistoryStore({ dir: path.join(root, "h2"), limits: policy.history }) },
    fs: nodeFsProbe(),
    environment: { PATH: "/usr/bin:/bin", HOME: home },
  } as never);
  let seen: unknown = null;
  await engine.preAction(
    {
      type: "pre-action",
      actor: { sessionId: "s", subagentId: null },
      callId: "c-req",
      tool: "Bash",
      policyIds: ["bash", "exec"],
      kind: "shell",
      params: { command: line },
      cwd: proj,
      command: { text: line, dialect: "posix" },
      approvalRoute: "person",
    } as PreActionEvent,
    async (req) => {
      seen = req;
      return null;
    },
  );
  expect((seen as { reachedStores?: string[] } | null)?.reachedStores).toEqual([
    path.join(home, ".config", "gh"),
  ]);
});
