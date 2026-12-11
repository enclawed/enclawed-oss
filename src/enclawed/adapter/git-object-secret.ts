// enclawed adapter: a git command that prints a stored object (`git show REV:path`,
// `git cat-file -p|blob OBJECT`) prints a file's content as the repository holds it. Its output
// goes to the model, so when that content holds a secret the command is decided like a read of
// the secret file itself (round 16: `git show HEAD:.env | base64` was allowed, and an encoder
// after it passed the output scrub). The object is read here with no hook, no fsmonitor and no
// filter (`cat-file blob` applies none), at most MAX_OBJECT_BYTES.

import { spawnSync } from "node:child_process";
import path from "node:path";
import { credentialFindings } from "./credentials.js";
import { secretInText } from "./secret-content.js";

const MAX_OBJECT_BYTES = 1024 * 1024;
const GIT_ARGS = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false"];
const GIT_ENV = { PATH: "/usr/bin:/bin", GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" };

/** Global git options that take a value (the option word, then its value). */
const VALUED = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"]);

function blobOf(dir: string, object: string): Buffer | null {
  const type = spawnSync("git", [...GIT_ARGS, "cat-file", "-t", "--end-of-options", object], {
    cwd: dir,
    env: GIT_ENV,
    encoding: "utf8",
    timeout: 10_000,
  });
  if (type.status !== 0 || type.stdout.trim() !== "blob") {
    return null;
  }
  const r = spawnSync("git", [...GIT_ARGS, "cat-file", "blob", "--end-of-options", object], {
    cwd: dir,
    env: GIT_ENV,
    timeout: 10_000,
    maxBuffer: MAX_OBJECT_BYTES,
  });
  return r.status === 0 ? (r.stdout as Buffer) : null;
}

/**
 * What secret a git command `argv` run in `dir` would print from a stored object, or null.
 * `values`: the project's own secret values (projectSecretValues).
 */
export function gitObjectSecret(
  argv: readonly string[],
  dir: string,
  values: readonly string[],
): { object: string; what: string } | null {
  if (path.basename(argv[0] ?? "") !== "git") {
    return null;
  }
  let i = 1;
  let cwd = dir;
  for (; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-C") {
      cwd = path.resolve(cwd, argv[i + 1] ?? ".");
      i++;
    } else if (VALUED.has(a)) {
      i++;
    } else if (!a.startsWith("-")) {
      break;
    }
  }
  const sub = argv[i];
  const rest = argv.slice(i + 1);
  let objects: string[];
  if (sub === "show") {
    objects = rest.filter((a) => !a.startsWith("-") && a.includes(":"));
  } else if (sub === "cat-file") {
    objects = rest.filter(
      (a) => !a.startsWith("-") && !["blob", "tree", "commit", "tag"].includes(a),
    );
  } else {
    return null;
  }
  for (const object of objects) {
    const blob = blobOf(cwd, object);
    if (!blob) {
      continue;
    }
    const text = blob.toString("latin1");
    const name = object.includes(":") ? path.basename(object.slice(object.indexOf(":") + 1)) : "";
    const shape = secretInText(text, name, credentialFindings);
    if (shape) {
      return { object, what: shape };
    }
    if (values.some((v) => text.includes(v))) {
      return { object, what: "a secret value of this project" };
    }
  }
  return null;
}

/**
 * A git command that prints file contents or patches from the history or the working tree (log -p,
 * show of a commit, diff, whatchanged, format-patch --stdout, stash show -p, range-diff, blame):
 * secrets in it reach the output, where the scrub removes them only when it can read them.
 */
export function gitPrintsContent(argv: readonly string[]): boolean {
  if (path.basename(argv[0] ?? "") !== "git") {
    return false;
  }
  let i = 1;
  for (; i < argv.length; i++) {
    const a = argv[i];
    if (VALUED.has(a)) {
      i++;
    } else if (!a.startsWith("-")) {
      break;
    }
  }
  const sub = argv[i];
  const rest = argv.slice(i + 1);
  const patch = rest.some((a) => /^(?:-p|-u|--patch|--patch-with-stat|-U\d*|--unified.*|--cc|-c|-m|--full-diff)$/.test(a));
  switch (sub) {
    case "show":
    case "diff":
    case "range-diff":
    case "blame":
    case "annotate":
    case "grep":
      return true;
    case "log":
    case "whatchanged":
    case "reflog":
      return patch || sub === "whatchanged";
    case "format-patch":
      return rest.includes("--stdout");
    case "stash":
      return rest[0] === "show" && patch;
    default:
      return false;
  }
}

/** Programs a pipe may feed git's output into without hiding text from the scrub (they pass lines as they are). */
export const TEXT_FILTERS: ReadonlySet<string> = new Set([
  "head", "tail", "less", "more", "grep", "egrep", "fgrep", "rg", "wc", "sort", "uniq", "cat", "tee", "nl", "column", "cut", "awk", "sed",
]);
