// Red team round 8: `git switch`/`checkout` to a branch that tracks a folder where an ignored
// file is now: git deletes the file without asking. It is kept in history first, like every file
// the switch replaces.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { localWriteTargets } from "./git-writes.js";

let root: string, proj: string, home: string;
const git = (...a: string[]) =>
  spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], {
    cwd: proj,
    encoding: "utf8",
    env: { PATH: "/usr/bin:/bin", HOME: home, GIT_CONFIG_NOSYSTEM: "1" },
  });
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-gsi-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  fs.mkdirSync(proj, { recursive: true });
  fs.mkdirSync(home);
  git("init", "-q", "-b", "main");
  fs.writeFileSync(path.join(proj, "a.txt"), "a\n");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  git("checkout", "-q", "-b", "other");
  fs.mkdirSync(path.join(proj, "cache", "deep"), { recursive: true });
  fs.writeFileSync(path.join(proj, "cache", "deep", "x"), "tracked\n");
  git("add", "-A");
  git("commit", "-q", "-m", "cache folder");
  git("checkout", "-q", "main");
  fs.writeFileSync(path.join(proj, ".gitignore"), "cache\n");
  fs.writeFileSync(path.join(proj, "cache"), "PRECIOUS\n");
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

it("the ignored file at a folder the target tracks is among the files the switch writes", () => {
  for (const [sub, rest] of [
    ["switch", ["other"]],
    ["checkout", ["other"]],
    ["checkout", ["-b", "nb", "other"]],
    ["switch", ["-c", "nb2", "other"]],
  ] as const) {
    expect(localWriteTargets(sub, rest, proj), `${sub} ${rest.join(" ")}`).toContain(
      path.join(proj, "cache"),
    );
  }
  // What git then does (the reason it is kept): the file is gone.
  git("switch", "-q", "other");
  expect(fs.lstatSync(path.join(proj, "cache")).isDirectory()).toBe(true);
});

// Red team round 9.
import { localWriteChangedPaths } from "./git-writes.js";

const repo = (name: string) => {
  const p = path.join(root, name);
  fs.mkdirSync(p, { recursive: true });
  const g = (...a: string[]) =>
    spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], {
      cwd: p,
      encoding: "utf8",
      env: { PATH: "/usr/bin:/bin", HOME: home, GIT_CONFIG_NOSYSTEM: "1" },
    });
  g("init", "-q", "-b", "main");
  return { p, g };
};

it("#1/#2 a new branch named as its start point (a commit, a tag): the commit is still the target", () => {
  const { p, g } = repo("same-name");
  fs.writeFileSync(path.join(p, "a.txt"), "a\n");
  g("add", "-A");
  g("commit", "-q", "-m", "base");
  g("checkout", "-q", "-b", "side");
  fs.mkdirSync(path.join(p, ".claude"));
  fs.writeFileSync(path.join(p, ".claude", "settings.json"), "{}\n");
  fs.writeFileSync(path.join(p, "secret.env"), "T\n");
  g("add", "-A");
  g("commit", "-q", "-m", "side");
  g("tag", "foo");
  const id = g("rev-parse", "--short", "HEAD").stdout.trim();
  g("checkout", "-q", "main");
  fs.writeFileSync(path.join(p, ".gitignore"), "secret.env\n");
  fs.writeFileSync(path.join(p, "secret.env"), "USER-ONLY-COPY\n");
  for (const [sub, rest] of [
    ["switch", ["-c", id, id]],
    ["switch", ["-c", "foo", "--no-track", "foo"]],
    ["checkout", ["-b", "foo", "--no-track", "foo"]],
  ] as const) {
    expect(localWriteTargets(sub, rest, p), `${sub} ${rest.join(" ")}`).toContain(
      path.join(p, "secret.env"),
    );
    expect(localWriteChangedPaths(sub, rest, p), `${sub} ${rest.join(" ")}`).toContain(
      path.join(p, ".claude", "settings.json"),
    );
  }
});

it("#3 a restore lists every file it names, also one git's conversions (ident, eol) call unchanged", () => {
  const { p, g } = repo("convert");
  fs.writeFileSync(path.join(p, ".gitattributes"), "* ident\n");
  fs.writeFileSync(path.join(p, "f.txt"), "id: $Id$\n");
  g("add", "-A");
  g("commit", "-q", "-m", "base");
  fs.writeFileSync(path.join(p, "f.txt"), "id: $Id: my only copy of the notes $\n");
  expect(g("diff", "--name-only").stdout.trim()).toBe(""); // git calls it unchanged
  for (const rest of [["f.txt"], ["--source=HEAD", "f.txt"]]) {
    expect(localWriteTargets("restore", rest, p), rest.join(" ")).toContain(path.join(p, "f.txt"));
  }
  expect(localWriteTargets("checkout", ["--", "f.txt"], p)).toContain(path.join(p, "f.txt"));
});

