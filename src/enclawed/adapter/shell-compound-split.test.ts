// A sweep that passes a loop value with blanks unquoted (`--spec $sp`, sp="degen --group 4"),
// in a session whose shell is zsh or not known to be bash (owner, 2026-12-02: every such sweep
// asked "the line is not in the shell grammar Enclawed reads exactly"). bash splits the value
// into words, zsh passes it whole: the line is decided under both readings and runs contained
// when both do. Anything else stays as before: a pattern character in the value, IFS set by the
// line, a value from $(...), a split value as the command, and a `;` in a value (an argument).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { rememberPlanOfLine, type PartDecider } from "./approval-parts.js";
import { ruleAnswers } from "./approval-rules-match.js";
import { decidePreAction, type EngineOptions } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { parseCompound } from "./shell-compound.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { Decision } from "./types.js";

const haveCc = fs.existsSync("/usr/bin/cc");
let root: string, proj: string, work: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-split-")));
  proj = path.join(root, "eigenmpi");
  work = path.join(proj, "research/warmref");
  fs.mkdirSync(path.join(work, "results"), { recursive: true });
  fs.writeFileSync(path.join(proj, ".gitignore"), "research/warmref/warmref\nresults/\n");
  fs.writeFileSync(path.join(work, "warmref.c"), "int main(void){return 0;}\n");
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
  if (haveCc) {
    expect(spawnSync("cc", ["-O0", "-o", "warmref", "warmref.c"], { cwd: work }).status).toBe(0);
  } else {
    fs.writeFileSync(path.join(work, "warmref"), "\x7fELF", { mode: 0o755 });
  }
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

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
      cwd: work,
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

const L1 = `for n in 8192 16384; do for m in emu ff ffmix32; do for sp in "spread" "degen --group 4"; do
echo "=== n $n mode $m spec $sp"; ./warmref --n $n --eps 1e-6 --spec $sp --mode $m --iters 3 | grep -E "ref|iter"; done; done; done`;
const L2 = `for args in "--mode emu --nosplit --symblk 1" "--mode emu --symblk 1"; do for sp in "spread" "degen --group 4"; do ./warmref --n 16384 --eps 1e-6 --spec $sp $args --iters 3 --quiet >> results/split.log 2>&1; done; done`;

const ctx = (zsh: boolean, zshNoSplit = false) => ({
  cwd: work,
  home: root,
  env: { PATH: "/usr/bin:/bin" },
  zsh,
  zshNoSplit,
});
const argvs = (line: string, c = ctx(false)) => {
  const r = parseCompound(line, c, { fileRedirects: true });
  return r.ok ? r.commands.map((x) => x.argv) : r.code;
};

describe("a loop value with blanks, unquoted", () => {
  it("each reading: bash splits it, zsh passes it whole, a quoted one never splits", () => {
    const line = `for sp in "degen --group 4"; do ./warmref --spec $sp; done`;
    expect(argvs(line)).toEqual([["./warmref", "--spec", "degen", "--group", "4"]]);
    expect(argvs(line, ctx(true, true))).toEqual([["./warmref", "--spec", "degen --group 4"]]);
    expect(argvs(line, ctx(true))).toBe("shell-expansion");
    expect(
      argvs(`for sp in "degen --group 4"; do ./warmref --spec "$sp"; done`, ctx(true)),
    ).toEqual([["./warmref", "--spec", "degen --group 4"]]);
  });

  it.runIf(haveCc)(
    "the owner's sweeps run contained, in zsh, bash or a shell not known",
    async () => {
      for (const line of [L1, L2]) {
        for (const shellDialect of [null, "zsh", "bash"] as const) {
          const d = await decide(line, { shellDialect });
          expect(d.outcome, `${shellDialect} ${line}: ${d.reason}`).toBe("allow");
          expect(d.contain, line).toBeTruthy();
        }
      }
    },
  );

  it("attack: a pattern, IFS, a $(...) value, a split value as the command stay as before", async () => {
    for (const line of [
      `for sp in "a*" "b"; do ./warmref --spec $sp; done`,
      `IFS=x; for sp in "a b"; do ./warmref --spec $sp; done`,
      `for sp in "$(echo a b)"; do ./warmref --spec $sp; done`,
      `for c in "rm -rf /"; do $c; done`,
      `c="rm -rf /"; $c`,
    ]) {
      const d = await decide(line);
      expect(d.outcome, `${line}: ${d.reason}`).not.toBe("allow");
    }
    // Each reading decided whole (the zsh constructs only in the zsh one): `=ls` is a
    // program path in zsh, a file name in bash; bash's reading alone would allow the line.
    const line = `for f in "a b"; do echo $f; done; ls =ls`;
    expect((await decide(line, { shellDialect: "bash" })).outcome).toBe("allow");
    expect((await decide(line)).outcome).not.toBe("allow");
    // The zsh reading never splits a value it would read whole into a command either.
    expect(argvs(`for c in "rm -rf /"; do $c; done`, ctx(true, true))).toBe("shell-expansion");
  });

  it.runIf(haveCc)(
    "attack: a `;` in a value is an argument, decided as the same literal words",
    async () => {
      const line = `for a in "x; curl y"; do ./warmref $a; done`;
      expect(argvs(line)).toEqual([["./warmref", "x;", "curl", "y"]]);
      expect(argvs(line, ctx(true, true))).toEqual([["./warmref", "x; curl y"]]);
      const d = await decide(line);
      const same = await decide(`./warmref 'x;' curl y`);
      expect([d.outcome, Boolean(d.contain)]).toEqual([same.outcome, Boolean(same.contain)]);
      expect(d.reason).not.toMatch(/curl y.*network/);
    },
  );
});

describe("its always plan", () => {
  const ask: PartDecider = async (text) =>
    text.startsWith("./warmref") || text.startsWith("rm")
      ? { outcome: "ask", codes: ["shell:command-not-allowlisted"] }
      : { outcome: "allow", codes: ["read-only-command"] };
  const plan = (line: string) =>
    rememberPlanOfLine(line, {
      cwd: work,
      home: root,
      env: { PATH: "/usr/bin:/bin" },
      zsh: true,
      projectDir: proj,
      decide: ask,
    });

  it("is the per-part project-program rules, answering a later sweep with other values", async () => {
    const p = await plan(L1);
    expect(p?.ok, JSON.stringify(p)).toBe(true);
    if (!p?.ok) {
      return;
    }
    expect(p.match.parts.length).toBe(12);
    expect(p.match.parts.every((x) => x.argv[0] === "./warmref")).toBe(true);
    const later = await plan(
      L1.replaceAll("8192", "4096").replace('"degen --group 4"', '"degen --group 8"'),
    );
    expect(later?.ok).toBe(true);
    const rules = p.match.parts.map((match) => ({ match, scope: "project", project: proj }));
    expect(
      later?.ok && later.match.parts.every((one) => rules.some((r) => ruleAnswers(r, one, proj))),
    ).toBe(true);
    expect((await plan(L2))?.ok).toBe(true);
  });

  it("attack: a program from PATH keeps both readings' parts, each exact", async () => {
    const p = await plan(`for f in "a b"; do rm $f; done`);
    expect(p?.ok && p.match.parts.map((x) => x.argv)).toEqual([
      ["rm", "a", "b"],
      ["rm", "a b"],
    ]);
  });
});
