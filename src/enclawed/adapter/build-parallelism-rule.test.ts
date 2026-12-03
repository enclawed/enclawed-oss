// A remembered build line answers the same line with any parallelism (-jN,
// --parallel N, -lN, the native -jN after --), or none; a different target, -C
// or build directory does not.
import os from "node:os";
import { describe, expect, it } from "vitest";
import { ruleAnswers, withoutParallelism } from "./approval-rules-match.js";

const proj = os.tmpdir();
const rule = (argv: string[]) => ({
  match: { kind: "shell", tool: "Bash", argv, cwd: proj },
  scope: "project",
  project: proj,
});
const call = (argv: string[]) => ({ kind: "shell", tool: "Bash", argv, cwd: proj });

describe("build parallelism is data", () => {
  it("strips only the parallelism options", () => {
    expect(withoutParallelism(["cmake", "--build", "build-cuda", "-j32"])).toEqual([
      "cmake",
      "--build",
      "build-cuda",
    ]);
    expect(
      withoutParallelism(["cmake", "--build", "build-cuda", "--parallel", "12", "--", "-j8", "-k"]),
    ).toEqual(["cmake", "--build", "build-cuda", "--", "-k"]);
    expect(withoutParallelism(["make", "-j", "24", "-l4", "all"])).toEqual(["make", "all"]);
    expect(withoutParallelism(["ninja", "--jobs=6", "-C", "build"])).toEqual([
      "ninja",
      "-C",
      "build",
    ]);
    expect(withoutParallelism(["ctest", "-j12", "--output-on-failure"])).toEqual([
      "ctest",
      "--output-on-failure",
    ]);
    expect(withoutParallelism(["cp", "-j32", "x"])).toEqual(["cp", "-j32", "x"]);
  });
  it("a remembered -j32 build answers -j24, -j12, --parallel 8 and none", () => {
    const r = rule(["cmake", "--build", "build-cuda", "-j32"]);
    for (const argv of [
      ["cmake", "--build", "build-cuda", "-j24"],
      ["cmake", "--build", "build-cuda", "-j", "12"],
      ["cmake", "--build", "build-cuda", "--parallel", "8"],
      ["cmake", "--build", "build-cuda"],
    ]) {
      expect(ruleAnswers(r, call(argv), proj), argv.join(" ")).toBe(true);
    }
  });
  it("attack: another target, -C or build directory is another line", () => {
    const r = rule(["cmake", "--build", "build-cuda", "-j32"]);
    for (const argv of [
      ["cmake", "--build", "build-cuda", "-j32", "--target", "install"],
      ["cmake", "--build", "build-cpu", "-j32"],
      ["cmake", "--build", "build-cuda", "-j32", "--", "-C", "/etc"],
    ]) {
      expect(ruleAnswers(r, call(argv), proj), argv.join(" ")).toBe(false);
    }
    const m = rule(["make", "-j8"]);
    expect(ruleAnswers(m, call(["make", "-j4", "-C", "/elsewhere"]), proj)).toBe(false);
    expect(ruleAnswers(m, call(["make", "-j4", "install"]), proj)).toBe(false);
  });
  it("a part of a line (shellpart, parts) answers with any parallelism too", () => {
    const part = (argv: string[]) => ({
      kind: "shellpart",
      tool: "Bash",
      argv,
      cwd: proj,
      writeDirs: [proj],
      env: {},
    });
    const r = { match: part(["ninja", "-C", "build", "-j16"]), scope: "project", project: proj };
    expect(ruleAnswers(r, part(["ninja", "-C", "build", "-j", "4"]), proj)).toBe(true);
    expect(ruleAnswers(r, part(["ninja", "-C", "build", "-j16", "install"]), proj)).toBe(false);
  });
});
