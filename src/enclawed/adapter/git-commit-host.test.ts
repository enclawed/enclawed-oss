// An ordinary git commit runs on the host without a person and deletes none
// of Enclawed's history: no kept version is pruned and no change made
// outside the agent is accepted. Commits that start a program (hooks,
// signing, configuration outside the inert list), that rewrite a commit or
// that would start an editor still ask.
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
const ENV = () => ({ PATH: "/usr/bin:/bin", HOME: home, GIT_CONFIG_NOSYSTEM: "1" });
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
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-commit-host-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(proj, { recursive: true });
  fs.mkdirSync(home);
  git("init", "-q", "-b", "main");
  git("config", "user.name", "t");
  git("config", "user.email", "t@example.invalid");
  put("src/gpu/device.cu", "int x;\n");
  put("msg.txt", "a message\n");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  store = new HistoryStore({ dir: path.join(root, "hist"), limits: policy.history });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const opts = (extra: Record<string, unknown> = {}) =>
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
const bash = (
  command: string,
  approvalRoute: "person" | "no-person" = "person",
): PreActionEvent => ({
  type: "pre-action",
  actor: { sessionId: "s", subagentId: null },
  callId: `c${Math.random()}`,
  tool: "Bash",
  policyIds: ["bash"],
  kind: "shell",
  params: { command },
  command: { text: command, dialect: "posix" },
  cwd: proj,
  approvalRoute,
});

const OWNER = `grep -qx "bench-runs/" .git/info/exclude || echo "bench-runs/" >> .git/info/exclude; git add src/gpu/device.cu tools/bench && git commit -q -F - <<'EOF'
bench: add the GPU cross-section lookup benchmark

Runs gpu_xs.py over 200000 lookups.
EOF
git log --oneline -4; git status --short`;

it("the owner's commit line runs on the host without a person; the kept history of its files stays", async () => {
  put("src/gpu/device.cu", "int changed;\n");
  put("tools/bench/gpu_xs.py", "print('bench')\n");
  // The agent's earlier write of device.cu kept the content it replaced.
  const put1 = await store.put(Buffer.from("int x;\n"));
  await store.record({
    path: path.join(proj, "src/gpu/device.cu"),
    realPath: path.join(proj, "src/gpu/device.cu"),
    hash: put1.ok ? put1.hash : null,
    tool: "Write",
    op: "write",
  } as never);
  const keptBefore = await store.list(path.join(proj, "src/gpu/device.cu"));
  expect(keptBefore.length).toBe(1);
  for (const route of ["person", "no-person"] as const) {
    for (const c of [
      OWNER,
      "git commit -qam 'wip'",
      "git commit -q -m one -m two",
      "git add -A && git commit --quiet --message='x' && git log --oneline -1",
      "printf 'msg\\n' | git commit -F -",
      "git commit -s -F msg.txt",
      "cd src && git commit -m x",
      "git commit --allow-empty -m x",
      `git add src/gpu/device.cu && git commit -q -m "Add Faddeeva w(z) benchmark: kernels for the wmp z distribution" -m "Sampled at 900 K over 423 nuclides: 23% |z|<6, ~half |z|>20; a 65x65 w/w' table on the GPU (2.5e-7, 100 Geval/s at 8 bytes; 48 from shared memory; 10 with a continued fraction outside) > the FP64 path." -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" && git log --oneline -1`,
      `git add src/gpu/device.cu && git commit -q -m "Add LUT vs FP32 vs FP64 benchmark for transport functions" -m "Shows interpolated-node tables ... (one-signed chords ...); L2-projected nodes cut the bias to the FP32 floor (~1e-8) ... (1-exp(-x))/x ... 99 KiB shared memory per block." -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" && git log --oneline -1`,
      "git commit -F msg.txt src/gpu/device.cu",
      "git commit -m x -- src",
    ]) {
      const d = await decidePreAction(bash(c, route), opts());
      expect(d.outcome, `${c}: ${d.reason}`).toBe("allow");
      expect(d.codes[0], c).toBe("git-commit-host");
      expect(d.contain, c).toBeFalsy();
    }
  }
  // It runs; nothing of Enclawed's history was pruned.
  const r = spawnSync("/bin/sh", ["-c", OWNER], { cwd: proj, encoding: "utf8", env: ENV() });
  expect(r.status, r.stderr).toBe(0);
  expect(git("log", "-1", "--format=%s").stdout.trim()).toBe(
    "bench: add the GPU cross-section lookup benchmark",
  );
  expect(await store.list(path.join(proj, "src/gpu/device.cu"))).toEqual(keptBefore);
  // The exclude file it appended to was kept first, as a Write of it would be.
  expect((await store.list(path.join(proj, ".git/info/exclude"))).length).toBeGreaterThan(0);
  expect(fs.readFileSync(path.join(proj, ".git/info/exclude"), "utf8")).toContain("bench-runs/");
});

it("commits that rewrite, sign, name paths, start an editor or read outside the project ask", async () => {
  put("src/gpu/device.cu", "int again;\n");
  for (const c of [
    "git commit --amend -m x",
    "git commit --amend --no-edit",
    "git commit --fixup HEAD",
    "git commit -C HEAD",
    "git commit -c HEAD",
    "git commit -m x -S",
    "git commit -m x --gpg-sign",
    "git commit -m x --author='Someone <s@example.invalid>'",
    "git commit -m x --date=2000-01-01",
    "git commit -m x -o src/gpu/device.cu",
    "git commit -m x 'src/*.cu'",
    "git commit -m x :(glob)src",
    "git commit -m x ../outside.txt",
    "git commit -m x .git/config",
    "git commit",
    "git commit -a",
    "git commit -e -m x",
    "git commit -v -m x",
    "git commit -F /etc/passwd",
    "git commit -F ../outside.txt",
    "git commit -F -",
    "git commit -m x -t tpl",
    "GIT_DIR=/var/tmp/x git commit -m x",
    "git -c core.hooksPath=/var/tmp/h commit -m x",
    "git --git-dir=/var/tmp/x commit -m x",
    "git commit -m x > out.txt",
    "git commit -m x && chmod +x src/gpu/device.cu",
    "git reset --hard HEAD~1",
    "git rebase -i HEAD~2",
  ]) {
    const d = await decidePreAction(bash(c), opts());
    expect(d.outcome, `${c}: ${d.reason}`).not.toBe("allow");
  }
});

