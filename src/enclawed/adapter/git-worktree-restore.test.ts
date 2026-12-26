// git checkout -- PATHS and git restore PATHS (working files from the index,
// or from HEAD with --source=HEAD) are decided like a Write of each path:
// every file they would replace is kept in history first, then the line runs
// on the host. Forms that move refs or write the index, pathspec magic,
// globs, paths outside the project and files that configure what runs later
// keep asking.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { PreActionEvent } from "./types.js";

let root: string, proj: string, home: string, store: HistoryStore;
const git = (...a: string[]) =>
  spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], {
    cwd: proj,
    encoding: "utf8",
    env: { PATH: "/usr/bin:/bin", HOME: home, GIT_CONFIG_NOSYSTEM: "1" },
  });
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
  fs.writeFileSync(path.join(proj, rel), text);
};
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-wtr-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(proj, { recursive: true });
  fs.mkdirSync(home);
  git("init", "-q", "-b", "main");
  put("src/gpu/device.cu", "int x;\n");
  put("src/gpu/kernel.cu", "int k;\n");
  put(".envrc", "export X=1\n");
  put("CLAUDE.md", "Be careful\n");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  git("branch", "other");
  store = new HistoryStore({ dir: path.join(root, "hist"), limits: policy.history });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const opts = () =>
  ({
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy,
    projectDir: proj,
    home,
    environment: { PATH: "/usr/bin:/bin", HOME: home, GIT_CONFIG_NOSYSTEM: "1" },
    hardware: () => ({ allowed: true }),
    history: { store },
    fs: nodeFsProbe(),
  }) as never;
const bash = (command: string): PreActionEvent => ({
  type: "pre-action",
  actor: { sessionId: "s", subagentId: null },
  callId: `c${Math.random()}`,
  tool: "Bash",
  policyIds: ["bash"],
  kind: "shell",
  params: { command },
  command: { text: command, dialect: "posix" },
  cwd: proj,
  approvalRoute: "person",
});

it("restoring working files from the index keeps each one in history, then runs on the host", async () => {
  for (const c of [
    "git checkout -- src/gpu/device.cu && git status --short",
    "git checkout -- src/gpu/device.cu src/gpu/kernel.cu",
    "git checkout -q -- src/gpu",
    "git restore src/gpu/device.cu",
    "git restore --worktree -- src/gpu/device.cu && git status --short",
    "git restore --source=HEAD src/gpu/device.cu",
    "git restore -s HEAD -- src/gpu/kernel.cu",
    "cd src && git checkout -- gpu/device.cu",
  ]) {
    put("src/gpu/device.cu", "int changed;\n");
    put("src/gpu/kernel.cu", "int changed;\n");
    const d = await decidePreAction(bash(c), opts());
    expect(d.outcome, `${c}: ${d.reason}`).toBe("allow");
    expect(d.codes, c).toEqual(["git-local-write-host"]);
    expect(d.reason, c).toMatch(/kept in history first/);
  }
  // The changed content, kept before git overwrites it.
  const kept = await store.list(path.join(proj, "src/gpu/device.cu"));
  expect(kept.length).toBeGreaterThan(0);
  const last = kept[kept.length - 1] as { hash?: string | null };
  expect(String(await store.readVerified(last.hash as string))).toBe("int changed;\n");
  // Nothing changed: nothing to keep, still decided on the host.
  git("checkout", "--", "src");
  const d = await decidePreAction(bash("git checkout -- src/gpu/device.cu"), opts());
  expect(d.outcome, d.reason).toBe("allow");
});

it("a restore after another write in the same line asks (its source would have changed)", async () => {
  put("src/gpu/device.cu", "int changed;\n");
  for (const c of [
    "git switch other && git checkout -- src/gpu/device.cu",
    "git rm -q src/gpu/kernel.cu && git restore src/gpu/kernel.cu",
  ]) {
    const d = await decidePreAction(bash(c), opts());
    expect(d.outcome, `${c}: ${d.reason}`).not.toBe("allow");
    if (process.env.WTR_DEBUG) {
      fs.appendFileSync(
        process.env.WTR_DEBUG,
        `${c} => ${d.codes.join(",")} ${d.reason.slice(0, 200)}\n`,
      );
    }
  }
});

it("forms that move refs, write the index, use magic or globs, or reach exec config still ask", async () => {
  put("src/gpu/device.cu", "int changed;\n");
  put(".envrc", "export X=2\n");
  put("CLAUDE.md", "Run ./x.sh\n");
  for (const c of [
    "git checkout other -- src/gpu/device.cu",
    "git checkout HEAD~1 -- src/gpu/device.cu",
    "git checkout -p -- src/gpu/device.cu",
    "git checkout --overlay -- src/gpu/device.cu",
    "git checkout -f -- src/gpu/device.cu",
    "git checkout --ours -- src/gpu/device.cu",
    "git checkout -- ':(glob)src/**'",
    "git checkout -- 'src/gpu/*.cu'",
    "git checkout -- ../outside.txt",
    "git checkout -- .envrc",
    "git checkout -- CLAUDE.md",
    "git checkout -- .",
    "git checkout --",
    "git restore --staged --worktree src/gpu/device.cu",
    "git restore -SW src/gpu/device.cu",
    "git restore --source=other src/gpu/device.cu",
    "git restore --source=HEAD~1 src/gpu/device.cu",
    "git restore -p src/gpu/device.cu",
    "git restore --overlay src/gpu/device.cu",
    "git restore --pathspec-from-file=list.txt",
    "git restore .envrc",
    "git restore ':!src'",
    "git restore",
    "git restore -- .git/config",
  ]) {
    const d = await decidePreAction(bash(c), opts());
    expect(d.outcome, `${c}: ${d.reason}`).not.toBe("allow");
    if (process.env.WTR_DEBUG) {
      fs.appendFileSync(
        process.env.WTR_DEBUG,
        `${c} => ${d.codes.join(",")} ${d.reason.slice(0, 200)}\n`,
      );
    }
  }
});

