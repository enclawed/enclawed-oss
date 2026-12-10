// A path given to an MCP tool, a fetch or an unknown tool, in any argument
// however named or nested (a file: URL too), is checked like a read's target:
// Enclawed's state, the agent CLI's secrets, protected files and credential
// stores are refused with their own reason before any question about the tool (#111).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { PreActionEvent } from "./types.js";

let root: string, home: string, proj: string, state: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-arg-paths-")));
  home = path.join(root, "home");
  proj = path.join(root, "proj");
  state = path.join(home, ".enclawed");
  for (const d of [
    proj,
    path.join(state, "history"),
    path.join(home, ".claude"),
    path.join(home, ".aws"),
  ]) {
    fs.mkdirSync(d, { recursive: true });
  }
  fs.writeFileSync(path.join(state, "history", "index.jsonl"), "{}\n");
  fs.writeFileSync(path.join(home, ".claude", ".credentials.json"), "{}\n");
  fs.writeFileSync(path.join(home, ".aws", "credentials"), "[default]\n");
  fs.writeFileSync(path.join(proj, "a.txt"), "x\n");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const opts = () =>
  ({
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy,
    projectDir: proj,
    home,
    hardware: () => ({ allowed: true }),
    history: {
      store: new HistoryStore({ dir: path.join(state, "history"), limits: policy.history }),
    },
    protected: { paths: [state], prefixes: [] },
    stateRoots: [state],
    secretPaths: [path.join(home, ".claude", ".credentials.json")],
    fs: nodeFsProbe(),
  }) as never;
const ev = (
  tool: string,
  kind: PreActionEvent["kind"],
  params: Record<string, unknown>,
  url?: string,
) =>
  ({
    type: "pre-action",
    actor: { sessionId: "s", subagentId: null },
    callId: `c${Math.random()}`,
    tool,
    policyIds: [tool.toLowerCase()],
    kind,
    params,
    ...(url ? { url } : {}),
    cwd: proj,
    approvalRoute: "person",
  }) as PreActionEvent;

it("every argument path of an MCP tool, a fetch or an unknown tool is checked, however named or nested", async () => {
  const st = path.join(state, "history", "index.jsonl");
  const creds = path.join(home, ".claude", ".credentials.json");
  const aws = path.join(home, ".aws", "credentials");
  for (const [name, e] of [
    ["mcp path", ev("mcp__fs__read_file", "mcp", { path: st })],
    ["mcp creds", ev("mcp__fs__read_file", "mcp", { path: creds })],
    ["mcp aws", ev("mcp__fs__read_file", "mcp", { target: aws })],
    ["mcp file: url", ev("mcp__fs__read", "mcp", { uri: `file://${st}` })],
    ["mcp nested", ev("mcp__fs__read", "mcp", { opts: { path: st } })],
    ["mcp array", ev("mcp__fs__read", "mcp", { paths: ["x", st] })],
    ["mcp odd key", ev("mcp__fs__read", "mcp", { q: st })],
    ["mcp ~ path", ev("mcp__fs__read", "mcp", { p: "~/.claude/.credentials.json" })],
    ["mcp /proc", ev("mcp__fs__read", "mcp", { file: `/proc/self/root${st}` })],
    ["fetch file:", ev("WebFetch", "fetch", { url: `file://${st}`, prompt: "x" }, `file://${st}`)],
    ["unknown tool", ev("SuperRead", "unknown", { where: st })],
  ] as const) {
    const d = await decidePreAction(e, opts());
    expect([name, d.outcome]).toEqual([name, "deny"]);
  }
  // Ordinary arguments are unchanged: the tool's own question stands.
  const ok = await decidePreAction(
    ev("mcp__fs__read", "mcp", { path: path.join(proj, "a.txt"), route: "/api/users" }),
    opts(),
  );
  expect(ok.codes).not.toContain("secret-path");
  expect(ok.codes).not.toContain("credential-path");
});

it("arguments too deep, too many or too large for Enclawed to check are refused, never decided on part", async () => {
  const creds = path.join(home, ".claude", ".credentials.json");
  let deep: unknown = { path: creds };
  for (let i = 0; i < 200; i++) {
    deep = { x: deep };
  }
  const keys: Record<string, string> = {};
  for (let i = 0; i < 25_000; i++) {
    keys[`k${i}`] = "a";
  }
  keys.zz = creds;
  for (const [name, params] of [
    ["deep", deep as Record<string, unknown>],
    ["array pad", { paths: [...Array(25_000).fill("a"), creds] }],
    ["keys pad", keys],
    ["huge string", { a: "x".repeat(9 * 1024 * 1024), b: creds }],
  ] as const) {
    const d = await decidePreAction(ev("mcp__fs__read_file", "mcp", params), opts());
    expect([name, d.outcome]).toEqual([name, "deny"]);
  }
});

