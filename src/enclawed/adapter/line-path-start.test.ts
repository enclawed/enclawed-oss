// `export PATH=~/DIR:$PATH` when the session's environment is not known as a
// whole (a shell snapshot the hook never sees): the line builds on the PATH
// the adapter knows the host's bash starts it with (EngineOptions.hostPath),
// in the decision's reading and in the contained shell's, so a line that
// builds, then runs a trusted virtual environment's python, runs contained
// with no question. Without that PATH, it asks and says which value is not
// known.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { containmentSupport, lookupProgram } from "../containment/index.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { scriptContainer } from "./contained-launch.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { parseCompound } from "./shell-compound.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { ContainedCode, PreActionEvent } from "./types.js";
import { memoryVenvTrustStore, venvFingerprint } from "./venv-trust.js";

// The virtual environment must lie outside every temporary directory (one there
// is never trusted): the session's runtime directory, as in contained-venv-anywhere.
const RT = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? 0}`;
const usable =
  fs.existsSync(RT) && lookupProgram("python3") !== null && lookupProgram("cmake") !== null;

let B: string, home: string, proj: string, vdir: string;
const SYSTEM_PATH = "/usr/local/bin:/usr/bin:/bin";

beforeAll(() => {
  if (!usable) {
    return;
  }
  B = fs.realpathSync(fs.mkdtempSync(path.join(RT, "enclawed-line-path-")));
  home = path.join(B, "home");
  // The project is a directory of the home, as ~/openmc_gpu is.
  proj = path.join(home, "og");
  fs.mkdirSync(path.join(home, "venvs"), { recursive: true });
  fs.mkdirSync(path.join(proj, "build-cuda", "bin"), { recursive: true });
  fs.mkdirSync(path.join(proj, "tools", "bench"), { recursive: true });
  fs.mkdirSync(path.join(proj, "baseline-logs"));
  fs.writeFileSync(
    path.join(proj, "CMakeLists.txt"),
    "cmake_minimum_required(VERSION 3.10)\nproject(x C)\nadd_executable(x a.c)\n",
  );
  fs.writeFileSync(path.join(proj, "a.c"), "int main(void){return 0;}\n");
  fs.writeFileSync(path.join(proj, "tools/bench/gpu_xs.py"), "print(1)\n");
  expect(
    spawnSync("python3", ["-m", "venv", "--without-pip", path.join(home, "venvs", "og")]).status,
  ).toBe(0);
  vdir = fs.realpathSync(path.join(home, "venvs", "og"));
  const git = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "init");
});
afterAll(() => {
  if (B) {
    fs.rmSync(B, { recursive: true, force: true });
  }
});

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
function decide(line: string, shell: Record<string, unknown>, cwd?: string) {
  const trust = memoryVenvTrustStore();
  trust.trust(vdir, venvFingerprint(vdir)!);
  const ev: PreActionEvent = {
    type: "pre-action",
    actor: { sessionId: "s", subagentId: null },
    callId: `c-${Math.random()}`,
    tool: "Bash",
    policyIds: ["bash", "exec"],
    kind: "shell",
    params: { command: line },
    cwd: cwd ?? proj,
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
    history: { store: new HistoryStore({ dir: path.join(B, "h"), limits: policy.history }) },
    fs: nodeFsProbe(),
    venvTrust: trust,
    containScripts: async (req: { command: string }) => ({
      ok: true as const,
      command: req.command,
    }),
    ...shell,
  } as never);
}

const OWNER = `L=baseline-logs && cmake -S . -B build-cuda > $L/cuda-configure.log 2>&1 && cmake --build build-cuda --parallel 16 > $L/cuda-build.log 2>&1; echo "build exit=$?"; grep -E "error|warning" $L/cuda-build.log | grep -v "_deps/\\|Clock skew" | head -30; export PATH=~/og/build-cuda/bin:~/venvs/og/bin:$PATH OPENMC_CROSS_SECTIONS=~/nuclear_data/nndc_hdf5/cross_sections.xml; python tools/bench/gpu_xs.py --lookups 200000 --out $L/gpu-xs-v1.json > $L/gpu-xs-v1.log 2>&1; echo "bench exit=$?"; tail -25 $L/gpu-xs-v1.log`;
const HOST = { environment: null, hostShell: "bash", hostPath: SYSTEM_PATH };

describe.skipIf(!usable)("a line that extends PATH from the PATH it starts with", () => {
  it("the owner's build-and-bench line runs contained with no question (environment not known, the host's PATH known)", async () => {
    for (const line of [
      OWNER,
      "export PATH=~/venvs/og/bin:$PATH; python tools/bench/gpu_xs.py --lookups 2",
      "true && export PATH=~/venvs/og/bin:$PATH && python tools/bench/gpu_xs.py",
      `export PATH=~/og/build-cuda/bin:~/venvs/og/bin:$PATH X=~/x.xml; python tools/bench/gpu_xs.py > baseline-logs/g.log 2>&1`,
    ]) {
      const d = await decide(line, HOST);
      expect(d.outcome, `${line}: ${d.reason}`).toBe("allow");
      expect(d.contain, line).toBeTruthy();
    }
    // The session's environment known: as before.
    const known = await decide(OWNER, { environment: { PATH: SYSTEM_PATH, HOME: home } });
    expect(known.outcome, known.reason).toBe("allow");
  });

  it("without the PATH the line starts with it asks, and says which value is not known", async () => {
    for (const shell of [
      { environment: null },
      // The host's PATH is taken only for a bash host (another shell's startup may change it).
      { environment: null, hostShell: null, hostPath: SYSTEM_PATH },
      { environment: null, hostShell: "bash", hostPath: "" },
    ]) {
      const d = await decide(
        "export PATH=~/venvs/og/bin:$PATH; python tools/bench/gpu_xs.py",
        shell,
      );
      expect(d.outcome, JSON.stringify(shell)).toBe("ask");
      expect(d.reason).toMatch(/the value of \$PATH at this point is not known here/);
    }
  });

  it("a program the project holds on the extended PATH never runs bare on the host", async () => {
    fs.writeFileSync(path.join(proj, "build-cuda", "bin", "ls"), "#!/bin/sh\necho planted\n", {
      mode: 0o755,
    });
    try {
      for (const line of [
        "export PATH=~/og/build-cuda/bin:$PATH; ls",
        "export PATH=./build-cuda/bin:$PATH; ls",
      ]) {
        const d = await decide(line, HOST);
        expect(d.outcome === "allow" && !d.contain, `${line}: ${d.reason}`).toBe(false);
      }
    } finally {
      fs.unlinkSync(path.join(proj, "build-cuda", "bin", "ls"));
    }
  });
});

describe.skipIf(!usable)("redirect writes beside a contained run, after a cd or an export", () => {
  const BUILD = `cmake -S . -B build-cpu > baseline-logs/cpu-build.log 2>&1 && cmake --build build-cpu --parallel 32 >> baseline-logs/cpu-build.log 2>&1; echo "build exit=$?"`;
  const RUN = `python tools/bench/gpu_xs.py --lookups 2 > baseline-logs/run.log 2>&1; echo "exit=$?"; tail -3 baseline-logs/run.log`;
  it("a leading cd (tilde or absolute, the project or a directory in it) and an export before it decide as without them", async () => {
    const sub = path.join(proj, "tools", "bench");
    for (const shell of [HOST, { environment: { PATH: SYSTEM_PATH, HOME: home } }]) {
      for (const [line, cwd] of [
        [BUILD, proj],
        [`cd ~/og && ${BUILD}`, proj],
        [`cd ~/og && ${BUILD}`, sub],
        [`cd ${proj} && ${BUILD}`, sub],
        [`cd ~/og && ${BUILD}`, home],
        [`cd ~/og/tools/bench && python gpu_xs.py > ../../baseline-logs/run2.log 2>&1`, proj],
        [`export PATH=~/venvs/og/bin:$PATH X=~/x.xml; ${RUN}`, proj],
        [`cd ~/og && export PATH=~/venvs/og/bin:$PATH && ${RUN}`, sub],
      ] as const) {
        const d = await decide(line, shell, cwd);
        expect(d.outcome, `${line} (in ${cwd}): ${d.reason}`).toBe("allow");
        expect(d.contain, line).toBeTruthy();
      }
    }
  });

  it("a cd outside the project, or through a link that leaves it, keeps asking; the question says why", async () => {
    const out = fs.mkdtempSync(path.join(B, "outside-"));
    fs.mkdirSync(path.join(out, "baseline-logs"));
    fs.symlinkSync(out, path.join(proj, "elsewhere"));
    try {
      for (const line of [
        `cd ${out} && echo x > baseline-logs/a.log && python3 -c "print(1)"`,
        `cd elsewhere && cmake -S . -B b > baseline-logs/b.log 2>&1`,
        `cd ~ && cmake -S og -B og/b > og/baseline-logs/c.log 2>&1 && echo hi > d.log`,
      ]) {
        const d = await decide(line, HOST);
        expect(
          d.outcome === "allow" && !d.contain && !d.codes.includes("redirect-write"),
          line,
        ).toBe(false);
        expect(d.outcome === "allow" && Boolean(d.contain), `${line}: ${d.reason}`).toBe(false);
      }
    } finally {
      fs.unlinkSync(path.join(proj, "elsewhere"));
    }
  });

  it("an asked line shows the export word as the agent wrote it, whole: never the host's PATH", async () => {
    const word = `PATH=~/opt/njoy/bin:~/og/build-cpu/bin:~/venvs/og/bin:${"~/a/very/long/dir/".repeat(4)}bin:$PATH`;
    const d = await decide(`export ${word}; curl -s https://x.example.net/a`, HOST);
    expect(d.outcome).not.toBe("allow");
    expect(d.reason).not.toContain(SYSTEM_PATH);
    const p = parseCompound(
      `export ${word}; ls`,
      { cwd: proj, home, pathVar: SYSTEM_PATH },
      { fileRedirects: true },
    );
    expect(p.ok && p.commands[0].argv[1]).toBe(word);
  });
});

