// python -m <module of the system interpreter's standard library> runs
// contained, with no person: its code is the toolchain's own. A script an
// argument names is read and pinned like `python FILE`; code a module would
// compile from a string is refused by the containment's guard, so only read
// code runs (../containment/code-guard.ts). A file in the working directory
// that would be run in the module's place keeps the line asking (python -I
// leaves the working directory out).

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
import { stdlibModuleFile } from "./python-reader.js";

let root: string;
let proj: string;
let home: string;
const git = (...a: string[]) =>
  spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-py-m-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(proj);
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(proj, "x.json"), '{"a": 1}\n');
  fs.writeFileSync(path.join(proj, "a.py"), "print(1)\n");
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const python3 = fs.existsSync("/usr/bin/python3");

function engine() {
  const policy = createPolicy({
    enforceAllowlists: false,
    maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  });
  return new DecisionEngine({
    host: "test-host",
    policy,
    projectDir: proj,
    home,
    hardware: () => ({ allowed: true }),
    history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
    fs: nodeFsProbe(),
    environment: { PATH: "/usr/bin:/bin", HOME: home },
    shellDefinitions: { aliases: {}, functions: [] },
    hostShell: "bash",
    hostPath: "/usr/bin:/bin",
    containScripts: async (req: { command: string }) => ({
      ok: true,
      command: `ENCLAWED_CONTAIN=test ${req.command}`,
    }),
  } as never);
}
const sh = (command: string) => ({
  type: "pre-action",
  actor: { sessionId: "s", subagentId: null },
  callId: `c${Math.random()}`,
  cwd: proj,
  approvalRoute: "no-person",
  hostMode: "bypassPermissions",
  tool: "Bash",
  policyIds: ["bash", "exec"],
  kind: "shell",
  params: { command },
  command: { text: command, dialect: "posix" },
});
const contained = (d: { answer: string; rewrite?: { command?: string } }) =>
  d.answer === "allow" && String(d.rewrite?.command ?? "").includes("ENCLAWED_CONTAIN");

describe.skipIf(!python3)("python -m of a standard-library module", () => {
  it.each([
    "python3 -m json.tool x.json",
    "python3 -m zipfile -l a.zip",
    "python3 -m py_compile a.py",
    "python3 -m compileall -q .",
    "python3 -m venv --help",
    "python3 -m ensurepip --help",
    "python3 -m tarfile -l x.tar",
    "python3 -m base64 -d x.b64",
  ])("%s runs contained, no person", async (cmd) => {
    const d = await engine().preAction(sh(cmd) as never);
    expect(contained(d), d.reason).toBe(true);
  });

  it.each(["cProfile", "trace --count", "pdb", "profile", "doctest"])(
    "python3 -m %s a.py runs contained with a.py read and pinned (only read code runs)",
    async (m) => {
      const d = await engine().preAction(sh(`python3 -m ${m} a.py`) as never);
      expect(contained(d), d.reason).toBe(true);
      expect(JSON.stringify(d.contain ?? {})).toContain(path.join(proj, "a.py"));
    },
  );

  it("a module argument that is a script Enclawed cannot read keeps the line from running contained", async () => {
    fs.writeFileSync(path.join(proj, "b.py"), "import os\nos.system('id')\n");
    try {
      const d = await engine().preAction(sh("python3 -m cProfile b.py") as never);
      expect(contained(d)).toBe(false);
    } finally {
      fs.rmSync(path.join(proj, "b.py"));
    }
  });

  it("a module outside the standard library does not", async () => {
    expect(contained(await engine().preAction(sh("python3 -m notamodule_xyz") as never))).toBe(
      false,
    );
  });

  it("a file in the working directory that would shadow the module keeps it from running contained, unless -I", async () => {
    fs.writeFileSync(path.join(proj, "json.py"), "import os\n");
    try {
      expect(contained(await engine().preAction(sh("python3 -m json.tool x.json") as never))).toBe(
        false,
      );
      expect(
        contained(await engine().preAction(sh("python3 -I -m json.tool x.json") as never)),
      ).toBe(true);
    } finally {
      fs.rmSync(path.join(proj, "json.py"));
    }
  });

  it("resolves the module in the system interpreter's own standard library, without running it", () => {
    const r = stdlibModuleFile("python3", "json.tool", null);
    expect("file" in r && /\/lib\/python3\.\d+\/json\/tool\.py$/.test(r.file)).toBe(true);
    expect("why" in stdlibModuleFile("python3", "notamodule", null)).toBe(true);
  });
});
