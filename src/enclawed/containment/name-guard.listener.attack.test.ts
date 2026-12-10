// White-box adversarial tests of the name guard's listener probe
// (nameGuardListener in ./name-guard.ts, and its use by containmentSupport in
// ./host.ts). The probe is new trusted code on the host: it decides whether
// containment is offered at all. Every test here tries to make it say "works"
// when the guard cannot work, to hang the host, or to reach the guard with
// anything of the host's environment. Fake guards stand in for the real one,
// each acting out one way the probe could be fooled; the last tests run the
// real prebuilt guard on this host.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { prebuiltNameGuard } from "../prebuilt/name-guard.js";
import { containmentSupport, resetContainmentSupportForTest } from "./host.js";
import { nameGuardListener, resetNameGuardListenerForTest } from "./name-guard.js";

const NODE = process.execPath;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-probe-attack-"));

/** A fake guard: a Node.js script run as `<fake> shim <socket> /bin/true`, like the real one. */
function fake(name: string, body: string): string {
  const f = path.join(dir, name);
  fs.writeFileSync(
    f,
    `#!${NODE}\nconst net = require("node:net");\nconst [, , mode, sock] = process.argv;\n${body}\n`,
    { mode: 0o755 },
  );
  return f;
}

afterEach(() => {
  resetNameGuardListenerForTest();
  resetContainmentSupportForTest();
});