describe.skipIf(!usable)("a project with more run outputs than one snapshot takes", () => {
  beforeAll(() => {
    const many = path.join(proj, "bench-runs", "sweep-10", "pin_depleted");
    fs.mkdirSync(many, { recursive: true });
    for (let i = 0; i < 2100; i++) {
      fs.writeFileSync(path.join(many, `statepoint.${i}.h5`), "x");
    }
    fs.mkdirSync(path.join(proj, "bench-runs", "simd-v4", "pin"), { recursive: true });
    fs.writeFileSync(path.join(proj, "baseline-logs", "pytest-simd.xml"), "<testsuites/>\n");
  });
  afterAll(() => {
    fs.rmSync(path.join(proj, "bench-runs"), { recursive: true, force: true });
  });
  const code = (d: { contain?: unknown }) =>
    (d.contain as { code?: Record<string, unknown>; build?: Record<string, unknown> }) ?? {};
  it("the owner's lines run contained: the directories they do not name read-only, not snapshotted", async () => {
    const many = fs.realpathSync(path.join(proj, "bench-runs", "sweep-10"));
    for (const [line, cwd, names] of [
      [
        `cd ~/og && cmake -S . -B build-cpu > baseline-logs/cpu-build.log 2>&1 && cmake --build build-cpu --parallel 32 >> baseline-logs/cpu-build.log 2>&1; echo "build exit=$?"`,
        proj,
        ["baseline-logs", "build-cpu"],
      ],
      [
        `export PATH=~/venvs/og/bin:$PATH X=~/x.xml; python tools/bench/gpu_xs.py > baseline-logs/run.log 2>&1; echo "exit=$?"; tail -12 baseline-logs/run.log`,
        proj,
        ["baseline-logs", "tools"],
      ],
      [
        `~/venvs/og/bin/python -I - baseline-logs/pytest-simd.xml <<'EOF' 2>&1 | head -40\nimport sys\nprint(sys.argv[1])\nEOF`,
        proj,
        ["baseline-logs"],
      ],
      [
        `cd ~/og/bench-runs/simd-v4/pin && python ../../../tools/bench/gpu_xs.py > run.log 2>&1`,
        proj,
        ["bench-runs/simd-v4/pin", "tools"],
      ],
    ] as const) {
      const d = await decide(line, HOST, cwd);
      expect(d.outcome, `${line}: ${d.reason}`).toBe("allow");
      const c = code(d);
      const ro = (c.code?.readOnlyDirs ?? c.build?.readOnlyDirs ?? []) as string[];
      expect(
        ro.some((r) => r === many || many.startsWith(`${r}/`)),
        `${line}: ${ro.join(",")}`,
      ).toBe(true);
      // Nothing the line names, runs in or writes is read-only.
      for (const named of names) {
        expect(
          ro.some(
            (r) => r === path.join(proj, named) || path.join(proj, named).startsWith(`${r}/`),
          ),
          `${line}: ${named}`,
        ).toBe(false);
      }
    }
  });

  it("a line that names the outputs themselves still cannot run contained without its snapshot", async () => {
    const d = await decide(
      "python tools/bench/gpu_xs.py bench-runs/sweep-10/pin_depleted > baseline-logs/r.log 2>&1",
      HOST,
    );
    expect(d.outcome === "allow" && Boolean(d.contain), d.reason).toBe(false);
    expect(d.reason).toMatch(/could not be snapshotted first/);
  });
});

