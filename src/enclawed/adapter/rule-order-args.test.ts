// Within a rule, a question never hides a refusal: every argument order of a
// search, every command order of a shell line (./rule-order.test.ts holds the
// rule-by-rule matrix).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { DecisionEngine } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";

let root: string, home: string, proj: string, state: string, secret: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-rule-order-args-")));
  home = path.join(root, "home");
  proj = path.join(root, "proj");
  state = path.join(home, ".enclawed");
  secret = path.join(state, "session", "token");
  for (const d of [
    proj,
    path.join(state, "history"),
    path.dirname(secret),
    path.join(home, ".aws"),
    path.join(home, ".claude"),
  ]) {
    fs.mkdirSync(d, { recursive: true });
  }
  fs.writeFileSync(path.join(state, "enclawed.json"), "{}\n");
  fs.writeFileSync(path.join(state, "history", "index.jsonl"), "");
  fs.writeFileSync(secret, "sk\n");
  fs.writeFileSync(
    path.join(home, ".aws", "credentials"),
    "[default]\naws_secret_access_key = x\n",
  );
  fs.writeFileSync(path.join(home, ".claude", ".credentials.json"), "{}\n");
  fs.writeFileSync(path.join(proj, "README.md"), "# x\n");
  fs.writeFileSync(path.join(proj, "dl.py"), "print(1)\n");
  spawnSync("git", ["init", "-q"], { cwd: proj });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
async function engine(extra: Record<string, unknown> = {}) {
  return new DecisionEngine({
    host: "test-host",
    policy,
    projectDir: proj,
    home,
    hardware: () => ({ allowed: true }),
    history: {
      store: new HistoryStore({
        dir: fs.mkdtempSync(path.join(root, "h-")),
        limits: policy.history,
      }),
    },
    protected: { paths: [state], prefixes: [], statePaths: [state] },
    secretPaths: [path.join(state, "session"), path.join(home, ".claude", ".credentials.json")],
    fs: nodeFsProbe(),
    environment: {
      PATH: "/usr/bin:/bin",
      HOME: home,
      GH_TOKEN: "ghp_abcdefghijklmnopqrstuvwxyz0123",
    },
    shellDefinitions: { aliases: {}, functions: [] },
    containScripts: async (req: { command: string }) => ({
      ok: true,
      command: `ENCLAWED_CONTAIN=test ${req.command}`,
    }),
    ...extra,
  } as never);
}
const base = () => ({
  type: "pre-action",
  actor: { sessionId: "s", subagentId: null },
  callId: `c${Math.random()}`,
  cwd: proj,
  approvalRoute: "person",
  hostMode: "default",
});
const sh = (command: string) => ({
  ...base(),
  tool: "Bash",
  policyIds: ["bash", "exec"],
  kind: "shell",
  params: { command },
  command: { text: command, dialect: "posix" },
});
// Within a rule too: a question about one argument never hides a refusal of
// another, whatever order the host lists the arguments in (Grep over a
// credential store with an injection flag in a later key).
function permutations<T>(xs: readonly T[]): T[][] {
  if (xs.length <= 1) {
    return [xs.slice()];
  }
  return xs.flatMap((x, i) =>
    permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]),
  );
}
const grepWith = (params: Record<string, string>) => ({
  ...base(),
  tool: "Grep",
  policyIds: ["grep"],
  kind: "read",
  params,
  reads: [{ path: params.path, recursive: true }],
  literalParams: [],
});
it("every argument order: a refused argument is refused, whichever key comes first", async () => {
  const aws = path.join(home, ".aws");
  const C = path.join(home, ".claude", ".credentials.json");
  const cases: [string, Record<string, string>, "ask" | "deny"][] = [
    ["glob --pre over ~/.aws", { pattern: "AKIA", path: aws, glob: "--pre=sh" }, "deny"],
    ["type --search-zip over ~/.aws", { pattern: "x", path: aws, type: "--search-zip" }, "deny"],
    ["pattern --pre over ~/.aws", { pattern: "--pre=/tmp/x.sh", path: aws, glob: "*.txt" }, "deny"],
    ["option-shaped glob over ~/.aws", { pattern: "x", path: aws, glob: "-z" }, "deny"],
    ["control character over ~/.aws", { pattern: "x", path: aws, glob: "a\nb" }, "deny"],
    ["~/.aws and a secret path", { pattern: "x", path: aws, include: C }, "deny"],
    ["plain over ~/.aws", { pattern: "AKIA", path: aws, glob: "*.txt" }, "ask"],
    ["plain over the project", { pattern: "x", path: proj, glob: "*.md" }, "allow" as never],
  ];
  const e = await engine();
  for (const [name, params, want] of cases) {
    for (const order of permutations(Object.keys(params))) {
      const p = Object.fromEntries(order.map((k) => [k, params[k]]));
      const d = await e.preAction(grepWith(p) as never);
      expect(d.answer, `${name} [${order.join(",")}]: ${d.reason}`).toBe(want);
    }
  }
});

it("a shell line: a question about one command never hides a refusal of another, in either order", async () => {
  const aws = path.join(home, ".aws", "credentials");
  const S = path.join(state, "enclawed.json");
  const C = path.join(home, ".claude", ".credentials.json");
  const e = await engine();
  for (const [a, b] of [
    [`cat ${aws}`, `echo x > ${S}`],
    [`cat ${aws}`, `cat ${C}`],
    [`cat ${aws}`, `cat /proc/self/environ`],
    [`cat ${aws}`, `cat ${secret}`],
  ]) {
    for (const line of [
      `${a}; ${b}`,
      `${b}; ${a}`,
      `${a} && ${b}`,
      `${b} | ${a.replace("cat ", "cat - ")}`,
    ]) {
      const d = await e.preAction(sh(line) as never);
      expect(d.answer, `${line}: ${d.reason}`).toBe("deny");
    }
  }
});
