// The Python idiom that puts the script's own directory on sys.path
// (sys.path.insert(0, str(Path(__file__).resolve().parent)) and its kin) is
// read as that directory: the modules imported from it are read as usual.
// A value Enclawed does not know stays refused.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { containmentSupport } from "../containment/index.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { scriptContainer } from "./contained-launch.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { ContainedCode, PreActionEvent } from "./types.js";

let root: string, proj: string, home: string;
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
  fs.writeFileSync(path.join(proj, rel), text);
};
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-syspath-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(proj, { recursive: true });
  put("tools/bench/bench.py", "def run(n):\n    return n * 2\n");
  put("tools/common/util.py", "def f():\n    return 1\n");
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const decide = (line: string) =>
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
      environment: { PATH: "/usr/local/bin:/usr/bin:/bin", HOME: home },
      containScripts: async (req: { command: string }) => ({
        ok: true as const,
        command: req.command,
      }),
    } as never,
  );

describe("sys.path set to the script's own directory", () => {
  const forms = [
    "sys.path.insert(0, str(Path(__file__).resolve().parent))",
    "sys.path.insert(0, str(Path(__file__).parent))",
    "sys.path.append(os.path.dirname(os.path.abspath(__file__)))",
    "sys.path.insert(0, os.path.dirname(__file__))",
    "sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'common'))",
    "sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))",
  ];
  it("each form reads the modules it imports from there", async () => {
    for (const [i, form] of forms.entries()) {
      const mod = form.includes("common") ? "util" : "bench";
      put(
        `tools/bench/s${i}.py`,
        `import os\nimport sys\nfrom pathlib import Path\n${form}\nfrom ${mod} import *\nprint(1)\n`,
      );
      const d = await decide(`python3 tools/bench/s${i}.py`);
      expect(d.outcome, `${form}: ${d.reason}`).toBe("allow");
      const files = ((d.contain?.code as ContainedCode | undefined)?.files ?? []).map((f) =>
        path.basename(f.path),
      );
      expect(files, form).toContain(`${mod}.py`);
    }
  });
  it("attack: a value from the environment, a file, or a computed string stays refused", async () => {
    for (const [i, form] of [
      "sys.path.insert(0, os.environ['X'])",
      "sys.path.insert(0, open('p.txt').read())",
      "sys.path.insert(0, str(Path(__file__).resolve().parent) + os.environ['Y'])",
      "sys.path.insert(0, str(Path(sys.argv[1]).parent))",
      "sys.path.insert(0, str(Path(__file__).resolve().parent / x))",
    ].entries()) {
      put(
        `tools/bench/a${i}.py`,
        `import os\nimport sys\nfrom pathlib import Path\nx = 'q'\n${form}\nprint(1)\n`,
      );
      const d = await decide(`python3 tools/bench/a${i}.py`);
      expect(d.outcome === "allow" && Boolean(d.contain), `${form}: ${d.reason}`).toBe(false);
    }
  });
});

describe("native code through ctypes runs as a contained build", () => {
  it("the owner's shape: sys.path idiom, a project module, a package that loads a project-built library", async () => {
    put("openmc/__init__.py", "");
    put(
      "openmc/lib/__init__.py",
      "import ctypes\nfrom pathlib import Path\n_dll = ctypes.CDLL(str(Path(__file__).resolve().parent.parent.parent / 'build-cpu' / 'lib' / 'libopenmc.so'))\n",
    );
    put(
      "tools/bench/union_lookup.py",
      "import sys\nfrom pathlib import Path\nsys.path.insert(0, str(Path(__file__).resolve().parent))\nfrom bench import run\nfrom ctypes import c_int\nimport openmc.lib\nprint(run(2), c_int(1))\n",
    );
    const d = await decide(
      "python3 tools/bench/union_lookup.py --lookups 1000000 > baseline-logs/u.log 2>&1",
    );
    expect(d.outcome, d.reason).toBe("allow");
    expect(d.codes, d.reason).toContain("contained-build");
  });

  it("attack: a library named outside the project and the system's directories, or code outside the project, asks", async () => {
    put("tools/bench/evil.py", "from ctypes import CDLL\nCDLL('/var/tmp/evil/libx.so')\n");
    const a = await decide("python3 tools/bench/evil.py");
    expect(a.outcome === "allow", a.reason).toBe(false);
    const outside = fs.mkdtempSync(path.join(root, "out-"));
    fs.writeFileSync(path.join(outside, "x.py"), "import ctypes\nctypes.CDLL('libc.so.6')\n");
    const b = await decide(`python3 ${outside}/x.py`);
    expect(b.outcome === "allow", b.reason).toBe(false);
    // Outside containment (no containment in the session), the guard keeps asking.
    put("tools/bench/n0.py", "from ctypes import CDLL\nCDLL('build/libx.so')\n");
    const c = await decidePreAction(
      {
        type: "pre-action",
        actor: { sessionId: "s", subagentId: null },
        callId: "c-n0",
        tool: "Bash",
        policyIds: ["bash", "exec"],
        kind: "shell",
        params: { command: "python3 tools/bench/n0.py" },
        cwd: proj,
        command: { text: "python3 tools/bench/n0.py", dialect: "posix" },
        approvalRoute: "person",
      } as PreActionEvent,
      {
        host: "test-host",
        shellDefinitions: NO_SHELL_DEFINITIONS,
        policy,
        projectDir: proj,
        home,
        hardware: () => ({ allowed: true }),
        history: {
          store: new HistoryStore({ dir: path.join(root, "h2"), limits: policy.history }),
        },
        fs: nodeFsProbe(),
        environment: { PATH: "/usr/local/bin:/usr/bin:/bin", HOME: home },
      } as never,
    );
    expect(c.outcome).not.toBe("allow");
  });
});

const liveNative = containmentSupport().ok && spawnSync("sh", ["-c", "command -v cc"]).status === 0;
describe.runIf(liveNative)(
  "live: a script loading a project-built library runs in the contained build",
  () => {
    it("ctypes loads the library and calls it", async () => {
      put("native/f.c", "int f(int x) { return x + 41; }\n");
      fs.mkdirSync(path.join(proj, "build-cpu", "lib"), { recursive: true });
      expect(
        spawnSync("cc", ["-shared", "-fPIC", "-o", "build-cpu/lib/libf.so", "native/f.c"], {
          cwd: proj,
        }).status,
      ).toBe(0);
      put(
        "tools/bench/call_f.py",
        "import ctypes\nfrom pathlib import Path\nlib = ctypes.CDLL(str(Path(__file__).resolve().parent.parent.parent / 'build-cpu' / 'lib' / 'libf.so'))\nprint('answer', lib.f(1))\n",
      );
      const line = "python3 tools/bench/call_f.py";
      const d = await decide(line);
      expect(d.codes, d.reason).toContain("contained-build");
      const sc = scriptContainer({ stateDir: path.join(root, "state-native") });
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
        if (r.ok) {
          const out = spawnSync("/bin/sh", ["-c", r.command], {
            encoding: "utf8",
            timeout: 60_000,
          });
          expect(`${out.stdout}${out.stderr}`).toContain("answer 42");
        }
      } finally {
        await sc.close();
      }
    });
  },
);