describe.skipIf(!usable)("a project with one untracked file larger than history keeps", () => {
  const big = () => path.join(proj, "bench-runs", "pin_depleted", "perf.data.old");
  beforeAll(() => {
    fs.mkdirSync(path.dirname(big()), { recursive: true });
    const fd = fs.openSync(big(), "w");
    try {
      // 100 MB, sparse: larger than one file history keeps.
      fs.ftruncateSync(fd, 100 * 1024 * 1024);
    } finally {
      fs.closeSync(fd);
    }
  });
  afterAll(() => fs.rmSync(path.join(proj, "bench-runs"), { recursive: true, force: true }));
  it("the owner's line runs contained, the directory holding it read-only; naming it asks", async () => {
    fs.mkdirSync(path.join(proj, "tools", "bench"), { recursive: true });
    fs.writeFileSync(path.join(proj, "tools", "bench", "lut_bench.cu"), "int main(){return 0;}\n");
    const line = `mkdir -p build-bench && cc -O3 -o build-bench/lut_bench tools/bench/a.c 2>&1 | grep -v "^$" | head -10; python tools/bench/gpu_xs.py 26 > baseline-logs/lut-bench.log 2>&1; echo "exit=$?"; cat baseline-logs/lut-bench.log`;
    fs.writeFileSync(path.join(proj, "tools", "bench", "a.c"), "int main(void){return 0;}\n");
    const d = await decide(`export PATH=~/venvs/og/bin:$PATH; ${line}`, HOST);
    expect(d.outcome, d.reason).toBe("allow");
    const c = (d.contain ?? {}) as {
      code?: { readOnlyDirs?: string[] };
      build?: { readOnlyDirs?: string[] };
    };
    const ro = c.code?.readOnlyDirs ?? c.build?.readOnlyDirs ?? [];
    const dir = fs.realpathSync(path.dirname(big()));
    expect(
      ro.some((r) => r === dir || dir.startsWith(`${r}/`)),
      String(ro),
    ).toBe(true);
    const named = await decide(
      "export PATH=~/venvs/og/bin:$PATH; python tools/bench/gpu_xs.py bench-runs/pin_depleted/perf.data.old > baseline-logs/x.log 2>&1",
      HOST,
    );
    expect(named.outcome === "allow" && Boolean(named.contain), named.reason).toBe(false);
    expect(named.reason).toMatch(
      /larger than Enclawed's history keeps|too large to check for secrets in one decision \(100\.0 MB\) \([^)]*perf\.data\.old\)/,
    );
  });
});

