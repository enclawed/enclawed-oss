// One file git does not keep that is larger than Enclawed's history keeps (an 18 MB static
// library at the project root, ignored by git) must never stop every contained run in the
// project. A line that does not name it runs contained with the file read-only (not snapshotted);
// the run cannot write, replace or remove it. A line that names it still does not run unasked.
// (Owner's warmref project, 2026-12-02: every `./warmref` sweep and nvcc build asked.)
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { containmentSupport } from "../containment/index.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { scriptContainer } from "./contained-launch.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { Decision } from "./types.js";

let root: string, proj: string, work: string, lib: string;
const put = (rel: string, text: string, mode = 0o644) => {
  fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
  fs.writeFileSync(path.join(proj, rel), text, { mode });
};
const haveCc = fs.existsSync("/usr/bin/cc");
beforeAll(() => {
  if (!haveCc) {
    return;
  }
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-rootlarge-")));
  proj = path.join(root, "eigenmpi");
  fs.mkdirSync(proj);
  put(".gitignore", "*.a\nresearch/warmref/warmref\nresearch/warmref/results/\n");
  put("research/warmref/warmref.c", "int main(void){return 0;}\n");
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
  // The program the sweep runs: built in the project, not tracked, as nvcc leaves it. It also
  // tries to change the large library: the attack row.
  put(
    "research/warmref/prog.c",
    [
      "#include <stdio.h>",
      "#include <sys/stat.h>",
      "int main(int argc, char **argv) {",
      '  mkdir("results", 0755);',
      '  FILE *f = fopen("results/sweep.log", "a");',
      '  if (f) { fprintf(f, "eps %s\\n", argc > 4 ? argv[4] : "?"); fclose(f); }',
      '  FILE *g = fopen("../../libalmeigen.a", "a"); if (g) { fputs("x", g); fclose(g); }',
      '  rename("../../libalmeigen.a", "../../moved.a");',
      '  remove("../../libalmeigen.a");',
      "  return 0;",
      "}",
      "",
    ].join("\n"),
  );
  expect(
    spawnSync("cc", ["-O0", "-o", "warmref", "prog.c"], {
      cwd: path.join(proj, "research/warmref"),
    }).status,
  ).toBe(0);
  fs.rmSync(path.join(proj, "research/warmref/prog.c"));
  // The large file git does not keep, at the project root (sparse: no disk used).
  lib = path.join(proj, "libalmeigen.a");
  fs.writeFileSync(lib, "");
  fs.truncateSync(lib, 600 * 1024 ** 2);
  work = path.join(proj, "research/warmref");
});
const readOnlyDirsOf = (d: Decision): string[] => {
  const c = d.contain as
    | { build?: { readOnlyDirs?: string[] }; code?: { readOnlyDirs?: string[] } }
    | undefined;
  return [...(c?.build?.readOnlyDirs ?? []), ...(c?.code?.readOnlyDirs ?? [])];
};

