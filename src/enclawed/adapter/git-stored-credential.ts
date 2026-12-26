// enclawed adapter: a credential file a git command prints from the repository's store rather
// than from the working tree. `cat .env` asks; `git show HEAD:.env`, `git cat-file -p HEAD:.env`,
// `git diff HEAD:a HEAD:.env`, `git show <blob id>`, `git grep . HEAD`, `git show <commit>` (its
// patch) and `git log -p` print the same content from a stored object, so each is checked like a
// read of every file it may print: a stored file whose name is a credential store's
// (credentialPathOf: .env, an SSH private key, .netrc, ...) is a credential read, whatever its
// content (git-object-secret.ts checks the content).
//
// The repository is read here with no hook, no fsmonitor, no external diff, no textconv and no
// pager, and with none of the command's own options: only its revisions and pathspecs. Whatever
// cannot be listed (a git that fails, a timeout, a blob no tree names, revisions read from
// standard input) is a hit: a person decides.

import { spawnSync } from "node:child_process";
import path from "node:path";
import { credentialPathOf, type CredentialHit } from "./credentials.js";

const GIT_ARGS = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "core.pager=cat",
  "-c",
  "diff.external=",
  "-c",
  "core.quotePath=false",
];
// GIT_OPTIONAL_LOCKS=0: a read here never refreshes and rewrites the index.
const GIT_ENV = {
  PATH: "/usr/bin:/bin",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_OPTIONAL_LOCKS: "0",
  LC_ALL: "C",
};
const MAX_BYTES = 64 * 1024 * 1024;

/** Global git options that take a value as the next word. */
const VALUED = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"]);
/** Global options that choose the repository: given to every git run here as the command gave them. */
const REPO_OPTS = new Set(["--git-dir", "--work-tree", "--namespace"]);

type Git = (args: readonly string[]) => { ok: boolean; out: string };

function gitIn(cwd: string, repo: readonly string[]): Git {
  return (args) => {
    const r = spawnSync("git", [...GIT_ARGS, ...repo, ...args], {
      cwd,
      env: GIT_ENV,
      encoding: "utf8",
      timeout: 10_000,
      maxBuffer: MAX_BYTES,
    });
    return { ok: r.status === 0 && !r.error, out: r.stdout ?? "" };
  };
}

const unlisted = (what: string, where: string): CredentialHit => ({
  path: where,
  what: `files stored in the repository that Enclawed could not list (${what})`,
});

/**
 * A credential file a git command `argv` run in `dir` may print from the repository's store, or
 * null. See the file's header.
 */