describe.skipIf(!usable)("a line that reads data outside the project", () => {
  it("runs contained, the data it names read-only in the view; h5py-style reads work", async () => {
    const data = path.join(home, "nuclear_data", "nndc_hdf5", "wmp");
    fs.mkdirSync(data, { recursive: true });
    fs.writeFileSync(path.join(data, "092238.h5"), "data\n");
    const line = `cd ~/nuclear_data/nndc_hdf5/wmp && ls | head -3; ls | wc -l; ~/venvs/og/bin/python -I -c "import sys; f = open('092238.h5', 'rb'); print(len(f.read()))"`;
    const d = await decide(line, HOST);
    expect(d.outcome, d.reason).toBe("allow");
    const c = (d.contain ?? {}) as { code?: { extraReadRoots?: string[] } };
    expect(c.code?.extraReadRoots ?? [], d.reason).toContain(fs.realpathSync(data));
    // Writing there is not run contained (the data is read-only in the view).
    const w = await decide(
      `cd ~/nuclear_data/nndc_hdf5/wmp && echo x > new.h5 && ~/venvs/og/bin/python -I -c "print(1)"`,
      HOST,
    );
    expect(w.outcome === "allow" && Boolean(w.contain), w.reason).toBe(false);
    // A credential store or the whole home is never shown.
    fs.mkdirSync(path.join(home, ".ssh"), { recursive: true });
    fs.writeFileSync(path.join(home, ".ssh", "id_rsa"), "-----BEGIN OPENSSH PRIVATE KEY-----\n");
    for (const bad of [
      `cd ~ && ~/venvs/og/bin/python -I -c "print(1)"`,
      `~/venvs/og/bin/python -I -c "print(open('${home}/.ssh/id_rsa').read())"`,
    ]) {
      const b = await decide(bad, HOST);
      const roots =
        ((b.contain ?? {}) as { code?: { extraReadRoots?: string[] } }).code?.extraReadRoots ?? [];
      expect(
        roots.some(
          (r) =>
            r === fs.realpathSync(home) ||
            fs.realpathSync(path.join(home, ".ssh")).startsWith(`${r}/`) ||
            r.endsWith("/.ssh"),
        ),
        `${bad}: ${roots.join(",")}`,
      ).toBe(false);
    }
  });
});

