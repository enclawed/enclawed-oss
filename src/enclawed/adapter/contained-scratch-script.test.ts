// A script the agent wrote into the session's own scratch directory (this
// user's, private: validScratchRoots) runs contained like a project script:
// the scratch in the run's view (read-write, noexec, as a build's scratch),
// the script pinned by the content Enclawed read, the project read-write, no
// network. A script anywhere else outside the project still asks.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { containmentSupport, lookupProgram } from "../containment/index.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { scriptContainer } from "./contained-launch.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { ContainedCode, PreActionEvent } from "./types.js";

const RT = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? 0}`;
const python = lookupProgram("python3") !== null;
const usable = python && fs.existsSync(RT);
const live = usable && containmentSupport().ok;

let root: string, proj: string, home: string, scratch: string, other: string;
const SCRIPT = "import sys\nprint('summary of', sys.argv[1])\n";

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-scratch-script-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(path.join(proj, "baseline-logs"), { recursive: true });
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(proj, "baseline-logs", "a.log"), "x\n");
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
  if (usable) {
    // As Enclawed Code's session directory: below this user's runtime directory, 0700.
    const session = fs.realpathSync(fs.mkdtempSync(path.join(RT, "enclawed-scratch-script-")));
    scratch = path.join(session, "scratchpad");
    fs.mkdirSync(scratch, { mode: 0o700 });
    fs.writeFileSync(path.join(scratch, "summarize_bench.py"), SCRIPT);
  }
  // A directory outside the project and the scratch.
  other = fs.mkdtempSync(path.join(root, "other-"));
  fs.writeFileSync(path.join(other, "x.py"), SCRIPT);
});
afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
  if (scratch) {
    fs.rmSync(path.dirname(scratch), { recursive: true, force: true });
  }
});

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
function decide(line: string, scratchRoots: readonly string[] = [scratch]) {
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
    approvalRoute: "person",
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
    hostScratchRoots: scratchRoots,
    containScripts: async (req: { command: string }) => ({
      ok: true as const,
      command: req.command,
    }),
  } as never);
}

describe.skipIf(!usable)("a script in the session's scratch directory", () => {
  it("runs contained, the scratch in the view, the script pinned", async () => {
    const s = path.join(scratch, "summarize_bench.py");
    for (const line of [
      `ls roofline-cpu baseline-logs/roofline-cpu 2>/dev/null; python3 -I ${s} baseline-logs 2>&1 | head -90`,
      `python3 -I ${s} baseline-logs`,
      `python3 ${s} baseline-logs | head -5`,
    ]) {
      const d = await decide(line);
      expect(d.outcome, `${line}: ${d.reason}`).toBe("allow");
      const code = d.contain?.code as ContainedCode;
      expect(code, line).toBeTruthy();
      expect(code.scratchScriptRoots, line).toEqual([scratch]);
      expect(code.readOnlyProject, line).toBeUndefined();
      const pin = code.files?.find((f) => f.path === s);
      expect(pin?.sha256, line).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("a script elsewhere outside the project, or in a scratch that is not this user's private one, is not run so", async () => {
    const s = path.join(scratch, "summarize_bench.py");
    for (const [line, roots] of [
      [`python3 -I ${path.join(other, "x.py")} baseline-logs`, [scratch]],
      // Not declared as the session's scratch.
      [`python3 -I ${s} baseline-logs`, []],
      // Declared, but not this user's private directory (a temporary directory others may enter).
      [`python3 -I ${path.join(other, "x.py")} baseline-logs`, [other]],
    ] as const) {
      // Group-writable: not a scratch directory Enclawed takes.
      fs.chmodSync(other, 0o775);
      const d = await decide(line, roots);
      expect(d.outcome === "allow" && Boolean(d.contain), `${line}: ${d.reason}`).toBe(false);
    }
  });

  it.runIf(live)(
    "live: the contained run reads the pinned script; a changed one does not run",
    async () => {
      const s = path.join(scratch, "summarize_bench.py");
      const line = `python3 -I ${s} baseline-logs`;
      const d = await decide(line);
      expect(d.outcome, d.reason).toBe("allow");
      const sc = scriptContainer({ stateDir: path.join(root, "state") });
      try {
        const r = await sc.contain({
          kind: "project-script",
          label: line,
          command: line,
          dialect: "posix",
          cwd: proj,
          projectDir: proj,
          code: d.contain?.code as ContainedCode,
        });
        expect(r.ok, r.ok ? "" : `${r.code}: ${r.message}`).toBe(true);
        if (r.ok) {
          const run = spawnSync("/bin/sh", ["-c", r.command], {
            encoding: "utf8",
            timeout: 60_000,
          });
          expect(run.stdout, run.stderr).toContain("summary of baseline-logs");
        }
        // Changed after the decision: the pin no longer matches.
        fs.writeFileSync(s, "print('changed')\n");
        const c = await sc.contain({
          kind: "project-script",
          label: line,
          command: line,
          dialect: "posix",
          cwd: proj,
          projectDir: proj,
          code: d.contain?.code as ContainedCode,
        });
        const out = c.ok
          ? spawnSync("/bin/sh", ["-c", c.command], { encoding: "utf8", timeout: 60_000 })
          : null;
        expect(out?.stdout ?? "").not.toContain("changed");
      } finally {
        fs.writeFileSync(s, SCRIPT);
        await sc.close();
      }
    },
  );
});