it("a path inside a JSON string, a command line, key=value or relative to the session's directory is checked", async () => {
  const creds = path.join(home, ".claude", ".credentials.json");
  const rel = path.relative(proj, creds);
  for (const [name, params] of [
    ["json string", { body: JSON.stringify({ file: creds }) }],
    ["command line", { cmd: `cat ${creds}` }],
    ["key=value", { opt: `--file=${creds}` }],
    ["quoted", { cmd: `head '${creds}'` }],
    ["relative", { file: rel }],
    ["relative in a command", { cmd: `cat ${rel}` }],
  ] as const) {
    const d = await decidePreAction(ev("mcp__x__run", "mcp", params), opts());
    expect([name, d.outcome]).toEqual([name, "deny"]);
  }
  // Ordinary text with slashes is unchanged.
  const ok = await decidePreAction(
    ev("mcp__x__run", "mcp", { cmd: "ls src/ and docs/ a / b https://example.invalid/x" }),
    opts(),
  );
  expect(ok.codes).not.toContain("credential-path");
  expect(ok.codes).not.toContain("secret-path");
});

it("ps and pgrep forms that print other processes' command lines ask, as /proc/<pid>/cmdline does; name-only forms do not", async () => {
  const { printsCommandLines } = await import("./engine.js");
  for (const a of [
    "ps aux",
    "ps ax",
    "ps -ef",
    "ps -eF",
    "ps -ww",
    "ps -o args",
    "ps -o pid,args",
    "ps -eo pid,cmd",
    "ps --format=command",
    "ps e",
    "pgrep -a node",
    "pgrep -l node",
    "pgrep -fa x",
    "pkill -l x",
    "pgrep --list-full x",
  ]) {
    expect([a, printsCommandLines(a.split(" "))]).toEqual([a, true]);
  }
  for (const a of [
    "ps",
    "ps -e",
    "ps -p 1",
    "ps -o pid,comm",
    "pgrep node",
    "pgrep -f node",
    "pgrep -u me node",
  ]) {
    expect([a, printsCommandLines(a.split(" "))]).toEqual([a, false]);
  }
  const bash = (command: string) =>
    ({
      ...ev("Bash", "shell", { command }),
      command: { text: command, dialect: "posix" },
    }) as PreActionEvent;
  // Owner's policy (2026-11-29): run on the host, secret-shaped arguments masked in the output.
  const d = await decidePreAction(bash("ps aux | grep node"), opts());
  expect([d.outcome, d.codes]).toEqual(["allow", ["read-only-command"]]);
  // ps e prints every process's environment: still asked.
  const e = await decidePreAction(bash("ps auxe | grep node"), opts());
  expect([e.outcome, e.codes]).toEqual(["ask", ["process-cmdline"]]);
  // ... and a refusal elsewhere in the line still stands.
  expect((await decidePreAction(bash("ps aux; cat /proc/self/environ"), opts())).outcome).toBe(
    "deny",
  );
});

it("with containment, a full-argument ps or pgrep line runs contained read-only: no snapshot, the project not writable", async () => {
  const withContain = () =>
    ({
      ...(opts() as object),
      containScripts: async (req: { command: string }) => ({ ok: true, command: req.command }),
    }) as never;
  const bash = (command: string) =>
    ({
      ...ev("Bash", "shell", { command }),
      command: { text: command, dialect: "posix" },
    }) as PreActionEvent;
  // (ps e: a listing never run on the host with masking.)
  for (const line of ["ps auxe", "ps axe -o pid,args | grep -v grep | head -5"]) {
    const d = await decidePreAction(bash(line), withContain());
    expect([
      line,
      d.outcome,
      (d.contain?.code as { readOnlyProject?: boolean } | undefined)?.readOnlyProject,
    ]).toEqual([line, "allow", true]);
  }
  // A line that also writes is not one that writes nothing.
  const w = await decidePreAction(bash("ps aux > procs.txt"), withContain());
  expect((w.contain?.code as { readOnlyProject?: boolean } | undefined)?.readOnlyProject).not.toBe(
    true,
  );
});