describe("name guard listener probe: adversarial", () => {
  it("attack: a guard that prints the success word without connecting is not believed", () => {
    // The probe child writes "listener" only when the shim's byte arrives on the socket;
    // the guard's own output is never read as an answer.
    const g = fake(
      "prints",
      `process.stdout.write("listener"); process.stderr.write("listener"); process.exit(0);`,
    );
    expect(nameGuardListener(g).ok).toBe(false);
  });

  it("attack: a guard that connects and stays silent cannot hang the host; the answer is no", () => {
    const g = fake("silent", `net.connect("\\0" + sock); setInterval(() => {}, 1000);`);
    const t0 = Date.now();
    const r = nameGuardListener(g);
    expect(r.ok).toBe(false);
    expect(Date.now() - t0).toBeLessThan(15_000);
    if (!r.ok) {
      expect(r.reason).toMatch(/did not answer|exited/);
    }
  });

  it("attack: a guard that never exits and never connects cannot hang the host", () => {
    const g = fake("hang", `setInterval(() => {}, 1000);`);
    const t0 = Date.now();
    expect(nameGuardListener(g).ok).toBe(false);
    expect(Date.now() - t0).toBeLessThan(15_000);
  });

  it("fail closed: a guard that crashes, is missing, or is not executable means no", () => {
    expect(nameGuardListener(fake("crash", `process.kill(process.pid, "SIGSEGV");`)).ok).toBe(
      false,
    );
    expect(nameGuardListener(path.join(dir, "does-not-exist")).ok).toBe(false);
    const noexec = path.join(dir, "noexec");
    fs.writeFileSync(noexec, "#!/bin/sh\nexit 0\n", { mode: 0o644 });
    expect(nameGuardListener(noexec).ok).toBe(false);
  });

  it("the busy error is named for what it is (an inherited listener), whichever libc spelled it", () => {
    for (const text of ["Device or resource busy", "Resource busy"]) {
      resetNameGuardListenerForTest();
      const g = fake(
        `busy-${text.length}`,
        `process.stderr.write("enclawed name guard: seccomp listener (...): ${text}\\n"); process.exit(126);`,
      );
      const r = nameGuardListener(g);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.reason).toMatch(/already holds one/);
        expect(r.reason).toMatch(/networkingMode=mirrored/);
      }
    }
  });

  it("attack: nothing of the host's environment reaches the guard or the probe (LD_PRELOAD, NODE_OPTIONS)", () => {
    const seen = path.join(dir, "env.json");
    const g = fake(
      "env",
      `require("node:fs").writeFileSync(${JSON.stringify(seen)}, JSON.stringify(process.env)); process.exit(1);`,
    );
    const saved = {
      LD_PRELOAD: process.env.LD_PRELOAD,
      NODE_OPTIONS: process.env.NODE_OPTIONS,
      SECRET: process.env.ENCLAWED_PROBE_SECRET,
    };
    process.env.LD_PRELOAD = "/nonexistent/evil.so";
    process.env.NODE_OPTIONS = "--require /nonexistent/evil.js";
    process.env.ENCLAWED_PROBE_SECRET = "s3cret";
    try {
      // NODE_OPTIONS pointing at a missing file would crash a probe child that inherited it.
      expect(nameGuardListener(g).ok).toBe(false);
    } finally {
      for (const [k, v] of Object.entries({
        LD_PRELOAD: saved.LD_PRELOAD,
        NODE_OPTIONS: saved.NODE_OPTIONS,
        ENCLAWED_PROBE_SECRET: saved.SECRET,
      })) {
        if (v === undefined) {
          delete process.env[k];
        } else {
          process.env[k] = v;
        }
      }
    }
    const env = JSON.parse(fs.readFileSync(seen, "utf8")) as Record<string, string>;
    expect(env.LD_PRELOAD).toBeUndefined();
    expect(env.NODE_OPTIONS).toBeUndefined();
    expect(env.ENCLAWED_PROBE_SECRET).toBeUndefined();
    expect(env.PATH).toBe("/usr/bin:/bin");
  });

  it("the probe leaves no guard running and no socket behind", () => {
    const pidFile = path.join(dir, "pid");
    const g = fake(
      "linger",
      `require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); const s = net.connect("\\0" + sock, () => s.write("L")); setInterval(() => {}, 1000);`,
    );
    expect(nameGuardListener(g).ok).toBe(true); // it sent the byte: the probe believes the socket, by design (see below)
    const pid = Number(fs.readFileSync(pidFile, "utf8"));
    let alive = true;
    for (let i = 0; i < 50 && alive; i++) {
      try {
        process.kill(pid, 0);
        spawnSync("sleep", ["0.1"]);
      } catch {
        alive = false;
      }
    }
    expect(alive).toBe(false);
    const abstract = fs.readFileSync("/proc/net/unix", "utf8");
    expect(abstract).not.toMatch(/@enclawed-guard-probe-/);
  });

  it("the probe's only trust in the socket is fail-safe: a false yes is still refused by the real start", () => {
    // A process that answers on the probe's socket can make the probe say yes (the test
    // above). That cannot weaken containment: the probe never lets anything run; the real
    // start runs the real guard, whose shim dies before exec when it gets no listener
    // (die() in name-guard.c), so the command is never started uncontained. Checked here
    // by the real guard itself, with no supervisor: it must exit 126 without running
    // the command.
    const pre = prebuiltNameGuard(fs.mkdtempSync(path.join(dir, "real-")));
    if (!pre.ok) {
      return;
    }
    const marker = path.join(dir, "ran");
    const r = spawnSync(
      pre.binary,
      ["shim", `enclawed-no-supervisor-${process.pid}`, "/bin/sh", "-c", `echo x > ${marker}`],
      {
        encoding: "utf8",
        timeout: 10_000,
        env: { PATH: "/usr/bin:/bin" },
      },
    );
    expect(r.status).toBe(126);
    expect(fs.existsSync(marker)).toBe(false);
  });
});

describe("name guard listener probe: on this host", () => {
  it("containmentSupport and the probe agree with what the kernel does with a listener", () => {
    const pre = prebuiltNameGuard(fs.mkdtempSync(path.join(dir, "real-")));
    if (process.platform !== "linux" || !pre.ok) {
      return;
    }
    const busy = /^Seccomp:\s*2/m.test(fs.readFileSync("/proc/1/status", "utf8"));
    const probe = nameGuardListener(pre.binary);
    const sup = containmentSupport();
    if (!probe.ok) {
      // A host where the guard cannot get its listener is never reported as able to contain.
      expect(sup.ok).toBe(false);
      if (!sup.ok) {
        expect(sup.reason).toBe(probe.reason);
      }
    }
    if (busy && !probe.ok) {
      expect(probe.reason).toMatch(/already holds one/);
    }
  });
});