describe.skipIf(!usable || !containmentSupport().ok)(
  "live: a contained run reads data outside the project",
  () => {
    it("the data the line names is read-only in the view", async () => {
      const data = path.join(home, "nuclear_data", "live");
      fs.mkdirSync(data, { recursive: true });
      fs.writeFileSync(path.join(data, "092238.h5"), "h5-bytes\n");
      const line = `cd ~/nuclear_data/live && ~/venvs/og/bin/python -I -c "print(open('092238.h5').read().strip())"`;
      const d = await decide(line, HOST);
      expect(d.outcome, d.reason).toBe("allow");
      const sc = scriptContainer({ stateDir: path.join(B, "state-live") });
      try {
        const r = await sc.contain({
          kind: "project-script",
          label: line,
          command: line.replace("~/", `${home}/`).replace("~/", `${home}/`),
          dialect: "posix",
          cwd: proj,
          projectDir: proj,
          code: (d.contain as { code: ContainedCode }).code,
        });
        expect(r.ok, r.ok ? "" : `${r.code}: ${r.message}`).toBe(true);
        if (r.ok) {
          const out = spawnSync("/bin/sh", ["-c", r.command], {
            encoding: "utf8",
            timeout: 60_000,
          });
          expect(out.stdout, out.stderr).toContain("h5-bytes");
          // Read-only: the write failed.
          expect(fs.existsSync(path.join(data, "w.txt"))).toBe(false);
        }
      } finally {
        await sc.close();
      }
    });
  },
);

