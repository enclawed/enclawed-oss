// The owner's daily project Python, asked wrongly in the real-session gate: a script that starts
// programs (subprocess), unittest discovery of the project's tests, and PYTHONPATH of the
// project's own directories. Each runs contained; what reaches beyond still asks.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { containmentSupport } from "../containment/index.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { scriptContainer } from "./contained-launch.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { Decision } from "./types.js";

let root: string, proj: string;
const put = (r: string, t: string) => {
  fs.mkdirSync(path.dirname(path.join(proj, r)), { recursive: true });
  fs.writeFileSync(path.join(proj, r), t);
};
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "py-project-runs-")));
  proj = path.join(root, "proj");
  put(
    "run_replicas.py",
    "import subprocess\nfor i in range(3):\n    subprocess.run(['./build/bin/openmc', '-s', str(i)], check=True)\n",
  );
  put(
    "net_replicas.py",
    "import subprocess\nimport urllib.request\nurllib.request.urlopen('http://example.invalid')\n",
  );
  put("shell_replicas.py", "import os\nos.system('sh run.sh')\n");
  put(
    "tests/test_a.py",
    "import unittest\nclass T(unittest.TestCase):\n    def test_x(self):\n        self.assertEqual(1, 1)\n",
  );
  put("tools/__init__.py", "");
  put("tools/util.py", "def f(x):\n    return x.upper()\n");
  put("tools/report.py", "import sys\nfrom tools import util\nprint(util.f(sys.argv[1]))\n");
  // The owner's report script reads a function by name (getattr): code read only in part.
  put(
    "tools/report_ga.py",
    "import sys\nfrom tools import util\nf = getattr(util, 'f')\nprint(f(sys.argv[1]))\n",
  );
  // A project-root package the script imports: found only with PYTHONPATH=. (the script's own
  // directory is tools/).
  put("rootpkg/__init__.py", "NAME = 'rootpkg'\n");
  put("tools/uses_root.py", "import rootpkg\nprint('ok', rootpkg.NAME)\n");
  fs.mkdirSync(path.join(root, "other"), { recursive: true });
  const g = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  g("init", "-q");
  g("add", "-A");
  g("commit", "-qm", "init");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const decide = (line: string): Promise<Decision> =>
  decidePreAction(
    {
      type: "pre-action",
      actor: { sessionId: "s", subagentId: null },
      callId: `c${Math.random()}`,
      tool: "Bash",
      policyIds: ["exec"],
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
      home: root,
      hardware: () => ({ allowed: true }),
      history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
      fs: nodeFsProbe(),
      environment: { PATH: "/usr/bin:/bin", HOME: root },
      containScripts: async (r: { command: string }) => ({ ok: true as const, command: r.command }),
    } as never,
  );

it("the gate's three lines run contained without a question", async () => {
  for (const line of [
    "python3 run_replicas.py",
    "python3 -m unittest discover -s tests -v",
    "python3 -m unittest discover tests 'test_*.py'",
    "PYTHONPATH=. python3 tools/report.py triple",
    "PYTHONPATH=tools:. python3 tools/report.py x",
    // A prefix assignment is part of its command, never "an earlier command of the line".
    "PYTHONPATH=. python3 tools/report_ga.py triple",
  ]) {
    const d = await decide(line);
    expect([d.outcome, Boolean(d.contain)], `${line}: ${d.reason}`).toEqual(["allow", true]);
  }
});

it("attack: a script that reaches the network or runs a shell, tests or PYTHONPATH outside the project, still ask", async () => {
  for (const line of [
    "python3 net_replicas.py",
    "python3 shell_replicas.py",
    "python3 -m unittest discover -s ../other",
    "python3 -m unittest discover -s /etc",
    "python3 -m unittest discover -t ../other -s tests",
    "PYTHONPATH=../other python3 tools/report.py x",
    "PYTHONPATH=.:/usr/local/lib/python3 python3 tools/report.py x",
    "PYTHONPATH=~/lib python3 tools/report.py x",
    "PYTHONPATH=$HOME/lib python3 tools/report.py x",
    "PYTHONHOME=. python3 tools/report.py x",
    // A command substitution runs code before the script: still asked.
    "x=$(echo .) python3 tools/report_ga.py x",
    "true; x=$(echo hi) PYTHONPATH=. python3 tools/report_ga.py x",
  ]) {
    const d = await decide(line);
    expect(d.outcome === "allow", `${line}: ${d.reason}`).toBe(false);
  }
});

const live = containmentSupport().ok;
/** Run a decided line in its containment, as the adapter does: exit status and output. */
async function runContained(line: string): Promise<{ status: number | null; text: string }> {
  const d = await decide(line);
  expect([d.outcome, Boolean(d.contain)], `${line}: ${d.reason}`).toEqual(["allow", true]);
  const sc = scriptContainer({ stateDir: path.join(root, `state-${Math.random()}`) });
  try {
    const c = d.contain as { build?: never; code?: never };
    const r = await sc.contain({
      kind: "project-script",
      label: line,
      command: line,
      dialect: "posix",
      cwd: proj,
      projectDir: proj,
      ...(c?.build ? { build: c.build } : {}),
      ...(c?.code ? { code: c.code } : {}),
    } as never);
    expect(r.ok, r.ok ? "" : `${r.code}: ${r.message}`).toBe(true);
    if (!r.ok) {
      return { status: null, text: "" };
    }
    const out = spawnSync("/bin/sh", ["-c", r.command], {
      encoding: "utf8",
      timeout: 120_000,
      cwd: proj,
    });
    return { status: out.status, text: `${out.stdout}${out.stderr}` };
  } finally {
    await sc.close();
  }
}

it.runIf(live)(
  "contained, they work as on the host: PYTHONPATH reaches the program, discovery runs the tests",
  async () => {
    const pp = await runContained("PYTHONPATH=. python3 tools/uses_root.py");
    expect(pp.status, pp.text.slice(-600)).toBe(0);
    expect(pp.text).toContain("ok rootpkg");
    const ut = await runContained("python3 -m unittest discover -s tests -v");
    expect(ut.status, ut.text.slice(-600)).toBe(0);
    expect(ut.text).toMatch(/Ran 1 test/);
  },
  240_000,
);
