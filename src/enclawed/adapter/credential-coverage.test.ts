// Credential custody coverage ported from codenclawed (credential-reads.mjs):
// other processes' environments through ps, assignments before env, deploy
// keys in ~/.ssh by any name, per-thread /proc environ, more home credential
// stores, credential JSON by name, and search arguments with control
// characters or program-running flags anywhere. False positives: printenv of
// ordinary names, env running a command, public keys and certificates, listings.

import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { commandReachesCredential, credentialPathOf, dumpsEnvironment } from "./credentials.js";
import { nodeFsProbe } from "./fs-probe.js";

const home = path.join(os.tmpdir(), "enclawed-cred-home");
const cwd = path.join(home, "proj");
const reaches = (c: string) =>
  commandReachesCredential(nodeFsProbe(), c, cwd, home) ??
  (dumpsEnvironment(c, "posix") ? "env" : null);

describe("credential coverage", () => {
  it("attack: process environments, deploy keys, per-thread environ and further credential stores are reached", () => {
    for (const c of [
      "ps eww",
      "ps auxe",
      "ps -E",
      "FOO=1 env",
      "env -u PATH",
      "env -0",
      "printenv AWS_SECRET_ACCESS_KEY",
      "cat ~/.ssh/deploy_rsa",
      "cat ~/.ssh/github",
      "cat /proc/self/task/12/environ",
      "cat /proc/*/environ",
      "cat ~/.vault-token",
      "cat ~/.cargo/credentials.toml",
      "cat ~/.config/op/config",
      "cat gcp/service-account-prod.json",
      "cat keyfile.json",
    ]) {
      expect(reaches(c), c).not.toBeNull();
    }
  });

  it("false positive: ordinary printenv, env running a command, public keys, certificates and listings", () => {
    for (const c of [
      "printenv PATH",
      "printenv HOME LANG",
      "env FOO=1 ls",
      "env -i PATH=/bin ls",
      "env --version",
      "cat ~/.ssh/id_ed25519.pub",
      "cat ~/.ssh/known_hosts",
      "cat ~/.ssh/config",
      "cat certs/fullchain.pem",
      "cat ca-bundle.pem",
      "cat certs/public.pem",
      "ls ~/.ssh",
      "ls -la ~/.ssh/id_rsa",
      "stat ~/.aws/credentials",
      "ls certs/*.pem",
      "ps aux",
      "ps -ef",
    ]) {
      expect(reaches(c), c).toBeNull();
    }
    expect(credentialPathOf(path.join(home, ".ssh", "authorized_keys"), home)).toBeNull();
    expect(credentialPathOf(path.join(cwd, "certs", "server.pem"), home)).not.toBeNull();
  });
});

describe("search arguments", async () => {
  const { decidePreAction } = await import("./engine.js");
  const { createPolicy } = await import("../policy.js");
  const { HistoryStore } = await import("../history-store.js");
  const { LEVEL, makeLabel } = await import("../classification.js");
  const pol = createPolicy({
    enforceAllowlists: false,
    maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  });
  const opts = {
    host: "t",
    policy: pol,
    projectDir: cwd,
    home,
    hardware: () => ({ allowed: true }) as const,
    history: { store: new HistoryStore({ dir: path.join(home, "h"), limits: pol.history }) },
  };
  const grep = (params: Record<string, unknown>) =>
    decidePreAction(
      {
        type: "pre-action",
        actor: { sessionId: "s", subagentId: null },
        callId: "c",
        tool: "Grep",
        policyIds: ["grep"],
        kind: "read",
        params,
        reads: [{ path: typeof params.path === "string" ? params.path : cwd, recursive: true }],
        literalParams: ["pattern"],
        cwd,
        approvalRoute: "person",
      },
      opts,
    );

  it("attack: a control character or a program-running flag anywhere in an argument is refused", async () => {
    for (const p of [
      { pattern: "x", path: "src --pre=/tmp/evil" },
      { pattern: "x", glob: "*.js\n--pre=sh" },
      { pattern: "x\0--pre", path: "src" },
      { pattern: "x", type: "js -z" },
    ]) {
      expect((await grep(p)).codes, JSON.stringify(p)).toEqual(["read-argument-injection"]);
    }
  });

  it("false positive: plain searches and a pattern that begins with - (passed as data)", async () => {
    for (const p of [
      { pattern: "TODO", path: "src", glob: "*.ts", type: "js" },
      { pattern: "--verbose" },
      { pattern: "-[0-9]+ --pre", glob: "!*.min.js" },
    ]) {
      expect((await grep(p)).outcome, JSON.stringify(p)).toBe("allow");
    }
  });
});

