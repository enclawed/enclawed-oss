// The owner's own git configuration (ssh signing with a key under ~/.ssh, a
// credential helper that is a program, safe.directory entries) and a commit
// message in Claude Code's scratchpad under the session's private temporary
// directory (TMPDIR=<privateTmp>, so <privateTmp>/claude-<uid>/<project>/<session>/scratchpad,
// with no host scratch root declared for it): an ordinary commit runs on the
// host without a person. A message file in a temporary directory that is not
// the session's own still asks.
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

const uid = process.getuid?.() ?? -1;
const RT = `/run/user/${uid}`;
const sshKeygen = ["/usr/bin/ssh-keygen", "/bin/ssh-keygen"].some((p) => fs.existsSync(p));
const usable = fs.existsSync(RT) && sshKeygen;

let root: string, proj: string, home: string, scratch: string, rt: string, store: HistoryStore;
const ENV = () => ({
  // The owner's PATH: user directories (writable by them) before the system's.
  PATH: `${home}/venvs/openmc-gpu/bin:${home}/.elan/bin:${home}/.local/bin:${home}/.cargo/bin:${home}/.npm-global/bin:/usr/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/sbin:/bin`,
  HOME: home,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_EDITOR: "true",
});
const git = (...a: string[]) => spawnSync("git", a, { cwd: proj, encoding: "utf8", env: ENV() });
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
  fs.writeFileSync(path.join(proj, rel), text);
};
const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const OWNER_GLOBAL = (h: string) => `[user]
\temail = t@example.invalid
\tname = T
\tsigningkey = ${h}/.ssh/id_rsa_owner.pub
[init]
\tdefaultbranch = main
[credential "https://github.com"]
\thelper =
\thelper = !/usr/bin/gh auth git-credential
[credential "https://gist.github.com"]
\thelper =
\thelper = !/usr/bin/gh auth git-credential
[gpg "ssh"]
\tallowedsignersfile = ${h}/.ssh/allowed_signers
[safe]
\tdirectory = /var/tmp/elsewhere-a
\tdirectory = /var/tmp/elsewhere-b
[gpg]
\tformat = ssh
[commit]
\tgpgsign = true
`;

beforeAll(() => {
  if (!usable) {
    return;
  }
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-commit-owner-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(proj, { recursive: true });
  fs.mkdirSync(path.join(home, ".ssh"), { recursive: true, mode: 0o700 });
  for (const d of [
    "venvs/openmc-gpu/bin",
    ".elan/bin",
    ".local/bin",
    ".cargo/bin",
    ".npm-global/bin",
  ]) {
    fs.mkdirSync(path.join(home, d), { recursive: true });
  }
  fs.writeFileSync(path.join(home, ".ssh", "id_rsa_owner.pub"), "ssh-rsa AAAA t\n");
  fs.writeFileSync(path.join(home, ".ssh", "allowed_signers"), "t ssh-rsa AAAA\n");
  git("init", "-q", "-b", "main");
  put("CMakeLists.txt", "x\n");
  put("tools/bench/geometry_check.py", "print(1)\n");
  git(
    "-c",
    "commit.gpgsign=false",
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@e.invalid",
    "add",
    "-A",
  );
  git(
    "-c",
    "commit.gpgsign=false",
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@e.invalid",
    "commit",
    "-qm",
    "base",
  );
  // The owner's repository configuration: core, remote and branch keys only.
  git("remote", "add", "origin", "https://github.com/example/openmc-gpu.git");
  git("remote", "add", "upstream", "https://github.com/example/openmc.git");
  git("config", "remote.upstream.fetch", "+refs/heads/develop:refs/remotes/upstream/develop");
  git("config", "branch.develop.remote", "origin");
  git("config", "branch.develop.merge", "refs/heads/develop");
  fs.writeFileSync(path.join(home, ".gitconfig"), OWNER_GLOBAL(home));
  // The adapter's session temporary directory under the runtime directory.
  rt = fs.mkdtempSync(path.join(RT, "enclawed-code-tmp-"));
  scratch = path.join(rt, `claude-${uid}`, "-home-x-openmc-gpu", "session-1", "scratchpad");
  // Claude Code's own modes: its per-user folder and the scratchpad 0700, the rest 0755.
  fs.mkdirSync(scratch, { recursive: true, mode: 0o755 });
  fs.chmodSync(path.join(rt, `claude-${uid}`), 0o700);
  fs.chmodSync(scratch, 0o700);
  fs.writeFileSync(path.join(scratch, "commit-geometry.txt"), "geometry: check\n\nbody\n");
  store = new HistoryStore({ dir: path.join(root, "hist"), limits: policy.history });
});
afterAll(() => {
  if (root) {
    fs.rmSync(root, { recursive: true, force: true });
  }
  if (rt) {
    fs.rmSync(rt, { recursive: true, force: true });
  }
});

