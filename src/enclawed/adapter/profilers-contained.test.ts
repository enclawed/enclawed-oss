// A profiler, debugger or tracer of a program the line starts (perf record /
// stat, gdb --args, valgrind, strace, ltrace, time) runs contained when that
// program would: the tool's own output files are writes of the line, and a
// debugger or tracer keeps ptrace for the run's own descendants only (Yama
// ptrace_scope 1, its own pid namespace). Attaching to another process, a
// system-wide profile and the tools' own scripts or commands keep asking.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { containmentSupport, lookupProgram } from "../containment/index.js";
import { containedSeccompFilter } from "../containment/seccomp.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { profilerInner } from "./contained-exec.js";
import { scriptContainer } from "./contained-launch.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { ContainedCode, PreActionEvent } from "./types.js";

let root: string, proj: string, home: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-profilers-")));
  home = path.join(root, "home");
  proj = path.join(home, "og");
  fs.mkdirSync(path.join(proj, "bench-runs", "simd-v4", "pin_depleted"), { recursive: true });
  fs.mkdirSync(path.join(proj, "build-simd-v4", "bin"), { recursive: true });
  // The project's built program (a copy of a system binary stands in).
  fs.copyFileSync("/bin/true", path.join(proj, "build-simd-v4", "bin", "openmc"));
  fs.chmodSync(path.join(proj, "build-simd-v4", "bin", "openmc"), 0o755);
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  fs.writeFileSync(path.join(proj, ".gitignore"), "build-simd-v4/\nbench-runs/\n");
  git("add", "-A");
  git("commit", "-qm", "init");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
