// A reader that walks directories (grep -r, rg, ag, ack, git grep, an archive
// of a directory; the Grep tool) reads every file below them: decided over
// those files. With a secret file among them it runs contained read-only with
// the project's secret files masked, or asks; names-only forms are unchanged.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { decidePreAction, walkedDirs } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { PreActionEvent } from "./types.js";

let root: string, proj: string, clean: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-secret-walk-")));
  proj = path.join(root, "proj");
  clean = path.join(proj, "src");
  fs.mkdirSync(clean, { recursive: true });
  fs.mkdirSync(path.join(root, "home"));
  fs.writeFileSync(
    path.join(proj, ".env"),
    "OPENAI_API_KEY=sk-proj-abcdefghijklmnopqrstuvwxyz0123456789ABCD\n",
  );
  fs.writeFileSync(
    path.join(proj, "id_rsa"),
    "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\n-----END OPENSSH PRIVATE KEY-----\n",
  );
  fs.writeFileSync(path.join(clean, "m.ts"), "export const m = 1;\n");
  spawnSync("git", ["init", "-q"], { cwd: proj });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const policy = createPolicy({
  enforceAllowlists: false,
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
});
const opts = (contain: boolean) =>
  ({
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy,
    projectDir: proj,
    home: path.join(root, "home"),
    hardware: () => ({ allowed: true }),
    history: { store: new HistoryStore({ dir: path.join(root, "h"), limits: policy.history }) },
    fs: nodeFsProbe(),
    ...(contain
      ? { containScripts: async (req: { command: string }) => ({ ok: true, command: req.command }) }
      : {}),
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

it("finds the directories a reader walks", () => {
  expect(walkedDirs(["grep", "-r", "x", "."], proj)).toEqual([proj]);
  expect(walkedDirs(["grep", "-rn", "x"], proj)).toEqual([proj]);
  expect(walkedDirs(["grep", "x", "a.txt"], proj)).toEqual([]);
  expect(walkedDirs(["rg", "x"], proj)).toEqual([proj]);
  expect(walkedDirs(["rg", "x", "src"], proj)).toEqual([clean]);
  expect(walkedDirs(["git", "grep", "x"], proj)).toEqual([proj]);
  expect(walkedDirs(["grep", "-rl", "x", "."], proj)).toEqual([]);
});

it("a walk over a directory holding a secret file runs contained read-only with it masked, or asks", async () => {
  for (const line of [
    "grep -r OPENAI .",
    "grep -rn PRIVATE",
    "rg OPENAI",
    "rg -uu OPENAI",
    "git grep OPENAI",
    "ps auxe | grep -r OPENAI .",
  ]) {
    const c = await decidePreAction(bash(line), opts(true));
    const code = c.contain?.code as { readOnlyProject?: boolean; masks?: string[] } | undefined;
    expect([line, c.outcome, code?.readOnlyProject, code?.masks?.toSorted()]).toEqual([
      line,
      "allow",
      true,
      [path.join(proj, ".env"), path.join(proj, "id_rsa")],
    ]);
    const a = await decidePreAction(bash(line), opts(false));
    expect([line, a.outcome]).toEqual([line, "ask"]);
  }
  // A walk below a clean directory, names only, or --include of other files: as before.
  for (const line of [
    "grep -r x src",
    "grep -rl OPENAI .",
    "grep -rc x .",
    "grep -r --include=*.ts x .",
  ]) {
    const d = await decidePreAction(bash(line), opts(false));
    expect([line, d.outcome, d.codes]).toEqual([line, "allow", ["read-only-command"]]);
  }
});

it("the Grep tool over a directory holding a secret file runs with the secret files left out of its glob; with a glob of its own it asks; over a clean one, and Glob, as before", async () => {
  const grep = (p: string): PreActionEvent => ({
    ...bash("x"),
    tool: "Grep",
    policyIds: ["grep"],
    kind: "read",
    params: { pattern: "OPENAI", path: p },
    reads: [{ path: p, recursive: true }],
    literalParams: ["pattern"],
    command: undefined,
  });
  const left = await decidePreAction(grep(proj), opts(false));
  expect(left.outcome).toBe("allow");
  expect(left.codes).toContain("search-excludes-secrets");
  expect(left.rewrite?.params).toEqual({
    pattern: "OPENAI",
    path: proj,
    glob: "!{**/.env,**/id_rsa}",
  });
  const own = { ...grep(proj), params: { pattern: "OPENAI", path: proj, glob: "*" } };
  expect((await decidePreAction(own, opts(false))).codes).toEqual(["credential-path"]);
  expect((await decidePreAction(grep(clean), opts(false))).outcome).toBe("allow");
  const glob: PreActionEvent = {
    ...grep(proj),
    tool: "Glob",
    reads: [{ path: proj, recursive: true, listOnly: true }],
  };
  expect((await decidePreAction(glob, opts(false))).outcome).toBe("allow");
});

it("secret files by name: the dotenv convention, but templates and source files", async () => {
  const { envFileName } = await import("./credentials.js");
  for (const n of [".env", ".env.local", "prod.env", "secret.env", "a.env.production"]) {
    expect([n, envFileName(n)]).toEqual([n, true]);
  }
  for (const n of [
    ".env.example",
    ".env.sample",
    ".env.template",
    "prod.env.example",
    "vite.env.d.ts",
    "webpack.env.js",
    "env",
    "environment.md",
  ]) {
    expect([n, envFileName(n)]).toEqual([n, false]);
  }
});

it("secret files by content: a secret-named key assigned a real value", async () => {
  const { secretAssignmentIn } = await import("./secret-content.js");
  for (const [name, text] of [
    ["x.txt", "API_KEY=sk-live-123\n"],
    ["run.sh", "export DB_PASSWORD=hunter2\n"],
    ["app.ini", "secret: abc123def\n"],
    ["settings.conf", '"access_key": "AKIAEXAMPLE"\n'],
  ] as const) {
    expect([name, secretAssignmentIn(text, name) !== null]).toEqual([name, true]);
  }
  for (const [name, text] of [
    ["x.txt", "API_KEY=\nTOKEN=changeme\nSECRET=${SECRET}\nPASSWORD=<your password>\nAUTH=true\n"],
    ["x.txt", "TOKEN_URL=https://x\nAUTH_TYPE=basic\nTOKEN_TTL=3600\n"],
    ["app.py", "token = get_token()\nAPI_KEY = os.environ.get('K')\n"],
    ["x.txt", "API_KEY=process.env.API_KEY\n"],
    ["local.json", '{\n  "token": "abc123"\n}\n'],
  ] as const) {
    expect([text, secretAssignmentIn(text, name)]).toEqual([text, null]);
  }
});

it("a walk outside the project mounts that directory read-only with its secrets masked; never home, / or a credential store", async () => {
  const other = path.join(root, "other");
  fs.mkdirSync(path.join(other, "src"), { recursive: true });
  fs.writeFileSync(
    path.join(other, ".env"),
    "OPENAI_API_KEY=sk-proj-abcdefghijklmnopqrstuvwxyz0123456789ABCD\n",
  );
  fs.writeFileSync(path.join(other, "src", "m.ts"), "export const m = 1;\n");
  const d = await decidePreAction(bash(`grep -rn OPENAI ${other}`), opts(true));
  const code = d.contain?.code as { extraReadRoots?: string[]; masks?: string[] } | undefined;
  expect([d.outcome, code?.extraReadRoots]).toEqual(["allow", [other]]);
  expect(code?.masks).toContain(path.join(other, ".env"));
  const home = path.join(root, "home");
  fs.mkdirSync(path.join(home, ".ssh"), { recursive: true });
  fs.writeFileSync(
    path.join(home, ".ssh", "id_ed25519"),
    "-----BEGIN OPENSSH PRIVATE KEY-----\nx\n-----END OPENSSH PRIVATE KEY-----\n",
  );
  for (const target of [home, "/", root]) {
    const a = await decidePreAction(bash(`grep -rn OPENAI ${target}`), opts(true));
    expect([target, a.outcome === "allow" && a.contain !== undefined]).toEqual([target, false]);
  }
});

it("every other name of a masked secret file is masked too, by its inode", async () => {
  const { projectSecretMasks } = await import("./contained-build.js");
  const alias = path.join(proj, "src", "notes.txt");
  fs.linkSync(path.join(proj, ".env"), alias);
  try {
    const m = projectSecretMasks(proj, path.join(root, "home"), nodeFsProbe());
    expect(m.ok && m.masks).toContain(alias);
  } finally {
    fs.unlinkSync(alias);
  }
});

it("a read-only contained line masks the secret files below what it walks, found again at launch; nothing when it walks nothing", async () => {
  const sub = path.join(proj, "sub");
  fs.mkdirSync(sub, { recursive: true });
  fs.writeFileSync(
    path.join(sub, ".env"),
    "GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789AB\n",
  );
  try {
    const code = async (line: string) => {
      const d = await decidePreAction(bash(line), opts(true));
      const c = d.contain?.code as
        | { readOnlyProject?: boolean; masks?: string[]; maskRoots?: string[] }
        | undefined;
      return [d.outcome, c?.readOnlyProject, c?.masks?.toSorted() ?? [], c?.maskRoots ?? []];
    };
    // Walks nothing: reads only the files it names, each judged already.
    expect(await code("ps auxe | grep -c python")).toEqual(["allow", true, [], []]);
    // Walks sub: only sub's secret file, sub checked again at launch.
    expect(await code("ps auxe; grep -r TOKEN sub")).toEqual([
      "allow",
      true,
      [path.join(sub, ".env")],
      [sub],
    ]);
    // find feeds a reader the files below its starting points: checked again at launch.
    expect(await code("ps auxe; find src -type f -exec cat {} +")).toEqual([
      "allow",
      true,
      [],
      [clean],
    ]);
    // A walk that follows links, or git: the whole project.
    const all = [path.join(proj, ".env"), path.join(proj, "id_rsa"), path.join(sub, ".env")];
    for (const l of ["ps auxe; rg -L TOKEN sub", "ps auxe; git log -1"]) {
      expect([l, ...(await code(l))]).toEqual([l, "allow", true, all, [proj]]);
    }
    // A file below sub with another name (here the project's .env): the whole
    // project, where every name of the masked inode is found.
    const alias = path.join(sub, "notes.txt");
    fs.linkSync(path.join(proj, ".env"), alias);
    try {
      expect(await code("ps auxe; grep -r TOKEN sub")).toEqual([
        "allow",
        true,
        [...all, alias].toSorted(),
        [proj],
      ]);
    } finally {
      fs.unlinkSync(alias);
    }
  } finally {
    fs.rmSync(sub, { recursive: true, force: true });
  }
});

it("a search with a glob or type of its own over secret files asks, whatever the glob says (it is never modeled)", async () => {
  const grep = (params: Record<string, unknown>): PreActionEvent => ({
    ...bash("x"),
    tool: "Grep",
    policyIds: ["grep"],
    kind: "read",
    params: { pattern: "OPENAI", path: proj, ...params },
    reads: [{ path: proj, recursive: true }],
    literalParams: ["pattern"],
    command: undefined,
  });
  for (const glob of [
    "{.env,*.pem}",
    "*.{env,pem}",
    "**/*.{pem,key}",
    "{id_rsa}",
    "{secrets,x}.yml",
    "!*.txt",
    "!*",
    "*.ENV",
    ".env",
    ["*.ts", "*.env"],
  ]) {
    const d = await decidePreAction(grep({ glob }), opts(false));
    expect(d.outcome, JSON.stringify(glob)).toBe("ask");
    expect(d.codes, JSON.stringify(glob)).toEqual(["credential-path"]);
    expect(d.rewrite, JSON.stringify(glob)).toBeUndefined();
  }
  const typed = await decidePreAction(grep({ type: "sh" }), opts(false));
  expect(typed.outcome).toBe("ask");
  const headless = await decidePreAction(
    { ...grep({ glob: "*.{env,pem}" }), approvalRoute: "no-person" },
    opts(false),
  );
  expect(headless.outcome).toBe("deny");
});

it("what the search program ignores is not modeled: a secret git or .ignore leaves out still counts", async () => {
  const ign = path.join(proj, "ignored");
  fs.mkdirSync(path.join(ign, "sub"), { recursive: true });
  fs.writeFileSync(
    path.join(ign, "sub", ".env"),
    "OPENAI_API_KEY=sk-proj-abcdefghijklmnopqrstuvwxyz0123456789ABCD\n",
  );
  fs.writeFileSync(path.join(proj, ".gitignore"), "ignored/\n");
  fs.writeFileSync(path.join(proj, ".ignore"), "ignored/\n");
  fs.writeFileSync(path.join(proj, ".rgignore"), "ignored/\n");
  const grep = (p: string, extra: Record<string, unknown> = {}): PreActionEvent => ({
    ...bash("x"),
    tool: "Grep",
    policyIds: ["grep"],
    kind: "read",
    params: { pattern: "OPENAI", path: p, ...extra },
    reads: [{ path: p, recursive: true }],
    literalParams: ["pattern"],
    command: undefined,
  });
  try {
    for (const p of [ign, path.join(ign, "sub")]) {
      const d = await decidePreAction(grep(p), opts(false));
      expect(d.outcome, p).toBe("allow");
      expect(String(d.rewrite?.params.glob), p).toContain(".env");
      const own = await decidePreAction(grep(p, { glob: "*" }), opts(false));
      expect(own.outcome, p).toBe("ask");
    }
    const whole = await decidePreAction(grep(proj), opts(false));
    expect(String(whole.rewrite?.params.glob)).toContain("ignored/sub/.env");
  } finally {
    fs.rmSync(ign, { recursive: true, force: true });
    for (const f of [".gitignore", ".ignore", ".rgignore"]) {
      fs.rmSync(path.join(proj, f), { force: true });
    }
  }
});

it("one secret determination for every reader of a file: a search given one file reads it whole", async () => {
  const cfg = path.join(proj, "src", "deploy.cfg");
  fs.writeFileSync(cfg, "DB_PASSWORD=Zx9vQ2mLp7Rt4wK8\n");
  const nb = path.join(proj, "src", "n.ipynb");
  fs.writeFileSync(
    nb,
    JSON.stringify({
      cells: [{ source: ["aws_secret_access_key = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'\n"] }],
    }),
  );
  const js = path.join(proj, "src", "c.json");
  fs.writeFileSync(js, '{"aws_secret_access_key": "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"}\n');
  const grep = (p: string): PreActionEvent => ({
    ...bash("x"),
    tool: "Grep",
    policyIds: ["grep"],
    kind: "read",
    params: { pattern: ".", path: p },
    reads: [{ path: p, recursive: true }],
    literalParams: ["pattern"],
    command: undefined,
  });
  try {
    for (const f of [cfg, nb, js, path.join(proj, ".env")]) {
      const d = await decidePreAction(grep(f), opts(false));
      expect(d.outcome, f).toBe("ask");
      expect(d.codes, f).toContain("credential-path");
    }
  } finally {
    for (const f of [cfg, nb, js]) {
      fs.rmSync(f, { force: true });
    }
  }
});

it("an own filter made only of extensions no secret file ends with shows none of them; anything else asks", async () => {
  const grep = (params: Record<string, unknown>): PreActionEvent => ({
    ...bash("x"),
    tool: "Grep",
    policyIds: ["grep"],
    kind: "read",
    params: { pattern: "x", path: proj, ...params },
    reads: [{ path: proj, recursive: true }],
    literalParams: ["pattern"],
    command: undefined,
  });
  for (const params of [
    { glob: "*.ts" },
    { glob: "**/*.py" },
    { type: "ts" },
    { glob: ["*.ts", "*.md"] },
    { glob: "*.ts", type: "ts" },
  ]) {
    const d = await decidePreAction(grep(params), opts(false));
    expect(d.outcome, JSON.stringify(params)).toBe("allow");
    expect(d.rewrite, JSON.stringify(params)).toBeUndefined();
  }
  for (const params of [
    { glob: "*.env" },
    { glob: "*.{ts,env}" },
    { glob: "src/*.ts" },
    { glob: "*.[t]s" },
    { type: "sh" },
    { type: "json" },
    { glob: "!*.ts" },
  ]) {
    const d = await decidePreAction(grep(params), opts(false));
    expect(d.outcome, JSON.stringify(params)).toBe("ask");
  }
});

it("every route sees the same secret files: the search rewrite, contained masks, single-file searches and reads", async () => {
  const dir = path.join(proj, "routes");
  const files: Record<string, string> = {
    "conf/db.txt": "DATABASE=postgres://admin:Sup3rS3cretPw@db.internal:5432/app\n",
    "deploy/k.txt":
      "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjE\n-----END OPENSSH PRIVATE KEY-----\n",
    "conf/notes.md": "hello\n",
    "src/app.js": "console.log(1)\n",
  };
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  const expected = ["conf/db.txt", "deploy/k.txt"];
  const ev = (
    tool: string,
    params: Record<string, unknown>,
    recursive: boolean,
  ): PreActionEvent => ({
    ...bash("x"),
    tool,
    policyIds: [tool.toLowerCase()],
    kind: "read",
    params,
    reads: [{ path: String(params.path ?? params.file_path), recursive }],
    literalParams: ["pattern"],
    command: undefined,
  });
  try {
    const g = await decidePreAction(ev("Grep", { pattern: "x", path: dir }, true), opts(false));
    const glob = g.rewrite?.params.glob;
    const globbed = typeof glob === "string" ? glob : "";
    expect(
      expected.every((f) => globbed.includes(`**/${f}`)),
      globbed,
    ).toBe(true);
    expect(["conf/notes.md", "src/app.js"].some((f) => globbed.includes(f))).toBe(false);
    const c = await decidePreAction({ ...bash(`grep -r x ${dir}`) }, opts(true));
    const masks = (c.contain && "code" in c.contain ? (c.contain.code?.masks ?? []) : [])
      .map((m) => path.relative(dir, m))
      .filter((m) => !m.startsWith(".."));
    expect(masks.toSorted()).toEqual(expected);
    for (const rel of Object.keys(files)) {
      const f = path.join(dir, rel);
      const secret = expected.includes(rel);
      const one = await decidePreAction(ev("Grep", { pattern: "x", path: f }, true), opts(false));
      const read = await decidePreAction(ev("Read", { file_path: f }, false), opts(false));
      expect([rel, one.outcome !== "allow", read.outcome !== "allow"]).toEqual([
        rel,
        secret,
        secret,
      ]);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
