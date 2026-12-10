// Bytecode flagged as changed outside the agent before bytecode could be credited (the owner's
// 653 openmc/data/__pycache__/*.pyc) is re-examined lazily: a .pyc the system's interpreter
// makes byte for byte from its source is cleared (audited pyc-verified); any other stays
// flagged. And a module's bytecode is attached only to a line that can run Python: never to a
// sed or mkdir line.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  fileIntegrityAskRule,
  fileIntegrityDenyRule,
  memoryFileIntegrityLedger,
  type FileIntegrityEvent,
  type FileIntegrityLedger,
} from "./file-integrity.js";
import type { PreActionEvent } from "./types.js";

const sys = ["3.14", "3.13", "3.12", "3.11", "3.10"].find((v) =>
  fs.existsSync(`/usr/bin/python${v}`),
);
let root: string, proj: string, ledger: FileIntegrityLedger;
const events: FileIntegrityEvent[] = [];
const tag = () => sys!.replace(".", "");
beforeAll(() => {
  if (!sys) {
    return;
  }
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pyc-reverify-")));
  proj = path.join(root, "proj");
  const pkg = path.join(proj, "openmc", "data");
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(proj, "openmc", "__init__.py"), "");
  fs.writeFileSync(path.join(pkg, "__init__.py"), "");
  for (let i = 0; i < 30; i++) {
    fs.writeFileSync(path.join(pkg, `m${i}.py`), `X${i} = ${i} * 2\n`);
  }
  fs.writeFileSync(path.join(proj, "model.xml"), "<model/>\n");
  ledger = memoryFileIntegrityLedger(proj, { git: false, audit: (e) => void events.push(e) });
  ledger.compareAtLaunch(ledger.snapshot());
  // Python run outside the agent (an earlier session) leaves the bytecode: flagged.
  const imports = Array.from({ length: 30 }, (_, i) => `import openmc.data.m${i}`).join("; ");
  expect(spawnSync(`/usr/bin/python${sys}`, ["-c", imports], { cwd: proj }).status).toBe(0);
  ledger.rescan();
}, 120_000);
afterAll(() => root && fs.rmSync(root, { recursive: true, force: true }));

const opts = () => ({ projectDir: proj, home: root, fileIntegrity: ledger });
const sh = (text: string): PreActionEvent =>
  ({
    type: "pre-action",
    actor: { sessionId: "s", subagentId: null },
    callId: `c${Math.random()}`,
    tool: "Bash",
    policyIds: ["exec"],
    kind: "shell",
    params: { command: text },
    cwd: proj,
    command: { text, dialect: "posix" },
    approvalRoute: "person",
  }) as PreActionEvent;
const ask = async (text: string) => {
  const e = sh(text);
  return (await fileIntegrityDenyRule(e, opts())) ?? (await fileIntegrityAskRule(e, opts(), null));
};
const flaggedPyc = () => Object.keys(ledger.changes()).filter((p) => p.endsWith(".pyc"));

it.runIf(sys)(
  "a sed line is not asked about bytecode; the flags stay until a Python line looks",
  async () => {
    expect(flaggedPyc().length).toBe(32);
    const d = await ask("sed -i 's/model/Model/' model.xml");
    expect(d?.reason ?? "").not.toMatch(/__pycache__/);
    expect(flaggedPyc().length).toBe(32);
  },
);

it.runIf(sys)(
  "a Python line: the bytecode the interpreter makes byte for byte is cleared, audited; a planted one stays",
  async () => {
    const planted = path.join(proj, "openmc", "data", "__pycache__", `m7.cpython-${tag()}.pyc`);
    const b = fs.readFileSync(planted);
    b[b.length - 1] ^= 0xff;
    fs.writeFileSync(planted, b);
    ledger.rescan();
    const d = await ask(`python${sys} -c 'import openmc.data'`);
    expect(flaggedPyc()).toEqual([`openmc/data/__pycache__/m7.cpython-${tag()}.pyc`]);
    expect(events.some((e) => e.type === "pyc-verified" && e.paths.length === 31)).toBe(true);
    expect(d?.reason ?? "").toMatch(/m7\.cpython/);
  },
);

it.runIf(sys)("attack: sed with its execute command can run Python: still asked", async () => {
  const d = await ask("sed -e '1e python3 -c \"import openmc.data\"' model.xml");
  expect(d?.reason ?? "").toMatch(/m7\.cpython/);
});
