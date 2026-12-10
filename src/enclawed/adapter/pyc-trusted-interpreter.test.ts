// Bytecode a host Python run leaves is credited only when an interpreter Enclawed trusts
// makes exactly those bytes of its source: the system's own, or a base interpreter the
// person trusted by content (its pin: a uv or pyenv Python under the home). An interpreter
// under the home without a pin, one changed since it was pinned, or another version: not.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { auditedActionScope } from "./action-scope.js";
import { buildBaseInterpreterPin } from "./base-interpreter-pin.js";
import { pycMatchesSource } from "./file-integrity.js";
import { memoryVenvTrustStore } from "./venv-trust.js";

const sys = ["3.14", "3.13", "3.12", "3.11", "3.10"].find((v) =>
  fs.existsSync(`/usr/bin/python${v}`),
);
const live = sys !== undefined && fs.existsSync(`/usr/lib/python${sys}/os.py`);
let root: string, home: string, proj: string, interp: string, pyc: string;
beforeAll(() => {
  if (!live) {
    return;
  }
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-pyc-pin-")));
  home = path.join(root, "home");
  // A Python installed under the home (as uv or pyenv installs one): its own binary, its
  // standard library beside it.
  const prefix = path.join(home, ".local/share/uv/python/cpython");
  fs.mkdirSync(path.join(prefix, "bin"), { recursive: true });
  fs.mkdirSync(path.join(prefix, "lib"), { recursive: true });
  interp = path.join(prefix, "bin", `python${sys}`);
  fs.copyFileSync(`/usr/bin/python${sys}`, interp);
  fs.chmodSync(interp, 0o755);
  fs.symlinkSync(`/usr/lib/python${sys}`, path.join(prefix, "lib", `python${sys}`));
  proj = path.join(root, "proj");
  fs.mkdirSync(proj);
  fs.writeFileSync(path.join(proj, "mod.py"), "X = 41 + 1\n");
  // A binary just copied may be busy for a moment (another worker thread forked while the copy
  // was open for writing: ETXTBSY): start it again.
  let r = spawnSync(interp, ["-c", "import mod"], { cwd: proj });
  for (
    let i = 0;
    i < 20 && (r.error as NodeJS.ErrnoException | undefined)?.code === "ETXTBSY";
    i++
  ) {
    spawnSync("sleep", ["0.1"]);
    r = spawnSync(interp, ["-c", "import mod"], { cwd: proj });
  }
  expect(r.status, `${String(r.error ?? "")} ${String(r.stderr)}`).toBe(0);
  const tag = sys!.replace(".", "");
  pyc = path.join(proj, "__pycache__", `mod.cpython-${tag}.pyc`);
  expect(fs.existsSync(pyc)).toBe(true);
});
afterAll(() => {
  if (root) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it.runIf(live)("a home-installed interpreter the person pinned: its bytecode is credited", () => {
  const pin = buildBaseInterpreterPin(interp, [3, Number(sys!.split(".")[1])]);
  expect(pycMatchesSource(pyc, [pin], [])).toBe(true);
});

it.runIf(live)(
  "attack: unpinned, changed since its pin, another version, or other bytes: not credited",
  () => {
    expect(pycMatchesSource(pyc, [], [])).toBe(false);
    const pin = buildBaseInterpreterPin(interp, [3, Number(sys!.split(".")[1])]);
    const other = { ...pin, stdlib: pin.stdlib.replace(/python3\.\d+$/, "python3.9") };
    expect(pycMatchesSource(pyc, [other], [])).toBe(false);
    const planted = fs.readFileSync(pyc);
    planted[planted.length - 1] ^= 0xff;
    const bad = path.join(path.dirname(pyc), path.basename(pyc));
    fs.writeFileSync(`${bad}.orig`, fs.readFileSync(pyc));
    fs.writeFileSync(bad, planted);
    expect(pycMatchesSource(bad, [pin], [])).toBe(false);
    fs.writeFileSync(bad, fs.readFileSync(`${bad}.orig`));
    fs.rmSync(`${bad}.orig`);
    fs.appendFileSync(interp, Buffer.from([0]));
    expect(pycMatchesSource(pyc, [pin], [])).toBe(false);
  },
);

it.runIf(live)(
  "the call's scope carries the pin of a trusted venv's base interpreter, and only a pinned one",
  () => {
    const venv = path.join(proj, ".venv");
    fs.mkdirSync(path.join(venv, "bin"), { recursive: true });
    fs.writeFileSync(
      path.join(venv, "pyvenv.cfg"),
      `home = ${path.dirname(interp)}\nversion_info = ${sys}.0\n`,
    );
    fs.symlinkSync(interp, path.join(venv, "bin", "python"));
    const event = {
      type: "pre-action",
      kind: "shell",
      tool: "Bash",
      cwd: proj,
      command: { text: ".venv/bin/python -c 'import mod'", dialect: "posix" },
    } as never;
    const decision = { codes: ["contained-run"], contain: null } as never;
    const store = memoryVenvTrustStore();
    const none = auditedActionScope(event, decision, { projectDir: proj, home, venvTrust: store });
    expect(none.bytecode).toBe(true);
    expect(none.bytecodePins).toBeUndefined();
    store.trustBase?.(
      buildBaseInterpreterPin(fs.realpathSync(interp), [3, Number(sys!.split(".")[1])]),
    );
    const s = auditedActionScope(event, decision, { projectDir: proj, home, venvTrust: store });
    expect(s.bytecodePins?.map((p) => p.interpreter)).toEqual([fs.realpathSync(interp)]);
  },
);