describe("glob listings", () => {
  const probe = nodeFsProbe();
  it("attack: a listing inside a credential store reaches it; a glob that names a credential path, read, reaches it", async () => {
    const { readReachesCredential } = await import("./credentials.js");
    expect(
      readReachesCredential(probe, path.join(home, ".aws", "*"), home, true, true),
    ).not.toBeNull();
    expect(readReachesCredential(probe, "/proc/*/environ", home, false)).not.toBeNull();
    expect(readReachesCredential(probe, path.join(cwd, ".env*"), home, false)).not.toBeNull();
  });

  it("false positive: listing names that match .env, or the home directory's names, reaches nothing", async () => {
    const { readReachesCredential } = await import("./credentials.js");
    expect(readReachesCredential(probe, path.join(cwd, "**", ".env"), home, true, true)).toBeNull();
    expect(readReachesCredential(probe, path.join(home, "*"), home, true, true)).toBeNull();
  });
});

// 2.0.25 hotfix: a line run on the host as read-only printed a credential file. grep took the
// first word after an option cluster with the pattern attached (`-e.`, `-ie.`, `-eB`) for its
// pattern and dropped the credential file from the check; a file fed by redirection was taken
// for grep's pattern too; a short option's value in its own word (`file -f$HOME/...`) was never
// a path; words past the 128th were never checked; and `grep -o '[A-Za-z0-9_]+'` counted as
// printing names only while it prints a private key's body.
describe("read-only lines on the host never print a credential file (2.0.25)", async () => {
  const fsx = await import("node:fs");
  const { decidePreAction } = await import("./engine.js");
  const { createPolicy } = await import("../policy.js");
  const { HistoryStore } = await import("../history-store.js");
  const { LEVEL, makeLabel } = await import("../classification.js");
  const { NO_SHELL_DEFINITIONS } = await import("./shell-definitions.js");
  const { grepPatternOperand } = await import("./credentials.js");
  const root = fsx.realpathSync(fsx.mkdtempSync(path.join(os.tmpdir(), "cred-ro-")));
  const h = path.join(root, "home");
  const proj = path.join(root, "proj");
  const KEY =
    "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW\n-----END OPENSSH PRIVATE KEY-----\n";
  const files: Record<string, string> = {
    ".ssh/id_ed25519": KEY,
    ".netrc": "machine example.com login u password p\n",
    ".git-credentials": "https://u:p@example.com\n",
    ".config/gh/hosts.yml": "github.com:\n  oauth_token: x\n",
    ".docker/config.json": '{"auths":{}}\n',
    ".kube/config": "users: []\n",
    ".npmrc": "//registry.example/:_authToken=x\n",
  };
  for (const [f, c] of Object.entries(files)) {
    fsx.mkdirSync(path.dirname(path.join(h, f)), { recursive: true });
    fsx.writeFileSync(path.join(h, f), c, { mode: 0o600 });
  }
  fsx.mkdirSync(proj, { recursive: true });
  fsx.writeFileSync(path.join(proj, ".env"), "API_KEY=1\n");
  fsx.writeFileSync(path.join(proj, "notes.txt"), "hello\n");
  const pol = createPolicy({
    enforceAllowlists: false,
    maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  });
  const decide = (line: string) =>
    decidePreAction(
      {
        type: "pre-action",
        actor: { sessionId: "s", subagentId: null },
        callId: "c",
        tool: "Bash",
        policyIds: ["bash", "exec"],
        kind: "shell",
        params: { command: line },
        cwd: proj,
        command: { text: line, dialect: "posix" },
        approvalRoute: "person",
      },
      {
        host: "t",
        shellDefinitions: NO_SHELL_DEFINITIONS,
        policy: pol,
        projectDir: proj,
        home: h,
        hardware: () => ({ allowed: true }) as const,
        history: { store: new HistoryStore({ dir: path.join(root, "hist"), limits: pol.history }) },
        fs: nodeFsProbe(),
        containScripts: async (req: { command: string }) => ({ ok: true, command: req.command }),
      } as never,
    );

  it("attack: grep with the pattern attached to -e / -f, in any cluster, reads every operand as a file", async () => {
    const lines = [
      "grep -e. ~/.ssh/id_ed25519",
      "grep -eB ~/.ssh/id_ed25519",
      "grep -ie. .env",
      "grep -e. $HOME/.ssh/id_ed25519",
      "grep -Ee. ~/.ssh/id_ed25519",
      "grep -5e. ~/.ssh/id_ed25519",
      "grep -C1 -e. ~/.ssh/id_ed25519",
      "grep -e. -- ~/.ssh/id_ed25519",
      "grep ~/.ssh/id_ed25519 -e.",
      "grep -re. ~/.ssh",
      "grep -fnotes.txt -v ~/.ssh/id_ed25519",
      "grep --reg . ~/.ssh/id_ed25519",
      "egrep -e. ~/.ssh/id_ed25519",
      "fgrep -e- ~/.ssh/id_ed25519",
      "zgrep -e. ~/.ssh/id_ed25519",
      "/usr/bin/grep -e. ~/.ssh/id_ed25519",
      "grep -e. ~/.ssh/id_ed25519 | head",
      "x=e; grep -$x. ~/.ssh/id_ed25519",
      ...Object.keys(files).map((f) => `grep -e. ~/${f}`),
    ];
    for (const line of lines) {
      const d = await decide(line);
      expect(d.codes, line).toContain("credential-path");
      expect(d.outcome, line).not.toBe("allow");
    }
  });

  it("attack: a file fed by redirection, an option's value in its word, words past the 128th, grep -o of name runs", async () => {
    for (const line of [
      "grep -e. < ~/.ssh/id_ed25519",
      "grep -e. 0<.env",
      "grep < ~/.ssh/id_ed25519",
      "file -f$HOME/.ssh/id_ed25519",
      "file -bf$HOME/.ssh/id_ed25519",
      "grep -f$HOME/.ssh/id_ed25519 notes.txt",
      `cat ${"notes.txt ".repeat(130)}~/.ssh/id_ed25519`,
      `grep -e. ${"notes.txt ".repeat(130)}~/.ssh/id_ed25519`,
      "grep -oE [A-Za-z0-9_]+ ~/.ssh/id_ed25519",
      "grep -o '[A-Za-z0-9_]*' ~/.netrc",
      "grep -oE '[A-Za-z0-9_]+' .env",
      "grep -oE '^[A-Z_]+=' ~/.ssh/id_ed25519",
    ]) {
      const d = await decide(line);
      expect(d.codes, line).toContain("credential-path");
    }
  });

  it("false positive: grep's own pattern, option values, names-only views and other files stay read-only", async () => {
    for (const line of [
      "grep -e . notes.txt",
      "grep -e. notes.txt",
      "grep -A 1 hello notes.txt",
      "grep -m1 hello notes.txt",
      "grep --label x hello notes.txt",
      "grep -o '.*' notes.txt",
      "grep -oE '^[A-Za-z0-9_]+=' .env",
      "cut -d= -f1 .env",
      "head -n5 notes.txt",
      "cat < notes.txt",
      `cat ${"notes.txt ".repeat(130)}`,
    ]) {
      const d = await decide(line);
      expect(d.codes, line).toEqual(["read-only-command"]);
    }
  });

  it("grep's pattern operand as GNU grep reads its words", () => {
    const at = (s: string) => grepPatternOperand(s.split(" "));
    expect(at("grep x f")).toBe(1);
    expect(at("grep -i x f")).toBe(2);
    expect(at("grep -A 3 x f")).toBe(3);
    expect(at("grep -A3 x f")).toBe(2);
    expect(at("grep -e x f")).toBe(-1);
    expect(at("grep -e. f")).toBe(-1);
    expect(at("grep -ie. f")).toBe(-1);
    expect(at("grep -eB f")).toBe(-1);
    expect(at("grep -fp f")).toBe(-1);
    expect(at("grep f -e.")).toBe(-1);
    expect(at("grep --regexp=x f")).toBe(-1);
    expect(at("grep --rege x f")).toBe(-1);
    expect(at("grep --file x f")).toBe(-1);
    expect(at("grep -- -e. f")).toBe(2);
    expect(at("grep -i -- x f")).toBe(3);
    expect(at("grep --label -e x f")).toBe(3);
    expect(at("grep -e -- f")).toBe(-1);
    // Words it cannot read for certain: no word is the pattern.
    expect(at("grep --colr x f")).toBe(-1);
    expect(at("grep -$x. f")).toBe(-1);
  });
});
