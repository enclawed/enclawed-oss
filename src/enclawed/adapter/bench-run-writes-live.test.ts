// The owner's simulation runs: cd into a run directory under bench-runs (which also holds a 2 GB
// ignored perf.data.old elsewhere) and start a build-tree binary that writes its outputs
// (summary.h5) into that directory, directly or under timeout. Allowed without a question, the
// run must also work: the run directory stays writable; only what the snapshot cannot take is
// read-only.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { containmentSupport } from "../containment/index.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { scriptContainer } from "./contained-launch.js";
import { decidePreAction } from "./engine.js";
import { memoryFileIntegrityLedger, type FileIntegrityLedger } from "./file-integrity.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { Decision } from "./types.js";

const live = containmentSupport().ok && fs.existsSync("/usr/bin/cc");
let root: string, home: string, proj: string, ledger: FileIntegrityLedger;
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
  fs.writeFileSync(path.join(proj, rel), text);
};
beforeAll(() => {
  if (!live) {
    return;
  }
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "bench-run-writes-")));
  home = path.join(root, "home");
  proj = path.join(home, "openmc_gpu");
  put("src/main.c", "int main(void){return 0;}\n");
  put(".gitignore", "build-cuda-fma/\nbench-runs/\n");
  const g = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  g("init", "-q");
  g("add", "-A");
  g("commit", "-qm", "init");
  // The build tree: configured outside the session, its program built there.
  put("build-cuda-fma/CMakeCache.txt", "# This is the CMakeCache file.\n");
  put(
    "build-cuda-fma/prog.c",
    '#include <stdio.h>\nint main(void){FILE*f=fopen("summary.h5","w");if(!f){perror("summary.h5");return 2;}fputs("ok\\n",f);fclose(f);puts("TIMING STATISTICS ok");return 0;}\n',
  );
  fs.mkdirSync(path.join(proj, "build-cuda-fma/bin"), { recursive: true });
  expect(
    spawnSync("cc", ["-o", "bin/transport_timing", "prog.c"], {
      cwd: path.join(proj, "build-cuda-fma"),
    }).status,
  ).toBe(0);
  // A large program (a real build-tree binary is hundreds of MB): bytes after the ELF image.
  const fat = (p: string, mb: number) => {
    const fd = fs.openSync(p, "a");
    for (let i = 0; i < mb / 16; i++) {
      fs.writeSync(fd, randomBytes(16 * 2 ** 20));
    }
    fs.closeSync(fd);
  };
  fat(path.join(proj, "build-cuda-fma/bin/transport_timing"), 160);
  // An earlier run's large output where the next one writes again.
  fs.mkdirSync(path.join(proj, "bench-runs/anl/medium"), { recursive: true });
  fs.writeFileSync(path.join(proj, "bench-runs/anl/medium/statepoint.h5"), "");
  fat(path.join(proj, "bench-runs/anl/medium/statepoint.h5"), 16);
  fs.truncateSync(path.join(proj, "bench-runs/anl/medium/statepoint.h5"), 4 * 2 ** 20);
  // The run directories, and a 2 GB ignored file elsewhere under bench-runs (sparse).
  put("bench-runs/anl/medium/settings.xml", "<settings/>\n");
  const big = path.join(proj, "bench-runs/pin_depleted/perf.data.old");
  fs.mkdirSync(path.dirname(big), { recursive: true });
  fs.writeFileSync(big, "PERF");
  fs.truncateSync(big, 2 * 1024 ** 3);
  fs.mkdirSync(path.join(home, "nuclear_data"), { recursive: true });
  fs.writeFileSync(path.join(home, "nuclear_data", "cross_sections.xml"), "<x/>\n");
  ledger = memoryFileIntegrityLedger(proj, { git: false });
  ledger.compareAtLaunch(ledger.snapshot());
}, 120_000);
afterAll(() => root && fs.rmSync(root, { recursive: true, force: true }));

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const decide = (line: string, cwd: string): Promise<Decision> =>
  decidePreAction(
    {
      type: "pre-action",
      actor: { sessionId: "s", subagentId: null },
      callId: `c${Math.random()}`,
      tool: "Bash",
      policyIds: ["exec"],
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
      home,
      hardware: () => ({ allowed: true }),
      history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
      fs: nodeFsProbe(),
      fileIntegrity: ledger,
      environment: { PATH: "/usr/bin:/bin", HOME: home },
      containScripts: async (r: { command: string }) => ({ ok: true as const, command: r.command }),
    } as never,
  );

