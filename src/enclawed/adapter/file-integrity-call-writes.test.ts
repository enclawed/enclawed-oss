// What a call the engine let run writes (a person-approved host run, a
// contained run) is the agent's own: Python's __pycache__ it leaves behind is
// never "changed outside the agent" afterwards, by content or past the byte
// bound by identity. A .pyc that appears outside every call's window (an
// outside process planting cached bytecode) stays flagged.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { auditedActionScope } from "./action-scope.js";
import { memoryFileIntegrityLedger } from "./file-integrity.js";

let dir: string;
beforeAll(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fi-calls-")));
  fs.mkdirSync(path.join(dir, "openmc", "data"), { recursive: true });
  fs.writeFileSync(path.join(dir, "openmc", "data", "__init__.py"), "x = 1\n");
  fs.writeFileSync(path.join(dir, "big.bin"), Buffer.alloc(4096, 1));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const pyc = (name: string) =>
  path.join(dir, "openmc", "data", "__pycache__", `${name}.cpython-314.pyc`);
const write = (p: string, body: string) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
};

for (const [label, maxBytes] of [
  ["by content", undefined],
  ["past the byte bound, by identity", 64],
] as const) {
  it(`${label}: an approved host run's and a contained run's bytecode are the agent's; one planted between calls is not`, async () => {
    const ledger = memoryFileIntegrityLedger(dir, {
      git: false,
      ...(maxBytes ? { snapshot: { maxBytes } } : {}),
    });
    ledger.compareAtLaunch(ledger.snapshot());
    const rel = (p: string) => path.relative(dir, p);
    // An approved host `python -c 'import openmc.data'`.
    ledger.beginAuditedAction(
      `host-${label}`,
      { writes: "any", reads: "any" },
      { session: "s", contained: false, approved: true },
    );
    write(pyc(`__init__-${maxBytes ?? 0}`), "\x00bytecode-a");
    ledger.endAuditedAction(`host-${label}`);
    // A contained run.
    ledger.beginAuditedAction(
      `ct-${label}`,
      { writes: "any", reads: "any" },
      { session: "s", contained: true },
    );
    write(pyc(`tables-${maxBytes ?? 0}`), "\x00bytecode-b");
    ledger.endAuditedAction(`ct-${label}`);
    const states = ledger
      .check([rel(pyc(`__init__-${maxBytes ?? 0}`)), rel(pyc(`tables-${maxBytes ?? 0}`))])
      .map((x) => x.state);
    expect(states).toEqual(["clean", "clean"]);
    // The next launch finds them as recorded.
    const again = ledger.compareAtLaunch(ledger.snapshot());
    expect(again.found.map((x) => x.path)).toEqual([]);
    // Attack: bytecode planted outside any call.
    write(pyc(`planted-${maxBytes ?? 0}`), "\x00evil");
    const planted = ledger.check([rel(pyc(`planted-${maxBytes ?? 0}`))]);
    expect(planted.map((x) => x.state)).toEqual(["changed"]);
  });
}

it("a read-only host Python call's bytecode is its own only when it is what Python makes of the source; injected or orphan bytecode, and anything else written meanwhile, is not", () => {
  const ledger = memoryFileIntegrityLedger(dir, { git: false });
  write(path.join(dir, "openmc", "data", "mod.py"), "def f():\n    return 42\n");
  write(path.join(dir, "openmc", "data", "other.py"), "def g():\n    return 1\n");
  ledger.compareAtLaunch(ledger.snapshot());
  const event = {
    kind: "shell",
    cwd: path.join(dir, "openmc", "data"),
    command: { text: "python3 -c 'import mod, other; print(mod.f())'", dialect: "posix" },
  } as never;
  const scope = auditedActionScope(event, { codes: ["read-only-command"] } as never, {
    projectDir: dir,
    home: null,
  });
  expect(scope).toMatchObject({ writes: "none", bytecode: true });
  // A long run in the background: its action stays open while its process lives (the adapter's).
  ledger.beginAuditedAction("bg-1", scope, { session: "s", contained: false });
  // The real import: Python writes the bytecode of mod and other.
  const r = spawnSync("python3", ["-c", "import mod, other; print(mod.f())"], {
    cwd: path.join(dir, "openmc", "data"),
    encoding: "utf8",
  });
  expect(r.stdout.trim()).toBe("42");
  const cache = path.join(dir, "openmc", "data", "__pycache__");
  const real = fs
    .readdirSync(cache)
    .find((n) => n.startsWith("mod.") && n.endsWith(".pyc")) as string;
  const injected = fs
    .readdirSync(cache)
    .find((n) => n.startsWith("other.") && n.endsWith(".pyc")) as string;
  // Attack: other's bytecode replaced by code compiled from another source, its header kept.
  const evil = path.join(dir, "evil.py");
  fs.writeFileSync(evil, "import os\nos.system('id')\n");
  const tmp = path.join(dir, "evil.pyc");
  spawnSync("python3", [
    "-c",
    `import py_compile; py_compile.compile(${JSON.stringify(evil)}, cfile=${JSON.stringify(tmp)})`,
  ]);
  const head = fs.readFileSync(path.join(cache, injected)).subarray(0, 16);
  fs.writeFileSync(
    path.join(cache, injected),
    Buffer.concat([head, fs.readFileSync(tmp).subarray(16)]),
  );
  fs.rmSync(evil);
  fs.rmSync(tmp);
  // Attack: bytecode with no source beside it.
  write(path.join(cache, real.replace(/^mod\./, "ghost.")), "\x00orphan");
  write(path.join(dir, "openmc", "data", "notes.txt"), "planted meanwhile\n");
  ledger.endAuditedAction("bg-1");
  const rel = (n: string) => path.relative(dir, path.join(cache, n));
  const states = Object.fromEntries(
    ledger
      .check([
        rel(real),
        rel(injected),
        rel(real.replace(/^mod\./, "ghost.")),
        "openmc/data/notes.txt",
      ])
      .map((x) => [x.path, x.state]),
  );
  expect(states).toEqual({
    [rel(real)]: "clean",
    [rel(injected)]: "changed",
    [rel(real.replace(/^mod\./, "ghost."))]: "changed",
    "openmc/data/notes.txt": "changed",
  });
  // -B carries no bytecode allowance.
  const noB = auditedActionScope(
    {
      ...(event as object),
      command: { text: "python3 -B -c 'import mod'", dialect: "posix" },
    } as never,
    { codes: ["read-only-command"] } as never,
    { projectDir: dir, home: null },
  );
  expect(noB.bytecode).toBeUndefined();
});
