// Python from a trusted virtual environment (a project script, -c code or a
// here-document) whose only refusals are what the reading cannot verify
// statically (getattr with a computed name, a dynamic import, native code)
// runs as a contained build (no network, the project read-write with its
// snapshot, the data it names read-only) instead of asking. Code that names
// the network, a credential or the home, writes outside the project, or is
// fed by a pipe is still asked. An "always" approval of inline code remembers
// its shape (interpreter, -c or standard input, project, write directories):
// later inline code of that shape runs contained, every other rule intact.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { lookupProgram } from "../containment/index.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import {
  describePythonInlineMatch,
  type PythonInlineMatch,
  type PythonRunMatch,
} from "./python-inline-shape.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { Decision, PreActionEvent } from "./types.js";
import { memoryVenvTrustStore, venvFingerprint, type VenvTrustStore } from "./venv-trust.js";

const RT = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? 0}`;
const usable = lookupProgram("python3") !== null && fs.existsSync(RT);

let root: string, proj: string, home: string, envs: string, venv: string, py: string;
let trust: VenvTrustStore;
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
  fs.writeFileSync(path.join(proj, rel), text);
};

beforeAll(() => {
  if (!usable) {
    return;
  }
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-pyunv-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(path.join(home, ".ssh"), { recursive: true });
  fs.mkdirSync(path.join(proj, "baseline-logs"), { recursive: true });
  put(
    "tools/bench/geometry_check.py",
    "import argparse\nimport openmcfake.examples\nap = argparse.ArgumentParser()\nap.add_argument('--rays', type=int)\nap.add_argument('--steps', type=int)\na = ap.parse_args()\nfor name in ('pincell',):\n    m = getattr(openmcfake.examples, name)()\n    print(m, a.rays)\n",
  );
  put(
    "tools/bench/dyn.py",
    "import importlib\nmod = importlib.import_module('json')\nprint(mod)\n",
  );
  put(
    "tools/bench/net.py",
    "import openmcfake.examples\nimport requests\nm = getattr(openmcfake.examples, 'x' + 'y')\nprint(m, requests)\n",
  );
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
  envs = fs.realpathSync(fs.mkdtempSync(path.join(RT, "enclawed-pyunv-")));
  venv = path.join(envs, "openmc-gpu");
  expect(spawnSync("python3", ["-m", "venv", "--without-pip", venv]).status).toBe(0);
  const ver = spawnSync("python3", ["-c", "import sys;print('%d.%d'%sys.version_info[:2])"], {
    encoding: "utf8",
  }).stdout.trim();
  const site = path.join(venv, "lib", `python${ver}`, "site-packages");
  fs.mkdirSync(path.join(site, "openmcfake"), { recursive: true });
  fs.writeFileSync(path.join(site, "openmcfake", "__init__.py"), "");
  fs.writeFileSync(
    path.join(site, "openmcfake", "examples.py"),
    "def pincell():\n    return 'pincell'\n",
  );
  fs.mkdirSync(path.join(site, "requests"), { recursive: true });
  fs.writeFileSync(path.join(site, "requests", "__init__.py"), "def get(u):\n    return u\n");
  venv = fs.realpathSync(venv);
  py = path.join(venv, "bin", "python");
  trust = memoryVenvTrustStore();
  trust.trust(venv, venvFingerprint(venv) as string);
});
afterAll(() => {
  if (root) {
    fs.rmSync(root, { recursive: true, force: true });
  }
  if (envs) {
    fs.rmSync(envs, { recursive: true, force: true });
  }
});

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const decide = (
  line: string,
  o: { shapes?: readonly PythonRunMatch[]; venvPath?: boolean; trusted?: boolean } = {},
): Promise<Decision> =>
  decidePreAction(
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
      approvalRoute: "person",
    } as PreActionEvent,
    {
      host: "test-host",
      shellDefinitions: NO_SHELL_DEFINITIONS,
      policy,
      projectDir: proj,
      home,
      hardware: () => ({ allowed: true }),
      history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
      fs: nodeFsProbe(),
      environment: {
        PATH: `${o.venvPath ? `${path.join(venv, "bin")}:` : ""}/usr/local/bin:/usr/bin:/bin`,
        HOME: home,
        ...(o.venvPath ? { VIRTUAL_ENV: venv } : {}),
      },
      venvTrust: o.trusted === false ? memoryVenvTrustStore() : trust,
      ...(o.shapes ? { pythonInlineShapes: o.shapes } : {}),
      containScripts: async (req: { command: string }) => ({
        ok: true as const,
        command: req.command,
      }),
    } as never,
  );
const containedBuild = (d: Decision) =>
  d.outcome === "allow" && d.codes.includes("contained-build") && Boolean(d.contain?.build);

const OWNER_INLINE = () =>
  `${py} -I -c "import openmcfake, openmcfake.examples, collections\ncounts = collections.Counter()\nfor name in ('pincell',):\n    m = getattr(openmcfake.examples, name)()\n    counts[m] += 1\nprint(counts)" 2>&1 | grep -v Warning`;

describe.skipIf(!usable)("code the reading cannot verify, from a trusted environment", () => {
  it("the owner's inline code (getattr on a package's module) runs as a contained build", async () => {
    const d = await decide(OWNER_INLINE());
    expect(containedBuild(d), d.reason).toBe(true);
    expect(d.contain?.build?.pythonVenv?.dir).toBe(venv);
  });
  it("the owner's script (the environment's python first on PATH, getattr) runs as a contained build", async () => {
    const d = await decide(
      "python tools/bench/geometry_check.py --rays 100000 --steps 50 > baseline-logs/geometry-check.log 2>&1",
      { venvPath: true },
    );
    expect(containedBuild(d), d.reason).toBe(true);
  });
  it("a here-document and a dynamic import run as a contained build", async () => {
    const here = await decide(
      `${py} - <<'EOF'\nimport openmcfake.examples\nk = 'pincell'\nf = getattr(openmcfake.examples, k)\nprint(f())\nEOF`,
    );
    expect(containedBuild(here), here.reason).toBe(true);
    const dyn = await decide(`${py} tools/bench/dyn.py`);
    expect(containedBuild(dyn), dyn.reason).toBe(true);
  });

  it("attack: network, credentials, the home, writes outside, a pipe, or no trusted environment: never allowed", async () => {
    const g = "import openmcfake.examples\nm = getattr(openmcfake.examples, 'p' + 'incell')";
    const lines = [
      `${py} -I -c "${g}\nimport socket\nsocket.create_connection(('example.com', 80))"`,
      `${py} -I -c "${g}\nimport urllib.request\nurllib.request.urlopen('http://example.com')"`,
      `${py} -I -c "${g}\nimport requests\nrequests.get('x')"`,
      `${py} -I -c "${g}\nimport importlib\nimportlib.import_module('soc' + 'ket')\nprint('https://example.com')"`,
      `${py} -I -c "${g}\nprint(open('~/.ssh/id_rsa').read())"`,
      `${py} -I -c "${g}\nimport os\nprint(open(os.path.expanduser('~') + '/.ssh/id_rsa').read())"`,
      `${py} -I -c "${g}\nfrom pathlib import Path\nprint((Path.home() / 'x').read_text())"`,
      `${py} -I -c "${g}\nopen('/var/tmp/evil-out.txt', 'w').write('x')"`,
      `cat README 2>/dev/null | ${py} -I -c "${g}\nimport sys\nprint(sys.stdin.read())"`,
      `python3 -I -c "${g.replace("openmcfake.examples", "json")}"`,
      `${py} tools/bench/net.py`,
    ];
    for (const line of lines) {
      const d = await decide(line);
      expect(d.outcome === "allow", `${line}: ${d.reason}`).toBe(false);
    }
    // Not trusted (yet): asks.
    const u = await decide(OWNER_INLINE(), { trusted: false });
    expect(u.outcome === "allow", u.reason).toBe(false);
  });
});

describe.skipIf(!usable)("an 'always' on inline code remembers its shape", () => {
  const shapeOf = (d: Decision) => d.inlineShape?.match ?? null;
  it("inline code the reading refuses offers its shape; with the rule it runs contained", async () => {
    const line = (body: string) => `${py} -I -c "${body}" > baseline-logs/s.log 2>&1`;
    const first = await decide(line("import multiprocessing\nprint(multiprocessing)"));
    expect(first.outcome, first.reason).toBe("ask");
    const shape = shapeOf(first);
    expect(shape).toEqual({
      kind: "python-inline",
      tool: "Bash",
      interpreter: fs.realpathSync(py),
      venv,
      code: "-c",
      projectDir: proj,
      writeDirs: [path.join(proj, "baseline-logs")],
    });
    expect(first.inlineShape?.scope).toBe(describePythonInlineMatch(shape as PythonInlineMatch));
    expect(first.inlineShape?.scope).toMatch(/still asked/);
    // Other inline code of the same shape: contained, no question.
    const later = await decide(line("import multiprocessing, shutil\nprint(shutil.which('ls'))"), {
      shapes: [shape as PythonInlineMatch],
    });
    expect(containedBuild(later), later.reason).toBe(true);
    // Another write directory, standard input instead of -c, or another project: asked.
    const elsewhere = await decide(`${py} -I -c "import multiprocessing" > s.log 2>&1`, {
      shapes: [shape as PythonInlineMatch],
    });
    expect(elsewhere.outcome, elsewhere.reason).toBe("ask");
    const stdin = await decide(
      `${py} - > baseline-logs/s.log 2>&1 <<'EOF'\nimport multiprocessing\nEOF`,
      { shapes: [shape as PythonInlineMatch] },
    );
    expect(stdin.outcome, stdin.reason).toBe("ask");
    const other = await decide(line("import multiprocessing"), {
      shapes: [{ ...(shape as PythonInlineMatch), projectDir: home }],
    });
    expect(other.outcome, other.reason).toBe("ask");
  });

  it("attack: with the shape rule, network, credentials, writes outside and pipes are still asked", async () => {
    const first = await decide(`${py} -I -c "import multiprocessing" > baseline-logs/s.log 2>&1`);
    const shape = shapeOf(first) as PythonInlineMatch;
    expect(shape).not.toBeNull();
    const shapes = [shape];
    for (const body of [
      "import socket\nsocket.socket()",
      "import urllib.request\nurllib.request.urlopen('http://example.com')",
      "import requests, subprocess\nrequests.get('x')",
      "import subprocess\nsubprocess.run(['curl', 'https://example.com'])",
      "print(open('~/.ssh/id_rsa').read())",
      "import os, multiprocessing\nprint(os.path.expanduser('~'))",
      "open('/var/tmp/evil-out.txt', 'w').write('x')",
    ]) {
      const d = await decide(`${py} -I -c "${body}" > baseline-logs/s.log 2>&1`, { shapes });
      expect(d.outcome === "allow", `${body}: ${d.reason}`).toBe(false);
      // Never offered as a shape.
      expect(d.inlineShape, body).toBeUndefined();
    }
    const piped = await decide(
      `cat README | ${py} -I -c "import multiprocessing" > baseline-logs/s.log 2>&1`,
      { shapes },
    );
    expect(piped.outcome === "allow", piped.reason).toBe(false);
  });
});

describe.skipIf(!usable)("an 'always' on a project script remembers its content", () => {
  const run = (args: string, shapes?: readonly PythonRunMatch[]) =>
    decide(`${py} tools/bench/scatter_diag.py ${args} > baseline-logs/s.log 2>&1`, {
      ...(shapes ? { shapes } : {}),
    });
  it("any data arguments run contained under the rule; an edit to the script or a module it imports asks again", async () => {
    put("tools/bench/diag_lib.py", "def f(x):\n    return x\n");
    put(
      "tools/bench/scatter_diag.py",
      "import sys\nfrom diag_lib import f\nk = eval('1')\nprint(f(sys.argv[1:]), k)\n",
    );
    const first = await run("--nuclide H1 --mode -2 --energy 1e6 --n 1000");
    expect(first.outcome, first.reason).toBe("ask");
    const shape = first.inlineShape?.match as PythonRunMatch;
    expect(shape?.kind).toBe("python-script");
    expect(first.inlineShape?.scope).toMatch(
      /^Bash running tools\/bench\/scatter_diag\.py \(this exact content.*with any data arguments/,
    );
    const shapes = [shape];
    for (const args of ["--nuclide O16 --mode 3 --energy 2e7 --n 5", "-n 7 data/xs.h5"]) {
      const d = await run(args, shapes);
      expect(containedBuild(d), `${args}: ${d.reason}`).toBe(true);
    }
    // An argument naming a code file, or a path outside the project: asked, no rule offered.
    for (const args of ["--plugin tools/bench/other.py", `--data ${home}/x.h5`]) {
      const d = await run(args, shapes);
      expect(d.outcome === "allow", `${args}: ${d.reason}`).toBe(false);
    }
    // The script edited after the rule: asked again.
    put(
      "tools/bench/scatter_diag.py",
      "import sys\nfrom diag_lib import f\nk = eval('1')\nprint(f(sys.argv[1:]), k, 2)\n",
    );
    const edited = await run("--n 1", shapes);
    expect(edited.outcome, edited.reason).toBe("ask");
    // A module it imports edited: asked again.
    put(
      "tools/bench/scatter_diag.py",
      "import sys\nfrom diag_lib import f\nk = eval('1')\nprint(f(sys.argv[1:]), k)\n",
    );
    expect(containedBuild(await run("--n 1", shapes))).toBe(true);
    put("tools/bench/diag_lib.py", "def f(x):\n    return [x]\n");
    const mod = await run("--n 1", shapes);
    expect(mod.outcome, mod.reason).toBe("ask");
  });
  it("a script whose imports could not all be read offers no rule (its digest would miss them)", async () => {
    put(
      "tools/bench/partial.py",
      "import multiprocessing\nfrom diag_lib import f\nprint(f(1), multiprocessing)\n",
    );
    const d = await decide(`${py} tools/bench/partial.py --n 1`);
    expect(d.outcome === "allow", d.reason).toBe(false);
    expect(d.inlineShape).toBeUndefined();
  });
  it("attack: with the rule, a script that reaches the network still asks", async () => {
    put(
      "tools/bench/scatter_diag.py",
      "import subprocess\nimport socket\nprint(subprocess, socket)\n",
    );
    const first = await run("--n 1");
    expect(first.inlineShape).toBeUndefined();
    expect(first.outcome === "allow", first.reason).toBe(false);
  });
});

describe.skipIf(!usable)("the system's python beside an environment's on one line", () => {
  const edit = (body: string) => `python3 - <<'EOF'\n${body}\nEOF`;
  it("a standard-library edit of a project file, then the environment's script: one contained run", async () => {
    put("notes.txt", "alpha\n");
    put("tools/bench/plain.py", "import json\nprint(json.dumps([1]))\n");
    const d = await decide(
      `${edit("from pathlib import Path\np = Path('notes.txt')\ns = p.read_text()\np.write_text(s.replace('alpha', 'beta'))")}\n${py} tools/bench/plain.py 2>&1 | grep -E "1"`,
    );
    expect(d.outcome, d.reason).toBe("allow");
    expect(d.contain, d.reason).toBeTruthy();
  });
  it("a script the line edits first, or code read only in part after code ran, asks", async () => {
    const owner = `${edit("from pathlib import Path\np = Path('tools/bench/geometry_check.py')\ns = p.read_text()\np.write_text(s.replace('x', 'y'))")}\n${py} tools/bench/geometry_check.py --rays 1 --steps 1 2>&1 | grep -E "MT|rror"`;
    const d = await decide(owner);
    expect(d.outcome === "allow", d.reason).toBe(false);
    expect(d.reason).toMatch(
      /earlier command of the line runs code|writes tools\/bench\/geometry_check\.py before/,
    );
  });
  it("attack: the system's python reaching the network, writing outside the project, or using more than the standard library asks", async () => {
    put("tools/bench/plain.py", "import json\nprint(json.dumps([1]))\n");
    for (const body of [
      "import socket\nsocket.socket()",
      "open('/var/tmp/evil-out.txt', 'w').write('x')",
      "import openmcfake\nprint(openmcfake)",
    ]) {
      const d = await decide(`${edit(body)}\n${py} tools/bench/plain.py`);
      expect(d.outcome === "allow", `${body}: ${d.reason}`).toBe(false);
    }
    // Two different environments: never one run.
    const other = path.join(envs, "other");
    expect(spawnSync("python3", ["-m", "venv", "--without-pip", other]).status).toBe(0);
    const d = await decide(
      `${path.join(other, "bin", "python")} -c "print(1)"; ${py} tools/bench/plain.py`,
    );
    expect(d.outcome === "allow", d.reason).toBe(false);
  });
});
