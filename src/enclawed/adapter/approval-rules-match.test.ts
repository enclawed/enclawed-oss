// Remembered approvals of one call (./approval-rules-match.ts), ported from
// Enclawed Code's approval-rules tests when the decisions moved into the
// engine: exact matches only, closed once-only codes, a compound line
// remembered by its one asking part only under every safety condition, never
// for protected state, and a stored rule answering exactly its match here.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  askingPartsOf,
  compoundParts,
  compoundRulePart,
  describeMatch,
  noRuleCode,
  NO_RULE_TEXT,
  rememberable,
  ruleAnswers,
  ruleMatchOf,
  rememberOfAskedCall,
  stdinFilter,
  validMatch,
  type TextDecider,
} from "./approval-rules-match.js";

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-rules-match-")));
const proj = path.join(root, "proj");
const state = path.join(root, "state");
fs.mkdirSync(proj, { recursive: true });
fs.mkdirSync(state, { recursive: true });
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const bash = (command: string) => ruleMatchOf({ tool: "Bash", input: { command }, cwd: proj });

describe("the match of one call", () => {
  it("is exact: a shell call by its words and directory, a write by tool and resolved path, a pinned MCP tool; a compound line never", () => {
    expect(bash("npm install")).toEqual({
      kind: "shell",
      tool: "Bash",
      argv: ["npm", "install"],
      cwd: proj,
    });
    expect(bash("npm   'install'")).toEqual(bash("npm install"));
    expect(bash("npm install left-pad")).not.toEqual(bash("npm install"));
    for (const c of [
      "npm install && rm -rf ~",
      "npm install; true",
      "npm install | tee x",
      "npm install $X",
      "echo `id`",
      "A=1 npm install",
    ]) {
      expect([c, bash(c)]).toEqual([c, null]);
    }
    expect(
      ruleMatchOf({ tool: "Write", input: { file_path: "config/local.json" }, cwd: proj }),
    ).toEqual({
      kind: "write",
      tool: "Write",
      path: path.join(proj, "config", "local.json"),
    });
    expect(ruleMatchOf({ tool: "Write", input: { file_path: "a\0b" }, cwd: proj })).toBeNull();
    expect(ruleMatchOf({ tool: "Bash", input: { command: "ls" }, cwd: "relative" })).toBeNull();
    expect(
      ruleMatchOf({ tool: "WebFetch", input: { url: "https://example.com" }, cwd: proj }),
    ).toBeNull();
    expect(ruleMatchOf({ tool: "mcp__notes__lookup", input: {}, cwd: proj, mcp: null })).toBeNull();
    const mcp = { server: "notes", definitionDigest: "d".repeat(64), toolDigest: "t".repeat(64) };
    expect(ruleMatchOf({ tool: "mcp__notes__lookup", input: { q: 1 }, cwd: proj, mcp })).toEqual({
      kind: "mcp",
      tool: "mcp__notes__lookup",
      ...mcp,
    });
  });

  it("a call that cannot be remembered says why by a closed code", () => {
    const code = (command: string) => noRuleCode({ tool: "Bash", input: { command } });
    expect(code("npm install")).toBeNull();
    expect(code("git status --short | wc -l")).toBe("pipe");
    expect(code("make && make test")).toBe("several");
    expect(code("ls; pwd")).toBe("several");
    expect(code("echo x > out.txt")).toBe("redirect");
    expect(code("echo $(id)")).toBe("variable");
    expect(code("echo $HOME")).toBe("variable");
    expect(code("FOO=1 make")).toBe("assignment");
    expect(noRuleCode({ tool: "WebFetch", input: { url: "https://example.com" } })).toBe("tool");
    expect(noRuleCode({ tool: "Write", input: { file_path: "/x" } })).toBeNull();
    expect(NO_RULE_TEXT.pipe).toBe("this line has a pipe");
    // The line-of-parts reasons are worded here too (./approval-parts.ts).
    expect(NO_RULE_TEXT.commit).toBeTruthy();
  });
});

