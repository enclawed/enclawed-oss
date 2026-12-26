// Host read-only CLI forms (EngineOptions.hostReadOnlyCommands): exact
// argument vectors as before, and version-1 form specs with typed option
// values. Checked at the matcher and at the classifier (the engine row,
// with the program-path check, is in ./git-writes.test.ts).
import { describe, expect, it } from "vitest";
import {
  matchesHostForm,
  type FormContext,
  type HostReadOnlyCommand,
} from "./host-readonly-forms.js";
import { classifyCompound } from "./shell-readonly.js";

const proj = "/work/proj";
const ctx: FormContext = { cwd: proj, projectDir: proj };
const history: HostReadOnlyCommand = {
  v: 1,
  words: ["ecwctl", "history", "list"],
  options: {
    "--path": { type: "project-path" },
    "--limit": { type: "positive-integer" },
    "--format": { type: "enum", values: ["text", "json"] },
  },
  flags: ["--all"],
};
const m = (argv: string[], c = ctx, f: HostReadOnlyCommand = history) =>
  matchesHostForm(f, argv, c);
const words = (s: string) => s.split(" ");

describe("form specs (v1)", () => {
  it("matches the fixed words with typed options, in any order, each once", () => {
    for (const s of [
      "ecwctl history list",
      "ecwctl history list --path src/gpu/device.cu --limit 5",
      "ecwctl history list --limit=5 --path=src/gpu/device.cu",
      "ecwctl history list --format json --all",
      "ecwctl history list --path . --limit 999999999",
      `ecwctl history list --path ${proj}/src/a.c`,
    ]) {
      expect(m(words(s)), s).toBe(true);
    }
    // Relative to where the command runs.
    expect(
      m(words("ecwctl history list --path gpu/device.cu"), {
        cwd: `${proj}/src`,
        projectDir: proj,
      }),
    ).toBe(true);
  });

  it("refuses any other word, value, repetition or type", () => {
    for (const s of [
      "ecwctl history list --path /etc/passwd",
      "ecwctl history list --path ../other/x",
      "ecwctl history list --path ~/x",
      "ecwctl history list --path -x",
      "ecwctl history list --path",
      "ecwctl history list --limit 0",
      "ecwctl history list --limit 05",
      "ecwctl history list --limit -5",
      "ecwctl history list --limit 5x",
      "ecwctl history list --limit 1234567890",
      "ecwctl history list --limit 5 --limit 6",
      "ecwctl history list --limit=5 --limit 6",
      "ecwctl history list --format yaml",
      "ecwctl history list --all --all",
      "ecwctl history list --all=1",
      "ecwctl history list extra",
      "ecwctl history list --prune",
      "ecwctl history restore --path src/a.c",
      "ecwctl history",
      "ecwctl history list -- --path src",
      "ecwctl history list --path=",
    ]) {
      expect(m(words(s)), s).toBe(false);
    }
    // No project known: no path is inside it.
    expect(m(words("ecwctl history list --path src/a.c"), { cwd: proj, projectDir: null })).toBe(
      false,
    );
    // Opaque expansion markers and control characters are never values.
    expect(m(["ecwctl", "history", "list", "--path", "src/"])).toBe(false);
    expect(m(["ecwctl", "history", "list", "--path", "a\nb"])).toBe(false);
  });

  it("an unknown version, a malformed spec or an unknown value type matches nothing", () => {
    const bad = [
      { ...history, v: 2 },
      { v: 1, words: [] },
      { v: 1, words: ["ecwctl", ""] },
      { v: 1, words: ["ecwctl"], options: { path: { type: "project-path" } } },
      { v: 1, words: ["ecwctl"], options: { "--x": { type: "any" } } },
      { v: 1, words: ["ecwctl"], options: { "--x": { type: "enum" } } },
      { v: 1, words: ["ecwctl"], options: { "--x": { type: "positive-integer" } }, flags: ["--x"] },
    ] as unknown as HostReadOnlyCommand[];
    for (const f of bad) {
      const argv =
        f && (f as { words?: string[] }).words?.length ? ["ecwctl", "--x", "1"] : ["ecwctl"];
      expect(m(argv, ctx, f), JSON.stringify(f)).toBe(false);
    }
    expect(m(["ecwctl"], ctx, { ...history, v: 2 } as unknown as HostReadOnlyCommand)).toBe(false);
  });

  it("exact vectors keep working word for word", () => {
    expect(m(["mytool", "files"], ctx, ["mytool", "files"])).toBe(true);
    expect(m(["mytool", "files", "--json"], ctx, ["mytool", "files"])).toBe(false);
    expect(m(["mytool"], ctx, ["mytool", "files"])).toBe(false);
  });
});

