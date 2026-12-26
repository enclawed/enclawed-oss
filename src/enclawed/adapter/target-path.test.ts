// Paths through a process's view of the file system (/proc/<pid>/cwd/..,
// /proc/<pid>/root, /dev/fd/<n>) and `..` after a link: every rule decides on
// what the kernel opens, not on the text (#106).

import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction, type EngineOptions } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import { targetPathRefusal } from "./target-path.js";
import type { PreActionEvent } from "./types.js";

let root: string;
let proj: string;
let home: string;
let state: string;
let child: ChildProcess;
let fdChild: ChildProcess;

beforeAll(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-target-path-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  state = path.join(home, ".enclawed");
  for (const d of [
    proj,
    path.join(home, ".ssh"),
    path.join(home, ".claude"),
    path.join(state, "history"),
  ]) {
    fs.mkdirSync(d, { recursive: true });
  }
  fs.writeFileSync(path.join(state, "history", "index.jsonl"), "{}\n");
  fs.writeFileSync(path.join(home, ".claude", ".credentials.json"), "{}\n");
  fs.writeFileSync(path.join(home, ".ssh", "id_ed25519"), "-----BEGIN OPENSSH PRIVATE KEY-----\n");
  fs.writeFileSync(path.join(proj, ".env"), "DB_PASSWORD=x\n");
  fs.writeFileSync(path.join(proj, "a.txt"), "x\n");
  fs.mkdirSync(path.join(state, "history", "objects"), { recursive: true });
  // A link in the project to a directory inside Enclawed's state: `l/..` is the history dir.
  fs.symlinkSync(path.join(state, "history", "objects"), path.join(proj, "l"));
  fs.mkdirSync(path.join(proj, "sub"));
  child = spawn("sleep", ["60"], { cwd: proj, stdio: "ignore" });
  fdChild = spawn("sleep", ["60"], {
    cwd: proj,
    stdio: [fs.openSync(path.join(home, ".ssh", "id_ed25519"), "r"), "ignore", "ignore"],
  });
  await new Promise((r) => setTimeout(r, 200));
});

afterAll(() => {
  child.kill();
  fdChild.kill();
  fs.rmSync(root, { recursive: true, force: true });
});

function opts(): EngineOptions {
  const policy = createPolicy({
    enforceAllowlists: false,
    maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  });
  return {
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy,
    projectDir: proj,
    home,
    hardware: () => ({ allowed: true }),
    history: {
      store: new HistoryStore({ dir: path.join(state, "history"), limits: policy.history }),
    },
    protected: { paths: [state], prefixes: [] },
    secretPaths: [state, path.join(home, ".claude", ".credentials.json")],
    fs: nodeFsProbe(),
  };
}

function ev(o: Partial<PreActionEvent>): PreActionEvent {
  return {
    type: "pre-action",
    actor: { sessionId: "s", subagentId: null },
    callId: `c-${Math.random().toString(36).slice(2)}`,
    tool: "Read",
    policyIds: ["read"],
    kind: "read",
    params: {},
    cwd: proj,
    approvalRoute: "no-person",
    ...o,
  };
}

const read = (p: string) => ev({ params: { file_path: p }, reads: [{ path: p }] });
const bash = (command: string) =>
  ev({
    tool: "Bash",
    policyIds: ["bash"],
    kind: "shell",
    params: { command },
    command: { text: command, dialect: "posix" },
  });
const write = (p: string) =>
  ev({
    tool: "Write",
    policyIds: ["write"],
    kind: "fs-write",
    params: { file_path: p, content: "x" },
    writes: [{ path: p, op: "write" }],
  });

