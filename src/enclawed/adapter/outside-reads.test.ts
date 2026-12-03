import { spawnSync } from "node:child_process";
// Reads outside the project from shell lines: ls, test and hook-free git reads
// of a repository whose own configuration starts no program run on the host.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { PreActionEvent } from "./types.js";
it("reads outside the project: the owner's loop runs on the host; a repository whose config starts a program, or a credential store, does not", async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-outread-")));
  const home = path.join(root, "home");
  const proj = path.join(home, "openmc_gpu");
  fs.mkdirSync(proj, { recursive: true });
  for (const r of ["openmc", "src/openmc"]) {
    fs.mkdirSync(path.join(home, r), { recursive: true });
    spawnSync("git", ["init", "-q"], { cwd: path.join(home, r) });
    spawnSync("git", ["remote", "add", "origin", "https://example.invalid/x.git"], {
      cwd: path.join(home, r),
    });
  }
  spawnSync("git", ["init", "-q"], { cwd: proj });
  const policy = createPolicy({
    enforceAllowlists: false,
    maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  });
  const decide = (line: string) =>
    decidePreAction(
      {
        type: "pre-action",
        actor: { sessionId: "s", subagentId: null },
        callId: `c${Math.random()}`,
        tool: "Bash",
        policyIds: ["bash", "exec"],
        kind: "shell",
        params: { command: line },
        cwd: proj,
        command: { text: line, dialect: "posix" },
        approvalRoute: "person",
      } as PreActionEvent,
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
        containScripts: async (req: { command: string }) => ({
          ok: true as const,
          command: req.command,
        }),
      } as never,
    );
  try {
    for (const line of [
      `for d in ~/openmc ~/src/openmc ~/exasmr ~/src/exasmr ~/openmc-exasmr ~/src; do [ -e "$d" ] && echo "== $d" && ls "$d" | head -20 && git -C "$d" remote get-url origin 2>/dev/null; done`,
      "git -C ~/openmc remote get-url --push origin",
      "git -C ~/src/openmc log --oneline -3",
    ]) {
      const d = await decide(line);
      expect([d.outcome, d.codes], `${line}: ${d.reason}`).toEqual([
        "allow",
        ["read-only-command"],
      ]);
    }
    // That repository's own configuration starts a program: asks.
    for (const [key, value, line] of [
      ["core.pager", "less", "git -C ~/openmc log --oneline -3"],
      ["core.fsmonitor", "./w.sh", "git -C ~/openmc status --short"],
    ]) {
      spawnSync("git", ["config", key, value], { cwd: path.join(home, "openmc") });
      try {
        const d = await decide(line);
        expect(d.outcome === "allow" && !d.contain, `${key}: ${d.reason}`).toBe(false);
      } finally {
        spawnSync("git", ["config", "--unset", key], { cwd: path.join(home, "openmc") });
      }
    }
    // remote forms that reach the network, or change the configuration: not read-only.
    for (const line of [
      "git -C ~/openmc remote show origin",
      "git -C ~/openmc remote get-url origin x",
      "git -C ~/openmc remote set-url origin y",
    ]) {
      const d = await decide(line);
      expect(d.codes.includes("read-only-command"), line).toBe(false);
    }
    // A credential store: as today, never read without a person.
    fs.mkdirSync(path.join(home, ".ssh"), { recursive: true });
    fs.writeFileSync(path.join(home, ".ssh", "id_rsa"), "-----BEGIN OPENSSH PRIVATE KEY-----\n");
    const ssh = await decide("cat ~/.ssh/id_rsa");
    expect(ssh.outcome).not.toBe("allow");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

it("a listing of a directory that holds a protected one shows names only; a pattern never matches a dot name", async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-dotglob-")));
  const home = path.join(root, "home");
  const proj = path.join(home, "openmc_gpu");
  const state = path.join(home, ".enclawed");
  try {
    fs.mkdirSync(path.join(state, "x"), { recursive: true });
    fs.writeFileSync(path.join(state, "x", "key"), "secret\n");
    fs.mkdirSync(proj, { recursive: true });
    for (const r of ["openmc", "exasmr"]) {
      fs.mkdirSync(path.join(home, r), { recursive: true });
      spawnSync("git", ["init", "-q"], { cwd: path.join(home, r) });
    }
    spawnSync("git", ["init", "-q"], { cwd: proj });
    const policy = createPolicy({
      enforceAllowlists: false,
      maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
      defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    });
    const decide = (line: string) =>
      decidePreAction(
        {
          type: "pre-action",
          actor: { sessionId: "s", subagentId: null },
          callId: `c${Math.random()}`,
          tool: "Bash",
          policyIds: ["bash", "exec"],
          kind: "shell",
          params: { command: line },
          cwd: proj,
          command: { text: line, dialect: "posix" },
          approvalRoute: "person",
        } as PreActionEvent,
        {
          host: "test-host",
          shellDefinitions: NO_SHELL_DEFINITIONS,
          policy,
          projectDir: proj,
          home,
          secretPaths: [state],
          hardware: () => ({ allowed: true }),
          history: {
            store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }),
          },
          fs: nodeFsProbe(),
          environment: { PATH: "/usr/bin:/bin", HOME: home },
        } as never,
      );
    const owner = `cd ${home} && ls; for d in */; do [ -d "$d.git" ] && echo "GIT: $d $(git -C "$d" remote get-url origin 2>/dev/null)"; done`;
    const d = await decide(owner);
    expect(d.codes.includes("secret-path"), d.reason).toBe(false);
    // A walk of the home whose name tests no credential store's or protected entry can
    // match (the owner's: -name .git -type d, with -newer): names only, on the host.
    fs.mkdirSync(path.join(home, ".ssh"), { recursive: true });
    fs.writeFileSync(path.join(home, ".ssh", "id_rsa"), "k");
    for (const line of [
      `find ${home} -maxdepth 3 -name ".git" -type d -newer ${proj} 2>/dev/null`,
      `find ~ -maxdepth 3 -name .git -type d -newermt "2026-11-01" -size -1M`,
    ]) {
      const f = await decide(line);
      expect([f.outcome, f.codes], `${line}: ${f.reason}`).toEqual([
        "allow",
        ["read-only-command"],
      ]);
    }
    for (const bad of [
      "ls ~/.enclawed",
      "cat ~/.enclawed/*",
      "cat ~/.enclawed/x/key",
      "ls ~/.*",
      `ls ${home}/.e*`,
      "find ~/.enclawed",
      "find ~ -name '*.json' -exec cat {} +",
      "find ~ -maxdepth 3 -name 'id_*' -newer x",
      "find ~ -maxdepth 3 -newer x",
    ]) {
      const b = await decide(bad);
      expect(b.outcome, `${bad}: ${b.reason}`).not.toBe("allow");
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
