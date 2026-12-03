// A decided (person-approved) install into a virtual environment outside the
// project: the environment is a read-write root of that install's containment
// only, and the install re-trusts it by what it wrote, so the next run of its
// python is contained with no person (the daily loop: pip install, then run).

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
import type { PreActionEvent } from "./types.js";
import { fileVenvTrustStore, venvFingerprint, venvTrustFile } from "./venv-trust.js";

const live = containmentSupport().ok && lookupProgram("python3") !== null;
const RT = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? 0}`;
const usable = lookupProgram("python3") !== null && fs.existsSync(RT);

let root: string;
let proj: string;
let home: string;
let envs: string;
let venv: string;
let wheel: string;
let state: string;

// A wheel of one module, made by hand (no network, no build backend).
function makeWheel(dir: string): string {
  const py = [
    "import zipfile, hashlib, base64, sys",
    "out = sys.argv[1]",
    "files = {'hello_enclawed.py': b'GREETING = \"hi\"\\n',",
    " 'hello_enclawed-1.0.dist-info/METADATA': b'Metadata-Version: 2.1\\nName: hello-enclawed\\nVersion: 1.0\\n',",
    " 'hello_enclawed-1.0.dist-info/WHEEL': b'Wheel-Version: 1.0\\nGenerator: test\\nRoot-Is-Purelib: true\\nTag: py3-none-any\\n'}",
    "rec = []",
    "for n, b in files.items():",
    "    h = base64.urlsafe_b64encode(hashlib.sha256(b).digest()).rstrip(b'=').decode()",
    "    rec.append(f'{n},sha256={h},{len(b)}')",
    "rec.append('hello_enclawed-1.0.dist-info/RECORD,,')",
    "with zipfile.ZipFile(out, 'w') as z:",
    "    for n, b in files.items(): z.writestr(n, b)",
    "    z.writestr('hello_enclawed-1.0.dist-info/RECORD', '\\n'.join(rec) + '\\n')",
  ].join("\n");
  const out = path.join(dir, "hello_enclawed-1.0-py3-none-any.whl");
  expect(spawnSync("python3", ["-c", py, out]).status).toBe(0);
  return out;
}

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-venv-inst-")));
  proj = path.join(root, "proj");
  fs.mkdirSync(proj);
  fakeHome(root);
  home = path.join(root, "home");
  state = path.join(root, "state");
  fs.mkdirSync(state);
  fs.writeFileSync(path.join(proj, "README.md"), "x\n");
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
  if (usable) {
    envs = fs.realpathSync(fs.mkdtempSync(path.join(RT, "enclawed-venv-inst-")));
    venv = path.join(envs, "work");
    expect(spawnSync("python3", ["-m", "venv", venv]).status).toBe(0);
    wheel = makeWheel(proj);
    // Trusted as it is (one approval earlier).
    fileVenvTrustStore(venvTrustFile(state)).trust(venv, venvFingerprint(venv)!);
  }
});
afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
  if (envs) {
    fs.rmSync(envs, { recursive: true, force: true });
  }
});

function decide(line: string, route: PreActionEvent["approvalRoute"] = "person") {
  const policy = createPolicy({
    enforceAllowlists: false,
    maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  });
  return decidePreAction(
    {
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
    },
    {
      host: "test-host",
      shellDefinitions: NO_SHELL_DEFINITIONS,
      policy,
      projectDir: proj,
      home,
      hardware: () => ({ allowed: true }),
      history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
      fs: nodeFsProbe(),
      environment: { PATH: "/usr/local/bin:/usr/bin:/bin", HOME: home },
      venvTrust: fileVenvTrustStore(venvTrustFile(state)),
      containScripts: async (req: { command: string }) => ({
        ok: true as const,
        command: req.command,
      }),
    } as never,
  );
}

describe.skipIf(!usable)("an install into a virtual environment outside the project", () => {
  it("is asked (a decided install), and its containment gets the environment as a read-write root", async () => {
    const d = await decide(`${venv}/bin/python -m pip install --no-index ${wheel}`);
    expect(d.outcome).toBe("ask");
    expect(d.contain?.kind).toBe("package-install");
    expect(d.contain?.installRoots).toEqual([venv]);
  });

  it.skipIf(!live)(
    "runs: the package lands in the environment, which is trusted again, so its next python run needs no person",
    async () => {
      const line = `${venv}/bin/python -m pip install --no-index --no-compile ${wheel}`;
      const d = await decide(line);
      const sc = scriptContainer({ stateDir: state });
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
          expect(p.status, `${p.stdout}\n${p.stderr}`).toBe(0);
        }
      } finally {
        await sc.close();
      }
      const site = fs.readdirSync(path.join(venv, "lib"))[0];
      expect(
        fs.existsSync(path.join(venv, "lib", site, "site-packages", "hello_enclawed.py")),
      ).toBe(true);
      // Re-trusted by what the install wrote: the next run is contained, no person.
      const next = await decide(
        `${venv}/bin/python -c "import hello_enclawed; print(hello_enclawed.GREETING)"`,
        "no-person",
      );
      expect(next.outcome, String((next as { reason?: string }).reason)).toBe("allow");
    },
    240_000,
  );
});