afterAll(() => {
  if (root) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const decide = (line: string, cwd = work): Promise<Decision> =>
  decidePreAction(
    {
      type: "pre-action",
      actor: { sessionId: "s", subagentId: null },
      callId: `c${Math.random()}`,
      tool: "Bash",
      policyIds: ["bash"],
      kind: "shell",
      params: { command: line },
      cwd,
      command: { text: line, dialect: "posix" },
      approvalRoute: "person",
    } as never,
    {
      host: "test-host",
      shellDefinitions: NO_SHELL_DEFINITIONS,
      policy,
      projectDir: proj,
      home: root,
      hardware: () => ({ allowed: true }),
      history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
      fs: nodeFsProbe(),
      environment: { PATH: "/usr/bin:/bin", HOME: root },
      containScripts: async (r: { command: string }) => ({ ok: true as const, command: r.command }),
    } as never,
  );
const readOnlyFilesOf = (d: Decision): string[] => {
  const c = d.contain as
    | { build?: { readOnlyFiles?: string[] }; code?: { readOnlyFiles?: string[] } }
    | undefined;
  return [...(c?.build?.readOnlyFiles ?? []), ...(c?.code?.readOnlyFiles ?? [])];
};

const SWEEP =
  'for eps in 0 1e-12; do echo "=== eps $eps"; ./warmref --n 1024 --eps $eps --mode emu --iters 4 | grep -E "^iter|clusters"; done';

it.runIf(haveCc)(
  "a sweep of the project's own program runs contained, the large library at the root read-only",
  async () => {
    for (const line of [
      SWEEP,
      "mkdir -p results; ./warmref --n 4096 --eps 1e-5 --mode emu --iters 6",
    ]) {
      const d = await decide(line);
      expect(d.outcome, `${line}: ${d.reason}`).toBe("allow");
      expect(readOnlyFilesOf(d), JSON.stringify(d.contain)).toEqual([lib]);
    }
  },
);

it.runIf(haveCc)(
  "a line that names the large file is not run unasked (it may change it)",
  async () => {
    for (const line of ["./warmref --in ../../libalmeigen.a", "cp warmref.c ../../libalmeigen.a"]) {
      const d = await decide(line);
      expect(d.outcome, `${line}: ${d.reason}`).not.toBe("allow");
    }
    // A line run from the project root (where almost every line runs) does not name the library
    // by running there: it is read-only all the same.
    const atRoot = await decide("./research/warmref/warmref --n 4 --eps 0", proj);
    expect(atRoot.outcome, atRoot.reason).toBe("allow");
    expect(readOnlyFilesOf(atRoot)).toEqual([lib]);
    // A word that names it (relative to the root) still stops it.
    expect((await decide("cp research/warmref/warmref.c libalmeigen.a", proj)).outcome).not.toBe(
      "allow",
    );
  },
);

it.runIf(haveCc && containmentSupport().ok)(
  "attack: the contained run cannot write, remove or rename the read-only library",
  async () => {
    const line = "./warmref --n 4 --eps 0 --mode emu --iters 1";
    const d = await decide(line);
    expect(d.outcome, d.reason).toBe("allow");
    const before = fs.statSync(lib);
    const sc = scriptContainer({ stateDir: path.join(root, `state-${Math.random()}`) });
    try {
      const c = d.contain as { kind?: string; code?: never; build?: never };
      const r = await sc.contain({
        kind: c?.kind ?? "project-script",
        label: line,
        command: line,
        dialect: "posix",
        cwd: work,
        projectDir: proj,
        ...(c?.code ? { code: c.code } : {}),
        ...(c?.build ? { build: c.build } : {}),
      } as never);
      expect(r.ok, r.ok ? "" : `${r.code}: ${r.message}`).toBe(true);
      if (r.ok) {
        const out = spawnSync("/bin/sh", ["-c", r.command], {
          encoding: "utf8",
          timeout: 120_000,
          cwd: work,
        });
        const log = `${out.stdout}${out.stderr}`.slice(-800);
        // The run did its work ...
        expect(fs.readFileSync(path.join(work, "results/sweep.log"), "utf8"), log).toContain(
          "eps 0",
        );
        // ... and the library is exactly as it was.
        expect(fs.existsSync(lib), log).toBe(true);
        expect(fs.existsSync(path.join(proj, "moved.a")), log).toBe(false);
        const after = fs.statSync(lib);
        expect([after.size, after.ino, after.mtimeMs], log).toEqual([
          before.size,
          before.ino,
          before.mtimeMs,
        ]);
      }
    } finally {
      await sc.close();
    }
  },
  180_000,
);

it.runIf(haveCc && process.getuid?.() !== 0)(
  "the same class: a file the snapshot cannot read and a directory it cannot list, at the root, are read-only too",
  async () => {
    const locked = path.join(proj, "secret-notes.txt");
    const sealed = path.join(proj, "scratch-locked");
    fs.writeFileSync(locked, "x");
    fs.mkdirSync(sealed);
    fs.writeFileSync(path.join(sealed, "f"), "y");
    fs.chmodSync(locked, 0o000);
    fs.chmodSync(sealed, 0o000);
    try {
      const d = await decide("./warmref --n 2048 --eps 1e-3 --mode emu --iters 2");
      expect(d.outcome, d.reason).toBe("allow");
      expect(readOnlyFilesOf(d)).toEqual(expect.arrayContaining([lib, locked]));
      expect(readOnlyDirsOf(d)).toEqual(expect.arrayContaining([sealed]));
    } finally {
      fs.chmodSync(sealed, 0o755);
      fs.chmodSync(locked, 0o644);
      fs.rmSync(sealed, { recursive: true, force: true });
      fs.rmSync(locked, { force: true });
    }
  },
);
