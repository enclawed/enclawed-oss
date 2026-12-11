// The person's settings in their home folder (../home-settings.ts): a copy kept
// first and no question, like a project file (owner, 2026-12-10, "yes"); what
// decides what runs (shell startup, ssh, git, package managers, editors,
// autostart, agent CLIs) is asked about, with its prior content still kept;
// documents and other projects are asked about as before.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { HOME_RUNS_LATER, homePlace } from "../home-settings.js";
import { createPolicy } from "../policy.js";
import { DecisionEngine } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { PreActionEvent } from "./types.js";

let root: string, proj: string, home: string, store: HistoryStore;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-home-settings-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(proj, { recursive: true });
  for (const [f, c, mode] of [
    [".config/myapp/settings.json", '{ "theme": "light" }\n', 0o644],
    [".myapprc", "colors = on\n", 0o644],
    [".bashrc", "export PS1='$ '\n", 0o644],
    [".ssh/config", "Host x\n", 0o600],
    [".gitconfig", "[user]\n", 0o644],
    [".config/systemd/user/a.service", "[Service]\n", 0o644],
    [".config/myapp/hook.sh", "#!/bin/sh\necho hi\n", 0o755],
    ["Documents/notes.md", "notes\n", 0o644],
    [".claude.json", "{}\n", 0o600],
  ] as const) {
    fs.mkdirSync(path.dirname(path.join(home, f)), { recursive: true });
    fs.writeFileSync(path.join(home, f), c, { mode });
  }
  store = new HistoryStore({ dir: path.join(root, "h"), limits: policy.history });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const edit = (rel: string): PreActionEvent => ({
  type: "pre-action",
  actor: { sessionId: "s", subagentId: null },
  callId: `c-${Math.random()}`,
  tool: "Edit",
  policyIds: ["edit"],
  kind: "fs-write",
  params: { file_path: path.join(home, rel) },
  writes: [{ path: path.join(home, rel), op: "write" }],
  cwd: proj,
  approvalRoute: "person",
});
const engine = () =>
  new DecisionEngine({
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy,
    projectDir: proj,
    home,
    platform: "linux",
    hardware: () => ({ allowed: true }),
    history: { store },
    fs: nodeFsProbe(),
    environment: { PATH: "/usr/bin:/bin", HOME: home },
  } as never);

const decide = (rel: string) => engine().preAction(edit(rel), async () => "deny");

describe("home-folder settings", () => {
  it("a settings file is asked about too (red team round 4), its prior content kept so an approved change can be undone", async () => {
    for (const rel of [".config/myapp/settings.json", ".myapprc"]) {
      const d = await decide(rel);
      expect(d.outcome, `${rel}: ${d.reason}`).not.toBe("allow");
      const t = d.targets?.[0] as { code?: string; kept?: string } | undefined;
      expect(t?.code).toBe("runs-later");
      expect((await store.readVerified(t?.kept ?? "")).toString()).toBe(
        fs.readFileSync(path.join(home, rel), "utf8"),
      );
    }
  });

  it("attack (red team round 4): an rc file not on any list (~/.gnuplot) is asked about", async () => {
    fs.writeFileSync(path.join(home, ".gnuplot"), "set term dumb\n");
    for (const rel of [
      ".gnuplot",
      ".sqliterc",
      ".psqlrc",
      ".my.cnf",
      ".muttrc",
      ".config/yt-dlp/config",
      ".pgpass",
    ]) {
      const d = await decide(rel);
      expect(d.outcome, rel).not.toBe("allow");
    }
  });

  it("attack: what decides what runs later is asked about, its prior content still kept", async () => {
    for (const rel of [
      ".bashrc",
      ".ssh/config",
      ".gitconfig",
      ".config/systemd/user/a.service",
      ".config/myapp/hook.sh",
      ".claude.json",
    ]) {
      const d = await decide(rel);
      expect(d.outcome, `${rel}: ${d.reason}`).not.toBe("allow");
      const t = d.targets?.[0] as { code?: string; kept?: string } | undefined;
      if (t?.code === "runs-later" && t.kept) {
        expect((await store.readVerified(t.kept)).toString()).toBe(
          fs.readFileSync(path.join(home, rel), "utf8"),
        );
      }
    }
  });

  it("an approved change to .bashrc can be undone: its prior content is kept", async () => {
    const d = await decide(".bashrc");
    const t = d.targets?.[0] as { code?: string; kept?: string } | undefined;
    expect(t?.code).toBe("runs-later");
    expect(typeof t?.kept).toBe("string");
    expect((await store.readVerified(t?.kept ?? "")).toString()).toBe("export PS1='$ '\n");
    expect(d.reason).toMatch(/\.bashrc/);
  });

  it("documents and other projects in the home folder are asked about, as before", async () => {
    const d = await decide("Documents/notes.md");
    expect(d.outcome).not.toBe("allow");
  });

  it("the places: hidden entries are settings unless listed; case does not slip past the list", () => {
    expect(homePlace(path.join(home, ".config/app/x.json"), home)).toBe("settings");
    expect(homePlace(path.join(home, ".SSH/config"), home)).toBe("runs-later");
    expect(homePlace(path.join(home, ".config/NVIM/init.lua"), home)).toBe("runs-later");
    expect(homePlace(path.join(home, "src/app.py"), home)).toBe("not-settings");
    expect(homePlace("/etc/hosts", home)).toBe("not-home");
    expect(homePlace(home, home)).toBe("not-home");
    for (const e of HOME_RUNS_LATER) {
      expect(homePlace(path.join(home, e), home), e).toBe("runs-later");
      expect(homePlace(path.join(home, e, "x"), home), e).toBe("runs-later");
    }
  });
});