describe("the classifier reads the forms", () => {
  const cls = (
    line: string,
    forms: HostReadOnlyCommand[] | null,
    projectDir: string | null = proj,
  ) =>
    classifyCompound(line, { cwd: proj, home: "/home/u", readOnlyArgv: forms, projectDir })
      .readOnly;
  it("a matching form is read-only, alone and in a line", () => {
    expect(cls("ecwctl history list --path src/gpu/device.cu --limit 5", [history])).toBe(true);
    expect(
      cls("ecwctl history list --path src/a.c | head -5 && git status --short", [history]),
    ).toBe(true);
    expect(cls("cd src && ecwctl history list --path gpu/a.c", [history])).toBe(true);
    expect(cls("mytool files", [["mytool", "files"], history])).toBe(true);
  });
  it("a value the line does not know, a glob, an assignment or no form is not", () => {
    for (const line of [
      "ecwctl history list --path $X",
      "ecwctl history list --path $(cat f)",
      "ecwctl history list --path src/*.cu",
      "X=1 ecwctl history list --path src/a.c",
      "ecwctl history list --path src/a.c > out.txt",
      "ecwctl history list --path /etc/shadow",
      "cd .. && ecwctl history list --path other/a.c",
    ]) {
      expect(cls(line, [history]), line).toBe(false);
    }
    expect(cls("ecwctl history list --path src/a.c", null)).toBe(false);
    expect(cls("ecwctl history list --path src/a.c", [history], null)).toBe(false);
  });
});

describe("the host's own program (form version 2)", () => {
  const own = { v: 2, words: ["ecwctl"], except: [["web"], ["panel"]] } as const;
  const ctx = { cwd: "/p", projectDir: "/p" };
  it("matches the program with any known words, but not an excepted subcommand", () => {
    expect(matchesHostForm(own, ["ecwctl", "doctor"], ctx)).toBe(true);
    expect(matchesHostForm(own, ["ecwctl", "files", "restore", "src/a.c"], ctx)).toBe(true);
    expect(matchesHostForm(own, ["ecwctl"], ctx)).toBe(true);
    expect(matchesHostForm(own, ["ecwctl", "web", "--lan"], ctx)).toBe(false);
    expect(matchesHostForm(own, ["ecwctl", "panel"], ctx)).toBe(false);
    expect(matchesHostForm(own, ["ecwctlx", "doctor"], ctx)).toBe(false);
    expect(matchesHostForm(own, ["sh", "ecwctl"], ctx)).toBe(false);
  });
  it("never with a word the line does not know (an opaque expansion)", () => {
    expect(matchesHostForm(own, ["ecwctl", ""], ctx)).toBe(false);
  });
});

describe("the host's own program, by an allowlist (red team round 1)", () => {
  const own = {
    v: 2,
    words: ["enclawed"],
    only: [["status"], ["auth", "status"], ["config", "get"]],
  } as const;
  const ctx = { cwd: "/p", projectDir: "/p" };
  it("only the listed subcommands, right after the program", () => {
    expect(matchesHostForm(own, ["enclawed", "status"], ctx)).toBe(true);
    expect(matchesHostForm(own, ["enclawed", "config", "get", "agents"], ctx)).toBe(true);
    expect(matchesHostForm(own, ["enclawed", "auth"], ctx)).toBe(false);
    expect(matchesHostForm(own, ["enclawed", "mcp", "show"], ctx)).toBe(false);
    expect(matchesHostForm(own, ["enclawed", "--profile", "default", "status"], ctx)).toBe(false);
    expect(matchesHostForm(own, ["enclawed", "clawbot", "qr"], ctx)).toBe(false);
    expect(matchesHostForm(own, ["enclawed"], ctx)).toBe(false);
  });
});