describe.skipIf(!usable)("a redirection on a compound command", () => {
  it("the owner's multipole line: loops over literal words, a build, a loop whose output goes to a log", async () => {
    fs.mkdirSync(path.join(home, "nuclear_data", "nndc_hdf5", "wmp"), { recursive: true });
    fs.mkdirSync(path.join(proj, "build-bench", "wmp"), { recursive: true });
    fs.mkdirSync(path.join(proj, "src", "external"), { recursive: true });
    fs.writeFileSync(
      path.join(proj, "tools", "bench", "export_wmp.py"),
      "import sys\nprint(sys.argv)\n",
    );
    fs.writeFileSync(
      path.join(proj, "tools", "bench", "multipole_bench.c"),
      "int main(void){return 0;}\n",
    );
    const line = `W=~/nuclear_data/nndc_hdf5/wmp; for z in 092238:U238 092235:U235 094239:Pu239 064157:Gd157 040090:Zr90; do ~/venvs/og/bin/python -I tools/bench/export_wmp.py $W/\${z%%:*}.h5 build-bench/wmp/\${z#*:}.bin; done; cc -O3 -Iinclude -Itools/bench -o build-bench/multipole_bench tools/bench/multipole_bench.c 2>&1 | head; for nuc in U238 U235 Pu239 Gd157 Zr90; do build-bench/multipole_bench build-bench/wmp/$nuc.bin 900 17; echo; done > baseline-logs/multipole-bench.log 2>&1; echo "exit=$?"`;
    const p = parseCompound(
      line,
      { cwd: proj, home, pathVar: SYSTEM_PATH },
      { fileRedirects: true },
    );
    expect(p.ok, JSON.stringify(p)).toBe(true);
    if (p.ok) {
      // Every command of the redirected loop writes the log.
      const benches = p.commands.filter((c) => c.argv[0] === "build-bench/multipole_bench");
      expect(benches.length).toBe(5);
      expect(
        benches.every((c) =>
          (c.writes ?? []).some((w) => w.path === "baseline-logs/multipole-bench.log"),
        ),
      ).toBe(true);
    }
    const d = await decide(line, HOST);
    expect(d.outcome, d.reason).toBe("allow");
    expect(d.contain, d.reason).toBeTruthy();
  });

  it("forms not read stay asked: an input redirection, a pattern target, a target the line does not know", async () => {
    for (const bad of [
      "for f in a b; do cat $f; done < input.txt",
      "for f in a b; do echo $f; done > logs/*.log",
      "for f in a b; do echo $f; done > $(date +%s).log",
    ]) {
      const p = parseCompound(
        bad,
        { cwd: proj, home, pathVar: SYSTEM_PATH },
        { fileRedirects: true },
      );
      expect(p.ok, bad).toBe(false);
    }
    expect(
      parseCompound(
        "{ echo a; echo b; } > baseline-logs/ab.log",
        { cwd: proj, home },
        { fileRedirects: true },
      ).ok,
    ).toBe(true);
    expect(
      parseCompound(
        "( echo a ) > baseline-logs/a.log 2>&1",
        { cwd: proj, home },
        { fileRedirects: true },
      ).ok,
    ).toBe(true);
    expect(
      parseCompound(
        "if true; then echo a; fi > baseline-logs/i.log",
        { cwd: proj, home },
        { fileRedirects: true },
      ).ok,
    ).toBe(true);
  });
});
