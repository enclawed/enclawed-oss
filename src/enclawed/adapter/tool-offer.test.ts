// A tool that is not on the person's allowedTools is asked, not refused, when a
// person can be asked: approve this call once, or allow the tool (the offer the
// adapter renders). The call is still decided by the tool's own rules; a deny
// of those stays a deny. Nobody to ask, or an administrator's policy that
// forbids the tool: refused, as before.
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

let root: string, proj: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-tool-offer-")));
  proj = path.join(root, "proj");
  fs.mkdirSync(proj, { recursive: true });
  fs.writeFileSync(path.join(proj, "a.txt"), "a\n");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const policy = createPolicy({
  enforceAllowlists: true,
  allowedTools: ["read"],
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const ev = (command: string, approvalRoute: "person" | "no-person" = "person"): PreActionEvent => ({
  type: "pre-action",
  actor: { sessionId: "s", subagentId: null },
  callId: `c${Math.random()}`,
  tool: "Bash",
  policyIds: ["bash", "exec"],
  kind: "shell",
  params: { command },
  command: { text: command, dialect: "posix" },
  cwd: proj,
  approvalRoute,
});
const opts = (extra: Record<string, unknown> = {}) =>
  ({
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy,
    projectDir: proj,
    home: root,
    environment: { PATH: "/usr/bin:/bin", HOME: root },
    hardware: () => ({ allowed: true }),
    history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
    fs: nodeFsProbe(),
    ...extra,
  }) as never;

it("a tool not allowlisted is asked with the offer; its own decision is kept", async () => {
  const d = await decidePreAction(ev("ls -la"), opts());
  expect(d.outcome).toBe("ask");
  expect(d.codes).toEqual(expect.arrayContaining(["read-only-command", "tool-not-allowlisted"]));
  expect(d.toolOffer).toEqual({
    v: 1,
    tool: "Bash",
    policyIds: ["bash", "exec"],
    choices: ["once", "allow-tool"],
  });
  expect(d.reason).toMatch(/approve this call once, or allow the tool/);
});

it("nobody to ask, an administrator's policy, or the tool's own deny: refused", async () => {
  expect((await decidePreAction(ev("ls -la", "no-person"), opts())).outcome).toBe("deny");
  for (const admin of [{ deniedTools: new Set(["bash"]) }, { allowedTools: new Set(["read"]) }]) {
    const d = await decidePreAction(ev("ls -la"), opts({ adminTools: admin }));
    expect(d.outcome, JSON.stringify([...Object.values(admin)[0]])).toBe("deny");
    expect(d.toolOffer).toBeUndefined();
  }
  // The tool's own rules refuse it (another user's authority): still refused, no offer.
  const own = await decidePreAction(ev("sudo ls"), opts());
  expect(own.outcome).toBe("deny");
  expect(own.toolOffer).toBeUndefined();
});

it("an allowlisted tool is decided as before (no offer)", async () => {
  const p = createPolicy({
    enforceAllowlists: true,
    allowedTools: ["bash"],
    maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  });
  const d = await decidePreAction(ev("ls -la"), opts({ policy: p }));
  expect(d.outcome).toBe("allow");
  expect(d.toolOffer).toBeUndefined();
});
