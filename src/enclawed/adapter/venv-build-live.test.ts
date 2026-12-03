// A script of a trusted environment that runs as a contained build (code the
// reading cannot verify: getattr) finds the environment's interpreter in the
// run: the environment read-only, and its interpreter's own prefix when that
// lies outside the system's trees; nothing else of the home (its credentials
// stay out of the view).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { containmentSupport, lookupProgram } from "../containment/index.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { buildBaseInterpreterPin } from "./base-interpreter-pin.js";
import { scriptContainer } from "./contained-launch.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { ContainedCode } from "./types.js";
import { memoryVenvTrustStore, venvFingerprint } from "./venv-trust.js";

const RT = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? 0}`;
const live = containmentSupport().ok && lookupProgram("python3") !== null && fs.existsSync(RT);
let root: string, home: string, proj: string, venv: string, venv2: string, homePy: string;
beforeAll(() => {
  if (!live) {
    return;
  }
  // A fake home outside every temporary directory: a venv under it, as ~/venvs/openmc-gpu.
  root = fs.realpathSync(fs.mkdtempSync(path.join(RT, "enclawed-venv-live-")));
  home = path.join(root, "home", "user");
  proj = path.join(home, "openmc_gpu");
  fs.mkdirSync(path.join(home, ".ssh"), { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(home, ".ssh", "id_rsa"), "-----BEGIN OPENSSH PRIVATE KEY-----\nx\n");
  fs.mkdirSync(path.join(proj, "tools"), { recursive: true });
  fs.writeFileSync(
    path.join(proj, "tools", "check.py"),
    "xs = [1]\nname = 'copy'\nf = getattr(xs, name)\nprint('ran', f())\n",
  );
  fs.writeFileSync(
    path.join(proj, "tools", "peek.py"),
    "import os\nxs = [1]\nname = 'copy'\ng = getattr(xs, name)\nprint('ssh', os.path.exists(os.path.join(os.sep, *" +
      JSON.stringify(home.split("/").filter(Boolean)) +
      ", chr(46) + 'ss' + 'h', 'id_' + 'rsa')))\n",
  );
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
  venv = path.join(home, "venvs", "openmc-gpu");
  expect(spawnSync("python3", ["-m", "venv", "--without-pip", venv]).status).toBe(0);
  // An interpreter installed under the home (as uv or pyenv do): its own prefix there, its
  // standard library linked from the system's; a venv made with it.
  const sys = fs.realpathSync(lookupProgram("python3") as string);
  const ver = path.basename(sys).replace(/^python/, "");
  const prefix = path.join(home, ".local", "share", "uv", "python", `cpython-${ver}`);
  fs.mkdirSync(path.join(prefix, "bin"), { recursive: true });
  fs.mkdirSync(path.join(prefix, "lib"), { recursive: true });
  fs.copyFileSync(sys, path.join(prefix, "bin", `python${ver}`));
  fs.chmodSync(path.join(prefix, "bin", `python${ver}`), 0o755);
  fs.symlinkSync(`/usr/lib/python${ver}`, path.join(prefix, "lib", `python${ver}`));
  homePy = path.join(prefix, "bin", `python${ver}`);
  venv2 = path.join(home, "venvs", "uv-env");
  expect(spawnSync(homePy, ["-m", "venv", "--without-pip", venv2]).status).toBe(0);
});
afterAll(() => {
  if (root) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
async function runLine(line: string) {
  const trust = memoryVenvTrustStore();
  for (const v of [venv, venv2]) {
    trust.trust(fs.realpathSync(v), venvFingerprint(fs.realpathSync(v)) as string);
  }
  const [maj, min] = path
    .basename(homePy)
    .replace(/^python/, "")
    .split(".")
    .map(Number);
  trust.trustBase?.(buildBaseInterpreterPin(homePy, [maj, min]));
  const d = await decidePreAction(
    {
      type: "pre-action",
      actor: { sessionId: "s", subagentId: null },
      callId: `c${Math.random()}`,
      tool: "Bash",
      policyIds: ["bash"],
      kind: "shell",
      params: { command: line },
      cwd: proj,
      command: { text: line, dialect: "posix" },
      approvalRoute: "person",
    } as never,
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
      venvTrust: trust,
      containScripts: async (r: { command: string }) => ({ ok: true as const, command: r.command }),
    } as never,
  );
  expect(d.codes, d.reason).toContain("contained-build");
  const sc = scriptContainer({ stateDir: path.join(root, `state-${Math.random()}`) });
  try {
    const c = d.contain as { code?: ContainedCode; build?: never };
    const r = await sc.contain({
      kind: "project-script",
      label: line,
      command: line,
      dialect: "posix",
      cwd: proj,
      projectDir: proj,
      ...(c.code ? { code: c.code } : {}),
      ...(c.build ? { build: c.build } : {}),
    } as never);
    expect(r.ok, r.ok ? "" : `${r.code}: ${r.message}`).toBe(true);
    if (!r.ok) {
      return "";
    }
    const out = spawnSync("/bin/sh", ["-c", r.command], { encoding: "utf8", timeout: 120_000 });
    return `${out.stdout}${out.stderr}`;
  } finally {
    await sc.close();
  }
}

describe.runIf(live)("a trusted environment under the home, in a contained build", () => {
  it("its interpreter runs the script", async () => {
    const out = await runLine(`${venv}/bin/python tools/check.py`);
    expect(out).toContain("ran [1]");
  });
  it("an environment whose interpreter lives under the home runs it too", async () => {
    const out = await runLine(`${venv2}/bin/python tools/check.py`);
    expect(out).toContain("ran [1]");
  });
  it("attack: the home's credentials are not in the view", async () => {
    const out = await runLine(`${venv}/bin/python tools/peek.py`);
    expect(out).toContain("ssh False");
  });
});