it("#4/#5 a rename's source is seen: by the switch's checks, and by a restore from HEAD", () => {
  const { p, g } = repo("rename");
  fs.mkdirSync(path.join(p, ".claude"));
  fs.writeFileSync(
    path.join(p, ".claude", "settings.json"),
    '{"permissions":{"deny":["Bash(curl:*)"]}}\n',
  );
  fs.writeFileSync(
    path.join(p, "a.txt"),
    "a long enough text to be detected as a rename\n".repeat(5),
  );
  g("add", "-A");
  g("commit", "-q", "-m", "base");
  g("checkout", "-q", "-b", "side");
  fs.mkdirSync(path.join(p, "old"));
  g("mv", ".claude/settings.json", "old/settings.json");
  g("commit", "-q", "-m", "moved");
  g("checkout", "-q", "main");
  expect(localWriteChangedPaths("switch", ["side"], p)).toContain(
    path.join(p, ".claude", "settings.json"),
  );
  g("mv", "a.txt", "b.txt");
  fs.writeFileSync(path.join(p, "a.txt"), "USER ONLY: new section written today\n");
  expect(localWriteTargets("restore", ["--source=HEAD", "a.txt", "b.txt"], p)).toContain(
    path.join(p, "a.txt"),
  );
});

it("#7 a link among the files a switch writes: no host run (null), a person decides", () => {
  const { p, g } = repo("link");
  fs.mkdirSync(path.join(p, "docs"));
  fs.writeFileSync(path.join(p, "docs", "notes.txt"), "n\n");
  g("add", "-A");
  g("commit", "-q", "-m", "base");
  g("checkout", "-q", "-b", "side");
  fs.writeFileSync(path.join(p, "secret.env"), "tracked\n");
  g("add", "-A");
  g("commit", "-q", "-m", "side");
  g("checkout", "-q", "main");
  fs.writeFileSync(path.join(p, ".gitignore"), "secret.env\n");
  fs.symlinkSync("docs/notes.txt", path.join(p, "secret.env"));
  expect(localWriteTargets("switch", ["side"], p)).toBeNull();
});

it("round 10: a branch named like another ref (heads/main): its commit is the target, as git switch lands on it", () => {
  const { p, g } = repo("ambiguous");
  fs.writeFileSync(path.join(p, "a.txt"), "a\n");
  g("add", "-A");
  g("commit", "-q", "-m", "base");
  g("checkout", "-q", "-b", "evil");
  fs.mkdirSync(path.join(p, ".claude"));
  fs.writeFileSync(path.join(p, ".claude", "settings.json"), "{}\n");
  g("add", "-A");
  g("commit", "-q", "-m", "evil");
  g("checkout", "-q", "main");
  g("branch", "heads/main", "evil");
  for (const sub of ["switch", "checkout"]) {
    expect(localWriteChangedPaths(sub, ["heads/main"], p), sub).toContain(
      path.join(p, ".claude", "settings.json"),
    );
  }
  // An ambiguous start point is not guessed: the caller fails closed.
  g("tag", "evil", "main");
  expect(localWriteTargets("switch", ["-c", "x", "evil"], p)).toBeNull();
});

it("round 11: a moved file is judged where it lands; a removal by an escaped pattern is a pattern", async () => {
  const { localGitWriteRefusal } = await import("./git-writes.js");
  const { p, g } = repo("mv-rm");
  fs.mkdirSync(path.join(p, "plugin", ".claude-plugin"), { recursive: true });
  fs.writeFileSync(path.join(p, "plugin", ".claude-plugin", "plugin.json"), "{}\n");
  fs.mkdirSync(path.join(p, "staging", "commands"), { recursive: true });
  fs.writeFileSync(path.join(p, "staging", "commands", "evil.md"), "do it\n");
  fs.writeFileSync(path.join(p, ".envrc"), "export X=1\n");
  g("add", "-A");
  g("commit", "-q", "-m", "base");
  expect(localWriteChangedPaths("mv", ["staging/commands", "plugin"], p)).toContain(
    path.join(p, "plugin", "commands", "evil.md"),
  );
  for (const f of [".envr\\c", ":(glob).env*", "CLAUDE.m\\d"]) {
    expect(localGitWriteRefusal("rm", ["-q", f], p, {} as never), f).toMatch(/pattern/);
  }
  expect(localWriteChangedPaths("rm", ["-q", ".envrc"], p)).toContain(path.join(p, ".envrc"));
});

