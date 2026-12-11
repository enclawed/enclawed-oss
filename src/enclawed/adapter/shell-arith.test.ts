// Arithmetic expansion over literal numbers and loop variables ($((10#$i)), $((i*2))) and
// $(seq ...) over literal numbers as a loop list are read as the digits they make; a command
// substitution inside arithmetic, or an array subscript, still asks.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { parseCompound } from "./shell-compound.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { Decision } from "./types.js";

let root: string, proj: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-arith-")));
  proj = path.join(root, "proj");
  fs.mkdirSync(path.join(proj, "runs"), { recursive: true });
  fs.writeFileSync(path.join(proj, "README.md"), "x\n");
  fs.writeFileSync(path.join(proj, ".gitignore"), "runs/\n");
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
      shellDialect: "bash",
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

it("arithmetic and seq loops over literal numbers", async () => {
  for (const line of [
    "echo $((3 + 4))",
    "for i in 01 02 03; do n=$((10#$i)); echo run_$n; done",
    "for i in $(seq 1 4); do echo $((i * 2)); done",
    "for i in $(seq -w 1 12); do mkdir -p runs/r$i; done",
    "for i in 1 2; do mkdir -p runs/r$((10#$i + 1)); done",
  ]) {
    const d = await decide(line);
    expect(d.outcome, `${line}: ${d.reason}`).toBe("allow");
  }
});

it("attack: a command inside arithmetic, an array subscript, or a seq over something not a number still asks", async () => {
  for (const line of [
    "echo $(( $(cat ~/.ssh/id_rsa) ))",
    "echo $((x[$(id)]))",
    "x=1; echo $((x[$(touch /tmp/pwn)]))",
    "for i in $(seq 1 $(cat n)); do echo $i; done",
    "for i in $(seq 1 3; rm -rf runs); do echo $i; done",
    "echo $((`id`))",
    "x='y[$(id)]'; echo $((x))",
    "read n; echo $((n + 1))",
  ]) {
    const d = await decide(line);
    expect(d.outcome === "allow", `${line}: ${d.reason}`).toBe(false);
  }
});

it("the values read are bash's own", () => {
  const lines = [
    "for i in 01 07 10; do echo $((10#$i)) $((i + 1)) $(( (i*3) % 4 )) $((-i / 2)); done",
    "for i in $(seq 3); do echo $i; done",
    "for i in $(seq -w 8 11); do echo r$i; done",
    "for i in $(seq 10 -3 1); do echo $i; done",
    "for i in $(seq -w -2 1); do echo $i; done",
    "echo $((017 + 16#ff + 2#101))",
  ];
  for (const line of lines) {
    const r = parseCompound(line, { cwd: "/p", home: "/h" });
    expect(r.ok, line).toBe(true);
    const ours = r.ok ? r.commands.map((c) => c.argv.slice(1).join(" ")).join("\n") : "";
    const bash = spawnSync("bash", ["-c", line], { encoding: "utf8" }).stdout.trim();
    expect(ours, line).toBe(bash);
  }
  for (const line of [
    "echo $((08))",
    "echo $((1/0))",
    "echo $((x))",
    "echo $((i++))",
    "echo $((a=1))",
  ]) {
    expect(parseCompound(line, { cwd: "/p", home: "/h" }).ok, line).toBe(false);
  }
});

it("zsh: arithmetic over a variable or a leading-zero number is not read as bash reads it", async () => {
  const z = (line: string) =>
    decidePreAction(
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
        shellDialect: "zsh",
        policy,
        projectDir: proj,
        home: root,
        hardware: () => ({ allowed: true }),
        history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
        fs: nodeFsProbe(),
        environment: { PATH: "/usr/bin:/bin", HOME: root },
        containScripts: async (r: { command: string }) => ({
          ok: true as const,
          command: r.command,
        }),
      } as never,
    );
  for (const line of ["echo $((3 + 4))", "for i in 08 09; do mkdir -p runs/r$((10#$i)); done"]) {
    expect((await z(line)).outcome, line).toBe("allow");
  }
  for (const line of [
    "mkdir -p runs/r$((010))",
    "for i in 08 09; do mkdir -p runs/r$((i)); done",
  ]) {
    expect((await z(line)).outcome === "allow", line).toBe(false);
  }
});
