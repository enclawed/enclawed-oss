// "always" for the project's own program (owner, 2026-12-02: a ./warmref sweep asked again for
// every new argument and directory): a rule of this project for a program given by its path to a
// file of the project answers that program with any arguments from any directory of the project.
// Everything else stays exact: a program from PATH, a rule for every project, a path outside the
// project (a link out included), other exported variables, redirections out of the project.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { describeMatch, ruleAnswers, shellMatch } from "./approval-rules-match.js";

let root: string, proj: string, work: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-projprog-")));
  proj = path.join(root, "eigenmpi");
  work = path.join(proj, "research/warmref");
  fs.mkdirSync(path.join(work, "results"), { recursive: true });
  fs.mkdirSync(path.join(proj, "other"), { recursive: true });
  fs.writeFileSync(path.join(work, "warmref"), "\x7fELF", { mode: 0o755 });
  fs.symlinkSync("/bin/sh", path.join(work, "escape"));
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const rule = (match: unknown, scope: "project" | "global" = "project") => ({
  match,
  scope,
  project: scope === "project" ? proj : null,
});
const part = (
  argv: string[],
  cwd: string,
  writeDirs: string[] = [],
  env: Record<string, string> = {},
) => ({
  kind: "shellpart" as const,
  tool: "Bash" as const,
  argv,
  cwd,
  writeDirs,
  env,
});

describe("a project rule for the project's own program", () => {
  it("answers it with any arguments, from any directory of the project", () => {
    const r = rule(shellMatch(["./warmref", "--n", "4096", "--eps", "1e-5"], work));
    expect(
      ruleAnswers(r, shellMatch(["./warmref", "--n", "16384", "--eps", "0"], work), proj),
    ).toBe(true);
    expect(ruleAnswers(r, shellMatch(["./warmref"], work), proj)).toBe(true);
    expect(
      ruleAnswers(r, shellMatch(["research/warmref/warmref", "--spec", "degen"], proj), proj),
    ).toBe(true);
    expect(
      ruleAnswers(r, shellMatch(["../research/warmref/warmref"], path.join(proj, "other")), proj),
    ).toBe(true);
  });

  it("a redirecting part: any arguments, redirections into the project, the same exported variables", () => {
    const r = rule(part(["./warmref", "--eps", "1e-6"], work, [path.join(work, "results")]));
    expect(
      ruleAnswers(
        r,
        part(["./warmref", "--eps", "1e-3"], work, [path.join(work, "results")]),
        proj,
      ),
    ).toBe(true);
    expect(
      ruleAnswers(r, part(["./warmref", "--eps", "1e-3"], work, [path.join(proj, "other")]), proj),
    ).toBe(true);
    // Out of the project, or other variables: exact only (no match).
    expect(ruleAnswers(r, part(["./warmref", "--eps", "1e-3"], work, [root]), proj)).toBe(false);
    expect(
      ruleAnswers(
        r,
        part(["./warmref", "--eps", "1e-3"], work, [path.join(work, "results")], {
          LD_PRELOAD: "/x.so",
        }),
        proj,
      ),
    ).toBe(false);
    // A part and a plain command are different kinds of rule.
    expect(ruleAnswers(r, shellMatch(["./warmref", "--eps", "1e-3"], work), proj)).toBe(false);
  });

  it("never: a program from PATH, a rule for every project, another project, a path out of the project", () => {
    expect(
      ruleAnswers(
        rule(shellMatch(["python", "a.py"], work)),
        shellMatch(["python", "b.py"], work),
        proj,
      ),
    ).toBe(false);
    expect(
      ruleAnswers(
        rule(shellMatch(["./warmref", "--n", "1"], work), "global"),
        shellMatch(["./warmref", "--n", "2"], work),
        proj,
      ),
    ).toBe(false);
    expect(
      ruleAnswers(
        rule(shellMatch(["./warmref", "--n", "1"], work)),
        shellMatch(["./warmref", "--n", "2"], work),
        root,
      ),
    ).toBe(false);
    // A link that leads out of the project (to /bin/sh) is not the project's program.
    expect(
      ruleAnswers(
        rule(shellMatch(["./escape", "-c", "true"], work)),
        shellMatch(["./escape", "-c", "id"], work),
        proj,
      ),
    ).toBe(false);
    // The exact words still answer as before.
    expect(
      ruleAnswers(
        rule(shellMatch(["python", "a.py"], work)),
        shellMatch(["python", "a.py"], work),
        proj,
      ),
    ).toBe(true);
  });

  it("the prompt says so, and says exactly what a program outside the project matches", () => {
    expect(describeMatch(shellMatch(["./warmref", "--n", "1"], work), proj)).toMatch(
      /^"\.\/warmref" \(.*research\/warmref\/warmref\) with any arguments, from any directory of this project \(for every project: exactly /,
    );
    // A virtual environment's python outside the project: matched exactly (sameProjectProgram),
    // never described as any arguments (owner's session, 2026-12-02).
    const venvPy = path.join(root, "venvs/x/bin/python");
    fs.mkdirSync(path.dirname(venvPy), { recursive: true });
    fs.writeFileSync(venvPy, "", { mode: 0o755 });
    const outside = describeMatch(shellMatch([venvPy, "-c", "print(1)"], work), proj);
    expect(outside).not.toMatch(/any arguments/);
    expect(outside).toMatch(/exactly/);
    // Without the project at hand: conditional, never broader than the matcher.
    expect(describeMatch(shellMatch([venvPy, "-c", "print(1)"], work))).toMatch(
      /while that path is a file of this project; otherwise, and for every project, exactly/,
    );
  });
});
