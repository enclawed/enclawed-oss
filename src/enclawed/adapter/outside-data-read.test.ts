// Data outside the project a line literally names is bound read-only in its contained run:
// files a cp copies in, and a path inline Python opens for reading. Credential stores, settings
// of what runs, the home itself and any write mode still ask.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { Decision } from "./types.js";

const base = `/run/user/${process.getuid?.() ?? 0}`;
const usable = fs.existsSync(base);
let root: string, home: string, proj: string;
const put = (abs: string, text: string, mode = 0o644) => {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text, { mode });
};
beforeAll(() => {
  if (!usable) {
    return;
  }
  // Not under /var or /tmp (system trees, never shown as data): this user's runtime directory.
  root = fs.realpathSync(fs.mkdtempSync(path.join(base, "enclawed-odata-")));
  home = path.join(root, "home");
  proj = path.join(home, "openmc_gpu");
  const bench = path.join(home, "src/openmc_offloading_benchmarks/progression_tests/medium");
  for (const f of ["geometry.xml", "materials.xml", "settings.xml"]) {
    put(path.join(bench, f), `<${f}/>\n`);
  }
  put(path.join(home, "nuclear_data/nndc_hdf5/cross_sections.xml"), "<x/>\n");
  put(path.join(home, "nuclear_data/nndc_hdf5/U235.h5"), "h5\n");
  put(path.join(home, ".ssh/id_rsa"), "KEY\n", 0o600);
  put(path.join(home, ".config/gh/hosts.yml"), "oauth_token: x\n", 0o600);
  put(path.join(home, ".aws/credentials"), "[default]\n", 0o600);
  put(path.join(proj, ".gitignore"), "build-cuda/\nbench-runs/\n");
  put(path.join(proj, "build-cuda/CMakeCache.txt"), "# This is the CMakeCache file.\n");
  put(path.join(proj, "build-cuda/bin/openmc"), "#!/bin/sh\necho ok\n", 0o755);
  put(path.join(proj, "README.md"), "x\n");
  const g = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.invalid", ...a], { cwd: proj });
  g("init", "-q");
  g("add", "-A");
  g("commit", "-qm", "init");
});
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
const decide = (line: string): Promise<Decision> =>
  decidePreAction(
    {
      type: "pre-action",
      actor: { sessionId: "s", subagentId: null },
      callId: `c${Math.random()}`,
      tool: "Bash",
      policyIds: ["bash"],
      kind: "shell",
      params: { command: line },
      cwd: proj,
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
      environment: { PATH: "/usr/bin:/bin", HOME: home },
      containScripts: async (r: { command: string }) => ({ ok: true as const, command: r.command }),
    } as never,
  );
const roots = (d: Decision) => {
  const c = d.contain as
    | { extraReadRoots?: string[]; code?: { extraReadRoots?: string[] } }
    | undefined;
  return [...(c?.extraReadRoots ?? []), ...(c?.code?.extraReadRoots ?? [])];
};

it.runIf(usable)(
  "the owner's line: the benchmark inputs it copies in are read-only in the run",
  async () => {
    const line =
      "mkdir -p bench-runs/anl/medium && cp ~/src/openmc_offloading_benchmarks/progression_tests/medium/*.xml bench-runs/anl/medium/ && cd bench-runs/anl/medium && OPENMC_CROSS_SECTIONS=~/nuclear_data/nndc_hdf5/cross_sections.xml ~/openmc_gpu/build-cuda/bin/openmc";
    const d = await decide(line);
    expect(d.outcome, d.reason).toBe("allow");
    expect(roots(d), JSON.stringify(d.contain)).toEqual(
      expect.arrayContaining([
        path.join(home, "src/openmc_offloading_benchmarks/progression_tests/medium"),
        path.join(home, "nuclear_data/nndc_hdf5"),
      ]),
    );
  },
);

it.runIf(usable)("inline Python opening a data file outside the project for reading", async () => {
  const d = await decide(
    `python3 -c "import h5py; f = h5py.File('${home}/nuclear_data/nndc_hdf5/U235.h5', 'r'); print(list(f))"`,
  );
  expect(d.outcome, d.reason).toBe("allow");
  expect(roots(d), JSON.stringify(d.contain)).toContain(path.join(home, "nuclear_data/nndc_hdf5"));
});

it.runIf(usable)(
  "attack: credential stores, settings, the home as a whole and write modes still ask",
  async () => {
    const data = "~/nuclear_data/nndc_hdf5/U235.h5";
    for (const line of [
      "cp ~/.ssh/* bench-runs/",
      "cp ~/.config/gh/hosts.yml bench-runs/",
      "cp ~/* bench-runs/",
      `python3 -c "print(open('~/.aws/credentials').read())"`,
      `python3 -c "print(open('${home}/.aws/credentials', 'r').read())"`,
      `python3 -c "import h5py; h5py.File('${data}', 'w')"`,
      `python3 -c "open('${home}/nuclear_data/nndc_hdf5/U235.h5', 'w').write('x')"`,
      `python3 -c "open('${home}/nuclear_data/nndc_hdf5/U235.h5', 'r+')"`,
      `python3 -c "p = '${home}/nuclear_data/nndc_hdf5/U235.h5'; open('${home}/nuclear_data/nndc_hdf5/U235.h5', 'r'); open(p, 'a')"`,
    ]) {
      const d = await decide(line);
      const reachesOutside = roots(d).some((r) => r.startsWith(home) && !r.startsWith(proj));
      expect(
        d.outcome === "allow" &&
          reachesOutside &&
          /\.ssh|\.config|\.aws|^\S+\/home$/.test(roots(d).join(" ")),
        line,
      ).toBe(false);
      expect(
        d.outcome === "allow" && /'w'|'r\+'|'a'|\.ssh|\.config|\.aws|~\/\*/.test(line),
        `${line}: ${d.reason}`,
      ).toBe(false);
    }
  },
);