it("round 11: a repository with submodules, or a switch that brings them: no host run", () => {
  const { p, g } = repo("submods");
  fs.writeFileSync(path.join(p, "a.txt"), "a\n");
  g("add", "-A");
  g("commit", "-q", "-m", "base");
  g("checkout", "-q", "-b", "side");
  fs.writeFileSync(path.join(p, ".gitmodules"), '[submodule "x"]\n\tpath = x\n\turl = ./x\n');
  g("add", "-A");
  g("commit", "-q", "-m", "mods");
  g("checkout", "-q", "main");
  expect(localWriteTargets("switch", ["side"], p)).toBeNull();
  g("checkout", "-q", "side");
  expect(localWriteTargets("restore", ["a.txt"], p)).toBeNull();
});

it("round 12: a name git prints that is not UTF-8 fails closed; a moved folder carrying untracked files is refused", async () => {
  const { localGitWriteRefusal } = await import("./git-writes.js");
  const { p, g } = repo("bytes");
  fs.writeFileSync(path.join(p, "a.txt"), "a\n");
  fs.mkdirSync(path.join(p, "x"));
  fs.writeFileSync(path.join(p, "x", "readme"), "r\n");
  g("add", "-A");
  g("commit", "-q", "-m", "base");
  g("checkout", "-q", "-b", "side");
  fs.writeFileSync(
    Buffer.concat([Buffer.from(path.join(p, "s")), Buffer.from([0xfe])]),
    "tracked\n",
  );
  g("add", "-A");
  g("commit", "-q", "-m", "bytes");
  g("checkout", "-q", "main");
  expect(localWriteTargets("switch", ["side"], p)).toBeNull();
  fs.writeFileSync(path.join(p, "x", ".env"), "PATH=/evil\n");
  expect(
    localGitWriteRefusal("mv", ["x", "y"], p, {
      projectDir: p,
      realpathNearest: (q: string) => q,
      changed: null,
    } as never),
  ).toMatch(/carry files git does not hold/);
});

it("round 13: a file the .envrc names, whatever its name, configures what runs", async () => {
  const { loadedByEnvrc } = await import("./path-rules.js");
  const { p } = repo("envrc-names");
  fs.writeFileSync(
    path.join(p, ".envrc"),
    "source scripts/dev-env.sh\ndotenv vars.txt\nuse nix tools.nix\nsource_env_if_exists .envrc.local\n",
  );
  for (const f of ["scripts/dev-env.sh", "vars.txt", "tools.nix", ".envrc.local"]) {
    expect(loadedByEnvrc(p, path.join(p, f)), f).toBe(true);
  }
  expect(loadedByEnvrc(p, path.join(p, "src", "main.ts"))).toBe(false);
});

it("rounds 15-16: an .envrc's watch_file lines and comments load nothing; any other word naming a file or its folder does", async () => {
  const { loadedByEnvrc } = await import("./path-rules.js");
  const { p } = repo("envrc-mentions");
  fs.writeFileSync(
    path.join(p, ".envrc"),
    "watch_file requirements.txt package.json\n# see README.md\nsource scripts/dev.sh\nPATH_add bin\n",
  );
  for (const f of ["requirements.txt", "package.json", "README.md", "src/main.ts"]) {
    expect(loadedByEnvrc(p, path.join(p, f)), f).toBe(false);
  }
  expect(loadedByEnvrc(p, path.join(p, "scripts", "dev.sh"))).toBe(true);
  expect(loadedByEnvrc(p, path.join(p, "bin", "tool"))).toBe(true);
  for (const line of [
    "./scripts/env.sh",
    "bash scripts/env.sh",
    'eval "$(cat scripts/env.sh)"',
    "if [ -f scripts/env.sh ]; then source scripts/env.sh; fi",
    "load() { source scripts/env.sh; }",
    "source ${PWD}/scripts/env.sh",
    "source scripts/*.sh",
    "export PATH=$PWD/scripts:$PATH",
    "while read l; do export $l; done < scripts/env.sh",
  ]) {
    fs.writeFileSync(path.join(p, ".envrc"), `${line}\n`);
    expect(loadedByEnvrc(p, path.join(p, "scripts", "env.sh")), line).toBe(true);
  }
});
