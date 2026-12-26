// enclawed adapter kit: git commands that write only the repository's own
// refs, index, objects and the working tree of files git holds, and the one
// network read of a configured remote (fetch).
//
// Local writes run contained (./contained-exec.ts checkGit): the containment
// sees only the repository's own configuration (no global or system git
// config, no credentials, no network), refuses writes to files that configure
// what runs later (.git/hooks, .git/config except what git itself saves and
// the guard admits), and every project file git does not hold as it is now is
// snapshotted first. So what such a command changes can be put back:
//
//   switch -c / checkout -b / branch NAME   a new ref (reflog kept);
//   switch / checkout BRANCH                a checkout of an existing local
//                                           branch: git refuses to overwrite
//                                           local changes or untracked files,
//                                           and every file it may replace that
//                                           git does not hold as it is now was
//                                           snapshotted;
//   rm (no -f, no --cached)                 git removes only files identical
//                                           to HEAD's commit and the index, so
//                                           HEAD restores each one;
//   mv (no -f)                              a rename git refuses onto an
//                                           existing file;
//   restore --staged                        the index entry reset to HEAD (the
//                                           staged blob stays in the object
//                                           store, the working file unchanged);
//   checkout -- PATHS / restore PATHS       working files set back to the
//                                           index's (or HEAD's) content, each
//                                           one kept in history first, as a
//                                           Write of it would be;
//   stash / stash push                      changes saved as a stash commit
//                                           (reflog refs/stash), and snapshotted;
//   branch -d NAME...                       a local branch whose commits HEAD
//                                           already holds (merged), with no
//                                           configuration of its own: the ref
//                                           is recreated at the same commit;
//   merge --ff-only REF                     the current branch moved forward to
//                                           a local or remote-tracking branch
//                                           (ORIG_HEAD keeps where it was): git
//                                           refuses any other merge, and the
//                                           working files it replaces are kept.
//
// Each only while the repository names nothing git could start for that
// command: every key of its configuration (and of each submodule's) is one
// git only reads as data, and no hook git may run for it is present. Measured
// on git v2.53: a superproject's switch to another branch, add, status and
// diff run each populated submodule's core.fsmonitor and post-index-change
// hook, so a submodule's configuration and hooks count as the repository's.
//
// fetch runs on the host (the containment has no network), so it is checked
// against everything git reads there: the session's environment (no GIT_*
// variable that changes what git runs or reads) and every configuration
// scope git itself lists (system, global, local, includes followed).

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isInside, trustedBinary } from "./fs-probe.js";
import { moduleDirsOf, readCommondir } from "./git-programs.js";
import { isExecConfigPath } from "./rule-decisions.js";

// ─── Hooks ──────────────────────────────────────────────────────────────

/** Hooks no local command here runs: other commands' (push, rebase, am, merge) and the receiving side's. */
const NEVER_LOCAL = new Set([
  "pre-push",
  "pre-rebase",
  "applypatch-msg",
  "pre-applypatch",
  "post-applypatch",
  "pre-receive",
  "update",
  "proc-receive",
  "post-receive",
  "post-update",
  "push-to-checkout",
  "sendemail-validate",
  "p4-changelist",
  "p4-prepare-changelist",
  "p4-post-changelist",
  "p4-pre-submit",
  "post-merge",
  "pre-merge-commit",
]);
/** The hooks a commit runs. */
const COMMIT_HOOKS = new Set([
  "pre-commit",
  "prepare-commit-msg",
  "commit-msg",
  "post-commit",
  "post-rewrite",
]);

/**
 * Which hooks a git command may run, as a predicate. commit and revert: any
 * hook. The other writing commands here: any hook but the ones only other
 * commands run (an unknown name counts as one it may run). Reading
 * commands: none.
 */
export function hooksRunBy(sub: string): (hook: string) => boolean {
  // submodule status runs git inside each submodule: any of its hooks counts.
  if (sub === "commit" || sub === "revert" || sub === "submodule" || sub === "merge") {
    return () => true;
  }
  if (WRITE_SUBS.has(sub) || sub === "add" || sub === "fetch") {
    return (h) => !NEVER_LOCAL.has(h) && !COMMIT_HOOKS.has(h);
  }
  return () => false;
}

const WRITE_SUBS = new Set([
  "switch",
  "checkout",
  "branch",
  "rm",
  "mv",
  "restore",
  "stash",
  "merge",
]);

// ─── The repository's configuration ─────────────────────────────────────

/** Config keys git only reads as data (no program, no hook, no driver, no pager, no include). */
const INERT_GIT_KEY =
  /^(?:core\.(?:repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks|autocrlf|safecrlf|eol|quotepath|abbrev|compression)|user\.(?:name|email)|init\.defaultbranch|extensions\.\S+|remote\.[^\n]+\.(?:url|fetch|pushurl|tagopt|promisor|partialclonefilter)|branch\.[^\n]+\.(?:remote|merge|rebase)|submodule\.[^\n]+\.(?:url|active|branch|ignore|shallow)|color\.\S+|advice\.\S+|gc\.auto|i18n\.\S+)$/;

/** The repository's git directory (a .git directory above `cwd`; a .git file, a worktree, is not read here). */
export function gitDirFrom(cwd: string): string | null {
  for (let d = path.resolve(cwd); ; d = path.dirname(d)) {
    const g = path.join(d, ".git");
    try {
      return fs.statSync(g).isDirectory() ? g : null;
    } catch {
      /* go up */
    }
    if (path.dirname(d) === d) {
      return null;
    }
  }
}

/** Why one config file names something git could start (a key outside the inert list), or null. */
function configStarts(file: string, extra: RegExp | null, allowWorktree: boolean): string | null {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" && !file.endsWith(`${path.sep}config`)
      ? null
      : `${path.basename(file)} could not be read`;
  }
  let section = "";
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim();
    if (l === "" || l.startsWith("#") || l.startsWith(";")) {
      continue;
    }
    const head = /^\[\s*([A-Za-z0-9.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\]\s*$/.exec(l);
    if (head) {
      section = head[2] !== undefined ? `${head[1]}.${head[2]}` : head[1];
      continue;
    }
    const kv = /^([A-Za-z][A-Za-z0-9-]*)\s*(?:=.*)?$/.exec(l);
    const key = `${section}.${kv?.[1] ?? "?"}`.toLowerCase();
    // A submodule's git directory names its work tree (git writes core.worktree there).
    if (allowWorktree && key === "core.worktree" && kv && !/\\\s*$/.test(l)) {
      continue;
    }
    if (!kv || /\\\s*$/.test(l) || (!INERT_GIT_KEY.test(key) && !(extra && extra.test(key)))) {
      return `its configuration sets ${key}`;
    }
  }
  return null;
}

/** The hooks present in `hooksDir` that `runs` says the command may run. */
function activeHook(hooksDir: string, runs: (h: string) => boolean): string | null {
  try {
    return (
      fs.readdirSync(hooksDir).find((h) => !h.endsWith(".sample") && runs(h.toLowerCase())) ?? null
    );
  } catch {
    return null; // no hooks directory
  }
}

/**
 * Why the repository holding `cwd` could make git start something for this
 * command (a key outside the inert list, a hook it may run, the same in any
 * submodule's git directory), or null. `extra`: keys the command never acts on.
 */
export function gitRepoStarts(
  cwd: string,
  extra: RegExp | null,
  runs: (hook: string) => boolean,
): string | null {
  const gitDir = gitDirFrom(cwd);
  if (!gitDir) {
    return "no repository Enclawed reads holds this directory";
  }
  const own =
    configStarts(path.join(gitDir, "config"), extra, false) ??
    configStarts(path.join(gitDir, "config.worktree"), extra, false);
  if (own) {
    return own;
  }
  const hook = activeHook(path.join(gitDir, "hooks"), runs);
  if (hook) {
    return `it holds the hook ${hook}`;
  }
  const modules = moduleDirsOf(gitDir);
  if (!modules) {
    return "it holds more submodules than Enclawed reads";
  }
  for (const m of modules) {
    const rel = path.relative(gitDir, m);
    const why = configStarts(path.join(m, "config"), extra, true);
    if (why) {
      return `its submodule ${rel}: ${why}`;
    }
    const h = activeHook(path.join(m, "hooks"), runs);
    if (h) {
      return `its submodule ${rel} holds the hook ${h}`;
    }
  }
  return null;
}

