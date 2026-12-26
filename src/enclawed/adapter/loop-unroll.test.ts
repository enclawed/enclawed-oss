// A `for NAME in WORDS; do ...; done` over literal words is read pass by pass:
// NAME bound to each word, the POSIX trims and length of the line's own
// variables (${v%%:*}, ${v%:*}, ${v#*:}, ${v##*:}, ${#v}) computed exactly, and
// an assignment in a pass known for the rest of it. The owner's SIMD build
// loop then decides as its parts do (contained builds); a list or body the
// kit cannot read exactly keeps asking.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { lookupProgram } from "../containment/index.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { paramOp, parseCompound } from "./shell-compound.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { PreActionEvent } from "./types.js";

const usable = lookupProgram("cmake") !== null;
let root: string, proj: string, home: string;

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-loop-unroll-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(path.join(proj, "baseline-logs"), { recursive: true });
  fs.mkdirSync(home);
  fs.writeFileSync(
    path.join(proj, "CMakeLists.txt"),
    "cmake_minimum_required(VERSION 3.10)\nproject(x C)\nadd_executable(openmc a.c)\n",
  );
  fs.writeFileSync(path.join(proj, "a.c"), "int main(void){return 0;}\n");
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
function decide(line: string) {
  const ev: PreActionEvent = {
    type: "pre-action",
    actor: { sessionId: "s", subagentId: null },
    callId: `c-${Math.random()}`,
    tool: "Bash",
    policyIds: ["bash", "exec"],
    kind: "shell",
    params: { command: line },
    cwd: proj,
    command: { text: line, dialect: "posix" },
    approvalRoute: "person",
  };
  return decidePreAction(ev, {
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy,
    projectDir: proj,
    home,
    hardware: () => ({ allowed: true }),
    history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
    fs: nodeFsProbe(),
    environment: { PATH: "/usr/local/bin:/usr/bin:/bin", HOME: home },
    containScripts: async (req: { command: string }) => ({
      ok: true as const,
      command: req.command,
    }),
  } as never);
}
const parse = (line: string) =>
  parseCompound(
    line,
    { cwd: "/w/p", home: "/w/h", env: { HOME: "/w/h", PATH: "/usr/bin:/bin" } },
    { fileRedirects: true },
  );
const argvs = (line: string) => {
  const p = parse(line);
  return p.ok ? p.commands.map((c) => c.argv) : p.code;
};

describe("trims and length, as the shell computes them", () => {
  it("shortest and longest prefix and suffix; length", () => {
    const t = (op: "%" | "%%" | "#" | "##", pattern: string) =>
      paramOp("a:b:c", { kind: "trim", op, pattern });
    expect([t("%", ":*"), t("%%", ":*"), t("#", "*:"), t("##", "*:")]).toEqual([
      "a:b",
      "a",
      "b:c",
      "c",
    ]);
    expect(t("%", "x")).toBe("a:b:c");
    expect(paramOp("x86-64-v3", { kind: "trim", op: "#", pattern: "x86?" })).toBe("64-v3");
    expect(paramOp("héllo", { kind: "len" })).toBe("5");
  });

  it("a loop over literal words is read pass by pass", () => {
    expect(argvs("for v in a:x b:y; do b=s-${v%%:*}; echo $b ${v#*:} ${#v}; done")).toEqual([
      ["true"],
      ["echo", "s-a", "x", "3"],
      ["true"],
      ["echo", "s-b", "y", "3"],
    ]);
    // After the loop: the last pass's values.
    expect(argvs("for v in a b; do c=$v; done; echo $c $v")).toEqual([
      ["true"],
      ["true"],
      ["echo", "b", "b"],
    ]);
  });

  it("anything not computed exactly is not read", () => {
    for (const line of [
      // A pattern in the list, a substitution in it.
      "for v in *.c; do b=x-${v%.c}; echo $b; done",
      "for v in $(ls); do b=${v%%:*}; $b/bin/x; done",
      // A pass that may end early: the assignment has no one value.
      "for v in a b; do b=${v}; [ -f x ] && break; $b/bin/x; done",
      // A trim of a variable the line does not set; a class in the pattern.
      "echo ${HOME%%/*}",
      "for v in a; do echo ${v%[a]}; done",
      // An unquoted value with a blank.
      "for v in 'a b:c'; do echo ${v%%:*}; done",
      // The body changes PATH or IFS.
      "for v in a; do PATH=$v:$PATH; ls; done",
      "for v in a; do IFS=:; echo $v; done",
    ]) {
      const r = argvs(line);
      const ran = Array.isArray(r) ? r : [];
      // Not read, or read without running a program named by an unknown value.
      expect(
        typeof r === "string" || !ran.some((a) => a[0]?.includes("/bin/x")),
        `${line}: ${JSON.stringify(r)}`,
      ).toBe(true);
    }
    expect(typeof argvs("for v in a b; do b=${v}; [ -f x ] && break; $b/bin/x; done")).toBe(
      "string",
    );
    expect(typeof argvs("for v in *.c; do b=x-${v%.c}; $b/bin/x; done")).toBe("string");
  });
});

describe.skipIf(!usable)("the owner's SIMD build loop", () => {
  it("decides as its parts do: contained builds, no question", async () => {
    const line = `for v in v4:native v3:x86-64-v3 v2:x86-64-v2; do b=build-simd-\${v%%:*}; cmake -S . -B $b -DOPENMC_SIMD=\${v#*:} > baseline-logs/$b.log 2>&1 && cmake --build $b --parallel 32 >> baseline-logs/$b.log 2>&1; echo "$b exit=$? $($b/bin/openmc --version 2>&1 | grep SIMD)"; grep -E " error|error:" baseline-logs/$b.log | head -5; done`;
    const d = await decide(line);
    expect(d.outcome, d.reason).toBe("allow");
    expect(d.contain, d.reason).toBeTruthy();
  });

  it("a loop whose list or body cannot be read exactly still asks", async () => {
    for (const line of [
      `for v in $(ls); do cmake -S . -B build-$v; done`,
      `for v in v4 v3; do b=build-\${v}; PATH=$b:$PATH cmake -S . -B $b; done`,
      `for v in v4 v3; do IFS=-; b=build-\${v}; cmake -S . -B $b; done`,
    ]) {
      const d = await decide(line);
      expect(d.outcome, `${line}: ${d.reason}`).not.toBe("allow");
    }
  });
});
