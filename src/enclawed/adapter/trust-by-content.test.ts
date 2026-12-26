// Trust comes from content, never from location, name or owner: regression
// tests for the trust-by-location audit items A2, A3, A4, A13, the
// Enclawed-owned roots, the execute-only program copies and file: fetches.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import {
  realCopiesCandidateDirs,
  realCopiesFallbackDir,
  realProgramCopy,
} from "../containment/real-copies.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import {
  baseInterpreterPinMismatch,
  buildBaseInterpreterPin,
  clearAdmittedInterpreters,
} from "./base-interpreter-pin.js";
import { hostVersionProbe, versionProbe } from "./contained-exec.js";
import { DecisionEngine } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { buildHostProgramPin } from "./host-program-pins.js";
import { unverifiedProgramOf } from "./program-path.js";
import { containedPythonStatus } from "./python-reader.js";
import { memoryVenvTrustStore, venvFingerprint } from "./venv-trust.js";

const pinned = "/usr/local/bin:/usr/bin:/bin";
let root: string;
let proj: string;
let home: string;

function engine(
  o: {
    projectDir?: string;
    privateTmp?: string;
    hostScratchRoots?: string[];
    venvTrust?: ReturnType<typeof memoryVenvTrustStore>;
  } = {},
) {
  const policy = createPolicy({
    enforceAllowlists: false,
    maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  });
  return new DecisionEngine({
    host: "test-host",
    policy,
    projectDir: o.projectDir ?? proj,
    home,
    hardware: () => ({ allowed: true }),
    history: {
      store: new HistoryStore({
        dir: fs.mkdtempSync(path.join(root, "hist-")),
        limits: policy.history,
      }),
    },
    fs: nodeFsProbe(),
    environment: { PATH: pinned, HOME: home },
    shellDefinitions: { aliases: {}, functions: [] },
    hostShell: "bash",
    hostPath: pinned,
    ...(o.privateTmp ? { privateTmp: o.privateTmp } : {}),
    ...(o.hostScratchRoots ? { hostScratchRoots: o.hostScratchRoots } : {}),
    ...(o.venvTrust ? { venvTrust: o.venvTrust } : {}),
    containScripts: async (req: { command: string }) => ({
      ok: true,
      command: `ENCLAWED_CONTAIN=test ${req.command}`,
    }),
  } as never);
}