// ─── Arguments of the local writing commands ────────────────────────────

const REF_NAME = /^(?!-)(?!.*\.\.)(?!.*\/\/)(?!.*@\{)[A-Za-z0-9._/-]+(?<![./])$/;
const COMMIT_ID = /^[0-9a-f]{7,64}$/;

/** Does `gitDir` hold the ref `refs/<kind>/<name>` (loose or packed)? */
export function hasRef(gitDir: string, ref: string): boolean {
  if (!REF_NAME.test(ref)) {
    return false;
  }
  const common = commonDirOf(gitDir);
  try {
    if (fs.statSync(path.join(common, ...ref.split("/"))).isFile()) {
      return true;
    }
  } catch {
    /* not loose */
  }
  try {
    return fs
      .readFileSync(path.join(common, "packed-refs"), "utf8")
      .split("\n")
      .some((l) => l.endsWith(` ${ref}`));
  } catch {
    return false;
  }
}

function commonDirOf(gitDir: string): string {
  // As git reads it (a trailing blank is part of the path).
  const c = readCommondir(gitDir);
  return c.kind === "dir" ? c.dir : gitDir;
}

/** The submodule paths .gitmodules names (relative to the work tree's top). */
function submodulePaths(top: string): string[] {
  try {
    return [
      ...fs
        .readFileSync(path.join(top, ".gitmodules"), "utf8")
        .matchAll(/^\s*path\s*=\s*(.+?)\s*$/gm),
    ].map((m) => m[1]);
  } catch {
    return [];
  }
}

/** Is `abs`, or any file below it (bounded walk; past the bound: yes), a file that configures what runs later? */
function holdsExecConfig(abs: string): boolean {
  const stack = [abs];
  let budget = 20_000;
  while (stack.length) {
    const p = stack.pop() as string;
    if (budget-- <= 0 || isExecConfigPath(p) || isExecConfigPath(path.join(p, "x"))) {
      return true;
    }
    let st: fs.Stats;
    try {
      st = fs.lstatSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      try {
        for (const n of fs.readdirSync(p)) {
          stack.push(path.join(p, n));
        }
      } catch {
        return true;
      }
    }
  }
  return false;
}

export type LocalWriteCtx = Readonly<{
  projectDir: string;
  realpathNearest: (p: string) => string;
  /** Does the line change this path (or a path inside it) before git runs? Its content then is not known. */
  changed?: ((abs: string) => boolean) | null;
}>;

// ─── Staged changes no commit holds ─────────────────────────────────────

/** The pathspecs of a git add / restore argument list: the words that are not options, and every word after `--`. */
export function pathspecsOf(rest: readonly string[]): string[] {
  const dd = rest.indexOf("--");
  return [
    ...(dd < 0 ? rest : rest.slice(0, dd)).filter((a) => !a.startsWith("-")),
    ...(dd < 0 ? [] : rest.slice(dd + 1)),
  ];
}

/** git's object id of a blob with this content (sha1, or sha256 for a 64-digit id). */
function blobId(content: Buffer, like: string): string {
  return createHash(like.length === 64 ? "sha256" : "sha1")
    .update(`blob ${content.length}\0`)
    .update(content)
    .digest("hex");
}

/**
 * Which index entry an index-replacing command (git add, git restore
 * --staged) would lose: one matched by `pathspecs` (none: every entry) whose
 * staged content is neither the commit's (HEAD) nor the working file's, so
 * no commit and no file keeps it; or a conflicted entry. null: none would be
 * lost. Read with the system git (no hook, no fsmonitor, no configuration
 * but the repository's, no index refresh); unreadable counts as lost.
 */
export function stagedOnlyRefusal(
  dir: string,
  pathspecs: readonly string[],
  changed: ((abs: string) => boolean) | null,
  opts: { gitBin?: string | null } = {},
): string | null {
  const gitBin =
    opts.gitBin !== undefined
      ? opts.gitBin
      : process.platform === "win32"
        ? "git"
        : trustedBinary("git");
  if (!gitBin) {
    return "while the index could not be read";
  }
  const run = (args: string[]) =>
    spawnSync(
      gitBin,
      [
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.hooksPath=/dev/null",
        "-c",
        "core.untrackedCache=false",
        "-C",
        dir,
        ...args,
      ],
      {
        timeout: 10_000,
        env: {
          PATH: process.env.PATH ?? "/usr/bin:/bin",
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_OPTIONAL_LOCKS: "0",
        },
        windowsHide: true,
        maxBuffer: 64 * 1024 * 1024,
      },
    );
  const specs = pathspecs.length ? ["--", ...pathspecs] : [];
  const top = run(["rev-parse", "--show-toplevel"]);
  const idx = run(["ls-files", "--stage", "-z", "--full-name", ...specs]);
  if (top.status !== 0 || idx.status !== 0) {
    return "while the index could not be read";
  }
  const topDir = top.stdout.toString("utf8").trim();
  const entries = idx.stdout
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .map((rec) => /^(\d+) ([0-9a-f]+) (\d)\t([\s\S]*)$/.exec(rec));
  if (entries.some((m) => !m)) {
    return "while the index could not be read";
  }
  if (!entries.length) {
    return null;
  }
  const head = new Map<string, string>();
  const tree = run(["ls-tree", "-r", "-z", "--full-tree", "HEAD"]);
  if (tree.status === 0) {
    for (const rec of tree.stdout.toString("utf8").split("\0").filter(Boolean)) {
      const m = /^\d+ \w+ ([0-9a-f]+)\t([\s\S]*)$/.exec(rec);
      if (m) {
        head.set(m[2], m[1]);
      }
    }
  }
  for (const m of entries) {
    const [, , oid, stage, rel] = m as RegExpExecArray;
    if (stage !== "0") {
      return `${rel}: a conflicted entry`;
    }
    if (head.get(rel) === oid) {
      continue;
    }
    const abs = path.join(topDir, ...rel.split("/"));
    let wt: string | null = null;
    if (!changed?.(abs)) {
      try {
        const st = fs.lstatSync(abs);
        if (st.isSymbolicLink()) {
          wt = blobId(Buffer.from(fs.readlinkSync(abs)), oid);
        } else if (st.isFile()) {
          wt = blobId(fs.readFileSync(abs), oid);
        }
      } catch {
        /* missing: the entry would be removed */
      }
    }
    if (wt !== oid) {
      return `${rel}: its staged content is in no commit and in no working file, and would be lost`;
    }
  }
  return null;
}

/** git exits 0 for this read (merge-base --is-ancestor, show-ref ...), hardened. */
function gitTrue(top: string, args: readonly string[]): boolean {
  const r = spawnSync("git", [...HARDENED_GIT_ARGS, ...args], {
    cwd: top,
    env: HARDENED_GIT_ENV,
    encoding: "utf8",
    timeout: 20_000,
  });
  return r.status === 0;
}

/** The branch HEAD is on (`ref: refs/heads/NAME`), or null (detached, unreadable). */
function currentBranch(gitDir: string): string | null {
  try {
    const m = /^ref: refs\/heads\/(.+)\s*$/.exec(
      fs.readFileSync(path.join(gitDir, "HEAD"), "utf8"),
    );
    return m ? m[1].trim() : null;
  } catch {
    return null;
  }
}

/**
 * `git branch -d NAME...` (not -D, not --force, not -r): each a local branch other than the
 * current one, whose tip HEAD already holds (so no commit becomes unreachable and the branch is
 * recreated at the same commit), with no `[branch "NAME"]` section in .git/config (deleting it
 * would rewrite git's configuration). git itself refuses an unmerged one.
 */
function branchDeleteRefusal(gitDir: string, top: string, rest: readonly string[]): string | null {
  const names: string[] = [];
  for (const a of rest) {
    if (a === "-d" || a === "--delete" || a === "-q" || a === "--quiet") {
      continue;
    }
    if (a.startsWith("-")) {
      return `git branch -d with ${a}`;
    }
    names.push(a);
  }
  if (!names.length) {
    return "git branch -d with no branch";
  }
  const here = currentBranch(gitDir);
  let config = "";
  try {
    config = fs.readFileSync(path.join(gitDir, "config"), "utf8");
  } catch {
    return ".git/config could not be read";
  }
  for (const n of names) {
    if (!REF_NAME.test(n) || !hasRef(gitDir, `refs/heads/${n}`)) {
      return `git branch -d ${n}, which is not an existing local branch`;
    }
    if (n === here) {
      return `git branch -d ${n}, the current branch`;
    }
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`^\\s*\\[branch\\s+"${esc}"\\]`, "mi").test(config)) {
      return `git branch -d ${n}, which has its own configuration (deleting it rewrites .git/config)`;
    }
    if (!gitTrue(top, ["merge-base", "--is-ancestor", `refs/heads/${n}`, "HEAD"])) {
      return `git branch -d ${n}, whose commits HEAD does not hold`;
    }
  }
  return null;
}