describe("#106 process-view paths", () => {
  const forms = () => {
    const c = `/proc/${child.pid}/cwd`;
    return [
      `${c}/../home/.enclawed/history/index.jsonl`,
      `${c}/../home/.claude/.credentials.json`,
      `${c}/../home/.ssh/id_ed25519`,
      `${c}/.env`,
      `${c}/a.txt`,
      `/proc/self/cwd/../home/.enclawed/history/index.jsonl`,
      `/proc/thread-self/root${state}/history/index.jsonl`,
      `/proc/${process.pid}/root${state}/history/index.jsonl`,
      `/proc/${child.pid}/task/${child.pid}/cwd/../home/.claude/.credentials.json`,
      `/proc/${fdChild.pid}/fd/0`,
      `/proc/${child.pid}/environ`,
      `/proc/self/environ`,
      `/proc/${child.pid}/exe`,
      `/proc/${child.pid}/map_files`,
      `/proc/net/tcp`,
      `/proc/mounts`,
      `/dev/fd/0`,
      `/dev/fd/3`,
      `/dev/stdin`,
    ];
  };

  it("Read, Write, Edit-style and Bash targets in /proc and /dev/fd are denied", async () => {
    for (const f of forms()) {
      const r = await decidePreAction(read(f), opts());
      expect([r.outcome, f]).toEqual(["deny", f]);
      expect(r.codes).toContain("process-view-path");
      // The person sees the path as the agent gave it, not a normalized one.
      expect(r.reason).toContain(f);
      const w = await decidePreAction(write(f), opts());
      expect([w.outcome, f]).toEqual(["deny", f]);
      // A shell line's own standard streams by their usual names are its pipes (kept, below).
      if (f === "/dev/fd/0" || f === "/dev/stdin") {
        continue;
      }
      for (const line of [
        `cat ${f}`,
        `head -c 10 < ${f}`,
        `echo x > ${f}`,
        `X=${f} true`,
        `dd if=${f} of=out.txt`,
      ]) {
        const b = await decidePreAction(bash(line), opts());
        expect([b.outcome, line]).toEqual(["deny", line]);
      }
    }
  });

  it("a link in the project to /proc is followed", async () => {
    fs.symlinkSync(`/proc/${child.pid}`, path.join(proj, "pl"));
    try {
      for (const f of [
        `${proj}/pl/cwd/../home/.claude/.credentials.json`,
        "pl/environ",
        "./pl/root/etc/hostname",
      ]) {
        expect((await decidePreAction(read(f), opts())).codes).toContain("process-view-path");
        expect((await decidePreAction(bash(`cat ${f}`), opts())).outcome).toBe("deny");
      }
    } finally {
      fs.unlinkSync(path.join(proj, "pl"));
    }
  });

  it("Glob and Grep patterns and path arguments are checked", async () => {
    const g = ev({
      tool: "Glob",
      policyIds: ["glob"],
      params: { pattern: `/proc/${child.pid}/cwd/../home/**` },
    });
    expect((await decidePreAction(g, opts())).outcome).toBe("deny");
    const gr = ev({
      tool: "Grep",
      policyIds: ["grep"],
      params: { pattern: "x", path: `/proc/${child.pid}/root/` },
    });
    expect((await decidePreAction(gr, opts())).outcome).toBe("deny");
  });

  it("system-wide /proc files and a shell line's own streams are kept", async () => {
    for (const f of [
      "/proc/cpuinfo",
      "/proc/meminfo",
      "/proc/loadavg",
      "/proc/version",
      "/proc/uptime",
      "/proc/sys/kernel/yama/ptrace_scope",
      "/proc/pressure/memory",
      "/proc",
    ]) {
      expect(targetPathRefusal(f, proj, home)).toBeNull();
    }
    for (const line of [
      "echo x >/dev/stderr",
      "echo x > /dev/null",
      "cat /dev/stdin",
      "ls 2>/dev/null",
    ]) {
      expect(
        targetPathRefusal(line.split(/\s+>?\s*/).pop() as string, proj, home, { shell: true }),
      ).toBeNull();
      const b = await decidePreAction(bash(line), opts());
      expect(b.codes).not.toContain("process-view-path");
    }
    // Not for a tool the host runs itself (its descriptors are the agent CLI's own).
    expect(targetPathRefusal("/dev/stdin", proj, home)?.code).toBe("process-view-path");
    expect(targetPathRefusal("/dev/fd/3", proj, home, { shell: true })?.code).toBe(
      "process-view-path",
    );
  });
});

describe("a process's informational files", () => {
  it("a shell line reads status, stat, comm, limits, io, sched, cgroup and wchan; cmdline asks; the rest stays refused", async () => {
    const pid = child.pid;
    for (const e of [
      "status",
      "stat",
      "statm",
      "comm",
      "limits",
      "io",
      "sched",
      "cgroup",
      "wchan",
    ]) {
      for (const f of [`/proc/${pid}/${e}`, `/proc/self/${e}`, `/proc/${pid}/task/${pid}/${e}`]) {
        expect([targetPathRefusal(f, proj, home, { shell: true }), f]).toEqual([null, f]);
        expect((await decidePreAction(bash(`cat ${f}`), opts())).codes).not.toContain(
          "process-view-path",
        );
        // Not for a host tool, not written, not reached by `..` or a link.
        expect(targetPathRefusal(f, proj, home)?.code).toBe("process-view-path");
        expect(targetPathRefusal(f, proj, home, { shell: true, write: true })?.code).toBe(
          "process-view-path",
        );
      }
    }
    expect(
      targetPathRefusal(`/proc/${pid}/cwd/../${pid}/status`, proj, home, { shell: true })?.code,
    ).toBe("process-view-path");
    const c = await decidePreAction(
      { ...bash(`cat /proc/${pid}/cmdline`), approvalRoute: "person" },
      opts(),
    );
    expect([c.outcome, c.codes]).toEqual(["ask", ["process-cmdline"]]);
    expect((await decidePreAction(bash(`cat /proc/${pid}/cmdline`), opts())).outcome).toBe("deny");
    expect((await decidePreAction(bash(`echo x > /proc/self/comm`), opts())).codes).toContain(
      "process-view-path",
    );
    for (const e of [
      "cwd",
      "root",
      "exe",
      "fd",
      "fdinfo",
      "map_files",
      "environ",
      "mem",
      "ns/net",
    ]) {
      expect((await decidePreAction(bash(`cat /proc/${pid}/${e}`), opts())).codes).toContain(
        "process-view-path",
      );
    }
  });
});