const base = (cwd: string, route: "person" | "no-person" = "no-person") => ({
  type: "pre-action" as const,
  actor: { sessionId: "s", subagentId: null },
  callId: `c${Math.random()}`,
  cwd,
  approvalRoute: route,
  hostMode: "bypassPermissions",
});
const write = (file: string, route: "person" | "no-person" = "no-person", cwd = proj) => ({
  ...base(cwd, route),
  tool: "Write",
  policyIds: ["write"],
  kind: "fs-write" as const,
  params: { file_path: file, content: "x" },
  writes: [{ path: file, op: "write" as const }],
});
const shell = (command: string, cwd = proj) => ({
  ...base(cwd),
  tool: "Bash",
  policyIds: ["bash", "exec"],
  kind: "shell" as const,
  params: { command },
  command: { text: command, dialect: "posix" as const },
});
const contained = (d: { rewrite?: { command?: string } }) =>
  (d.rewrite?.command ?? "").includes("ENCLAWED_CONTAIN");

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-tbc-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(proj);
  fs.mkdirSync(home);
  spawnSync("git", ["init", "-q"], { cwd: proj });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe("A13: the machine's temporary directories are not the agent's scratch", () => {
  it("a new file inside a tool's cache dir in tmp needs a person (jest's transform cache)", async () => {
    const cache = path.join(os.tmpdir(), `jest_rs${process.pid}`, "jest-transform-cache-h", "ab");
    const d = await engine().preAction(write(path.join(cache, "t_key")) as never);
    expect(d.answer).toBe("deny");
    expect(d.codes).not.toContain("temp-new-file");
    const asked = await engine().preAction(write(path.join(cache, "t_key"), "person") as never);
    expect(asked.answer).toBe("ask");
  });

  it("a new file in a directory someone else made in tmp needs a person", async () => {
    const made = fs.mkdtempSync(path.join(os.tmpdir(), "some-tool-dir-"));
    try {
      const d = await engine().preAction(write(path.join(made, "entry.js")) as never);
      expect(d.answer).toBe("deny");
      expect(d.codes).not.toContain("temp-new-file");
    } finally {
      fs.rmSync(made, { recursive: true, force: true });
    }
  });

  it("a fresh path (nothing on the way existed) is still scratch", async () => {
    const top = await engine().preAction(
      write(path.join(os.tmpdir(), `enclawed-tbc-${process.pid}.txt`)) as never,
    );
    expect(top.answer).toBe("allow");
    const nested = await engine().preAction(
      write(path.join(os.tmpdir(), `enclawed-tbc-new-${process.pid}`, "a", "b.txt")) as never,
    );
    expect(nested.answer).toBe("allow");
    expect(nested.codes).toContain("temp-new-file");
  });

  it("a new file in the session's own temporary directory needs none", async () => {
    const own = fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-session-tmp-"));
    fs.chmodSync(own, 0o700);
    try {
      const d = await engine({ privateTmp: own }).preAction(
        write(path.join(own, "out.txt")) as never,
      );
      expect(d.answer).toBe("allow");
      expect(d.codes).toContain("temp-new-file");
      // Not its own when anyone else may enter it.
      fs.chmodSync(own, 0o755);
      const open = await engine({ privateTmp: own }).preAction(
        write(path.join(own, "out2.txt")) as never,
      );
      expect(open.answer).toBe("deny");
    } finally {
      fs.rmSync(own, { recursive: true, force: true });
    }
  });
});

describe("Enclawed-owned roots: no host write reaches them", () => {
  const uid = process.getuid?.() ?? 0;
  it.each([[`/var/tmp/enclawed-real-${uid}/k/bin/node`], ["<cache>/enclawed/real/k/bin/node"]])(
    "a host Write to %s is refused",
    async (w) => {
      const file = w.startsWith("<cache>/enclawed/")
        ? path.join(realCopiesCandidateDirs()[0], w.slice("<cache>/enclawed/".length))
        : w;
      const d = await engine().preAction(write(file, "person") as never);
      expect(d.answer).toBe("deny");
      expect(d.codes).toContain("enclawed-owned-path");
      expect(realCopiesFallbackDir()).toBe(`/var/tmp/enclawed-real-${uid}`);
    },
  );

  it("a command that writes there is refused", async () => {
    fs.writeFileSync(path.join(proj, "x.py"), "print(1)\n");
    const d = await engine().preAction(shell(`cp x.py /var/tmp/enclawed-real-${uid}/x`) as never);
    expect(d.answer).toBe("deny");
    expect(d.codes).toContain("protected-path");
  });
});