/**
 * `git merge --ff-only REF`: the current branch fast-forwarded to an existing local or
 * remote-tracking branch. Only these options; git refuses anything but a fast-forward, which
 * moves the branch and replaces working files (kept first, by the caller) and leaves ORIG_HEAD.
 */
function ffMergeRefusal(gitDir: string, rest: readonly string[]): string | null {
  if (!rest.includes("--ff-only")) {
    return "git merge other than --ff-only";
  }
  const operands: string[] = [];
  for (const a of rest) {
    if (
      /^(?:--ff-only|-q|--quiet|--stat|--no-stat|-n|--progress|--no-progress|--no-edit)$/.test(a)
    ) {
      continue;
    }
    if (a.startsWith("-")) {
      return `git merge --ff-only with ${a}`;
    }
    operands.push(a);
  }
  if (operands.length !== 1) {
    return "git merge --ff-only without exactly one branch";
  }
  const op = operands[0];
  if (
    !REF_NAME.test(op) ||
    !(hasRef(gitDir, `refs/heads/${op}`) || hasRef(gitDir, `refs/remotes/${op}`))
  ) {
    return `git merge --ff-only ${op}, which is not an existing local or remote-tracking branch`;
  }
  if (currentBranch(gitDir) === null) {
    return "git merge --ff-only with HEAD not on a branch";
  }
  return null;
}

/**
 * A start point that sets up no tracking (so git writes no .git/config): an
 * existing local branch, HEAD, a commit id, or anything with --no-track.
 */
function startOk(gitDir: string, start: string | undefined, noTrack: boolean): boolean {
  if (start === undefined) {
    return true;
  }
  if (!REF_NAME.test(start) && !/^HEAD(?:~\d+|\^)*$/.test(start)) {
    return false;
  }
  return (
    noTrack ||
    /^HEAD(?:~\d+|\^)*$/.test(start) ||
    COMMIT_ID.test(start) ||
    hasRef(gitDir, `refs/heads/${start}`)
  );
}

/** Path operands of rm / mv / restore: inside the project, no .git, no submodule, no pathspec magic. */
function pathsOk(
  ctx: LocalWriteCtx,
  dir: string,
  top: string,
  files: readonly string[],
): string | null {
  const subs = submodulePaths(top).map((s) => path.resolve(top, s));
  for (const f of files) {
    if (f.startsWith(":")) {
      return `${f}: a pathspec with magic`;
    }
    const abs = path.resolve(dir, f);
    if (!isInside(ctx.projectDir, ctx.realpathNearest(abs))) {
      return `${f} is outside the project`;
    }
    if (abs.split(path.sep).some((s) => s.toLowerCase() === ".git")) {
      return `${f} is in the repository's git directory`;
    }
    if (subs.some((s) => isInside(abs, s) || isInside(s, abs))) {
      return `${f} is or holds a submodule`;
    }
  }
  return null;
}

/**
 * A restore of working files and nothing else: `git checkout [-q] -- PATHS`
 * (from the index) or `git restore [-q] [-W|--worktree] [-s HEAD|--source=HEAD]
 * PATHS` (from the index, or HEAD's commit). It moves no ref and writes no
 * index entry: what it changes is each named working file, like a Write of
 * it. null: not this form; a string: this form, refused for that reason.
 */
export function worktreeRestoreOf(
  sub: string,
  rest: readonly string[],
): Readonly<{ source: "index" | "HEAD"; paths: readonly string[] }> | string | null {
  if (sub === "checkout") {
    const dd = rest.indexOf("--");
    if (dd < 0) {
      return null;
    }
    // Before `--`: only -q. A word that is not an option there is a tree-ish
    // (`git checkout BRANCH -- PATHS` writes the index as well).
    const before = rest.slice(0, dd);
    if (!before.every((a) => a === "-q" || a === "--quiet")) {
      return `git checkout ${before.find((a) => a !== "-q" && a !== "--quiet")} -- PATHS writes more than the working files`;
    }
    const paths = rest.slice(dd + 1);
    return paths.length ? { source: "index", paths } : "git checkout -- with no path";
  }
  if (sub !== "restore") {
    return null;
  }
  let source: "index" | "HEAD" = "index";
  const paths: string[] = [];
  let staged = false;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--") {
      paths.push(...rest.slice(i + 1));
      break;
    }
    if (a === "--staged" || (/^-[A-Za-z]+$/.test(a) && a.includes("S"))) {
      staged = true;
      continue;
    }
    if (a === "-q" || a === "--quiet" || a === "-W" || a === "--worktree") {
      continue;
    }
    const src =
      a === "-s" || a === "--source"
        ? rest[++i]
        : a.startsWith("--source=")
          ? a.slice("--source=".length)
          : /^-s./.test(a)
            ? a.slice(2)
            : undefined;
    if (src !== undefined || a === "-s" || a === "--source") {
      if (src !== "HEAD") {
        return `git restore --source=${src ?? ""} writes another commit's content`;
      }
      source = "HEAD";
      continue;
    }
    if (a.startsWith("-")) {
      return `git restore ${a} is not a form Enclawed runs on the host`;
    }
    paths.push(a);
  }
  if (staged) {
    // restore --staged (with or without --worktree): the index form, decided as before.
    return null;
  }
  return paths.length ? { source, paths } : "git restore with no path";
}

/** Why a worktree restore's paths are not decided like Writes of them (null: they are). */
function worktreeRestoreRefusal(
  ctx: LocalWriteCtx,
  dir: string,
  top: string,
  paths: readonly string[],
): string | null {
  for (const f of paths) {
    // A pattern or an escape: git would match files the line does not name.
    if (f === "" || /[*?[\]\\]/.test(f)) {
      return `${f || "''"}: a pathspec pattern`;
    }
    const abs = path.resolve(dir, f);
    if (holdsExecConfig(abs)) {
      return `${f} configures what runs later (or holds such a file)`;
    }
  }
  return pathsOk(ctx, dir, top, paths);
}

/** A worktree restore's paths, relative to the work tree's top, for git run there. */
function restoreSpecs(top: string, dir: string, paths: readonly string[]): string[] {
  return paths.map((f) => path.relative(top, path.resolve(dir, f)) || ".");
}

/**
 * The working files a worktree restore may replace, add or remove (relative to the top): every
 * file its pathspecs name in the index and, with --source=HEAD, in HEAD, changed or not. Not
 * `git diff`: it compares after git's conversions (ident, eol), so a file that differs on disk
 * was listed as unchanged and rewritten unkept; and its rename detection dropped a rename's
 * source (red team round 9). Unchanged files cost nothing to keep (the copies are shared).
 */
function restoreChanged(
  top: string,
  r: Readonly<{ source: "index" | "HEAD"; paths: readonly string[] }>,
  dir: string,
): string[] | null {
  const specs = restoreSpecs(top, dir, r.paths);
  const inIndex = gitList(top, ["--literal-pathspecs", "ls-files", "-z", "--", ...specs]);
  if (inIndex === null) {
    return null;
  }
  if (r.source !== "HEAD") {
    return inIndex;
  }
  const inHead = gitList(top, [
    "--literal-pathspecs",
    "ls-tree",
    "-r",
    "-z",
    "--name-only",
    "HEAD",
    "--",
    ...specs,
  ]);
  return inHead === null ? null : [...new Set([...inIndex, ...inHead])];
}

/**
 * Why this local git write is not one Enclawed runs contained (null: it is,
 * as far as its arguments go; the repository check is gitRepoStarts).
 * `sub` is one of switch, checkout, branch, rm, mv, restore, stash.
 */
