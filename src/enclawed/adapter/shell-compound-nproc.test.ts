// `$(nproc)` and `$(getconf _NPROCESSORS_ONLN)` (owner, 2026-12-02: `make -j$(nproc)` was
// refused as a value not known): read as a digit string wherever a literal number word
// stands (the whole word, or glued to an option), so the line decides like the same line
// with `-j8`. Any other form, any other command in the substitution, or text after it stays
// a value not known.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { ruleAnswers, shellMatch } from "./approval-rules-match.js";
import { decidePreAction, type EngineOptions } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { OPAQUE_DIGITS, parseCompound } from "./shell-compound.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { PreActionEvent } from "./types.js";

let root: string, repo: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-nproc-")));
  repo = path.join(root, "proj");
  fs.mkdirSync(path.join(repo, "b"), { recursive: true });
  fs.writeFileSync(path.join(repo, "Makefile"), "all:\n\ttrue\n");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

let n = 0;
function opts(): EngineOptions {
  const policy = createPolicy({
    enforceAllowlists: false,
    maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  });
  return {
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy,
    projectDir: repo,
    home: root,
    hardware: () => ({ allowed: true }),
    history: {
      store: new HistoryStore({ dir: path.join(root, `hist-${n++}`), limits: policy.history }),
    },
    protected: { paths: [path.join(root, "state")], prefixes: [] },
    secretPaths: [path.join(root, "secret")],
    fs: nodeFsProbe(),
    environment: { HOME: root, PATH: "/usr/bin:/bin", TMPDIR: os.tmpdir() },
  };
}
const sh = (text: string): PreActionEvent => ({
  type: "pre-action",
  actor: { sessionId: "s", subagentId: null },
  callId: `c-${n++}`,
  tool: "Bash",
  policyIds: ["bash", "exec"],
  kind: "shell",
  params: { command: text },
  cwd: repo,
  command: { text, dialect: "posix" },
  approvalRoute: "person",
});
const decide = async (text: string) => {
  const d = await decidePreAction(sh(text), opts());
  return { outcome: d.outcome, codes: [...d.codes].toSorted(), contain: Boolean(d.contain) };
};
const ctx = () => ({ cwd: repo, home: root, env: { PATH: "/usr/bin:/bin" } });
const argvOf = (line: string) => {
  const r = parseCompound(line, ctx(), { fileRedirects: true });
  return r.ok ? r.commands.map((c) => c.argv.join(" ").replaceAll(OPAQUE_DIGITS, "N")) : r.code;
};

describe("a count of processors", () => {
  it("is read where a number word stands: the whole word, or glued to an option", () => {
    expect(argvOf("make -j$(nproc)")).toEqual(["nproc", "make -jN"]);
    expect(argvOf("cmake --build b -j $(nproc)")).toEqual(["nproc", "cmake --build b -j N"]);
    expect(argvOf("make --jobs=$(getconf _NPROCESSORS_ONLN)")).toEqual([
      "getconf _NPROCESSORS_ONLN",
      "make --jobs=N",
    ]);
    expect(argvOf('make -j"$(nproc)"')).toEqual(["nproc", "make -jN"]);
  });

  it("decides like the same line with -j8", async () => {
    for (const [line, same] of [
      ["make -j$(nproc)", "make -j8"],
      ["make -j $(nproc)", "make -j 8"],
      ["cmake --build b -j $(nproc)", "cmake --build b -j 8"],
      ["make -j$(getconf _NPROCESSORS_ONLN)", "make -j8"],
    ]) {
      const d = await decide(line);
      expect(d, line).toEqual(await decide(same));
      expect(d.codes, line).not.toContain("shell:shell-expansion");
    }
    // A remembered build line answers it (the job count is left out of the match).
    const rule = { match: shellMatch(["make", "-j8"], repo), scope: "project", project: repo };
    expect(ruleAnswers(rule, shellMatch(["make", `-j${OPAQUE_DIGITS}`], repo), repo)).toBe(true);
    // ... but a digit word elsewhere is never read as a literal number.
    const c = { match: shellMatch(["make", "-C", "8"], repo), scope: "project", project: repo };
    expect(ruleAnswers(c, shellMatch(["make", "-C", OPAQUE_DIGITS], repo), repo)).toBe(false);
  });

  it("attack: other commands, other forms, text after it, an assignment stay not known", async () => {
    for (const line of [
      "make -j$(nproc; id)",
      "make -j$(cat f)",
      "make -j$(nproc)x",
      "make -j$(nproc --all)",
      "make -j$(getconf -a)",
      "make -j$(nproc > f)",
      "make -jx$(nproc)",
      "N=$(nproc); make -j$N",
      "MAKEFLAGS=-j$(nproc) make",
      "make -j$(nproc)$(nproc)",
    ]) {
      expect(argvOf(line), line).toBe("shell-expansion");
      expect((await decide(line)).codes, line).toContain("shell:shell-expansion");
    }
  });

  it("attack: an entry that could be the count (or holds the marker) is not decided", async () => {
    fs.writeFileSync(path.join(repo, "12"), "x");
    try {
      expect((await decide("rm -f $(nproc)")).outcome).not.toBe("allow");
      expect((await decide("echo hi > $(nproc)")).outcome).not.toBe("allow");
    } finally {
      fs.rmSync(path.join(repo, "12"));
    }
    fs.writeFileSync(path.join(repo, OPAQUE_DIGITS), "precious");
    try {
      const d = await decidePreAction(sh(`echo hi > '${OPAQUE_DIGITS}'`), opts());
      expect(d.outcome).not.toBe("allow");
      expect(d.reason).toMatch(/could be it/);
    } finally {
      fs.rmSync(path.join(repo, OPAQUE_DIGITS));
    }
  });
});