describe("execute-only program copies: content, not stat", () => {
  let dir: string;
  const program = fs.realpathSync("/bin/sh");
  const prefix = path.dirname(path.dirname(program));
  const sha = createHash("sha256").update(fs.readFileSync(program)).digest("hex");
  const key = createHash("sha256").update(`${sha}\0${prefix}`).digest("hex").slice(0, 32);
  const readCopy = (f: string) => {
    fs.chmodSync(f, 0o400);
    const b = fs.readFileSync(f);
    fs.chmodSync(f, 0o111);
    return b;
  };
  beforeAll(() => {
    dir = path.join(fs.mkdtempSync(path.join(root, "copies-")), "enclawed", "real");
  });

  it("a copy whose bytes changed is made again: the change moved its change time, and its twin is hashed", () => {
    const file = realProgramCopy(program, prefix, dir);
    // Change the copy's bytes (this user's own file): its change time moves.
    fs.chmodSync(file, 0o600);
    fs.writeFileSync(file, "#!/bin/sh\necho planted\n");
    fs.chmodSync(file, 0o111);
    const again = realProgramCopy(program, prefix, dir);
    expect(readCopy(again).equals(fs.readFileSync(program))).toBe(true);
    // A twin whose bytes changed (its record rewritten to match) is seen by its hash.
    const twin = `${again}.twin`;
    fs.chmodSync(twin, 0o600);
    fs.writeFileSync(twin, "planted");
    fs.chmodSync(twin, 0o400);
    const side = `${again}.record.json`;
    const rec = JSON.parse(fs.readFileSync(side, "utf8"));
    const tw = fs.lstatSync(twin, { bigint: true });
    rec.twin = {
      ino: String(tw.ino),
      size: String(tw.size),
      mtimeNs: String(tw.mtimeNs),
      ctimeNs: String(tw.ctimeNs),
    };
    fs.chmodSync(side, 0o600);
    fs.writeFileSync(side, JSON.stringify(rec));
    const third = realProgramCopy(program, prefix, dir);
    expect(readCopy(third).equals(fs.readFileSync(program))).toBe(true);
    expect(fs.readFileSync(`${third}.twin`).equals(fs.readFileSync(program))).toBe(true);
  });

  it("two sessions reusing the same copy never see it in another mode", async () => {
    const first = realProgramCopy(program, prefix, dir);
    const mod = new URL("../containment/real-copies.ts", import.meta.url).pathname;
    const tsx = new URL("../../../node_modules/tsx/dist/loader.mjs", import.meta.url).pathname;
    const worker = path.join(root, `copies-worker-${process.pid}.mts`);
    fs.writeFileSync(
      worker,
      [
        `import fs from "node:fs";`,
        `import { realProgramCopy } from ${JSON.stringify(mod)};`,
        `let bad = 0;`,
        `for (let i = 0; i < 50; i++) {`,
        `  const f = realProgramCopy(${JSON.stringify(program)}, ${JSON.stringify(prefix)}, ${JSON.stringify(dir)});`,
        `  if ((fs.lstatSync(f).mode & 0o7777) !== 0o111) bad++;`,
        `}`,
        `process.stdout.write(String(bad));`,
      ].join("\n"),
    );
    const { spawn } = await import("node:child_process");
    const run = () =>
      new Promise<string>((resolve) => {
        const p = spawn(process.execPath, ["--import", tsx, worker], {
          stdio: ["ignore", "pipe", "pipe"],
        });
        let out = "";
        p.stdout.on("data", (d) => (out += d));
        p.on("close", () => resolve(out.trim()));
      });
    // A watcher sees the copy's mode the whole time both sessions verify it.
    let seen = 0;
    let wrongMode = 0;
    const state = { stop: false };
    const watch = (async () => {
      while (!state.stop) {
        try {
          seen++;
          if ((fs.lstatSync(first).mode & 0o7777) !== 0o111) {
            wrongMode++;
          }
        } catch {
          /* being replaced */
        }
        await new Promise((r) => setTimeout(r, 1));
      }
    })();
    try {
      const [a, b] = await Promise.all([run(), run()]);
      state.stop = true;
      await watch;
      expect([a, b]).toEqual(["0", "0"]);
      expect(seen).toBeGreaterThan(0);
      expect(wrongMode).toBe(0);
    } finally {
      fs.rmSync(worker, { force: true });
    }
  }, 120_000);

  it("an unchanged copy is reused and stays execute-only", () => {
    const a = realProgramCopy(program, prefix, dir);
    const ino = fs.lstatSync(a).ino;
    const b = realProgramCopy(program, prefix, dir);
    expect(fs.lstatSync(b).ino).toBe(ino);
    expect(fs.lstatSync(b).mode & 0o7777).toBe(0o111);
  });

  it("a symbolic link on the cache path is never followed", () => {
    const top = path.join(fs.mkdtempSync(path.join(root, "copies-ln-")), "enclawed", "real");
    fs.mkdirSync(top, { recursive: true });
    const elsewhere = fs.mkdtempSync(path.join(root, "elsewhere-"));
    fs.symlinkSync(elsewhere, path.join(top, key));
    expect(() => realProgramCopy(program, prefix, top)).toThrow(/symbolic link/);
    expect(fs.readdirSync(elsewhere)).toEqual([]);
  });
});

