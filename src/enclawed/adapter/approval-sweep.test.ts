// "Always" for a parameter sweep of the project's own program (owner, 2026-12-02: every sweep
// asked again). The rule planned for a sweep line (a for loop over literal words, $var from a
// literal assignment of the line, NAME=VALUE before the program, redirections and a tee into
// the project) answers the same-shaped line with other values and other arguments. It never
// answers a program from PATH with other words, a variable that changes what code loads, a
// redirection or tee out of the project, or a line with one more part that needs a person.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { neutralEnv, rulesToSave, type PartDecider, type RememberMatch } from "./approval-parts.js";
import { rememberOfAskedCall, ruleAnswers, type TextDecider } from "./approval-rules-match.js";

let root: string, proj: string, work: string, out: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-sweep-")));
  proj = path.join(root, "eigenmpi");
  work = path.join(proj, "research/warmref");
  out = path.join(root, "outside");
  fs.mkdirSync(path.join(work, "results"), { recursive: true });
  fs.mkdirSync(out, { recursive: true });
  for (const p of ["warmref", "prog"]) {
    fs.writeFileSync(path.join(work, p), "\x7fELF", { mode: 0o755 });
  }
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

// The engine's decision of a part alone, stood in by program: the project's programs, mkdir,
// python, curl and tee need a person (a tee the engine could not keep history for); readers do not.
const decide: TextDecider & PartDecider = async (text: string) => {
  const prog = text.split(" ").find((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) ?? "";
  return ["grep", "tail", "head", "true", "echo"].includes(prog)
    ? { outcome: "allow", codes: ["read-only-command"] }
    : { outcome: "ask", codes: ["shell:command-not-allowlisted"] };
};

const planOf = (command: string, cwd = work) =>
  rememberOfAskedCall({
    call: { tool: "Bash", input: { command }, cwd },
    decide,
    home: root,
    env: { HOME: root, PATH: "/usr/bin:/bin" },
    zsh: false,
    projectDir: proj,
  });

/** Every rule an "always" of `saved` stores (project scope): does it answer every part of `later`? */
async function answers(saved: string, later: string, cwd = work): Promise<boolean> {
  const s = (await planOf(saved)).rule;
  expect(s, saved).not.toBeNull();
  const rules = rulesToSave(s as RememberMatch).map((match) => ({
    match,
    scope: "project",
    project: proj,
  }));
  const l = (await planOf(later, cwd)).rule;
  if (!l) {
    return false;
  }
  return rulesToSave(l as RememberMatch).every((one) =>
    rules.some((r) => ruleAnswers(r, one, proj)),
  );
}

const SWEEPS: readonly [string, string][] = [
  [
    `for m in emu ff; do ./warmref --n 4096 --mode $m --iters 4 | grep -E "^iter"; done`,
    `for m in emu ff dd; do ./warmref --n 16384 --mode $m | grep -E "^iter"; done`,
  ],
  [
    `for eps in 1e-5 1e-4; do ./warmref --eps $eps >> results/sweep.log 2>&1; done`,
    `for eps in 1e-3 1e-2 0.1; do ./warmref --eps $eps --n 8 >> results/sweep2.log 2>&1; done`,
  ],
  [
    `OMP_NUM_THREADS=8 ./prog --size 3; N=16; ./prog --n $N > out.txt`,
    `OMP_NUM_THREADS=32 ./prog --size 7; N=256; ./prog --n $N > results/out.txt`,
  ],
  [
    `mkdir -p results && { ./warmref --a 1; ./warmref --a 2; } 2>&1 | tee results/x.log | grep refinement`,
    `mkdir -p results && { ./warmref --a 5; ./warmref --b 6; } 2>&1 | tee -a results/y.log | grep refinement`,
  ],
];

describe("a sweep of the project's own program", () => {
  it("each owner line plans a rule that answers it with other literal values and other arguments", async () => {
    for (const [saved, later] of SWEEPS) {
      expect(await answers(saved, later), later).toBe(true);
      expect(await answers(saved, saved), saved).toBe(true);
    }
    // From another directory of the project, by another path to the same program.
    expect(
      await answers(
        SWEEPS[0][0],
        `for m in x; do research/warmref/warmref --mode $m | grep -E "^iter"; done`,
        proj,
      ),
    ).toBe(true);
  });

  it("the assignment is part of the rule; a tee into the project is a redirection of the parts it follows", async () => {
    const omp = (await planOf(SWEEPS[2][0])).rule;
    expect(omp?.kind === "parts" && omp.parts[0]).toMatchObject({
      kind: "shellpart",
      argv: ["./prog", "--size", "3"],
      env: { OMP_NUM_THREADS: "8" },
    });
    const tee = (await planOf(SWEEPS[3][0])).rule;
    expect(tee?.kind === "parts" && tee.parts.map((p) => [p.argv.join(" "), p.kind])).toEqual([
      ["mkdir -p results", "shellpart"],
      ["./warmref --a 1", "shellpart"],
      ["./warmref --a 2", "shellpart"],
    ]);
    expect(
      tee?.kind === "parts" && tee.parts.map((p) => (p.kind === "shellpart" ? p.writeDirs : [])),
    ).toEqual([0, 1, 2].map(() => [path.join(work, "results")]));
  });

  it("attack: a program from PATH with other words is not answered", async () => {
    const py = `for m in a b; do python run.py --mode $m; done`;
    expect(await answers(py, `for m in c d; do python run.py --mode $m; done`)).toBe(false);
    expect(await answers(py, `for m in a b; do python evil.py --mode $m; done`)).toBe(false);
    expect(await answers(py, py)).toBe(true);
  });

  it("attack: a variable that changes what code loads keeps the line once-only and never matches", async () => {
    for (const v of [
      "LD_PRELOAD=/x.so",
      "LD_LIBRARY_PATH=/x",
      "PATH=/x:/usr/bin",
      "PYTHONPATH=/x",
      "NODE_OPTIONS=--require=/x.js",
      "BASH_ENV=/x",
      "ENV=/x",
      "PERL5OPT=-Mx",
      "RUBYOPT=-rx",
      "LUA_INIT=@/x",
      "JAVA_TOOL_OPTIONS=-javaagent:/x",
      "GIT_DIR=/x",
      "OMP_TOOL_LIBRARIES=/x.so",
      "HTTPS_PROXY=http://x",
    ]) {
      const line = `${v} ./prog --size 3; N=16; ./prog --n $N > out.txt`;
      const r = await planOf(line);
      expect(r.rule, line).toBeNull();
      expect(await answers(SWEEPS[2][0], line), line).toBe(false);
    }
    expect((await planOf(`LD_PRELOAD=/x.so ./prog --size 3; true`)).noRule).toBe("loads");
    // An exported name of the same kind, too (the parse already refuses most).
    expect((await planOf(`export CLASSPATH=/x; ./prog; true`)).rule).toBeNull();
    // A rule's variables match by value only when every name is neutral.
    const part = (env: Record<string, string>) => ({
      kind: "shellpart" as const,
      tool: "Bash" as const,
      argv: ["./prog"],
      cwd: work,
      writeDirs: [],
      env,
    });
    const r = { match: part({ CLASSPATH: "/a" }), scope: "project", project: proj };
    expect(ruleAnswers(r, part({ CLASSPATH: "/b" }), proj)).toBe(false);
    expect(ruleAnswers(r, part({ CLASSPATH: "/a" }), proj)).toBe(true);
    const n = { match: part({ OMP_NUM_THREADS: "8" }), scope: "project", project: proj };
    expect(ruleAnswers(n, part({ OMP_NUM_THREADS: "4" }), proj)).toBe(true);
    expect(ruleAnswers(n, part({ OMP_NUM_THREADS: "4", LD_PRELOAD: "/x.so" }), proj)).toBe(false);
    expect(ruleAnswers(n, part({ MKL_NUM_THREADS: "4" }), proj)).toBe(false);
    expect([neutralEnv("OMP_NUM_THREADS", "8"), neutralEnv("LD_AUDIT", "/x")]).toEqual([
      true,
      false,
    ]);
  });

  it("attack: a redirection or tee out of the project is not answered", async () => {
    expect(
      await answers(
        SWEEPS[1][0],
        `for eps in 1e-3; do ./warmref --eps $eps >> ${out}/sweep.log 2>&1; done`,
      ),
    ).toBe(false);
    expect(
      await answers(
        SWEEPS[3][0],
        `mkdir -p results && { ./warmref --a 1; ./warmref --a 2; } 2>&1 | tee ${out}/x.log | grep refinement`,
      ),
    ).toBe(false);
    // A link inside the project that leads out is out of the project.
    fs.symlinkSync(path.join(out, "t.log"), path.join(work, "results/link.log"));
    expect(
      await answers(
        SWEEPS[3][0],
        `mkdir -p results && { ./warmref --a 1; } 2>&1 | tee results/link.log | grep refinement`,
      ),
    ).toBe(false);
  });

  it("attack: a line with one more part that needs a person is not answered", async () => {
    for (const [saved, later] of SWEEPS) {
      expect(await answers(saved, `${later}; curl https://example.invalid/x`), later).toBe(false);
    }
  });
});