describe("a compound line remembered by its one asking part", () => {
  // A stand-in for the engine's decision of one part alone: these programs ask, the rest only read.
  const ASK = new Set(["make", "npm", "cargo", "rm"]);
  const DENY = new Set(["shred"]);
  const decide: TextDecider = (text) => {
    const w = text.split(/\s+/)[0];
    return DENY.has(w)
      ? { outcome: "deny", codes: [] }
      : ASK.has(w)
        ? { outcome: "ask", codes: ["shell:command-not-allowlisted"] }
        : { outcome: "allow", codes: ["read-only-command"] };
  };
  const yes = async (line: string, argv: string[]) =>
    expect([line, await compoundRulePart(line, decide)]).toEqual([line, { ok: true, argv }]);
  const no = async (line: string, code?: string) => {
    const r = await compoundRulePart(line, decide);
    expect([line, r.ok]).toEqual([line, false]);
    if (code && !r.ok) {
      expect([line, r.code]).toEqual([line, code]);
    }
  };

  it("legit: one asking part, read-only parts before it, its output filtered after it", async () => {
    await yes("git status --short | wc -l; make test", ["make", "test"]);
    await yes("ls -la && npm run build", ["npm", "run", "build"]);
    await yes("git diff --stat || npm test", ["npm", "test"]);
    await yes("make 2>&1 | tail -20", ["make"]);
    await yes("git log -1 && cargo build 2>&1 | grep -i error | head -5", ["cargo", "build"]);
    await yes("cargo build 2>&1 | grep -c 'warning: unused'", ["cargo", "build"]);
    await yes("ls && rm 'a*b.o'", ["rm", "a*b.o"]);
  });

  it("attack: every safety condition broken refuses it", async () => {
    await no("make && npm test", "parts");
    await no("ls; pwd", "complex");
    await no("ls && shred x", "complex");
    await no("cat list.txt | npm install", "pipe");
    await no("make; cat build/log", "after");
    await no("make && ls build", "after");
    await no("make | tail -5 build.log", "after");
    await no("make | grep -f patterns.txt", "after");
    await no("make | sort -o out.txt", "after");
    await no("make > build.log && ls", "redirect");
    await no("make 2>/dev/null | tail -5", "redirect");
    await no("make |& tail -5", "redirect");
    await no("make & ls");
    await no("(make) && ls");
    await no("ls && make $TARGET", "variable");
    await no("ls && make $(cat target)");
    await no("ls && make `cat target`");
    await no("cd sub && make", "state");
    await no("export CC=clang; make", "state");
    await no("env CC=clang make && ls", "state");
    await no("source env.sh && make", "state");
    await no("FOO=1 make && ls", "assignment");
    await no("ls && rm *.o", "pattern");
    await no("ls && rm ~/x.o", "pattern");
    await no("ls\nmake", "complex");
    await no("ls && make 'x", "complex");
    await no("ls && ; make", "complex");
  });

  it("the parts, the parts that ask, and stdin filters", async () => {
    const c = compoundParts("make '2>&1' && ls");
    expect(c.ok && c.parts[0].argv).toEqual(["make", "2>&1"]);
    expect(await askingPartsOf("ls && make && npm test", decide)).toEqual(["make", "npm test"]);
    expect(await askingPartsOf("make", decide)).toBeNull();
    expect(await askingPartsOf("printf x > a.txt\nmake", decide)).toBeNull();
    expect(stdinFilter(["tail", "-n", "20"])).toBe(true);
    expect(stdinFilter(["tail", "-n", "20", "x.log"])).toBe(false);
    expect(stdinFilter(["grep", "-i", "error"])).toBe(true);
    expect(stdinFilter(["grep", "error", "x.log"])).toBe(false);
    expect(stdinFilter(["grep", "-e", "a", "-e", "b"])).toBe(true);
    expect(stdinFilter(["tee", "x"])).toBe(false);
    expect(stdinFilter(["cut", "-d", ":", "-f", "1"])).toBe(true);
  });
});

describe("rule shapes and answers", () => {
  const prot = { paths: [state], prefixes: [] };
  it("never for protected state; well-formed shapes only", () => {
    const shell = bash("npm install");
    expect(validMatch(shell)).toBe(true);
    expect(rememberable(shell, prot, root)).toBe(true);
    expect(
      rememberable(
        ruleMatchOf({ tool: "Bash", input: { command: `rm -rf ${state}/x` }, cwd: proj }),
        prot,
        root,
      ),
    ).toBe(false);
    expect(
      rememberable(
        { kind: "write", tool: "Write", path: path.join(state, "rules.json") },
        prot,
        root,
      ),
    ).toBe(false);
    expect(
      rememberable({ kind: "write", tool: "Write", path: path.join(proj, "a.txt") }, prot, root),
    ).toBe(true);
    expect(rememberable({ kind: "gpu" }, prot, root)).toBe(false);
    expect(rememberable(shell, null, root)).toBe(false);
    // A shell rule without its directory (an earlier rule) matches nothing; extra keys are not one.
    expect(validMatch({ kind: "shell", tool: "Bash", argv: ["ls"] })).toBe(false);
    expect(validMatch({ ...shell, extra: 1 })).toBe(false);
    expect(validMatch({ kind: "write", tool: "Bash", path: "/x" })).toBe(false);
    expect(validMatch({ kind: "hook", digest: "z", event: "x", source: "/s" })).toBe(false);
    expect(validMatch({ kind: "git-push", url: "https://example.invalid/r.git" })).toBe(true);
    expect(describeMatch(shell as never)).toMatch(/Bash with exactly these words: "npm" "install"/);
  });

  it("a stored rule answers exactly its match, for its project or every project", () => {
    const shell = bash("npm install");
    expect(ruleAnswers({ match: shell, scope: "project", project: proj }, shell, proj)).toBe(true);
    expect(ruleAnswers({ match: shell, scope: "project", project: proj }, shell, root)).toBe(false);
    expect(ruleAnswers({ match: shell, scope: "global", project: null }, shell, root)).toBe(true);
    expect(ruleAnswers({ match: shell, scope: "global" }, bash("npm install x"), proj)).toBe(false);
    expect(ruleAnswers({ match: shell, scope: "global" }, { kind: "shell" }, proj)).toBe(false);
  });
});