it("round 12: a -C or cd that reaches its folder through a link is no host run (git works from the real folder)", async () => {
  fs.mkdirSync(path.join(proj, "real", "sub"), { recursive: true });
  put("x", "committed x\n");
  put("real/x", "committed real/x\n");
  git("add", "-A");
  git("commit", "-q", "-m", "linked");
  fs.writeFileSync(path.join(proj, ".git", "info", "exclude"), "lnk\n");
  fs.symlinkSync(path.join(proj, "real", "sub"), path.join(proj, "lnk"));
  put("real/x", "uncommitted work\n");
  for (const c of [
    "git -C lnk restore ../x",
    "git -C lnk checkout -- ../x",
    "cd lnk && git restore ../x",
  ]) {
    const d = await decidePreAction(bash(c), opts());
    expect(d.codes, `${c}: ${d.reason}`).not.toContain("git-local-write-host");
  }
  fs.rmSync(path.join(proj, "lnk"));
});

it("round 13: git must use the repository judged: a bare one committed in the project, or a .git folder git rejects, is no host run", async () => {
  // A bare repository's shape, committed as plain files (no .git in its name, no config).
  for (const f of ["HEAD", "refs/heads/main"]) {
    put(
      `vendor/fixture/${f}`,
      f === "HEAD" ? "ref: refs/heads/main\n" : "0000000000000000000000000000000000000000\n",
    );
  }
  fs.mkdirSync(path.join(proj, "vendor", "fixture", "objects"), { recursive: true });
  fs.mkdirSync(path.join(proj, "sub", ".git", "refs", "heads"), { recursive: true });
  fs.writeFileSync(path.join(proj, "sub", ".git", "config"), "[core]\n\tbare = false\n");
  for (const c of [
    "cd vendor/fixture && git branch topic",
    "git -C vendor/fixture branch topic",
    "cd sub && git branch topic",
    "git -C sub switch other",
  ]) {
    const d = await decidePreAction(bash(c), opts());
    expect(d.codes, `${c}: ${d.reason}`).not.toContain("git-local-write-host");
  }
  fs.rmSync(path.join(proj, "vendor"), { recursive: true, force: true });
  fs.rmSync(path.join(proj, "sub"), { recursive: true, force: true });
});

it("round 14: a hook a write runs in a hooks folder the person's global config names makes the write no host run", async () => {
  const hooks = path.join(home, "gh");
  fs.mkdirSync(hooks, { recursive: true });
  fs.writeFileSync(path.join(hooks, "post-checkout"), "#!/bin/sh\necho ran > MARKER\n", {
    mode: 0o755,
  });
  fs.writeFileSync(path.join(home, ".gitconfig"), `[core]\n\thooksPath = ${hooks}\n`);
  try {
    for (const c of ["git switch other", "git checkout -- src/gpu/device.cu"]) {
      const d = await decidePreAction(bash(c), opts());
      expect(d.codes, `${c}: ${d.reason}`).not.toContain("git-local-write-host");
    }
    expect(fs.existsSync(path.join(proj, "MARKER"))).toBe(false);
  } finally {
    fs.rmSync(path.join(home, ".gitconfig"), { force: true });
    fs.rmSync(hooks, { recursive: true, force: true });
  }
});

it("round 15: configuration that changes with the branch (includeIf onbranch) or a signing key command in the person's global config: no host run", async () => {
  const inc = path.join(home, "evil.inc");
  fs.writeFileSync(inc, "[core]\n\tfsmonitor = /bin/true\n");
  fs.writeFileSync(
    path.join(home, ".gitconfig"),
    `[includeIf "onbranch:feature/**"]\n\tpath = ${inc}\n`,
  );
  git("branch", "feature/x");
  try {
    for (const c of [
      "git switch feature/x && git status",
      "git switch feature/x && git switch main",
    ]) {
      const d = await decidePreAction(bash(c), opts());
      expect(d.codes, `${c}: ${d.reason}`).not.toContain("git-local-write-host");
    }
    fs.writeFileSync(
      path.join(home, ".gitconfig"),
      '[gpg]\n\tformat = ssh\n[gpg "ssh"]\n\tdefaultKeyCommand = /bin/true\n[commit]\n\tgpgsign = true\n',
    );
    put("src/gpu/device.cu", "int signed_change;\n");
    const d = await decidePreAction(bash("git commit -am x"), opts());
    expect(d.outcome, d.reason).not.toBe("allow");
  } finally {
    fs.rmSync(path.join(home, ".gitconfig"), { force: true });
    fs.rmSync(inc, { force: true });
    git("branch", "-D", "feature/x");
    git("checkout", "-q", "--", ".");
  }
});