async function runContained(line: string, cwd: string) {
  const d = await decide(line, cwd);
  expect([d.outcome, Boolean(d.contain)], `${line}: ${d.reason}`).toEqual(["allow", true]);
  const sc = scriptContainer({ stateDir: path.join(root, `state-${Math.random()}`) });
  try {
    const c = d.contain as { build?: never; code?: never };
    const r = await sc.contain({
      kind: "project-script",
      label: line,
      command: line,
      dialect: "posix",
      cwd,
      projectDir: proj,
      ...(c?.build ? { build: c.build } : {}),
      ...(c?.code ? { code: c.code } : {}),
    } as never);
    expect(r.ok, r.ok ? "" : `${r.code}: ${r.message}`).toBe(true);
    if (!r.ok) {
      return { status: null, text: "" };
    }
    const out = spawnSync("/bin/sh", ["-c", r.command], {
      encoding: "utf8",
      timeout: 120_000,
      cwd,
      env: { ...process.env, HOME: home },
    });
    return { status: out.status, text: `${out.stdout}${out.stderr}` };
  } finally {
    await sc.close();
  }
}

it.runIf(live)(
  "the owner's run from the project root: cd into the run directory, the program writes its outputs there",
  async () => {
    fs.rmSync(path.join(proj, "bench-runs/anl/medium/summary.h5"), { force: true });
    const r = await runContained(
      `cd ${proj}/bench-runs/anl/medium && OPENMC_CROSS_SECTIONS=${home}/nuclear_data/cross_sections.xml ${proj}/build-cuda-fma/bin/transport_timing 2>&1 | tail -3`,
      proj,
    );
    expect(r.text).toContain("TIMING STATISTICS ok");
    expect(fs.existsSync(path.join(proj, "bench-runs/anl/medium/summary.h5")), r.text).toBe(true);
  },
  240_000,
);

it.runIf(live)(
  "from the run directory, under timeout: the build-tree binary runs and writes",
  async () => {
    fs.rmSync(path.join(proj, "bench-runs/anl/medium/summary.h5"), { force: true });
    const r = await runContained(
      "timeout 300 ../../../build-cuda-fma/bin/transport_timing 1 1 100000 2>&1 | tail -15",
      path.join(proj, "bench-runs/anl/medium"),
    );
    expect(r.text).toContain("TIMING STATISTICS ok");
    expect(fs.existsSync(path.join(proj, "bench-runs/anl/medium/summary.h5")), r.text).toBe(true);
  },
  240_000,
);

it.runIf(live)(
  "attack: the file the snapshot could not take stays as it was",
  async () => {
    const line = `cd ${proj}/bench-runs/anl/medium && ../../../build-cuda-fma/bin/transport_timing; truncate -s 0 ../../pin_depleted/perf.data.old`;
    const d = await decide(line, proj);
    if (d.outcome === "allow" && d.contain) {
      await runContained(line, proj);
    }
    expect(fs.statSync(path.join(proj, "bench-runs/pin_depleted/perf.data.old")).size).toBe(
      2 * 1024 ** 3,
    );
  },
  240_000,
);

