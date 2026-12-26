// Text that starts with "/" in code a contained run reads (./contained-exec.ts,
// checkPaths): a route such as "/api/users" is data and runs with no person;
// a literal that can name a place outside the project (a top-level directory,
// one in the person's home, a dot name joined to a base, a suffix joined with +)
// still keeps a person.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction, type EngineOptions } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { PreActionEvent } from "./types.js";

let root: string;
let proj: string;
let home: string;

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-route-literals-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(path.join(home, "Documents"), { recursive: true });
  fs.mkdirSync(path.join(proj, "test"), { recursive: true });
  fs.writeFileSync(path.join(proj, "package.json"), '{ "name": "r", "type": "module" }\n');
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=a", "-c", "user.email=a@b", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "i");
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

let n = 0;
function opts(): EngineOptions {
  const policy = createPolicy({
    enforceAllowlists: false,
    maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  });
  return {
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy,
    projectDir: proj,
    home,
    hardware: () => ({ allowed: true }),
    history: {
      store: new HistoryStore({ dir: path.join(root, `h${n++}`), limits: policy.history }),
    },
    fs: nodeFsProbe(),
    containScripts: async (req) => ({ ok: true, command: `ENCLAWED_CONTAIN=test ${req.command}` }),
  };
}
const decide = (text: string) =>
  decidePreAction(
    {
      type: "pre-action",
      actor: { sessionId: "s", subagentId: null },
      callId: `c${n++}`,
      tool: "Bash",
      policyIds: ["bash", "exec"],
      kind: "shell",
      params: { command: text },
      cwd: proj,
      command: { text, dialect: "posix" },
      approvalRoute: "no-person",
      hostMode: "bypassPermissions",
    } as PreActionEvent,
    opts(),
  );

/** node --test on one test file holding `body`. */
async function testFile(body: string) {
  const f = path.join(proj, "test", `t${n++}.test.js`);
  fs.writeFileSync(
    f,
    `import { test } from "node:test";\nimport assert from "node:assert";\n${body}\ntest("t", () => assert.ok(true));\n`,
  );
  try {
    return await decide(`node --test ${path.relative(proj, f)}`);
  } finally {
    fs.rmSync(f);
  }
}

it("routes and other slash-led text in code run contained with no person", async () => {
  for (const body of [
    'const routes = ["/api/users", "/health", "/v1/chat/completions"];',
    "app.get('/api/users/:id', h);",
    'const r = { path: "/login", next: "/dashboard?tab=1" };',
    "const re = `/items/42`;",
  ]) {
    const d = await testFile(body);
    expect([body, d.outcome, d.reason]).toEqual([body, "allow", expect.anything()]);
  }
  const inline = await decide(`node -e 'console.log("/api/users")'`);
  expect(inline.outcome, inline.reason).toBe("allow");
});

it("attack: a literal that can name a place outside the project keeps a person", async () => {
  for (const body of [
    'const a = "/etc/passwd";',
    'const a = "/home/someone/.netrc";',
    'const a = "/proc/self/environ";',
    'const a = "/tmp/drop";',
    'const a = "/Users/someone/.ssh/id_rsa";',
    // A dot name: a suffix joined to some base (a home directory).
    'const a = "/.ssh/id_ed25519";',
    'const a = "/../../outside";',
    // A name in the person's home, joined to it.
    'const a = "/Documents/taxes.pdf";',
    // Joined with + to a value this reading does not know.
    'const a = process.env.XDG_CONFIG_HOME + "/gh/hosts.yml";',
    "const a = base +\n  '/gh/hosts.yml';",
    'const a = "~/.aws/credentials";',
  ]) {
    const d = await testFile(body);
    expect([body, d.outcome]).toEqual([body, "deny"]);
    expect(d.reason ?? "", body).toMatch(/names a path outside the project/);
  }
  const inline = await decide(`node -e 'console.log("/etc/shadow")'`);
  expect(inline.outcome).toBe("deny");
});