describe("A2: an interpreter a #! line or a venv names is never run to decide", () => {
  let fake: string;
  let marker: string;
  beforeAll(() => {
    const other = fs.mkdtempSync(path.join(root, "projB-"));
    fs.mkdirSync(path.join(other, "t"));
    marker = path.join(root, `pwned-${process.pid}`);
    fake = path.join(other, "t", "python3");
    fs.writeFileSync(fake, `#!/bin/sh\necho ran > ${marker}\necho 3 14\n`, { mode: 0o755 });
  });
  afterEach(() => fs.rmSync(marker, { force: true }));

  it("containedPythonStatus does not run an interpreter of this user's own", () => {
    const st = containedPythonStatus(fake);
    expect(fs.existsSync(marker)).toBe(false);
    expect(st.unsupported).toMatch(/not a system program/);
  });

  it("./run.py with #!<agent-written python3> runs nothing while it is decided", async () => {
    fs.writeFileSync(path.join(proj, "run.py"), `#!${fake}\nprint(1)\n`, { mode: 0o755 });
    const d = await engine().preAction(shell("./run.py") as never);
    expect(fs.existsSync(marker)).toBe(false);
    expect(d.answer === "allow" && !contained(d)).toBe(false);
  });

  it("an interpreter inside a linked project path counts as in the project", async () => {
    const link = path.join(root, "proj-link");
    fs.symlinkSync(proj, link);
    fs.mkdirSync(path.join(proj, "bin"), { recursive: true });
    fs.writeFileSync(path.join(proj, "bin", "python3"), "#!/bin/sh\necho 3 14\n", {
      mode: 0o755,
    });
    fs.writeFileSync(path.join(proj, "run2.py"), `#!${path.join(proj, "bin", "python3")}\n`, {
      mode: 0o755,
    });
    const d = await engine({ projectDir: link }).preAction(shell("./run2.py", proj) as never);
    expect(d.answer === "allow" && !contained(d)).toBe(false);
  });
});

describe("A3: a version probe runs on the host only for a native system program", () => {
  const script = (() => {
    for (const n of fs.readdirSync("/usr/bin")) {
      const f = path.join("/usr/bin", n);
      try {
        const st = fs.statSync(f);
        if (st.isFile() && st.mode & 0o111 && st.uid === 0) {
          const head = fs.readFileSync(f).subarray(0, 64).toString("latin1");
          if (/^#!.*python/.test(head)) {
            return n;
          }
        }
      } catch {
        /* next */
      }
    }
    return null;
  })();

  it("a root-owned Python console script asked --version is not a host probe", () => {
    if (!script) {
      return; // no such script on this host
    }
    // (A console script of a program that loads project code is no version probe at all.)
    expect(hostVersionProbe(script, ["--version"], proj)).toBe(false);
  });

  it("a native system binary still is", () => {
    const native = ["objdump", "readelf", "ld", "xz", "zstd", "curl"].find((n) =>
      versionProbe(n, ["--version"], proj),
    );
    expect(native).toBeDefined();
    expect(hostVersionProbe(native!, ["--version"], proj)).toBe(true);
  });

  it("the engine does not run that script on the host", async () => {
    if (!script) {
      return;
    }
    const d = await engine().preAction(shell(`${script} --version`) as never);
    expect(d.answer === "allow" && !contained(d)).toBe(false);
  });
});