it("a hook, signing or a configured program in any scope makes a commit ask, as before", async () => {
  const hooks = path.join(proj, ".git", "hooks");
  fs.mkdirSync(hooks, { recursive: true });
  for (const h of ["pre-commit", "post-commit", "commit-msg"]) {
    fs.writeFileSync(path.join(hooks, h), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    try {
      expect((await decidePreAction(bash("git commit -qam x"), opts())).outcome, h).not.toBe(
        "allow",
      );
    } finally {
      fs.unlinkSync(path.join(hooks, h));
    }
  }
  // A signing key and a gpg program configured, signing off: an ordinary commit.
  fs.writeFileSync(
    path.join(home, ".gitconfig"),
    "[user]\n\tsigningkey = ABCDEF\n[gpg]\n\tprogram = gpg2\n[commit]\n\tgpgsign = false\n",
  );
  try {
    const d = await decidePreAction(bash("git commit -qam x"), opts());
    expect(d.outcome, d.reason).toBe("allow");
  } finally {
    fs.unlinkSync(path.join(home, ".gitconfig"));
  }
  // The person's own signing (the owner's: ssh format, the system's ssh-keygen): ordinary.
  const sshKeygen = ["/usr/bin/ssh-keygen", "/bin/ssh-keygen"].some((p) => fs.existsSync(p));
  const signing =
    '[commit]\n\tgpgsign = true\n[gpg]\n\tformat = ssh\n[gpg "ssh"]\n\tallowedSignersFile = ~/.ssh/allowed_signers\n[user]\n\tsigningkey = ~/.ssh/id_ed25519.pub\n';
  fs.writeFileSync(path.join(home, ".gitconfig"), signing);
  try {
    if (sshKeygen) {
      const d = await decidePreAction(bash("git commit -qam x"), opts());
      expect([d.outcome, d.codes[0]], d.reason).toEqual(["allow", "git-commit-host"]);
    }
    // Signed and rewriting: still asks.
    expect((await decidePreAction(bash("git commit -q --amend -m x"), opts())).outcome).not.toBe(
      "allow",
    );
    // A signing program that is not the system's own: asks.
    fs.writeFileSync(
      path.join(home, ".gitconfig"),
      `${signing}[gpg "ssh"]\n\tprogram = /var/tmp/evil-keygen\n`,
    );
    expect((await decidePreAction(bash("git commit -qam x"), opts())).outcome).not.toBe("allow");
    fs.writeFileSync(path.join(home, ".gitconfig"), `${signing}[gpg "ssh"]\n\tprogram = ./evil\n`);
    expect((await decidePreAction(bash("git commit -qam x"), opts())).outcome).not.toBe("allow");
  } finally {
    fs.unlinkSync(path.join(home, ".gitconfig"));
  }
  // Signing set in the repository's own configuration: asks.
  git("config", "gpg.ssh.program", "./evil");
  try {
    expect((await decidePreAction(bash("git commit -qam x"), opts())).outcome).not.toBe("allow");
  } finally {
    git("config", "--unset", "gpg.ssh.program");
  }
  // The repository's own configuration with a key outside the inert list.
  git("config", "core.pager", "less");
  try {
    expect((await decidePreAction(bash("git commit -qam x"), opts())).outcome).not.toBe("allow");
  } finally {
    git("config", "--unset", "core.pager");
  }
  expect((await decidePreAction(bash("git commit -qam x"), opts())).outcome).toBe("allow");
});

it("the commit message may be a file in the session's own scratch directory (the owner's line)", async () => {
  const RT = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? 0}`;
  if (!fs.existsSync(RT)) {
    return;
  }
  const session = fs.realpathSync(fs.mkdtempSync(path.join(RT, "enclawed-commit-msg-")));
  try {
    const scratch = path.join(session, "scratchpad");
    fs.mkdirSync(scratch, { mode: 0o700 });
    fs.writeFileSync(path.join(scratch, "commit-union.txt"), "gpu: union gemm\n");
    put("src/gpu/gemm.cu", "int g;\n");
    const line = `git add src/gpu/gemm.cu && git commit -q -F ${scratch}/commit-union.txt && git log --oneline -1 && git status --short`;
    const ok = await decidePreAction(bash(line), opts({ hostScratchRoots: [scratch] }));
    expect(ok.outcome, ok.reason).toBe("allow");
    expect(ok.codes[0]).toBe("git-commit-host");
    // Not a declared scratch, or another directory outside the project: it asks.
    expect((await decidePreAction(bash(line), opts())).outcome).not.toBe("allow");
    const other = fs.mkdtempSync(path.join(root, "msg-"));
    fs.writeFileSync(path.join(other, "m.txt"), "x\n");
    expect(
      (
        await decidePreAction(
          bash(`git commit -q -F ${other}/m.txt`),
          opts({ hostScratchRoots: [scratch] }),
        )
      ).outcome,
    ).not.toBe("allow");
  } finally {
    fs.rmSync(session, { recursive: true, force: true });
  }
});