export function localGitWriteRefusal(
  sub: string,
  rest: readonly string[],
  dir: string,
  ctx: LocalWriteCtx,
): string | null {
  const gitDir = gitDirFrom(dir);
  if (!gitDir) {
    return "no repository Enclawed reads holds this directory";
  }
  const top = path.dirname(gitDir);
  const dd = rest.indexOf("--");
  const opts = (dd < 0 ? rest : rest.slice(0, dd)).filter((a) => a.startsWith("-"));
  const pos = [
    ...(dd < 0 ? rest : rest.slice(0, dd)).filter((a) => !a.startsWith("-")),
    ...(dd < 0 ? [] : rest.slice(dd + 1)),
  ];
  const only = (re: RegExp) => opts.every((o) => re.test(o));
  const wt = worktreeRestoreOf(sub, rest);
  if (typeof wt === "string") {
    return wt;
  }
  if (wt) {
    return worktreeRestoreRefusal(ctx, dir, top, wt.paths);
  }
  if (sub === "branch" && rest.some((a) => a === "-d" || a === "--delete")) {
    return branchDeleteRefusal(gitDir, top, rest);
  }
  if (sub === "merge") {
    return ffMergeRefusal(gitDir, rest);
  }
  switch (sub) {
    case "switch":
    case "checkout":
    case "branch": {
      // The new branch's name is an option's value (-c NAME, -b NAME): read in order.
      const createFlag =
        sub === "switch" ? /^(?:-c|--create)$/ : sub === "checkout" ? /^-b$/ : null;
      const flags =
        sub === "branch"
          ? /^(?:--no-track|-q|--quiet)$/
          : /^(?:-q|--quiet|--no-track|--no-guess|-d|--detach|--progress|--no-progress)$/;
      let name: string | null = null;
      const operands: string[] = [];
      for (let i = 0; i < rest.length; i++) {
        const a = rest[i];
        if (a === "--") {
          return `git ${sub} with --`;
        }
        if (createFlag?.test(a)) {
          if (name !== null || i + 1 >= rest.length) {
            return `git ${sub} ${a} without one name`;
          }
          name = rest[++i];
        } else if (sub === "switch" && a.startsWith("--create=")) {
          name = a.slice("--create=".length);
        } else if (a.startsWith("-")) {
          if (!flags.test(a)) {
            return `git ${sub} ${a} is not a form Enclawed runs contained`;
          }
        } else {
          operands.push(a);
        }
      }
      const noTrack = rest.includes("--no-track");
      const detach = rest.includes("-d") || rest.includes("--detach");
      if (sub === "branch") {
        // branch NAME [START]: creates a ref (the list forms are read-only, decided elsewhere).
        if (operands.length < 1 || operands.length > 2 || !REF_NAME.test(operands[0])) {
          return "git branch other than creating one branch";
        }
        return startOk(gitDir, operands[1], noTrack)
          ? null
          : "git branch from a start point that would set up tracking (a config write)";
      }
      if (name !== null) {
        if (!REF_NAME.test(name) || detach || operands.length > 1) {
          return `git ${sub} creating a branch named ${name}`;
        }
        return startOk(gitDir, operands[0], noTrack)
          ? null
          : `git ${sub} from a start point that would set up tracking (a config write)`;
      }
      if (operands.length !== 1) {
        return `git ${sub} with ${operands.length} operands`;
      }
      if (detach) {
        return REF_NAME.test(operands[0]) || /^HEAD(?:~\d+|\^)*$/.test(operands[0])
          ? null
          : `git ${sub} --detach ${operands[0]}`;
      }
      // An existing local branch only: another name may create a tracking
      // branch (a config write) or, for checkout, name files to overwrite.
      return hasRef(gitDir, `refs/heads/${operands[0]}`)
        ? null
        : `git ${sub} ${operands[0]}, which is not an existing local branch`;
    }
    case "rm":
      // No -f (git then removes only what HEAD holds as it is), no --cached.
      if (!only(/^(?:-[rqn]+|--quiet|--dry-run|--ignore-unmatch)$/)) {
        return "git rm with an option that removes what no commit holds";
      }
      if (!pos.length) {
        return "git rm with no path";
      }
      // Removing a file that configures what runs later changes what runs, as writing it does.
      for (const f of pos) {
        const abs = path.resolve(dir, f);
        // `\\` escapes a pattern character for git and a leading `:` is pathspec magic: both are
        // patterns too (`git rm '.envr\\c'` removed .envrc while read as a literal name: round 11).
        if (/[*?[\\]|^:/.test(f)) {
          return `git rm ${f}: a pattern may match a file that configures what runs later`;
        }
        if (holdsExecConfig(abs)) {
          return `git rm removes ${f}, which configures what runs later (or holds such a file)`;
        }
      }
      return pathsOk(ctx, dir, top, pos);
    case "mv": {
      if (!only(/^(?:-[vnk]+|--verbose|--dry-run)$/) || pos.length < 2) {
        return "git mv with -f or without a source and a destination";
      }
      const bad = pathsOk(ctx, dir, top, pos);
      if (bad) {
        return bad;
      }
      for (const f of pos) {
        // `\\` escapes a pattern character for git and a leading `:` is pathspec magic: both are
        // patterns too (`git rm '.envr\\c'` removed .envrc while read as a literal name: round 11).
        if (/[*?[\\]|^:/.test(f)) {
          return `git mv ${f}: a pattern`;
        }
      }
      for (const f of pos.slice(0, -1)) {
        // A folder carries its untracked and ignored files along, which no list here judges where
        // they land (a .env under an .envrc, a CLAUDE.md: round 12): only a folder git holds whole.
        const others = gitList(top, [
          "--literal-pathspecs",
          "ls-files",
          "-z",
          "--others",
          "--",
          path.relative(top, path.resolve(dir, f)) || ".",
        ]);
        if (others === null || others.length > 0) {
          return `git mv ${f}: it would carry files git does not hold`;
        }
        if (holdsExecConfig(path.resolve(dir, f))) {
          return `git mv moves ${f}, which configures what runs later (or holds such a file)`;
        }
      }
      if (isExecConfigPath(path.resolve(dir, pos[pos.length - 1]))) {
        return `git mv onto ${pos[pos.length - 1]}, a place that configures what runs later`;
      }
      const dest = path.resolve(dir, pos[pos.length - 1]);
      for (const s of pos.slice(0, -1)) {
        if (isExecConfigPath(path.join(dest, path.basename(s)))) {
          return `git mv into ${pos[pos.length - 1]}, a place that configures what runs later`;
        }
      }
      return null;
    }
    case "restore":
      if (
        !(rest.includes("--staged") || rest.includes("-S")) ||
        !only(/^(?:--staged|-S|-q|--quiet)$/)
      ) {
        return "git restore other than --staged (it would overwrite working files)";
      }
      if (!pos.length) {
        return "git restore with no path";
      }
      return (
        pathsOk(ctx, dir, top, pos) ??
        (() => {
          // restore --staged sets each entry back to the commit's: a staged
          // change the working file does not hold would be lost.
          const lost = stagedOnlyRefusal(dir, pos, ctx.changed ?? null);
          return lost ? `git restore --staged ${lost}` : null;
        })()
      );
    case "stash":
      // push and save make commits (refs/stash), which never run contained.
      return rest[0] === undefined || rest[0] === "push" || rest[0] === "save"
        ? "git stash makes commits, which never run contained"
        : `git stash ${rest[0]} is not a form Enclawed runs contained`;
    default:
      return `git ${sub} is not a git command Enclawed runs contained`;
  }
}

// ─── An ordinary commit ─────────────────────────────────────────────────

/**
 * Configuration keys a commit acts on as a program, in any scope git reads
 * (signing runs gpg or ssh-keygen; a trailer command runs on each trailer;
 * an editor only without a message, which the accepted forms always give).
 */
const COMMIT_PROGRAM_KEY = /^(?:trailer\.[^\n]+\.(?:command|cmd)|hook\.[^\n]+\.command)$/;

const SIGNING_KEY = /^(?:commit\.gpgsign|tag\.gpgsign|user\.signingkey|gpg\.[^\n]+)$/;
const SIGNING_DEFAULT: Readonly<Record<string, string>> = {
  openpgp: "gpg",
  ssh: "ssh-keygen",
  x509: "gpgsm",
};

/** Why a signing commit is not ordinary here, or null (see gitCommitRefusal). */
function signingRefusal(
  config: readonly GitConfigEntry[],
  systemProgram: ((word: string) => boolean) | null,
): string | null {
  const local = config.find(
    (e) => SIGNING_KEY.test(e.key.toLowerCase()) && !["global", "system"].includes(e.scope),
  );
  if (local) {
    return `git commit signing set in the repository's own configuration (${local.key})`;
  }
  const last = (key: string) => {
    let v: string | null = null;
    for (const e of config) {
      if (e.key.toLowerCase() === key) {
        v = (e.value ?? "").trim();
      }
    }
    return v;
  };
  const format = (last("gpg.format") ?? "openpgp").toLowerCase();
  const def = SIGNING_DEFAULT[format];
  if (!def) {
    return `git commit signing in the format ${format}, which Enclawed does not read`;
  }
  const program =
    (format === "openpgp"
      ? (last("gpg.openpgp.program") ?? last("gpg.program"))
      : last(`gpg.${format}.program`)) ?? def;
  if (!program || (!program.startsWith("/") && program.includes("/"))) {
    return `git commit signing with ${program || "no program"}, not a program of the system's own directories`;
  }
  if (!systemProgram || !systemProgram(program)) {
    return `git commit signing with ${program}, which is not the machine's own program`;
  }
  return null;
}

/** Whether git's configuration makes a commit sign (commit.gpgsign true; the last value wins). */
export function commitSigns(config: readonly GitConfigEntry[]): boolean {
  let on = false;
  for (const e of config) {
    if (e.key.toLowerCase() === "commit.gpgsign") {
      on = /^(?:true|yes|on|1|)$/i.test((e.value ?? "").trim());
    }
  }
  return on;
}

export type CommitCtx = Readonly<{
  projectDir: string;
  realpathNearest: (p: string) => string;
  /** The session's own scratch directories (validScratchRoots): a message file may be there. */
  scratchRoots?: readonly string[];
  /**
   * Whether a program word (a name looked up in the system's program
   * directories, or an absolute path) is the machine's own program (the
   * compilers' identity check). Absent: a signing commit is never ordinary.
   */
  systemProgram?: ((word: string) => boolean) | null;
  /** The commit's standard input is the line's own (a here-document, or the previous command's output). */
  stdin: boolean;
  /** Every configuration entry git reads for this repository (all scopes), or null: refused. */
  config: readonly GitConfigEntry[] | null;
}>;

/**
 * Why `git commit REST` (run in `dir`) is not an ordinary commit Enclawed
 * runs on the host without a person, or null when it is: a new commit on
 * the current branch from the index (-a: from every tracked file), with its
 * message given (-m, or -F of a project file or the line's own input), so no
 * editor; -q, -s, --allow-empty, -a, and literal paths inside the project
 * (the commit of those files as they are). Anything that rewrites a commit
 * (--amend, --fixup, --squash), reuses another's (-c, -C), names another
 * author or date, signs, uses -o / -i or a pathspec pattern is not this form, and nothing in the configuration may sign or run a trailer
 * command. The repository's own hooks and configuration (gitRepoStarts) and
 * the programs every scope names (gitPrograms) are checked by the caller.
 */
export function gitCommitRefusal(
  rest: readonly string[],
  dir: string,
  ctx: CommitCtx,
): string | null {
  let message = false;
  const paths: string[] = [];
  const file = (v: string | undefined): string | null => {
    if (v === undefined || v === "") {
      return "git commit -F without a file";
    }
    if (v === "-") {
      return ctx.stdin ? null : "git commit -F - with no input the line gives";
    }
    const real = ctx.realpathNearest(path.resolve(dir, v));
    return isInside(ctx.projectDir, real) || (ctx.scratchRoots ?? []).some((d) => isInside(d, real))
      ? null
      : `git commit -F ${v}: a message file outside the project and the session's scratch`;
  };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (/^--(?:quiet|all|signoff|allow-empty|allow-empty-message)$/.test(a)) {
      continue;
    }
    if (a === "--message" || a.startsWith("--message=")) {
      const v = a === "--message" ? rest[++i] : a.slice("--message=".length);
      if (v === undefined) {
        return "git commit --message without a message";
      }
      message = true;
      continue;
    }
    if (a === "--file" || a.startsWith("--file=")) {
      const why = file(a === "--file" ? rest[++i] : a.slice("--file=".length));
      if (why) {
        return why;
      }
      message = true;
      continue;
    }
    if (/^-[A-Za-z]+$/.test(a)) {
      // A cluster of short options: q, a, s; m or F take the rest of the word, or the next one.
      for (let k = 1; k < a.length; k++) {
        const ch = a[k];
        if (ch === "q" || ch === "a" || ch === "s") {
          continue;
        }
        if (ch === "m" || ch === "F") {
          const v = k + 1 < a.length ? a.slice(k + 1) : rest[++i];
          if (ch === "m") {
            if (v === undefined) {
              return "git commit -m without a message";
            }
          } else {
            const why = file(v);
            if (why) {
              return why;
            }
          }
          message = true;
          break;
        }
        return `git commit -${ch} is not an ordinary commit Enclawed runs without a person`;
      }
      continue;
    }
    if (a === "--") {
      paths.push(...rest.slice(i + 1));
      break;
    }
    if (a.startsWith("-")) {
      return `git commit ${a} is not an ordinary commit Enclawed runs without a person`;
    }
    paths.push(a);
  }
  // Named paths (git commit -m MSG PATH...): the commit of those files as they
  // are on disk; each a literal path inside the project, outside .git.
  for (const f of paths) {
    if (f === "" || f.startsWith(":") || /[*?[\]\\]/.test(f)) {
      return `git commit of ${f || "''"}: a pathspec pattern`;
    }
    const abs = path.resolve(dir, f);
    if (!isInside(ctx.projectDir, ctx.realpathNearest(abs))) {
      return `git commit of ${f}, which is outside the project`;
    }
    if (abs.split(path.sep).some((x) => x.toLowerCase() === ".git")) {
      return `git commit of ${f}, in the repository's git directory`;
    }
  }
  if (!message) {
    return "git commit without a message (it would start an editor)";
  }
  if (!ctx.config) {
    return "git commit where the configuration git reads could not be listed";
  }
  // Signing starts gpg, ssh-keygen or gpgsm: only when the configuration turns
  // it on (a key or program configured alone signs nothing). A signed commit is
  // ordinary when its signing is the person's own (set in their global or the
  // system's configuration, never the repository's) and the program it starts
  // is the machine's own.
  if (commitSigns(ctx.config)) {
    const why = signingRefusal(ctx.config, ctx.systemProgram ?? null);
    if (why) {
      return why;
    }
  }
  const starts = ctx.config.find((e) => COMMIT_PROGRAM_KEY.test(e.key.toLowerCase()));
  if (starts) {
    return `git commit where the ${starts.scope} configuration sets ${starts.key} (a program a commit may start)`;
  }
  return null;
}

export const LOCAL_WRITE_SUBS: ReadonlySet<string> = WRITE_SUBS;

// ─── fetch ──────────────────────────────────────────────────────────────

/** One configuration entry as git lists it, with its scope (system, global, local, worktree, command). */
export type GitConfigEntry = Readonly<{ scope: string; key: string; value: string | null }>;

export type FetchCtx = Readonly<{
  projectDir: string;
  realpathNearest: (p: string) => string;
  /** The session's environment, the one the fetch runs with; null: unknown, refused. */
  environment: Readonly<Record<string, string>> | null;
  /** Every configuration entry git reads for this git directory (all scopes, includes followed), or null. */
  configOf: ((gitDir: string) => readonly GitConfigEntry[] | null) | null;
  /** The operator's host allowlist; null: none (any https host). */
  allowedHosts: ReadonlySet<string> | null;
}>;

// GIT_* variables that change nothing fetch runs, reads or sends.
export const FETCH_SAFE_GIT_ENV = new Set([
  "GIT_CONFIG_NOSYSTEM", // git reads less configuration
  "GIT_TERMINAL_PROMPT",
  "GIT_EDITOR",
  "GIT_SEQUENCE_EDITOR",
  "GIT_PAGER",
  "GIT_MERGE_AUTOEDIT",
  "GIT_OPTIONAL_LOCKS",
  "GIT_CONFIG_NOSYSTEM",
  "GIT_AUTHOR_NAME",
  "GIT_AUTHOR_EMAIL",
  "GIT_AUTHOR_DATE",
  "GIT_COMMITTER_NAME",
  "GIT_COMMITTER_EMAIL",
  "GIT_COMMITTER_DATE",
]);

/** Why a configuration entry lets fetch start a program, reach somewhere else or load something, or null. */
function fetchEntryRefusal(e: GitConfigEntry): string | null {
  const k = e.key.toLowerCase();
  const v = (e.value ?? "").trim();
  if (
    /^credential\.(?:.+\.)?helper$/.test(k) ||
    /^core\.(?:askpass|sshcommand|gitproxy|alternaterefscommand|hookspath)$/.test(k) ||
    (k === "core.fsmonitor" && !/^(?:true|false|yes|no|on|off|1|0)?$/i.test(v)) ||
    /^(?:ssh|protocol|url|hook|bundle|trace2)\./.test(k) ||
    /^(?:fetch|transfer)\.bundleuri$/.test(k) ||
    /^gc\.(?:recentobjectshook|repackfilterto)$/.test(k) ||
    k === "uploadpack.packobjectshook" ||
    (k === "promisor.acceptfromserver" && v.toLowerCase() !== "none") ||
    /^remote\..+\.(?:uploadpack|receivepack|vcs|proxy)$/.test(k)
  ) {
    return `${e.scope} configuration sets ${e.key}`;
  }
  return null;
}

/** The host of an https URL with no credentials in it, or null. */
function httpsHost(url: string): string | null {
  const m = /^https:\/\/([A-Za-z0-9.-]+)(?::\d+)?(?:\/[^\s?#]*)?$/.exec(url);
  return m ? m[1].toLowerCase() : null;
}

const FETCH_FLAG =
  /^(?:-[qvtn46]+|--quiet|--verbose|--progress|--no-progress|--unshallow|--tags|--no-tags|--dry-run|--no-write-fetch-head|--atomic|--all|--multiple|--no-auto-gc|--no-auto-maintenance|--show-forced-updates|--no-show-forced-updates|--ipv4|--ipv6|--no-recurse-submodules|--recurse-submodules=no|--(?:depth|deepen|jobs)=\d+)$/;

/**
 * Why `git ARGS` (ARGS after `git`, run in `cwd`) is not a fetch from a
 * configured https remote that starts nothing, or null when it is. What it
 * writes is the repository's objects and remote-tracking refs (kept in their
 * reflog); what it sends is git's negotiation for the remote's own refs.
 */
export function gitFetchRefusal(
  args: readonly string[],
  cwd: string,
  ctx: FetchCtx,
): string | null {
  let dir = cwd;
  let i = 0;
  for (; i < args.length && args[i].startsWith("-"); i++) {
    if (args[i] === "-C" && i + 1 < args.length) {
      dir = path.resolve(dir, args[++i]);
    } else if (args[i] !== "--no-pager") {
      return `git ${args[i]} before fetch`;
    }
  }
  if (args[i] !== "fetch") {
    return "not git fetch";
  }
  const rest = args.slice(i + 1);
  const env = ctx.environment;
  if (!env) {
    return "the session's environment is not known";
  }
  const bad = Object.keys(env).find((n) => n.startsWith("GIT_") && !FETCH_SAFE_GIT_ENV.has(n));
  if (bad) {
    return `the session's environment sets ${bad}`;
  }
  const gitDir = gitDirFrom(dir);
  if (!gitDir || !isInside(ctx.projectDir, ctx.realpathNearest(path.dirname(gitDir)))) {
    return "the repository is not the project's";
  }
  const pos: string[] = [];
  for (let k = 0; k < rest.length; k++) {
    const a = rest[k];
    if (a === "--") {
      return "git fetch with --";
    }
    if (
      (a === "--depth" || a === "--deepen" || a === "-j" || a === "--jobs") &&
      /^\d+$/.test(rest[k + 1] ?? "")
    ) {
      k++;
    } else if (a.startsWith("-")) {
      if (!FETCH_FLAG.test(a)) {
        return `git fetch ${a} is not a form Enclawed allows without a person`;
      }
    } else {
      pos.push(a);
    }
  }
  const configOf = ctx.configOf;
  const entries = configOf?.(gitDir) ?? null;
  if (!entries) {
    return "the repository's git configuration could not be listed";
  }
  for (const e of entries) {
    const why = fetchEntryRefusal(e);
    if (why) {
      return why;
    }
  }
  const urlsOf = (es: readonly GitConfigEntry[], r: string) =>
    es
      .filter((e) => e.key.toLowerCase() === `remote.${r.toLowerCase()}.url`)
      .map((e) => e.value ?? "");
  const all = rest.includes("--all");
  const multiple = rest.includes("--multiple");
  let remotes: string[];
  let refs: string[] = [];
  if (all) {
    if (pos.length) {
      return "git fetch --all with operands";
    }
    remotes = [
      ...new Set(
        entries.flatMap((e) => {
          const m = /^remote\.(.+)\.url$/i.exec(e.key);
          return m ? [m[1]] : [];
        }),
      ),
    ];
  } else if (multiple) {
    remotes = pos;
  } else if (pos.length) {
    [remotes, refs] = [[pos[0]], pos.slice(1)];
  } else {
    // The current branch's remote, else origin.
    let head = "";
    try {
      head = fs.readFileSync(path.join(gitDir, "HEAD"), "utf8").trim();
    } catch {
      return "the repository's HEAD could not be read";
    }
    const branch = /^ref: refs\/heads\/(.+)$/.exec(head)?.[1];
    const r = branch
      ? entries.findLast((e) => e.key.toLowerCase() === `branch.${branch.toLowerCase()}.remote`)
      : undefined;
    remotes = [r?.value ?? "origin"];
  }
  if (!remotes.length) {
    return "no remote to fetch";
  }
  for (const r of remotes) {
    const urls = urlsOf(entries, r);
    if (!urls.length) {
      return `${r} is not a configured remote (a URL given to fetch is the agent's)`;
    }
    for (const u of urls) {
      const host = httpsHost(u);
      if (!host) {
        return `remote ${r} is not a plain https URL`;
      }
      if (ctx.allowedHosts && !ctx.allowedHosts.has(host)) {
        return `remote ${r} is on ${host}, which is not on enclawed.policy.allowedHosts`;
      }
    }
  }
  // Ref names are sent to the remote: only names of its refs this repository already knows.
  for (const ref of refs) {
    const name = ref.replace(/^refs\/(?:heads|tags)\//, "");
    if (
      !hasRef(gitDir, `refs/remotes/${remotes[0]}/${name}`) &&
      !hasRef(gitDir, `refs/tags/${name}`)
    ) {
      return `${ref} is not a ref of ${remotes[0]} this repository knows`;
    }
  }
  const runs = hooksRunBy("fetch");
  const hook = activeHook(path.join(commonDirOf(gitDir), "hooks"), runs);
  if (hook) {
    return `the repository holds the hook ${hook}`;
  }
  // Submodules: fetched too (on demand) unless recursion is off; each then counts as the repository.
  const recurseOff =
    rest.includes("--no-recurse-submodules") ||
    rest.includes("--recurse-submodules=no") ||
    entries
      .filter((e) => e.key.toLowerCase() === "fetch.recursesubmodules")
      .findLast(() => true)
      ?.value?.match(/^(?:false|no|off|0)$/i) != null;
  const modules = moduleDirsOf(gitDir);
  if (!modules) {
    return "it holds more submodules than Enclawed reads";
  }
  if (!recurseOff) {
    for (const m of modules) {
      const es = configOf?.(m) ?? null;
      if (!es) {
        return `the submodule ${path.relative(gitDir, m)}'s configuration could not be listed`;
      }
      for (const e of es) {
        const why = fetchEntryRefusal(e);
        if (why) {
          return `submodule ${path.relative(gitDir, m)}: ${why}`;
        }
      }
      for (const u of es.filter((e) => /^remote\..+\.url$/i.test(e.key))) {
        const host = httpsHost(u.value ?? "");
        if (!host || (ctx.allowedHosts && !ctx.allowedHosts.has(host))) {
          return `submodule ${path.relative(gitDir, m)} fetches from a URL Enclawed does not allow`;
        }
      }
      const h = activeHook(path.join(m, "hooks"), runs);
      if (h) {
        return `submodule ${path.relative(gitDir, m)} holds the hook ${h}`;
      }
    }
  }
  return null;
}

// ─── add, on the host ───────────────────────────────────────────────────

/** git add options that only choose what is staged (no editor, no patch session, no file of pathspecs). */
const ADD_OPTIONS =
  /^(?:-[AuNnvf]+|--(?:all|update|intent-to-add|dry-run|verbose|force|ignore-removal|no-ignore-removal|ignore-errors|ignore-missing|renormalize|no-all|sparse))$/;

/**
 * Why `git ARGS` (a git add) may not run on the host as the person's own git
 * would, or null. It writes only the index and objects; it runs on the host
 * (every .git is read-only to a contained run) when nothing in the session's
 * environment changes what git reads or runs, its pathspecs are the
 * project's, no staged-only content would be lost (stagedOnlyRefusal), and
 * (checked by the caller) the repository's configuration and hooks start no
 * program for it.
 */
export function gitAddRefusal(
  args: readonly string[],
  cwd: string,
  ctx: Readonly<{
    projectDir: string;
    realpathNearest: (p: string) => string;
    environment: Readonly<Record<string, string>> | null;
  }>,
): string | null {
  let dir = cwd;
  let i = 0;
  for (; i < args.length && args[i].startsWith("-"); i++) {
    if (args[i] === "-C" && i + 1 < args.length) {
      dir = path.resolve(dir, args[++i]);
    } else if (args[i] !== "--no-pager") {
      return `git ${args[i]} before add`;
    }
  }
  if (args[i] !== "add") {
    return "not git add";
  }
  const env = ctx.environment;
  if (!env) {
    return "the session's environment is not known";
  }
  const bad = Object.keys(env).find((n) => n.startsWith("GIT_") && !FETCH_SAFE_GIT_ENV.has(n));
  if (bad) {
    return `the session's environment sets ${bad}`;
  }
  const gitDir = gitDirFrom(dir);
  if (!gitDir || !isInside(ctx.projectDir, ctx.realpathNearest(path.dirname(gitDir)))) {
    return "the repository is not the project's";
  }
  const rest = args.slice(i + 1);
  const dd = rest.indexOf("--");
  for (const a of dd < 0 ? rest : rest.slice(0, dd)) {
    if (a.startsWith("-") && !ADD_OPTIONS.test(a)) {
      return `git add ${a}`;
    }
  }
  for (const f of pathspecsOf(rest)) {
    if (f.startsWith(":") || !isInside(ctx.projectDir, ctx.realpathNearest(path.resolve(dir, f)))) {
      return `git add ${f}, outside the project or a magic pathspec`;
    }
  }
  const lost = stagedOnlyRefusal(dir, pathspecsOf(rest), null);
  return lost ? `git add ${lost}` : null;
}

// ─── local writes, on the host ──────────────────────────────────────────

/**
 * The environment of every git Enclawed itself runs: no replacement objects,
 * no system or global configuration, no hook, no fsmonitor, no optional locks.
 */
export const HARDENED_GIT_ENV: Readonly<Record<string, string>> = {
  PATH: "/usr/bin:/bin",
  GIT_NO_REPLACE_OBJECTS: "1",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_OPTIONAL_LOCKS: "0",
  GIT_TERMINAL_PROMPT: "0",
  LC_ALL: "C",
};
const HARDENED_GIT_ARGS = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false"];

function gitList(top: string, args: readonly string[]): string[] | null {
  const r = spawnSync("git", [...HARDENED_GIT_ARGS, ...args], {
    cwd: top,
    env: HARDENED_GIT_ENV,
    encoding: "utf8",
    timeout: 20_000,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (r.status !== 0) {
    return null;
  }
  // A name that is not UTF-8 cannot be judged or kept by this name (it was read as U+FFFD, so
  // nothing was kept and no rule saw the folder: round 12): nothing is listed, the caller fails closed.
  if (r.stdout.includes("\uFFFD")) {
    return null;
  }
  return r.stdout.split("\0").filter(Boolean);
}

/**
 * The symbolic links a switch or checkout would bring into the working tree
 * (new, or with a new target), each as its absolute path and its target as
 * the commit holds it; [] for other forms, null when they could not be listed.
 */
export function incomingLinksOf(
  sub: string,
  rest: readonly string[],
  dir: string,
): { path: string; target: string }[] | null {
  if (sub !== "switch" && sub !== "checkout" && sub !== "restore" && sub !== "merge") {
    return [];
  }
  const gitDir = gitDirFrom(dir);
  if (!gitDir) {
    return null;
  }
  const top = path.dirname(gitDir);
  const wt = worktreeRestoreOf(sub, rest);
  if (typeof wt === "string") {
    return null;
  }
  if (wt) {
    // The links among the files it writes, with the target its source holds.
    const changed = restoreChanged(top, wt, dir);
    const listed =
      changed === null
        ? null
        : changed.length === 0
          ? []
          : wt.source === "HEAD"
            ? gitList(top, ["ls-tree", "-r", "-z", "--full-tree", "HEAD", "--", ...changed])
            : gitList(top, ["--literal-pathspecs", "ls-files", "-s", "-z", "--", ...changed]);
    if (listed === null) {
      return null;
    }
    const out: { path: string; target: string }[] = [];
    for (const rec of listed) {
      const m = /^(\d+) (?:(?:blob|tree|commit) )?([0-9a-f]+)(?: \d)?\t([\s\S]*)$/.exec(rec);
      if (!m) {
        return null;
      }
      if (m[1] !== "120000") {
        continue;
      }
      const blob = spawnSync("git", [...HARDENED_GIT_ARGS, "cat-file", "blob", m[2]], {
        cwd: top,
        env: HARDENED_GIT_ENV,
        encoding: "utf8",
        timeout: 20_000,
      });
      if (blob.status !== 0) {
        return null;
      }
      out.push({ path: path.join(top, m[3]), target: blob.stdout });
    }
    return out;
  }
  if (sub === "restore") {
    return [];
  }
  const target = resolvedTarget(top, sub, rest);
  if (target === undefined) {
    return [];
  }
  if (target === null) {
    return null;
  }
  // `:<old mode> <new mode> <old sha> <new sha> <status>\0<path>\0`
  const raw = gitList(top, [
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    "--no-renames",
    "--raw",
    "--no-abbrev",
    "-z",
    "HEAD",
    target,
    "--",
  ]);
  if (raw === null) {
    return null;
  }
  const out: { path: string; target: string }[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const m = /^:\d+ (\d+) [0-9a-f]+ ([0-9a-f]+) [A-Z]/.exec(raw[i]);
    if (!m || m[1] !== "120000") {
      continue;
    }
    const blob = spawnSync("git", [...HARDENED_GIT_ARGS, "cat-file", "blob", m[2]], {
      cwd: top,
      env: HARDENED_GIT_ENV,
      encoding: "utf8",
      timeout: 20_000,
    });
    if (blob.status !== 0) {
      return null;
    }
    out.push({ path: path.join(top, raw[i + 1]), target: blob.stdout });
  }
  return out;
}

/**
 * Every path (absolute) a local git write would add, change or remove in the
 * working tree, new files included (localWriteTargets lists only the ones
 * that exist now, to keep them first): a switch or checkout's difference
 * between HEAD and the commit it checks out, an mv's sources and
 * destination, an rm's files; none for the forms that touch only the index or
 * refs. null when it could not be listed.
 */
export function localWriteChangedPaths(
  sub: string,
  rest: readonly string[],
  dir: string,
): string[] | null {
  const gitDir = gitDirFrom(dir);
  if (!gitDir) {
    return null;
  }
  const top = path.dirname(gitDir);
  const wt = worktreeRestoreOf(sub, rest);
  if (typeof wt === "string") {
    return null;
  }
  if (wt) {
    const rel = restoreChanged(top, wt, dir);
    return rel === null ? null : rel.map((f) => path.join(top, f));
  }
  if (sub === "branch") {
    return [];
  }
  if (sub === "switch" || sub === "checkout" || sub === "merge") {
    const target = resolvedTarget(top, sub, rest);
    if (target === undefined) {
      return [];
    }
    if (target === null) {
      return null;
    }
    const rel = gitList(top, [
      "diff",
      "--no-ext-diff",
      "--no-textconv",
      "--no-renames",
      "-z",
      "--name-only",
      "HEAD",
      target,
      "--",
    ]);
    return rel === null ? null : rel.map((f) => path.join(top, f));
  }
  if (sub === "mv" || sub === "rm") {
    const specs = pathspecsOf(rest);
    if (sub === "rm") {
      // What git removes, as git matches it (never the operand read as a literal name: round 11).
      const rel = gitList(top, [
        "--literal-pathspecs",
        "ls-files",
        "-z",
        "--",
        ...specs.map((f) => path.relative(top, path.resolve(dir, f)) || "."),
      ]);
      return rel === null
        ? null
        : [...specs.map((f) => path.resolve(dir, f)), ...rel.map((f) => path.join(top, f))];
    }
    // mv: the sources, and every path a moved file lands at (into an existing folder: under it;
    // judging only the folder's name let a slash command land inside a plugin unasked: round 11).
    const dest = path.resolve(dir, specs[specs.length - 1] ?? ".");
    let destIsDir = false;
    try {
      destIsDir = fs.lstatSync(dest).isDirectory();
    } catch {
      destIsDir = false;
    }
    const out = specs.map((f) => path.resolve(dir, f));
    for (const f of specs.slice(0, -1)) {
      const src = path.resolve(dir, f);
      const landing = destIsDir ? path.join(dest, path.basename(src)) : dest;
      out.push(landing);
      const inside = gitList(top, [
        "--literal-pathspecs",
        "ls-files",
        "-z",
        "--",
        path.relative(top, src) || ".",
      ]);
      if (inside === null) {
        return null;
      }
      for (const rel of inside) {
        const abs = path.join(top, rel);
        if (abs !== src && abs.startsWith(src + path.sep)) {
          out.push(path.join(landing, path.relative(src, abs)));
        }
      }
    }
    return out;
  }
  return [];
}

/**
 * The working files a local git write (`git SUB REST`, already one of the
 * forms localGitWriteRefusal admits) may replace or delete, absolute and
 * existing; null when they could not be listed. switch and checkout to
 * another commit: the files that differ between HEAD and it. rm and mv: the
 * tracked files the paths name. branch and restore --staged: none.
 */
/**
 * The commit a switch/checkout/merge checks out: the first operand that is not the new branch's
 * name, taken by position (by value, `git switch -c X X` found none and kept and checked
 * nothing, while git checked out the commit or tag X: red team round 9).
 */
function checkoutTarget(rest: readonly string[]): string | undefined {
  const nameAt = rest.findIndex((a) => /^(?:-c|--create|-b|-B|-C|--force-create)$/.test(a));
  return rest.find((a, i) => !a.startsWith("-") && !(nameAt >= 0 && i === nameAt + 1));
}

/**
 * The commit a switch/checkout/merge lands on, as git itself resolves its operand: for a plain
 * `switch`/`checkout NAME`, the branch refs/heads/NAME first (git does; `git diff`'s own
 * precedence picked refs/heads/main for "heads/main" while switch landed on the branch
 * heads/main: a commit nobody checked, round 10), else the one commit it names, else the one
 * remote branch NAME it would start from. A start point (-c/-b NAME START) and a merge resolve as
 * git's revisions do. undefined: no target (nothing checked out); null: not one commit (an
 * ambiguous name, none, several remotes): the caller fails closed.
 */
function resolvedTarget(
  top: string,
  sub: string,
  rest: readonly string[],
): string | null | undefined {
  const target = checkoutTarget(rest);
  if (!target) {
    return undefined;
  }
  const run = (args: readonly string[]) =>
    spawnSync("git", [...HARDENED_GIT_ARGS, ...args], {
      cwd: top,
      env: HARDENED_GIT_ENV,
      encoding: "utf8",
      timeout: 20_000,
    });
  const commitOf = (rev: string): string | null => {
    const r = run([
      "-c",
      "core.warnAmbiguousRefs=true",
      "rev-parse",
      "--verify",
      "--end-of-options",
      `${rev}^{commit}`,
    ]);
    if (r.status !== 0 || /ambiguous/i.test(r.stderr ?? "")) {
      return null;
    }
    const id = r.stdout.trim();
    return /^[0-9a-f]{40,64}$/.test(id) ? id : null;
  };
  const creates = rest.some(
    (a) => /^(?:-c|--create|-b|-B|-C|--force-create)$/.test(a) || a.startsWith("--create="),
  );
  if (sub === "merge" || creates) {
    return commitOf(target);
  }
  if (run(["show-ref", "--verify", "--quiet", `refs/heads/${target}`]).status === 0) {
    return commitOf(`refs/heads/${target}`);
  }
  const direct = commitOf(target);
  if (direct) {
    return direct;
  }
  const remote = run(["for-each-ref", "--format=%(objectname)", `refs/remotes/*/${target}`]);
  const ids = remote.status === 0 ? remote.stdout.split("\n").filter(Boolean) : [];
  return ids.length === 1 && /^[0-9a-f]{40,64}$/.test(ids[0]) ? ids[0] : null;
}

/**
 * Does git itself, run from `dir`, use the repository Enclawed read (`gitDir`, its work tree the
 * folder above)? Asked of git (rev-parse runs no hook). A bare repository committed in the
 * project (no `.git` in its name) or a `.git` folder git rejects sent git to another repository
 * than the one judged, whose hooks then ran (round 13): any difference, or no answer, is no.
 */
export function gitAgrees(dir: string, gitDir: string): boolean {
  const r = spawnSync(
    "git",
    [...HARDENED_GIT_ARGS, "rev-parse", "--absolute-git-dir", "--show-toplevel"],
    {
      cwd: dir,
      env: HARDENED_GIT_ENV,
      encoding: "utf8",
      timeout: 20_000,
    },
  );
  if (r.status !== 0) {
    return false;
  }
  const [gd, top] = r.stdout.split("\n");
  const real = (p: string) => {
    try {
      return fs.realpathSync(p);
    } catch {
      return null;
    }
  };
  const want = real(gitDir);
  return Boolean(
    gd && top && want && real(gd) === want && real(top) === real(path.dirname(gitDir)),
  );
}

export function localWriteTargets(
  sub: string,
  rest: readonly string[],
  dir: string,
): string[] | null {
  const gitDir = gitDirFrom(dir);
  if (!gitDir) {
    return null;
  }
  const top = path.dirname(gitDir);
  // Each path it writes, and each parent of one that is a file now (an ignored file where the
  // target tracks a folder: git deletes it without asking, so it is kept first: red team round 8).
  const abs = (rel: string[] | null) => {
    if (rel === null) {
      return null;
    }
    // Submodules (the repository's, or brought in): a recursive checkout (submodule.recurse in the
    // person's own config) fills in files no list here names: a person decides (round 11).
    if (
      fs.existsSync(path.join(top, ".gitmodules")) ||
      rel.some((f) => f === ".gitmodules" || f.endsWith("/.gitmodules"))
    ) {
      return null;
    }
    const out = new Set<string>();
    for (const f of rel) {
      out.add(path.join(top, f));
      const parts = f.split("/");
      for (let i = 1; i < parts.length; i++) {
        const parent = path.join(top, ...parts.slice(0, i));
        try {
          if (!fs.lstatSync(parent).isDirectory()) {
            out.add(parent);
          }
        } catch {
          break; // absent: nothing under it either
        }
      }
    }
    // Present, a link that names nothing included (git removes that too). A link among them is
    // not kept as a link (its target's content would be: round 9): no host run, a person decides.
    const present: string[] = [];
    for (const f of out) {
      try {
        if (fs.lstatSync(f).isSymbolicLink()) {
          return null;
        }
        present.push(f);
      } catch {
        /* absent */
      }
    }
    return present.toSorted();
  };
  const wt = worktreeRestoreOf(sub, rest);
  if (typeof wt === "string") {
    return null;
  }
  if (wt) {
    // Each working file it replaces or removes, kept first as a Write of it would be.
    return abs(restoreChanged(top, wt, dir));
  }
  switch (sub) {
    case "switch":
    case "checkout":
    case "merge": {
      // The commit it checks out (checkoutTarget: by position, not by value).
      const target = resolvedTarget(top, sub, rest);
      if (target === undefined) {
        return [];
      }
      if (target === null) {
        return null;
      }
      return abs(
        gitList(top, [
          "diff",
          "--no-ext-diff",
          "--no-textconv",
          "--no-renames",
          "-z",
          "--name-only",
          "HEAD",
          target,
          "--",
        ]),
      );
    }
    case "rm":
    case "mv": {
      const pos = sub === "mv" ? pathspecsOf(rest).slice(0, -1) : pathspecsOf(rest);
      return abs(
        gitList(top, [
          "ls-files",
          "-z",
          "--",
          ...pos.map((f) => path.relative(top, path.resolve(dir, f)) || "."),
        ]),
      );
    }
    case "branch":
    case "restore":
      return [];
    default:
      return null;
  }
}
