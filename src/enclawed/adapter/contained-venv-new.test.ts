// python -m venv <a new directory outside the project> runs contained: the new
// directory is a writable root of the run that did not exist before (made
// empty just before it, nothing there to lose), so the environment is made
// where the person asked, not lost in the containment's private home.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { containmentSupport, lookupProgram } from "../containment/index.js";
import { fakeHome } from "../containment/test-helpers.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { scriptContainer } from "./contained-launch.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { ContainedBuild, ContainedCode, PreActionEvent } from "./types.js";
import { fileVenvTrustStore, venvTrustFile } from "./venv-trust.js";

const live = containmentSupport().ok && lookupProgram("python3") !== null;
// Outside every temporary directory (a contained run's /tmp is its own): the user's runtime dir.
const RT = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? 0}`;
const usable = fs.existsSync(RT);

let root: string;
let proj: string;
let home: string;
let out: string;

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-venv-new-")));
  proj = path.join(root, "proj");
  fs.mkdirSync(proj);
  fakeHome(root);
  home = path.join(root, "home");
  out = usable ? fs.mkdtempSync(path.join(RT, "enclawed-venv-new-")) : "";
  fs.writeFileSync(path.join(proj, "README.md"), "x\n");
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
});
afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
  if (out) {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

function decide(line: string, route: PreActionEvent["approvalRoute"] = "no-person") {
  const policy = createPolicy({
    enforceAllowlists: false,
    maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  });
  const ev: PreActionEvent = {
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
  };
  return decidePreAction(ev, {
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy,
    projectDir: proj,
    home,
    hardware: () => ({ allowed: true }),
    history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
    fs: nodeFsProbe(),
    environment: { PATH: "/usr/local/bin:/usr/bin:/bin", HOME: home },
    venvTrust: fileVenvTrustStore(venvTrustFile(path.join(root, "state"))),
    containScripts: async (req: { command: string }) => ({
      ok: true as const,
      command: req.command,
    }),
  } as never);
}

async function runContained(
  line: string,
  contain: { code?: ContainedCode; build?: ContainedBuild } | undefined,
) {
  const sc = scriptContainer({ stateDir: path.join(root, "state") });
  try {
    const r = await sc.contain({
      kind: "project-script",
      label: line,
      command: line,
      dialect: "posix",
      cwd: proj,
      projectDir: proj,
      ...(contain?.code ? { code: contain.code } : {}),
      ...(contain?.build ? { build: contain.build } : {}),
    } as never);
    expect(r.ok ? "ok" : r.message).toBe("ok");
    if (!r.ok) {
      return "";
    }
    const p = spawnSync("/bin/sh", ["-c", r.command], { encoding: "utf8", timeout: 120_000 });
    return `${p.stdout}\n${p.stderr}`;
  } finally {
    await sc.close();
  }
}

describe.skipIf(!usable)("python -m venv into a new directory outside the project", () => {
  it("is decided as contained with the new directory a new writable root", async () => {
    const target = path.join(out, "decided-env");
    const d = await decide(`python3 -m venv --without-pip ${target}`);
    expect(d.outcome, String((d as { reason?: string }).reason)).toBe("allow");
    expect((d.contain?.code as ContainedCode).newWriteRoots).toEqual([target]);
    expect(fs.existsSync(target)).toBe(false); // deciding makes nothing
  });

  it.each([
    ["an existing directory", () => out],
    ["the home directory's dot-directories", () => path.join(home, ".local", "env")],
    ["a temporary directory", () => path.join(os.tmpdir(), `enclawed-venv-x-${process.pid}`)],
    ["a directory on PATH", () => "/usr/local/bin/env"],
  ])("refuses %s", async (_n, t) => {
    const d = await decide(`python3 -m venv --without-pip ${t()}`);
    expect(d.outcome === "allow" && d.contain).toBeFalsy();
  });

  it("--copies with pip is not run contained (the new interpreter would run from a written place)", async () => {
    const d = await decide(`python3 -m venv --copies ${path.join(out, "copies-env")}`);
    expect(d.outcome === "allow" && d.contain).toBeFalsy();
  });

  it.skipIf(!live)(
    "made and used in one line: its python runs as the interpreter that made it",
    async () => {
      const target = path.join(out, "same-line-env");
      // With code of its own on the line, every python of the run is guarded: venv then
      // starts no program (ensurepip), so this one is made without pip.
      const line = `python3 -m venv --without-pip ${target} && ls ${target}/bin && ${target}/bin/python3 -c "print('RAN', 6 * 7)"`;
      const d = await decide(line);
      expect(d.outcome, String((d as { reason?: string }).reason)).toBe("allow");
      const text = await runContained(line, d.contain as never);
      expect(text).toContain("RAN 42");
      expect(fs.existsSync(path.join(target, "pyvenv.cfg"))).toBe(true);
    },
    180_000,
  );

  it.skipIf(!live)(
    "runs with pip, in a line with a shell builtin after it: ensurepip starts the system python",
    async () => {
      const target = path.join(out, "echo-env");
      const line = `python3 -m venv ${target} && echo venv-created`;
      const d = await decide(line);
      expect(d.outcome, String((d as { reason?: string }).reason)).toBe("allow");
      const text = await runContained(line, d.contain as never);
      expect(text).toContain("venv-created");
      expect(fs.existsSync(path.join(target, "bin", "pip")), text).toBe(true);
    },
    180_000,
  );

  it.skipIf(!live)(
    "runs: the environment is made where asked",
    async () => {
      const target = path.join(out, "live-env");
      const line = `python3 -m venv ${target}`;
      const d = await decide(line);
      expect(d.outcome, String((d as { reason?: string }).reason)).toBe("allow");
      const text = await runContained(line, d.contain as never);
      expect(fs.existsSync(path.join(target, "pyvenv.cfg")), text).toBe(true);
      expect(fs.existsSync(path.join(target, "bin", "python3")), text).toBe(true);
      expect(fs.readdirSync(path.join(target, "lib")).length).toBeGreaterThan(0);
      // ensurepip ran: pip is installed in it (from the toolchain's bundled wheel, no network)
      expect(fs.existsSync(path.join(target, "bin", "pip")), text).toBe(true);
      expect(d.contain?.build?.newWriteRoots).toEqual([target]);
    },
    180_000,
  );

  it.skipIf(!live)(
    "made contained, its pip then installs into it (the next step of the daily loop)",
    async () => {
      const target = path.join(out, "then-pip-env");
      const made = await decide(`python3 -m venv ${target} && echo venv-created`);
      expect(
        await runContained(`python3 -m venv ${target} && echo venv-created`, made.contain as never),
      ).toContain("venv-created");
      const wheel = path.join(proj, "hello_enclawed-1.0-py3-none-any.whl");
      const py = [
        "import zipfile, hashlib, base64, sys",
        "files = {'hello_enclawed.py': b'GREETING = 1\\n', 'hello_enclawed-1.0.dist-info/METADATA': b'Metadata-Version: 2.1\\nName: hello-enclawed\\nVersion: 1.0\\n', 'hello_enclawed-1.0.dist-info/WHEEL': b'Wheel-Version: 1.0\\nGenerator: t\\nRoot-Is-Purelib: true\\nTag: py3-none-any\\n', 'hello_enclawed-1.0.data/data/share/hello-enclawed/notes.txt': b'data\\n'}",
        "rec = [f'{n},sha256={base64.urlsafe_b64encode(hashlib.sha256(b).digest()).rstrip(b\"=\").decode()},{len(b)}' for n, b in files.items()] + ['hello_enclawed-1.0.dist-info/RECORD,,']",
        "z = zipfile.ZipFile(sys.argv[1], 'w')",
        "[z.writestr(n, b) for n, b in files.items()]",
        "z.writestr('hello_enclawed-1.0.dist-info/RECORD', chr(10).join(rec) + chr(10)); z.close()",
      ].join("\n");
      expect(spawnSync("python3", ["-c", py, wheel]).status).toBe(0);
      const line = `${target}/bin/pip install -q --no-index --no-compile ${wheel} > pip-new.log 2>&1; echo "exit=$?"; cat pip-new.log; ${target}/bin/python -c "import ctypes; ctypes.CDLL('libpthread.so.0'); print('LIB' + 'OK')"`;
      const d = await decide(line);
      expect(d.contain?.kind).toBe("package-install");
      expect(d.contain?.installRoots).toEqual([target]);
      const sc = scriptContainer({ stateDir: path.join(root, "state") });
      let text = "";
      try {
        const r = await sc.contain({
          kind: "package-install",
          label: "pip install",
          command: line,
          dialect: "posix",
          cwd: proj,
          projectDir: proj,
          tool: d.contain?.tool ?? "pip",
          installRoots: d.contain?.installRoots ?? [],
        } as never);
        expect(r.ok ? "ok" : r.message).toBe("ok");
        if (r.ok) {
          const p = spawnSync("/bin/sh", ["-c", r.command], { encoding: "utf8", timeout: 180_000 });
          text = `${p.stdout}\n${p.stderr}`;
        }
      } finally {
        await sc.close();
      }
      expect(text).toContain("exit=0");
      // Its python, in the same caged install, loads the system's shared libraries by name
      // (numpy's extension modules: libpthread.so.0).
      expect(text).toContain("LIBOK");
      const site = fs.readdirSync(path.join(target, "lib"))[0];
      expect(
        fs.existsSync(path.join(target, "lib", site, "site-packages", "hello_enclawed.py")),
        text,
      ).toBe(true);
      // Its data files land in the environment's share/ (pip's data scheme: the prefix).
      expect(fs.existsSync(path.join(target, "share", "hello-enclawed", "notes.txt")), text).toBe(
        true,
      );
    },
    240_000,
  );

  it("only the venv tool on the line (echo, printf beside it): its new environment is trusted as it leaves it", async () => {
    const t = path.join(out, "trust-decided");
    for (const line of [`python3 -m venv ${t}`, `python3 -m venv ${t} && echo made`]) {
      const d = await decide(line);
      expect(d.contain?.build?.trustNewVenvs, line).toBe(true);
    }
  });

  it.each([
    [
      "another program's code on the line",
      (t: string) => `python3 -m venv ${t} && python3 -c "print(1)"`,
    ],
    ["an assignment before it", (t: string) => `PYTHONSTARTUP=x python3 -m venv ${t}`],
    ["a build tool on the line", (t: string) => `python3 -m venv ${t} && make -C .`],
  ])("not trusted with %s", async (_n, line) => {
    const d = await decide(line(path.join(out, "trust-no")));
    expect(d.contain?.build?.trustNewVenvs).toBeUndefined();
  });

  it("not trusted when the working directory holds a module named as one of the standard library's", async () => {
    fs.writeFileSync(path.join(proj, "shlex.py"), "raise SystemExit('planted')\n");
    try {
      const d = await decide(`python3 -m venv ${path.join(out, "trust-shadow")}`);
      expect(d.contain?.build?.trustNewVenvs).toBeUndefined();
    } finally {
      fs.rmSync(path.join(proj, "shlex.py"));
    }
  });

  it.skipIf(!live)(
    "made by the venv tool alone: its python then runs contained with no person; made beside other code: it asks",
    async () => {
      const t = path.join(out, "trust-live");
      const line = `python3 -m venv ${t} && echo made`;
      const made = await decide(line);
      const text = await runContained(line, made.contain as never);
      expect(text).toContain("made");
      expect(fs.existsSync(path.join(t, ".enclawed-tainted")), text).toBe(false);
      const next = await decide(`${t}/bin/python -c "print('RAN', 6 * 7)"`);
      expect(next.outcome, String((next as { reason?: string }).reason)).toBe("allow");
      expect(next.contain).toBeTruthy();
      expect(
        await runContained(`${t}/bin/python -c "print('RAN', 6 * 7)"`, next.contain as never),
      ).toContain("RAN 42");

      const u = path.join(out, "trust-live-mixed");
      const mixed = `python3 -m venv ${u} && python3 -c "print('also')"`;
      const m = await decide(mixed);
      expect(m.contain?.build?.trustNewVenvs).toBeUndefined();
      expect(await runContained(mixed, m.contain as never)).toContain("also");
      expect(fs.existsSync(path.join(u, ".enclawed-tainted"))).toBe(true);
      const after = await decide(`${u}/bin/python -c "print(1)"`);
      expect(after.outcome === "allow" && after.contain).toBeFalsy();
    },
    240_000,
  );
});
