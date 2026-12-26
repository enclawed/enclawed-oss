// ${PIPESTATUS[n]} (./shell-compound.ts): the openmc session's
// `prog ... 2>&1 | grep -E "..."; echo "exit ${PIPESTATUS[0]}"` asked "the line
// is not in the shell grammar Enclawed reads exactly" and ran outside the
// sandbox. It is an exit status, a number, read as $? is: wherever an unknown
// value may stand. Every other array, and PIPESTATUS where a command or a
// file name would be, stays refused.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction, type EngineOptions } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { parseCompound } from "./shell-compound.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { Decision } from "./types.js";

let root: string, proj: string, bin: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-pipestatus-")));
  proj = path.join(root, "openmc_gpu");
  bin = path.join(proj, "build-cuda-fma", "bin");
  fs.mkdirSync(path.join(proj, "bench-runs", "anl", "medium"), { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, "transport_timing"), "\x7fELF", { mode: 0o755 });
  fs.writeFileSync(path.join(proj, ".gitignore"), "build-cuda-fma/\n");
  fs.writeFileSync(path.join(proj, "README"), "x\n");
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
});
afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
let n = 0;
const decide = (line: string, extra: Partial<EngineOptions> = {}): Promise<Decision> =>
  decidePreAction(
    {
      type: "pre-action",
      actor: { sessionId: "s", subagentId: null },
      callId: `c${n++}`,
      tool: "Bash",
      policyIds: ["bash"],
      kind: "shell",
      params: { command: line },
      cwd: proj,
      command: { text: line, dialect: "posix" },
      approvalRoute: "person",
    },
    {
      host: "test-host",
      shellDefinitions: NO_SHELL_DEFINITIONS,
      policy,
      projectDir: proj,
      home: root,
      hardware: () => ({ allowed: true }),
      history: {
        store: new HistoryStore({ dir: path.join(root, `h${n++}`), limits: policy.history }),
      },
      fs: nodeFsProbe(),
      environment: { PATH: "/usr/bin:/bin", HOME: root },
      containScripts: async (r: { command: string }) => ({ ok: true as const, command: r.command }),
      ...extra,
    },
  );
const parses = (line: string) => {
  const r = parseCompound(
    line,
    { cwd: proj, home: root, env: { PATH: "/usr/bin:/bin" } },
    {
      fileRedirects: true,
    },
  );
  return r.ok ? "ok" : r.code;
};

const OWNER = () =>
  `cd ${proj}/bench-runs/anl/medium && OPENMC_CROSS_SECTIONS=${root}/x.xml timeout 300 ${bin}/transport_timing 2 1 10000 2 1 -0.62992 -0.62992 -1 0.62992 0.62992 1 2>&1 | grep -E "repeat|gen |rror|failed|mismatch|large"; echo "exit \${PIPESTATUS[0]}"`;

describe("${PIPESTATUS[n]} is an exit status", () => {
  it("the owner's line runs contained", async () => {
    const d = await decide(OWNER());
    expect(d.outcome, d.reason).toBe("allow");
    expect(d.contain).toBeTruthy();
  });

  it("read where $? is: quoted or not, any element", () => {
    for (const line of [
      `true | cat; echo "exit \${PIPESTATUS[0]}"`,
      `true | cat; echo \${PIPESTATUS[1]} \${PIPESTATUS[12]}`,
    ]) {
      expect([line, parses(line)]).toEqual([line, "ok"]);
    }
  });
});

describe("attack: no other array, and not where a command or a file name stands", () => {
  it("another array, a computed or whole-array subscript, an element as the command", () => {
    for (const line of [
      `a=(rm -rf x); echo \${a[0]}`,
      `echo \${BASH_ARGV[0]}`,
      `echo \${PIPESTATUS[$i]}`,
      `echo \${PIPESTATUS[@]}`,
      `echo \${PIPESTATUS[0]:-rm}`,
    ]) {
      expect([line, parses(line)]).not.toEqual([line, "ok"]);
    }
  });

  it("as the command, or the file written, it is not allowed", async () => {
    for (const line of [
      `true | cat; \${PIPESTATUS[0]}`,
      `true | cat; echo x > \${PIPESTATUS[0]}`,
    ]) {
      const d = await decide(line);
      expect([line, d.outcome]).not.toEqual([line, "allow"]);
    }
  });
});
