// A file git does not keep that the snapshot cannot take right now (another run of the project
// is still writing it, or it cannot be read) must not stop every contained run in the project.
// A line that does not name it runs contained with the file read-only; a line that names it is
// still asked. (Owner's openmc_gpu, 2026-12-02: 30 replicas writing bench-runs/.../rNN/out.txt
// made an unrelated transport_timing run in another folder ask.)
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { prepareFsWriteHistory } from "../fs-reversibility.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { Decision } from "./types.js";

let root: string, proj: string, busy: string;
const haveCc = fs.existsSync("/usr/bin/cc");
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
  fs.writeFileSync(path.join(proj, rel), text);
};
beforeAll(() => {
  if (!haveCc) {
    return;
  }
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-busyfile-")));
  proj = path.join(root, "proj");
  fs.mkdirSync(proj);
  put(".gitignore", "bench/\nbin/\n");
  put("src/prog.c", "int main(void){return 0;}\n");
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
  fs.mkdirSync(path.join(proj, "bin"));
  expect(spawnSync("cc", ["-O0", "-o", "bin/timing", "src/prog.c"], { cwd: proj }).status).toBe(0);
  put("bench/medium/input.xml", "<x/>\n");
  put("bench/cpu_k20/r29/out.txt", "batch 1\n");
  busy = path.join(proj, "bench/cpu_k20/r29/out.txt");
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
// The history store as found while another run writes `busy`: that file cannot be snapshotted.
const decide = (line: string, cwd: string): Promise<Decision> =>
  decidePreAction(
    {
      type: "pre-action",
      actor: { sessionId: "s", subagentId: null },
      callId: `c${Math.random()}`,
      tool: "Bash",
      policyIds: ["bash"],
      kind: "shell",
      params: { command: line },
      cwd,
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
      history: {
        store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }),
        prepare: async (p: Parameters<typeof prepareFsWriteHistory>[0]) => {
          const out = await prepareFsWriteHistory(p);
          return {
            ...out,
            targets: out.targets.map((t) =>
              t.path === busy ? { ...t, reversible: false, code: "changed-while-read" } : t,
            ),
          } as typeof out;
        },
      },
      fs: nodeFsProbe(),
      environment: { PATH: "/usr/bin:/bin", HOME: root },
      containScripts: async (r: { command: string }) => ({ ok: true as const, command: r.command }),
    } as never,
  );
const readOnlyFilesOf = (d: Decision): string[] => {
  const c = d.contain as
    | { build?: { readOnlyFiles?: string[] }; code?: { readOnlyFiles?: string[] } }
    | undefined;
  return [...(c?.build?.readOnlyFiles ?? []), ...(c?.code?.readOnlyFiles ?? [])];
};

it.runIf(haveCc)(
  "a run in another folder runs contained, the file being written elsewhere read-only",
  async () => {
    const med = path.join(proj, "bench/medium");
    for (const [line, cwd] of [
      ["../../bin/timing 2 1 4000 5 2 2>&1 | grep -E 'gen|mean'", med],
      ["ls -l bin; cd bench/medium && ../../bin/timing 1 2>&1 | tail -3", proj],
    ] as const) {
      const d = await decide(line, cwd);
      expect(d.outcome, `${line}: ${d.reason}`).toBe("allow");
      expect(readOnlyFilesOf(d), JSON.stringify(d.contain)).toContain(busy);
    }
  },
);

it.runIf(haveCc)("a line that names the busy file, or its folder, is still asked", async () => {
  for (const [line, cwd] of [
    ["bin/timing > bench/cpu_k20/r29/out.txt", proj],
    ["bin/timing bench/cpu_k20/r29/out.txt", proj],
    ["cd bench/cpu_k20/r29 && ../../../bin/timing > out.txt", proj],
    ["bin/timing; rm -rf bench/cpu_k20", proj],
  ] as const) {
    const d = await decide(line, cwd);
    expect(d.outcome, `${line}: ${d.reason}`).not.toBe("allow");
  }
});