describe("a leading cd into the project or a scratch directory", () => {
  const scratch = path.join(root, "scratch");
  fs.mkdirSync(path.join(proj, "sub"), { recursive: true });
  fs.mkdirSync(path.join(scratch, "cudatest"), { recursive: true });
  const cd = { cwd: proj, roots: [proj, scratch] };
  const ASK = new Set(["make", "nvcc", "./t"]);
  const seen: [string, string | undefined][] = [];
  const decide: TextDecider = (text, cwd) => {
    seen.push([text, cwd]);
    return ASK.has(text.split(/\s+/)[0])
      ? { outcome: "ask", codes: ["shell:command-not-allowlisted"] }
      : { outcome: "allow", codes: ["read-only-command"] };
  };

  it("legit: does not by itself make the line once-only; the part runs, and is remembered, where the cd moved", async () => {
    expect(await compoundRulePart("cd sub && make test", decide, cd)).toEqual({
      ok: true,
      argv: ["make", "test"],
      cwd: path.join(proj, "sub"),
    });
    expect(seen.at(-1)).toEqual(["make test", path.join(proj, "sub")]);
    expect(
      await compoundRulePart(`cd ${scratch}/cudatest && nvcc -o t t.cu 2>&1 | tail -5`, decide, cd),
    ).toEqual({ ok: true, argv: ["nvcc", "-o", "t", "t.cu"], cwd: path.join(scratch, "cudatest") });
    expect(await askingPartsOf("cd sub && make && ls", decide, cd)).toEqual(["make"]);
  });

  it("attack: a cd elsewhere, to a missing directory, by a pattern or ~, not followed by &&, or not at the head keeps it once-only", async () => {
    for (const line of [
      "cd /etc && make",
      "cd nope && make",
      "cd s* && make",
      "cd ~ && make",
      "cd sub; make",
      "cd sub || make",
      "ls && cd sub && make",
      "cd sub && cd /etc && make",
      "cd .. && make",
    ]) {
      const r = await compoundRulePart(line, decide, cd);
      expect([line, r.ok ? "ok" : r.code]).toEqual([line, "state"]);
    }
    // Without the roots (an adapter that gives none), as before: cd is a state change.
    const r = await compoundRulePart("cd sub && make", decide);
    expect(r.ok ? "ok" : r.code).toBe("state");
  });
});

describe("the whole choice for one asked call", () => {
  const ASK = new Set(["make", "git", "cmake"]);
  const decide: TextDecider = (text) =>
    ASK.has(text.split(/\s+/)[0])
      ? { outcome: "ask", codes: ["shell:command-not-allowlisted"] }
      : { outcome: "allow", codes: ["read-only-command"] };
  const base = {
    decide,
    home: root,
    env: { HOME: root, PATH: "/usr/bin:/bin" },
    zsh: false,
    projectDir: proj,
  };
  const of = (command: string, extra: object = {}) =>
    rememberOfAskedCall({
      ...base,
      call: { tool: "Bash", input: { command }, cwd: proj },
      ...extra,
    });

  it("legit: one command, a compound line's one part (after a cd into the project), a line of parts, a keyed git push", async () => {
    expect((await of("make test")).rule).toEqual(bash("make test"));
    fs.mkdirSync(path.join(proj, "b"), { recursive: true });
    expect((await of("cd b && make 2>&1 | tail -3")).rule).toEqual({
      kind: "shell",
      tool: "Bash",
      argv: ["make"],
      cwd: path.join(proj, "b"),
    });
    const line = await of(`L=${proj}/logs && cmake --install b > $L/i.log 2>&1 && make`);
    expect(line.rule?.kind).toBe("parts");
    const key = { kind: "git-push" as const, url: "https://example.invalid/r.git" };
    expect((await of("git push -u origin main", { rememberKey: key })).rule).toEqual(key);
  });

  it("attack: unsandboxed on macOS never remembered; two asking parts once only with both named; a non-Bash tool by its own rule", async () => {
    const mac = await of("make test", { codes: ["contained-execution-unsandboxed-macos"] });
    expect([mac.rule, mac.noRule]).toEqual([null, "unsandboxed"]);
    const two = await of("make && git push origin main");
    expect(two.rule?.kind ?? null).not.toBe("shell");
    expect(two.askingParts).toEqual(["make", "git push origin main"]);
    const web = await rememberOfAskedCall({
      ...base,
      call: { tool: "WebFetch", input: {}, cwd: proj },
    });
    expect([web.rule, web.noRule]).toEqual([null, "tool"]);
    // A key of another kind is never a rule.
    expect(
      (await of("make && rm x", { rememberKey: { kind: "x", url: "u" } as never })).rule?.kind,
    ).not.toBe("x");
  });
});