const opts = (extra: Record<string, unknown> = { privateTmp: rt }) =>
  ({
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy,
    projectDir: proj,
    home,
    environment: ENV(),
    hardware: () => ({ allowed: true }),
    history: { store },
    fs: nodeFsProbe(),
    ...extra,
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

it.runIf(usable)("the owner's commit with the owner's configuration runs on the host", async () => {
  put("CMakeLists.txt", "y\n");
  put("tools/bench/geometry_check.py", "print(2)\n");
  const line = `git add CMakeLists.txt tools/bench/geometry_check.py && git commit -q -F ${scratch}/commit-geometry.txt && git log --oneline -1 && git status --short`;
  const d = await decidePreAction(bash(line), opts());
  expect([d.outcome, d.codes[0]], d.reason).toEqual(["allow", "git-commit-host"]);
  // With no git add on the line, a read-only tail piped to head (preview 7), -m alone, -a.
  for (const l of [
    `git commit -q -F ${scratch}/commit-geometry.txt && git log --oneline -1 && git status --short | head`,
    "git commit -q -m 'x'",
    "git commit -q -a -m 'x'",
  ]) {
    const e = await decidePreAction(bash(l), opts());
    expect([e.outcome, e.codes[0]], `${l}: ${e.reason}`).toEqual(["allow", "git-commit-host"]);
  }
  // The commit part alone (what an "always" decides per part): ordinary too.
  const alone = await decidePreAction(
    bash(`git commit -q -F ${scratch}/commit-geometry.txt`),
    opts(),
  );
  expect([alone.outcome, alone.codes[0]], alone.reason).toEqual(["allow", "git-commit-host"]);
});

it.runIf(usable)(
  "attack: a message file in a temporary directory that is not the session's own asks",
  async () => {
    const other = fs.mkdtempSync(path.join(RT, "enclawed-other-"));
    try {
      fs.writeFileSync(path.join(other, "m.txt"), "x\n");
      // Not the session's private tmp: no scratch root covers it.
      for (const extra of [{}, { privateTmp: rt }]) {
        const d = await decidePreAction(bash(`git commit -q -F ${other}/m.txt`), opts(extra));
        expect(d.outcome === "allow", d.reason).toBe(false);
      }
      // A private tmp writable by others is no scratch.
      fs.chmodSync(other, 0o777);
      const d = await decidePreAction(
        bash(`git commit -q -F ${other}/m.txt`),
        opts({ privateTmp: other }),
      );
      expect(d.outcome === "allow", d.reason).toBe(false);
    } finally {
      fs.rmSync(other, { recursive: true, force: true });
    }
  },
);

it.runIf(usable)(
  "a commit not run on the host as an ordinary one says why, never as an approval point",
  async () => {
    const d = await decidePreAction(
      bash("git commit -q -m x && git log --oneline -1"),
      opts({ privateTmp: rt, environment: { ...ENV(), GIT_DIR: `${proj}/.git` } }),
    );
    expect(d.outcome).not.toBe("allow");
    expect(d.reason).toMatch(/not an ordinary git commit .*GIT_ variable/);
    expect(d.reason).not.toMatch(/approval point/);
  },
);