export function gitStoredCredential(
  argv: readonly string[],
  dir: string,
  home: string | null,
): CredentialHit | null {
  if (path.basename(argv[0] ?? "") !== "git") {
    return null;
  }
  let i = 1;
  let cwd = dir;
  const repo: string[] = [];
  for (; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.indexOf("=");
    const name = a.startsWith("--") && eq > 0 ? a.slice(0, eq) : a;
    if (a === "-C") {
      cwd = path.resolve(cwd, argv[i + 1] ?? ".");
      i++;
    } else if (REPO_OPTS.has(name)) {
      if (eq > 0) {
        repo.push(a);
      } else {
        repo.push(a, argv[i + 1] ?? "");
        i++;
      }
    } else if (VALUED.has(a)) {
      i++;
    } else if (!a.startsWith("-")) {
      break;
    }
  }
  const sub = argv[i] ?? "";
  const rest = argv.slice(i + 1);
  const dd = rest.indexOf("--");
  const opts = dd < 0 ? rest : rest.slice(0, dd);
  const pathspecs = dd < 0 ? [] : rest.slice(dd + 1);
  const words = opts.filter((a) => !a.startsWith("-"));
  const git = gitIn(cwd, repo);
  let topCache: string | null = null;
  const top = () => {
    if (topCache === null) {
      const r = git(["rev-parse", "--show-toplevel"]);
      topCache = r.ok && r.out.trim() ? r.out.trim() : cwd;
    }
    return topCache;
  };
  // A name as the repository stores it (relative to its top), checked as that file.
  const named = (names: readonly string[], prefix = ""): CredentialHit | null => {
    for (const n of names) {
      if (!n) {
        continue;
      }
      const abs = path.resolve(top(), prefix, n);
      const hit = credentialPathOf(abs, home);
      if (hit) {
        return { path: abs, what: `${hit.what}, stored in the repository` };
      }
    }
    return null;
  };

  // 1. Every `<rev>:<path>` (and `:<path>`, `:<n>:<path>`) word, in any subcommand: the path
  // names a stored file (`./` and `../` are from the directory git runs in).
  for (const w of rest) {
    // An option's word whole (`-L1,5:.env`, `--source=HEAD:.env`).
    const v = w;
    for (let k = v.indexOf(":"); k >= 0; k = v.indexOf(":", k + 1)) {
      const p = v.slice(k + 1);
      if (!p || p.startsWith("/")) {
        continue;
      }
      const abs = /^\.\.?(?:\/|$)/.test(p) ? path.resolve(cwd, p) : path.resolve(top(), p);
      const hit = credentialPathOf(abs, home);
      if (hit) {
        return {
          path: abs,
          what: `${hit.what}, stored in the repository (${w})`,
        };
      }
    }
  }

  const typeOf = (obj: string) => {
    const r = git(["cat-file", "-t", "--end-of-options", obj]);
    return r.ok ? r.out.trim() : "";
  };
  // The names a blob is stored under (every reachable tree, the reflog, the index).
  const blobNames = (obj: string): CredentialHit | null => {
    const id = git(["rev-parse", "--verify", "--quiet", "--end-of-options", obj]);
    if (!id.ok) {
      return unlisted(`the names of ${obj}`, cwd);
    }
    const sha = id.out.trim();
    const objs = git(["rev-list", "--objects", "--all", "--reflog", "--indexed-objects"]);
    const idx = git(["ls-files", "-s", "-z"]);
    if (!objs.ok || !idx.ok) {
      return unlisted(`the names of ${obj}`, cwd);
    }
    const names: string[] = [];
    for (const line of objs.out.split("\n")) {
      if (line.startsWith(`${sha} `)) {
        names.push(line.slice(sha.length + 1));
      }
    }
    for (const rec of idx.out.split("\0")) {
      const tab = rec.indexOf("\t");
      if (tab > 0 && rec.slice(0, tab).split(" ")[1] === sha) {
        names.push(rec.slice(tab + 1));
      }
    }
    if (names.length === 0) {
      return {
        path: cwd,
        what: `a stored file (${obj}) that no tree of the repository names`,
      };
    }
    return named(names);
  };
  // Every file of a tree (a commit's, or `<rev>:<dir>`'s).
  const treeNames = (obj: string): CredentialHit | null => {
    const r = git(["ls-tree", "-r", "-z", "--full-tree", "--name-only", "--end-of-options", obj]);
    if (!r.ok) {
      return unlisted(`the files of ${obj}`, cwd);
    }
    // `<rev>:<dir>` names files below <dir> (`./` and `../` from the directory git runs in).
    const k = obj.indexOf(":");
    const dirPart = k >= 0 ? obj.slice(k + 1) : "";
    const prefix = /^\.\.?(?:\/|$)/.test(dirPart)
      ? path.relative(top(), path.resolve(cwd, dirPart))
      : dirPart;
    return named(r.out.split("\0"), prefix);
  };
  // The files a patch over these revisions covers.
  const patchNames = (args: readonly string[]): CredentialHit | null => {
    const r = git(args);
    if (!r.ok) {
      return unlisted(`the files of git ${args[0]}`, cwd);
    }
    return named(r.out.split("\0"));
  };
  // Revision words: what resolves (a range's ends included); an option's value that happens to
  // be a revision only widens the check.
  const revs = (ws: readonly string[]) =>
    ws.filter((w) =>
      w
        .replace(/^\^/, "")
        .split(/\.\.\.?/)
        .filter(Boolean)
        .some((e) => git(["rev-parse", "--verify", "--quiet", "--end-of-options", e]).ok),
    );
  const NO_DIFF_PROGRAMS = ["--no-ext-diff", "--no-textconv", "--no-color"];
  const WIDE =
    /^--(?:all|branches|tags|remotes|glob|exclude|reflog|walk-reflogs|alternate-refs|bisect)(?:=|$)|^-g$/;

  switch (sub) {
    case "show": {
      // A blob prints its content (named by where it is stored), a commit its patch, a tree names.
      const ws = words.length ? words : ["HEAD"];
      const patch = printsPatch(opts);
      for (const w of ws) {
        const t = typeOf(w);
        let hit: CredentialHit | null = null;
        if (t === "blob" && !w.includes(":")) {
          hit = blobNames(w);
        } else if (!patch) {
          continue;
        } else if (t === "commit" || t === "tag") {
          hit = patchNames([
            "show",
            "--name-only",
            "--format=",
            "-z",
            "-m",
            ...NO_DIFF_PROGRAMS,
            "--end-of-options",
            w,
            "--",
            ...pathspecs,
          ]);
        } else if (t === "" && /\.\./.test(w)) {
          hit = patchNames([
            "log",
            "--name-only",
            "--format=",
            "-z",
            "-m",
            ...NO_DIFF_PROGRAMS,
            "--end-of-options",
            w,
            "--",
            ...pathspecs,
          ]);
        }
        if (hit) {
          return hit;
        }
      }
      return null;
    }
    case "cat-file": {
      if (opts.some((a) => /^--batch(?!-check(?:=|$))/.test(a))) {
        return unlisted("objects named on its standard input", cwd);
      }
      if (opts.some((a) => /^-[tse]$/.test(a))) {
        return null; // type, size, existence: no content
      }
      for (const w of words.filter((a) => !["blob", "tree", "commit", "tag"].includes(a))) {
        if (!w.includes(":") && typeOf(w) === "blob") {
          const hit = blobNames(w);
          if (hit) {
            return hit;
          }
        }
      }
      return null;
    }
    case "diff":
    case "difftool": {
      if (opts.includes("--no-index")) {
        return null; // two files of the file system: their words are checked as paths
      }
      for (const w of words) {
        if (!w.includes(":") && !/\.\./.test(w) && typeOf(w) === "blob") {
          const hit = blobNames(w);
          if (hit) {
            return hit;
          }
        }
      }
      const blobs = words.some((w) => w.includes(":") || typeOf(w) === "blob");
      if (blobs || !printsPatch(opts)) {
        return null; // stored files compared: each named above
      }
      // Plumbing (diff-files, diff-index, diff-tree): unlike `git diff` it never refreshes and
      // rewrites the index. A file only touched (stat-dirty) is listed too: checked, not missed.
      const cached = opts.some((a) => a === "--cached" || a === "--staged");
      const mergeBase = opts.includes("--merge-base");
      const ends: string[] = [];
      for (const w of revs(words)) {
        const m = /^(.*?)(\.\.\.?)(.*)$/.exec(w);
        if (!m) {
          ends.push(w);
          continue;
        }
        const a = m[1] || "HEAD";
        const b = m[3] || "HEAD";
        if (m[2] === "...") {
          const base = git(["merge-base", "--end-of-options", a, b]);
          if (!base.ok) {
            return unlisted(`the merge base of ${w}`, cwd);
          }
          ends.push(base.out.trim(), b);
        } else {
          ends.push(a, b);
        }
      }
      if (mergeBase && ends.length > 0) {
        const base = git(["merge-base", "--end-of-options", ends[0], ends[1] ?? "HEAD"]);
        if (!base.ok) {
          return unlisted("the merge base", cwd);
        }
        ends[0] = base.out.trim();
      }
      const tail = ["--", ...pathspecs];
      if (ends.length >= 2) {
        return patchNames([
          "diff-tree",
          "-r",
          "--name-only",
          "-z",
          ...NO_DIFF_PROGRAMS,
          "--end-of-options",
          ends[0],
          ends[ends.length - 1],
          ...tail,
        ]);
      }
      if (ends.length === 1 || cached) {
        return patchNames([
          "diff-index",
          ...(cached ? ["--cached"] : []),
          "--name-only",
          "-z",
          ...NO_DIFF_PROGRAMS,
          "--end-of-options",
          ends[0] ?? "HEAD",
          ...tail,
        ]);
      }
      return patchNames(["diff-files", "--name-only", "-z", ...NO_DIFF_PROGRAMS, ...tail]);
    }
    case "log":
    case "whatchanged":
    case "reflog":
    case "range-diff": {
      if (sub !== "range-diff" && sub !== "whatchanged" && !gitPatch(opts)) {
        return null;
      }
      if (opts.includes("--stdin")) {
        return unlisted("revisions read from its standard input", cwd);
      }
      const wide = sub === "reflog" || opts.some((a) => WIDE.test(a));
      const r = revs(sub === "reflog" ? words.filter((w) => w !== "show") : words);
      return patchNames([
        "log",
        "--name-only",
        "--format=",
        "-z",
        "-m",
        ...NO_DIFF_PROGRAMS,
        ...(wide ? ["--all", "--reflog"] : []),
        ...(r.length || wide ? r : ["HEAD"]),
        "--",
        ...(sub === "range-diff" ? [] : pathspecs),
      ]);
    }
    case "grep": {
      // A tree searched (a revision, `<rev>:<dir>`), or the index (--cached): its stored files.
      const trees = words.filter((w) => /^(?:tree|commit|tag)$/.test(typeOf(w)));
      for (const t of trees) {
        const hit = treeNames(t);
        if (hit) {
          return hit;
        }
      }
      if (opts.includes("--cached")) {
        const r = git(["ls-files", "-z", "--cached"]);
        return r.ok ? named(r.out.split("\0")) : unlisted("the index", cwd);
      }
      return null;
    }
    default:
      return null;
  }
}