beforeAll(() => {
  // A program outside the project.
  fs.copyFileSync("/bin/true", path.join(root, "x"));
  fs.chmodSync(path.join(root, "x"), 0o755);
});

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
function decide(line: string, cwd = proj) {
  const ev: PreActionEvent = {
    type: "pre-action",
    actor: { sessionId: "s", subagentId: null },
    callId: `c-${Math.random()}`,
    tool: "Bash",
    policyIds: ["bash", "exec"],
    kind: "shell",
    params: { command: line },
    cwd,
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

describe("reading a profiler's command line", () => {
  it("the program it starts, its own files, whether it traces", () => {
    expect(
      profilerInner("perf", ["record", "-q", "-F", "1999", "-o", "p.data", "--", "./x", "-n", "4"]),
    ).toEqual({
      ok: true,
      inner: ["./x", "-n", "4"],
      writes: ["p.data"],
      traces: false,
    });
    expect(profilerInner("perf", ["stat", "-e", "cycles", "./x"])).toMatchObject({
      ok: true,
      inner: ["./x"],
    });
    expect(
      profilerInner("gdb", [
        "-q",
        "-batch",
        "-ex",
        "run",
        "-ex",
        "bt",
        "--args",
        "python",
        "-X",
        "faulthandler",
        "t.py",
      ]),
    ).toEqual({
      ok: true,
      inner: ["python", "-X", "faulthandler", "t.py"],
      writes: [],
      traces: true,
    });
    expect(profilerInner("strace", ["-f", "-o", "t.txt", "./x"])).toMatchObject({
      ok: true,
      traces: true,
      writes: ["t.txt"],
    });
    expect(profilerInner("valgrind", ["--tool=memcheck", "--log-file=v.log", "./x"])).toMatchObject(
      { ok: true, writes: ["v.log"] },
    );
    expect(profilerInner("time", ["-p", "./x"])).toMatchObject({ ok: true, inner: ["./x"] });
    expect(profilerInner("perf", ["report", "-i", "x"])).toBeNull();
    expect(profilerInner("ls", ["-l"])).toBeNull();
  });

  it("attaching, system-wide profiles, scripts and commands beyond run-and-print are refused", () => {
    for (const [prog, args] of [
      ["perf", ["record", "-a", "--", "./x"]],
      ["perf", ["record", "-p", "1"]],
      ["perf", ["stat", "-C", "0", "./x"]],
      ["perf", ["record", "-u", "root", "./x"]],
      ["strace", ["-p", "1"]],
      ["strace", ["-e", "inject=open:error=ENOENT", "./x"]],
      ["strace", ["-o", "|nc x 1", "./x"]],
      ["ltrace", ["-p", "1"]],
      ["gdb", ["-p", "1"]],
      ["gdb", ["-batch", "-ex", "shell id", "--args", "./x"]],
      ["gdb", ["-batch", "-ex", "python import os", "--args", "./x"]],
      ["gdb", ["-batch", "-ex", 'call system("id")', "--args", "./x"]],
      ["gdb", ["-batch", "-x", "cmds.gdb", "--args", "./x"]],
      ["gdb", ["-ex", "run", "--args", "./x"]],
      ["valgrind", ["--vgdb=yes", "./x"]],
      ["valgrind", ["--db-command=id", "./x"]],
      ["perf", ["record", "-q"]],
    ] as const) {
      expect(profilerInner(prog, args)?.ok, `${prog} ${args.join(" ")}`).toBe(false);
    }
  });

  it("the seccomp filter keeps ptrace only for a tracing run", () => {
    const plain = containedSeccompFilter("x64", false, false) as Buffer;
    const tracing = containedSeccompFilter("x64", false, true) as Buffer;
    const nrs = (b: Buffer) => {
      const out: number[] = [];
      for (let i = 0; i + 8 <= b.length; i += 8) {
        if (b.readUInt16LE(i) === 0x15) {
          out.push(b.readUInt32LE(i + 4));
        }
      }
      return out;
    };
    expect(nrs(plain)).toContain(101);
    expect(nrs(tracing)).not.toContain(101);
    for (const n of [310, 311, 438]) {
      expect(nrs(tracing)).toContain(n);
    }
  });
});

describe("a line that profiles or debugs a program it starts", () => {
  const sub = () => path.join(proj, "bench-runs", "simd-v4", "pin_depleted");
  it("the owner's perf line runs contained (cd into the run's directory, export, redirections)", async () => {
    const line = `cd ~/og/bench-runs/simd-v4/pin_depleted && export OPENMC_CROSS_SECTIONS=~/nuclear_data/cross_sections.xml && perf record -q -F 1999 -o perf-v4.data -- ../../../build-simd-v4/bin/openmc -n 4000 > perf-run.log 2>&1; echo "exit=$?"; perf report -i perf-v4.data --stdio --no-children --sort symbol 2>/dev/null | grep -v "^#" | grep -v "^$" | head -25`;
    for (const cwd of [proj, sub()]) {
      const d = await decide(line, cwd);
      expect(d.outcome, `${cwd}: ${d.reason}`).toBe("allow");
      expect(d.contain, d.reason).toBeTruthy();
      expect((d.contain?.code as ContainedCode | undefined)?.traceOwnChildren).toBeUndefined();
    }
    // gdb, which embeds CPython: its standard library is in the view; ptrace for its own children.
    const g = await decide("gdb -q -batch -ex run -ex bt --args build-simd-v4/bin/openmc -n 4");
    expect(g.outcome, g.reason).toBe("allow");
    const gc = g.contain as { code?: ContainedCode; build?: { traceOwnChildren?: true } };
    expect(gc.code?.traceOwnChildren ?? gc.build?.traceOwnChildren).toBe(true);
  });

  it("attack: attaching, system-wide, outside programs and debugger commands keep asking", async () => {
    for (const line of [
      "perf record -a -o p.data -- sleep 1",
      "perf record -p 1 -o p.data",
      "strace -p 1",
      "gdb -p 1 -batch -ex bt",
      "gdb -batch -ex 'shell id' --args build-simd-v4/bin/openmc",
      "gdb -batch -x /tmp/cmds --args build-simd-v4/bin/openmc",
      `perf record -o ${root}/p.data -- build-simd-v4/bin/openmc`,
      `gdb -q -batch -ex run --args ${root}/x`,
    ]) {
      const d = await decide(line);
      expect(
        d.outcome === "allow" && !d.codes.includes("read-only-command"),
        `${line}: ${d.reason}`,
      ).toBe(false);
    }
  });
});

const live = containmentSupport().ok && lookupProgram("perf") !== null;
const liveGdb = containmentSupport().ok && lookupProgram("gdb") !== null;
describe.runIf(liveGdb)("live: a debugger in the containment", () => {
  it("gdb starts (its Python runtime in the view) and runs the program it starts", async () => {
    const line = "gdb -q -batch -ex run --args build-simd-v4/bin/openmc";
    const d = await decide(line);
    expect(d.outcome, d.reason).toBe("allow");
    const sc = scriptContainer({ stateDir: path.join(root, "state-gdb") });
    try {
      const c = d.contain as { code?: ContainedCode; build?: never };
      const r = await sc.contain({
        kind: "project-script",
        label: line,
        command: line,
        dialect: "posix",
        cwd: proj,
        projectDir: proj,
        ...(c.code ? { code: c.code } : {}),
        ...(c.build ? { build: c.build } : {}),
      } as never);
      expect(r.ok, r.ok ? "" : `${r.code}: ${r.message}`).toBe(true);
      if (r.ok) {
        const out = spawnSync("/bin/sh", ["-c", r.command], { encoding: "utf8", timeout: 60_000 });
        expect(`${out.stdout}${out.stderr}`).toMatch(/exited normally/);
      }
    } finally {
      await sc.close();
    }
  });
});
describe.runIf(live)("live: a profiler in the containment", () => {
  it("perf stat runs the program it starts and reports it", async () => {
    const line =
      "perf stat -e task-clock -- build-simd-v4/bin/openmc > baseline-perf.log 2>&1; cat baseline-perf.log";
    const d = await decide(line);
    expect(d.outcome, d.reason).toBe("allow");
    const sc = scriptContainer({ stateDir: path.join(root, "state") });
    try {
      const c = d.contain as { code?: ContainedCode; build?: never };
      const r = await sc.contain({
        kind: "project-script",
        label: line,
        command: line,
        dialect: "posix",
        cwd: proj,
        projectDir: proj,
        ...(c.code ? { code: c.code } : {}),
        ...(c.build ? { build: c.build } : {}),
      } as never);
      expect(r.ok, r.ok ? "" : `${r.code}: ${r.message}`).toBe(true);
      if (r.ok) {
        const out = spawnSync("/bin/sh", ["-c", r.command], { encoding: "utf8", timeout: 60_000 });
        expect(`${out.stdout}${out.stderr}`).toMatch(/task-clock|Performance counter stats/);
      }
    } finally {
      await sc.close();
    }
  });
});