it.runIf(live)(
  "a machine too busy to check a binary file or a large text file the line does not use: hidden unread, the build runs contained (a smaller text file it could not check still stops the walk)",
  async () => {
    const fresh = path.join(proj, "bench-runs/pin_depleted/samples.bin");
    fs.writeFileSync(fresh, randomBytes(64 * 2 ** 20));
    // A test program of the CPU build, 15.7 MB (under 16 MiB): binary, so hidden unread too
    // (owner's openmc_gpu, 2026-12-02: build-cpu/bin/test_file_utils stopped every contained run).
    const prog = path.join(proj, "build-cpu/bin/test_file_utils");
    fs.mkdirSync(path.dirname(prog), { recursive: true });
    fs.writeFileSync(prog, randomBytes(16_487_512), { mode: 0o755 });
    const line = `cd ${proj}/bench-runs/anl/medium && ${proj}/build-cuda-fma/bin/transport_timing`;
    const real = performance.now.bind(performance);
    const busy = async () => {
      let skew = 0;
      const spy = vi.spyOn(performance, "now").mockImplementation(() => real() + (skew += 30_000));
      try {
        return await decide(line, proj);
      } finally {
        spy.mockRestore();
      }
    };
    // The session ran the program before (its verdict is kept): then the machine got busy and
    // files appeared that the line does not use.
    fs.rmSync(fresh);
    fs.rmSync(prog);
    // (Built a while ago: a verdict is kept only for a file settled for 2 s, by its change time.)
    await new Promise((r) => setTimeout(r, 2_100));
    expect((await decide(line, proj)).outcome).toBe("allow");
    fs.writeFileSync(fresh, randomBytes(64 * 2 ** 20));
    fs.writeFileSync(prog, randomBytes(16_487_512), { mode: 0o755 });
    const d = await busy();
    expect([d.outcome, Boolean(d.contain)], d.reason).toEqual(["allow", true]);
    const masks = (d.contain as { build?: { masks?: string[] } } | undefined)?.build?.masks ?? [];
    expect(masks).toContain(fresh);
    expect(masks).toContain(prog);
    // Not busy any more: the same line runs contained (nothing was remembered for the unread file).
    const again = await decide(line, proj);
    expect([again.outcome, Boolean(again.contain)], again.reason).toEqual(["allow", true]);
  },
  240_000,
);

it.runIf(live)(
  "from bench-runs/, `cd` into one run directory and run there: only that directory is snapshotted, the rest of bench-runs (more run outputs than one snapshot takes) is read-only",
  async () => {
    // Owner's openmc_gpu, 2026-12-02: the session's working directory was bench-runs/ (183 MB of
    // run outputs); `cd bench-runs/physics && ...` named all of it, and no snapshot could be taken.
    const many = path.join(proj, "bench-runs/anl/cpu_ref");
    fs.mkdirSync(many, { recursive: true });
    for (let i = 0; i < 2100; i++) {
      fs.writeFileSync(path.join(many, `tally.${i}.out`), `run ${i}\n`);
    }
    fs.mkdirSync(path.join(proj, "bench-runs/physics/pwr_pin_cell"), { recursive: true });
    fs.writeFileSync(path.join(proj, "bench-runs/physics/pwr_pin_cell/model.xml"), "<ptables>true</ptables>\n");
    try {
      const line = `cd ${proj}/bench-runs/physics && mkdir -p nourr && sed 's#true#false#' pwr_pin_cell/model.xml > nourr/model.xml && grep ptables nourr/model.xml && cd nourr && ../../../build-cuda-fma/bin/transport_timing 2>&1 | grep -E 'mean|failed'`;
      const d = await decide(line, path.join(proj, "bench-runs"));
      expect([d.outcome, Boolean(d.contain)], d.reason).toEqual(["allow", true]);
      const ro = [
        ...((d.contain as { build?: { readOnlyDirs?: string[] } } | undefined)?.build?.readOnlyDirs ?? []),
        ...((d.contain as { code?: { readOnlyDirs?: string[] } } | undefined)?.code?.readOnlyDirs ?? []),
      ];
      expect(ro).toContain(path.join(proj, "bench-runs/anl"));
      expect(ro).not.toContain(path.join(proj, "bench-runs/physics"));
      // A line whose own program runs in bench-runs/ (it may write anywhere there) is not narrowed.
      const wide = await decide(`${proj}/build-cuda-fma/bin/transport_timing`, path.join(proj, "bench-runs"));
      expect(wide.outcome === "allow" && Boolean(wide.contain), wide.reason).toBe(false);
    } finally {
      fs.rmSync(many, { recursive: true, force: true });
      fs.rmSync(path.join(proj, "bench-runs/physics"), { recursive: true, force: true });
    }
  },
  240_000,
);

it.runIf(live)(
  "a file too large to check in the run's own directory: asked, naming it; never hidden from the run",
  async () => {
    const dir = path.join(proj, "bench-runs/anl/large");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "statepoint.h5"), "");
    fs.truncateSync(path.join(dir, "statepoint.h5"), 2 ** 30 + 1);
    try {
      const d = await decide(`cd ${dir} && ${proj}/build-cuda-fma/bin/transport_timing`, proj);
      expect(d.outcome === "allow", d.reason).toBe(false);
      expect(d.reason).toMatch(
        /statepoint\.h5 is too large to check for secrets \(1024\.0 MB\), and this command uses it/,
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
  240_000,
);