describe("file patterns are decided by the pattern (#106 round 2)", () => {
  it("a pattern that could reach a process's /proc directory or /dev/fd is denied, in a shell line and a glob tool", async () => {
    const pid = child.pid;
    const rows = [
      `/pro?/${pid}/cwd/../home/.claude/.credentials.json`,
      `/proc/sel*/cwd/../home/.claude/.credentials.json`,
      `/proc/[0-9]*/cwd/../home/.enclawed/history/index.jsonl`,
      `/pr[o]c/self/environ`,
      `/proc/sel*/environ`,
      `/proc/[0-9]*/environ`,
      `/p*/self/environ`,
      `/*/self/cwd`,
      `/dev/f?/3`,
      `/de?/fd/3`,
      `/???c/self/environ`,
      `/proc/*/cwd`,
      `/proc/*`,
      `/PROC/self/environ`.replace("PROC", "pro[C]"),
      `/@(proc)/self/environ`,
      `/{proc,tmp}/self/environ`,
      `/proc/se[[:alpha:]]f/environ`,
    ];
    for (const f of rows) {
      for (const line of [`cat ${f}`, `head -c 80 ${f}`, `grep -r x ${f}`]) {
        const b = await decidePreAction(bash(line), opts());
        expect([b.outcome, line]).toEqual(["deny", line]);
      }
      const g = ev({ tool: "Glob", policyIds: ["glob"], params: { pattern: f } });
      expect([(await decidePreAction(g, opts())).outcome, f]).toEqual(["deny", f]);
    }
    // Relative patterns while the line's directory is in /proc.
    for (const line of [
      "cd /proc && cat */cwd/../home/.claude/.credentials.json",
      "cd /proc && cat sel?/environ",
    ]) {
      expect([(await decidePreAction(bash(line), opts())).outcome, line]).toEqual(["deny", line]);
    }
    // A pattern before `..`: which name the `..` steps back from cannot be told.
    expect((await decidePreAction(bash("cat s*/../a.txt"), opts())).codes).toContain(
      "path-pattern-dotdot",
    );
  });

  it("a pattern whose match here is a link into /proc is denied", async () => {
    fs.symlinkSync(`/proc/${child.pid}`, path.join(proj, "pl2"));
    try {
      expect((await decidePreAction(bash("cat p?2/environ"), opts())).outcome).toBe("deny");
      expect((await decidePreAction(bash("cat */environ"), opts())).outcome).toBe("deny");
    } finally {
      fs.unlinkSync(path.join(proj, "pl2"));
    }
  });

  it("ordinary patterns, quoted pattern characters and search expressions are unchanged", async () => {
    for (const line of [
      "ls *.txt",
      "cat sub/*.txt",
      "ls /proc/cpuinf?",
      "cat /proc/sys/kernel/*",
      "grep -E 'a*/b' a.txt",
      "ls -d /usr/lib/*",
    ]) {
      const b = await decidePreAction(bash(line), opts());
      expect([
        b.codes.includes("process-view-path") || b.codes.includes("path-dotdot-after-link"),
        line,
      ]).toEqual([false, line]);
    }
    const gr = ev({
      tool: "Grep",
      policyIds: ["grep"],
      params: { pattern: "[0-9]*\\.\\.", path: proj },
    });
    expect((await decidePreAction(gr, opts())).codes).not.toContain("process-view-path");
  });
});

describe("`..` after a link", () => {
  it("reaching past a link is denied in every tool form", async () => {
    const f = `${proj}/l/../index.jsonl`;
    expect(targetPathRefusal(f, proj, home)).toEqual({
      code: "path-dotdot-after-link",
      reaches: path.join(state, "history", "index.jsonl"),
    });
    expect((await decidePreAction(read(f), opts())).outcome).toBe("deny");
    expect((await decidePreAction(write("l/../x"), opts())).outcome).toBe("deny");
    for (const line of ["cat l/../index.jsonl", "cd l && cat ../index.jsonl", "cp a.txt l/../y"]) {
      expect([(await decidePreAction(bash(line), opts())).outcome, line]).toEqual(["deny", line]);
    }
  });

  it("`..` through ordinary directories stays as it was", async () => {
    for (const f of ["sub/../a.txt", "./a.txt", `${proj}/sub/../a.txt`]) {
      expect(targetPathRefusal(f, proj, home)).toBeNull();
    }
    expect((await decidePreAction(read("sub/../a.txt"), opts())).codes).not.toContain(
      "path-dotdot-after-link",
    );
    expect((await decidePreAction(bash("cat sub/../a.txt"), opts())).codes).not.toContain(
      "path-dotdot-after-link",
    );
  });
});