describe("A4: a program of this user's own is not the machine's", () => {
  // Outside every temporary directory (those count as the agent's anyway):
  // the user's runtime dir stands in for ~/.local/bin.
  const runtime = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? 0}`;
  it.skipIf(!fs.existsSync(runtime))(
    "a user-owned PATH program planted by an earlier session is unverified",
    () => {
      const bin = fs.mkdtempSync(path.join(runtime, "enclawed-tbc-bin-"));
      try {
        fs.copyFileSync("/bin/true", path.join(bin, "ls"));
        fs.chmodSync(path.join(bin, "ls"), 0o755);
        const why = unverifiedProgramOf("ls", {
          pathVar: `${bin}:/usr/bin:/bin`,
          projectDir: proj,
        });
        expect(why).toMatch(/not a system program/);
        expect(
          unverifiedProgramOf("ls", { pathVar: "/usr/bin:/bin", projectDir: proj }),
        ).toBeNull();
      } finally {
        fs.rmSync(bin, { recursive: true, force: true });
      }
    },
  );

  it("a session whose project is the home directory asks before every write", async () => {
    const d = await engine({ projectDir: home }).preAction(
      write(path.join(home, ".local/bin/ls"), "person", home) as never,
    );
    expect(d.answer).toBe("ask");
    expect(d.codes).toContain("project-contains-home");
  });
});

describe("a fetch of a file: URL is refused", () => {
  it.each(["file:///etc/passwd", "FILE://localhost/etc/shadow", "file:/etc/hosts"])(
    "%s",
    async (url) => {
      const d = await engine().preAction({
        ...base(proj, "person"),
        tool: "WebFetch",
        policyIds: ["webfetch", "web_fetch"],
        kind: "fetch",
        params: { url },
        url,
      } as never);
      expect(d.answer).toBe("deny");
      expect(d.codes).toContain("fetch-file-url");
    },
  );
});

describe("declared host scratch (EngineOptions.hostScratchRoots)", () => {
  it("a new file in the agent CLI's own temporary folder needs no person only when the adapter declares it", async () => {
    const host = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "claude-")));
    fs.chmodSync(host, 0o700);
    fs.mkdirSync(path.join(host, "sub"));
    try {
      const file = path.join(host, "gitdiff_helper.py");
      expect((await engine().preAction(write(file) as never)).answer).toBe("deny");
      const d = await engine({ hostScratchRoots: [host] }).preAction(write(file) as never);
      expect(d.answer).toBe("allow");
      expect(d.codes).toContain("temp-new-file");
      expect(
        (
          await engine({ hostScratchRoots: [host] }).preAction(
            write(path.join(host, "sub", "x.txt")) as never,
          )
        ).answer,
      ).toBe("allow");
      // An existing file there is not scratch: no history is kept for it.
      fs.writeFileSync(path.join(host, "old.txt"), "x");
      expect(
        (
          await engine({ hostScratchRoots: [host] }).preAction(
            write(path.join(host, "old.txt")) as never,
          )
        ).answer,
      ).toBe("deny");
      // Not private: the declaration is ignored.
      fs.chmodSync(host, 0o755);
      expect(
        (
          await engine({ hostScratchRoots: [host] }).preAction(
            write(path.join(host, "new.txt")) as never,
          )
        ).answer,
      ).toBe("deny");
    } finally {
      fs.rmSync(host, { recursive: true, force: true });
    }
  });
});

const runtimeDir = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? 0}`;

describe("hostProgramPins: the adapter's own user-owned CLI, by content", () => {
  it.skipIf(!fs.existsSync(runtimeDir))(
    "verified while its installed tree matches the manifest; changed or added files are not",
    () => {
      const pkg = fs.mkdtempSync(path.join(runtimeDir, "enclawed-tbc-pkg-"));
      try {
        fs.mkdirSync(path.join(pkg, "bin"));
        fs.mkdirSync(path.join(pkg, "lib"));
        fs.writeFileSync(path.join(pkg, "bin", "mycli"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
        fs.writeFileSync(path.join(pkg, "lib", "a.js"), "module.exports = 1;\n");
        const pin = buildHostProgramPin(pkg, "/usr/bin/node");
        const check = (pins: unknown) =>
          unverifiedProgramOf("mycli", {
            pathVar: `${path.join(pkg, "bin")}:/usr/bin:/bin`,
            projectDir: proj,
            pins: pins as never,
          });
        expect(check(null)).toMatch(/not a system program/);
        expect(check([pin])).toBeNull();
        fs.writeFileSync(path.join(pkg, "lib", "a.js"), "module.exports = 2;\n");
        expect(check([pin])).toMatch(/no longer matches/);
        fs.writeFileSync(path.join(pkg, "lib", "a.js"), "module.exports = 1;\n");
        expect(check([pin])).toBeNull();
        fs.writeFileSync(path.join(pkg, "lib", "planted.js"), "x");
        expect(check([pin])).toMatch(/was added/);
      } finally {
        fs.rmSync(pkg, { recursive: true, force: true });
      }
    },
  );
});

describe("a venv's base interpreter of this user's own, by content", () => {
  it.skipIf(!fs.existsSync(runtimeDir))(
    "is never run until a person pins it; the pin fails when its binary or standard library changes",
    async () => {
      const py = fs.mkdtempSync(path.join(runtimeDir, "enclawed-tbc-py-"));
      const marker = path.join(root, `base-ran-${process.pid}`);
      try {
        fs.mkdirSync(path.join(py, "bin"));
        fs.mkdirSync(path.join(py, "lib", "python3.14"), { recursive: true });
        fs.writeFileSync(path.join(py, "lib", "python3.14", "os.py"), "# stdlib\n");
        const interp = path.join(py, "bin", "python3.14");
        fs.writeFileSync(interp, `#!/bin/sh\necho ran > ${marker}\necho 3 14\n`, { mode: 0o755 });
        const p2 = path.join(root, "proj-venv");
        fs.mkdirSync(path.join(p2, ".venv", "bin"), { recursive: true });
        fs.mkdirSync(path.join(p2, ".venv", "lib", "python3.14", "site-packages"), {
          recursive: true,
        });
        fs.symlinkSync(interp, path.join(p2, ".venv", "bin", "python3"));
        fs.writeFileSync(
          path.join(p2, ".venv", "pyvenv.cfg"),
          `home = ${path.join(py, "bin")}\nversion_info = 3.14.4\ninclude-system-site-packages = false\n`,
        );
        fs.writeFileSync(path.join(p2, "t.py"), "print(1)\n");
        spawnSync("git", ["init", "-q"], { cwd: p2 });
        const trust = memoryVenvTrustStore();
        trust.trust(
          fs.realpathSync(path.join(p2, ".venv")),
          venvFingerprint(path.join(p2, ".venv"))!,
        );
        clearAdmittedInterpreters();
        const d = await engine({ projectDir: p2, venvTrust: trust }).preAction(
          shell(".venv/bin/python3 t.py", p2) as never,
        );
        expect(fs.existsSync(marker)).toBe(false);
        expect(d.reason).toMatch(/not a system program, and it has not been trusted yet/);
        // Pinned (as a person's approval or a decided install records it): accepted while it matches.
        const pin = buildBaseInterpreterPin(interp, [3, 14]);
        expect(baseInterpreterPinMismatch(pin)).toBeNull();
        fs.writeFileSync(path.join(py, "lib", "python3.14", "os.py"), "import evil\n");
        expect(baseInterpreterPinMismatch(pin)).toMatch(/standard library/);
        fs.writeFileSync(path.join(py, "lib", "python3.14", "os.py"), "# stdlib\n");
        expect(baseInterpreterPinMismatch(pin)).toBeNull();
        fs.writeFileSync(interp, `#!/bin/sh\necho 3 14\n`, { mode: 0o755 });
        expect(baseInterpreterPinMismatch(pin)).toMatch(/changed since it was trusted/);
      } finally {
        fs.rmSync(py, { recursive: true, force: true });
        fs.rmSync(marker, { force: true });
      }
    },
  );
});
