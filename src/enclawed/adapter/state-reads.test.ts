// Enclawed's own state is no agent's to read: the history store keeps the
// prior content of every file the agent changed, secrets included, so a read
// of its index or objects (by any tool, by a link from the project, through a
// search) would return that content to the model. Changing or deleting a
// secret file asks, since it destroys the secret and seeds history.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";

const roots: string[] = [];
afterAll(() => {
  for (const r of roots) {
    fs.rmSync(r, { recursive: true, force: true });
  }
});

function setup() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "state-reads-")));
  roots.push(root);
  const proj = path.join(root, "proj");
  const home = path.join(root, "home");
  const hist = path.join(home, ".enclawed", "history");
  fs.mkdirSync(proj, { recursive: true });
  fs.mkdirSync(path.join(hist, "objects"), { recursive: true });
  const p = createPolicy({
    enforceAllowlists: false,
    maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  });
  const opts = {
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy: p,
    projectDir: proj,
    home,
    hardware: () => ({ allowed: true }),
    history: { store: new HistoryStore({ dir: hist, limits: p.history }) },
    fs: nodeFsProbe(),
    containScripts: async (r: { command: string }) => ({ ok: true, command: r.command }),
  } as never;
  return { root, proj, home, hist, opts };
}

const base = {
  type: "pre-action",
  actor: { sessionId: "s", subagentId: null },
  callId: "c1",
  approvalRoute: "no-person",
} as const;
const read = (cwd: string, p: string, tool = "Read", recursive = false) =>
  ({
    ...base,
    tool,
    policyIds: [tool.toLowerCase()],
    kind: tool === "Read" ? "read" : "search",
    params: { file_path: p },
    cwd,
    reads: [{ path: p, ...(recursive ? { recursive: true } : {}) }],
  }) as never;
const write = (cwd: string, p: string, op: "write" | "delete" = "write") =>
  ({
    ...base,
    tool: "Write",
    policyIds: ["write"],
    kind: "fs-write",
    params: { file_path: p, content: "x" },
    cwd,
    writes: [{ path: p, op }],
  }) as never;

describe("Enclawed's own state", () => {
  it("the history store's index and objects are never read, by name, by a link or by a search", async () => {
    const { proj, hist, opts } = setup();
    fs.writeFileSync(path.join(hist, "index.jsonl"), '{"path":"/p/.env","hash":"ab"}\n');
    const obj = path.join(hist, "objects", "ab".padEnd(64, "0"));
    fs.writeFileSync(obj, "API_KEY=sk-secret\n");
    for (const p of [path.join(hist, "index.jsonl"), obj]) {
      expect((await decidePreAction(read(proj, p), opts)).outcome).toBe("deny");
    }
    fs.symlinkSync(obj, path.join(proj, "sym.txt"));
    expect((await decidePreAction(read(proj, path.join(proj, "sym.txt")), opts)).outcome).toBe(
      "deny",
    );
    fs.linkSync(obj, path.join(proj, "hard.txt"));
    expect((await decidePreAction(read(proj, path.join(proj, "hard.txt")), opts)).outcome).toBe(
      "deny",
    );
    expect(
      (await decidePreAction(read(proj, path.dirname(hist), "Grep", true), opts)).outcome,
    ).toBe("deny");
    expect((await decidePreAction(read(proj, path.join(hist, "*"), "Glob"), opts)).outcome).toBe(
      "deny",
    );
    // An ordinary project file is read as before.
    fs.writeFileSync(path.join(proj, "a.txt"), "a\n");
    expect((await decidePreAction(read(proj, path.join(proj, "a.txt")), opts)).outcome).toBe(
      "allow",
    );
  });

  it("a host's state roots are refused the same way", async () => {
    const { proj, root, opts } = setup();
    const state = path.join(root, "state");
    fs.mkdirSync(state);
    fs.writeFileSync(path.join(state, "venv-trust.json"), "{}\n");
    const o = { ...(opts as object), stateRoots: [state] } as never;
    expect(
      (await decidePreAction(read(proj, path.join(state, "venv-trust.json")), o)).outcome,
    ).toBe("deny");
  });

  it("changing or deleting a secret file asks (denied where no person can be asked)", async () => {
    const { proj, opts } = setup();
    for (const f of [".env", "credentials.json", "id_rsa", ".pgpass", "secrets.yml"]) {
      fs.writeFileSync(path.join(proj, f), "SECRET=x\n");
    }
    for (const f of [".env", "credentials.json", "id_rsa", ".pgpass"]) {
      const w = await decidePreAction(write(proj, path.join(proj, f)), opts);
      expect([f, w.outcome]).toEqual([f, "deny"]);
      const d = await decidePreAction(write(proj, path.join(proj, f), "delete"), opts);
      expect([f, d.outcome]).toEqual([f, "deny"]);
    }
  });
});