/** Whether log's options print a patch (-p, -u, --patch, -U<n>, --cc, ...). */
function gitPatch(opts: readonly string[]): boolean {
  return opts.some(
    (a) =>
      /^(?:-p|-u|--patch|--patch-with-stat|--patch-with-raw|--cc|-c|-m|--full-diff|-W|--function-context)$/.test(
        a,
      ) ||
      /^-U\d*$/.test(a) ||
      /^--unified(?:=|$)/.test(a) ||
      a.startsWith("-L") ||
      /^-[A-Za-z]*p[A-Za-z]*$/.test(a),
  );
}

// Options that print only a summary of a patch (names, counts), not its lines.
const SUMMARY =
  /^--(?:stat|numstat|shortstat|name-only|name-status|summary|raw|dirstat|compact-summary|check)(?:=|$)/;

/** Whether show or diff with these options prints a patch's lines (not -s, not only a summary). */
function printsPatch(opts: readonly string[]): boolean {
  // The last of -s / --no-patch / --quiet and a patch option decides (an option given later wins).
  const off = opts.findLastIndex((a) => a === "-s" || a === "--no-patch" || a === "--quiet");
  if (off >= 0) {
    return opts.slice(off + 1).some((a) => gitPatch([a]));
  }
  return gitPatch(opts) || !opts.some((a) => SUMMARY.test(a));
}
