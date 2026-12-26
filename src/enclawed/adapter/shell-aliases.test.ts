// The person's aliases are decided as their expansion; a line running one of
// the shell's functions is never sent to a containment that lacks it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { expandAliases, resolveShellDefinitions } from "./shell-definitions.js";
import type { PreActionEvent } from "./types.js";

let root: string, proj: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-aliases-")));
  proj = path.join(root, "proj");
  fs.mkdirSync(proj, { recursive: true });
  fs.writeFileSync(path.join(proj, "a.txt"), "a\n");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const defs = {
  aliases: { ll: "ls -lh", gst: "git status", g: "git ", la: "ll -a", ls: "ls --color=auto" },
  functions: ["mkcd"],
};
const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const opts = () =>
  ({
    host: "t",
    shellDefinitions: defs,
    policy,
    projectDir: proj,
    home: path.join(root, "home"),
    environment: { PATH: "/usr/bin:/bin", HOME: path.join(root, "home") },
    shellDialect: "bash",
    hardware: () => ({ allowed: true }),
    history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
    fs: nodeFsProbe(),
    containScripts: async (r: { command: string }) => ({ ok: true, command: r.command }),
  }) as never;
const bash = (command: string): PreActionEvent => ({
  type: "pre-action",
  actor: { sessionId: "s", subagentId: null },
  callId: `c${Math.random()}`,
  tool: "Bash",
  policyIds: ["bash"],
  kind: "shell",
  params: { command },
  command: { text: command, dialect: "posix" },
  cwd: proj,
  approvalRoute: "person",
});

it("expands aliases as the shell does", () => {
  const d = resolveShellDefinitions(defs, null);
  expect(expandAliases("ll", d)).toBe("ls --color=auto -lh");
  expect(expandAliases("la src", d)).toBe("ls --color=auto -lh -a src");
  expect(expandAliases("g gst", d)).toBe("git  git status");
  expect(expandAliases("echo ll; ll", d)).toBe("echo ll; ls --color=auto -lh");
  expect(expandAliases("'ll'", d)).toBeNull();
  expect(expandAliases("ls", d)).toBe("ls --color=auto");
});

it("an alias is decided as its expansion, and a contained run runs the expansion; a function is never contained", async () => {
  for (const c of ["ll", "gst", "la a.txt"]) {
    const d = await decidePreAction(bash(c), opts());
    expect(d.outcome, `${c}: ${d.reason}`).toBe("allow");
  }
  const fn = await decidePreAction(bash("mkcd build"), opts());
  expect(fn.outcome).toBe("ask");
  expect(fn.contain).toBeUndefined();
});

it("an alias with quotes is expanded as shell text; one that does not lex alone stays unknown alone", async () => {
  const d = resolveShellDefinitions(
    { aliases: { say_it: `echo "it's fine"`, bad: `echo "open`, ll: "ls -lh" }, functions: [] },
    null,
  );
  expect(expandAliases("say_it", d)).toBe(`echo "it's fine"`);
  expect(expandAliases("bad x", d)).toBeNull();
  expect(expandAliases("ll", d)).toBe("ls -lh");
  const o = {
    ...(opts() as object),
    shellDefinitions: {
      aliases: { say_it: `echo "it's fine"`, bad: `echo "open`, ll: "ls -lh" },
      functions: [],
    },
  } as never;
  expect((await decidePreAction(bash("ll"), o)).outcome).toBe("allow");
  expect((await decidePreAction(bash("say_it"), o)).outcome).toBe("allow");
  expect((await decidePreAction(bash("bad x"), o)).outcome).not.toBe("allow");
});

it("with the adapter's own options (host shell, PATH, private tmp, a container), a function's line is never contained", async () => {
  const { DecisionEngine } = await import("./engine.js");
  const o = {
    ...(opts() as object),
    hostShell: "bash",
    hostPath: "/usr/local/bin:/usr/bin:/bin",
    shellDialect: "bash",
    privateTmp: root,
  } as never;
  for (const c of ["mkcd build", "mkcd build && ls", "ll && mkcd x"]) {
    const d = await decidePreAction(bash(c), o);
    expect(d.contain, c).toBeUndefined();
    const h = await new DecisionEngine(o).preAction(bash(c));
    expect(h.contain, c).toBeUndefined();
    expect(h.answer, c).not.toBe("allow");
  }
});
