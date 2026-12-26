// enclawed adapter kit: the GitHub CLI (gh) when it holds no credentials.
//
// gh authenticates every command that talks to GitHub with a token from its
// environment (GH_TOKEN, GITHUB_TOKEN, the enterprise variants) or from its
// config directory (hosts.yml). With neither, the read verbs below print
// "To get started with GitHub CLI, please run: gh auth login" (exit 4), and
// `gh auth status` prints "You are not logged into any GitHub hosts" (exit 1),
// before any request: measured on gh 2.46.0 (Linux, env -i, empty HOME),
// with HTTPS_PROXY pointed at a local listener that saw no connection, also
// with --web and a GitHub Enterprise -R host, and no file was created.
//
// So such a gh command reads nothing and sends nothing. It is treated as a
// read-only command only when all of these hold:
//   - the session's environment is known and sets no GH_* variable and no
//     GITHUB_TOKEN / GITHUB_ENTERPRISE_TOKEN;
//   - gh's config directory and data directory do not exist (no hosts.yml,
//     no aliases, which can run shell commands, no extensions);
//   - the verb is one of a short list of reads (never `api`, never a write),
//     with no --web/-w (a browser is a program);
//   - `gh` resolves on the session's PATH to a file outside the project and
//     the home directory.
// Anything else keeps the ordinary rule.

import fs from "node:fs";
import path from "node:path";
import { isInside } from "./fs-probe.js";

const READ_VERBS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["auth", new Set(["status"])],
  ["issue", new Set(["list", "view"])],
  ["pr", new Set(["list", "view", "diff", "checks"])],
  ["repo", new Set(["view"])],
]);
const TOKEN_NAMES = new Set(["GITHUB_TOKEN", "GITHUB_ENTERPRISE_TOKEN"]);

export type GhInert = Readonly<{ ok: true }> | Readonly<{ ok: false; why: string }>;

const exists = (p: string): boolean => {
  try {
    fs.lstatSync(p);
    return true;
  } catch (err) {
    // Only "no such file" counts as absent; anything else (a permission error) is not known.
    const code = (err as NodeJS.ErrnoException)?.code;
    return !(code === "ENOENT" || code === "ENOTDIR");
  }
};

/** Where `gh` resolves on PATH (absolute), or null. */
function resolveGh(env: Readonly<Record<string, string>>): string | null {
  for (const dir of (env.PATH ?? "").split(":")) {
    if (!dir || !path.isAbsolute(dir)) {
      // An empty or relative PATH entry searches the current directory.
      return null;
    }
    const p = path.join(dir, "gh");
    try {
      const st = fs.statSync(p);
      if (st.isFile()) {
        return fs.realpathSync(p);
      }
    } catch {
      /* not here */
    }
  }
  return null;
}

/**
 * Is `argv` (a gh simple command) inert in this session: gh holds no
 * credentials, so it stops before any request? Null environment: not known.
 */
export function ghInert(
  argv: readonly string[],
  o: Readonly<{
    environment: Readonly<Record<string, string>> | null | undefined;
    projectDir: string;
    home: string | null;
  }>,
): GhInert {
  if (argv[0] !== "gh") {
    return { ok: false, why: "not gh" };
  }
  const env = o.environment;
  if (!env) {
    return { ok: false, why: "the session's environment is not known" };
  }
  const named = Object.keys(env).find((k) => k.startsWith("GH_") || TOKEN_NAMES.has(k));
  if (named) {
    return { ok: false, why: `the session sets ${named}` };
  }
  const verbs = READ_VERBS.get(argv[1] ?? "");
  if (!verbs || !verbs.has(argv[2] ?? "")) {
    return { ok: false, why: "it is not one of gh's read verbs" };
  }
  if (argv.some((a) => a === "--web" || a === "-w" || /^-[a-zA-Z]*w/.test(a))) {
    return { ok: false, why: "it opens a browser" };
  }
  const home = env.HOME;
  if (!home || !path.isAbsolute(home)) {
    return { ok: false, why: "the session's HOME is not known" };
  }
  const config = env.XDG_CONFIG_HOME
    ? path.join(env.XDG_CONFIG_HOME, "gh")
    : path.join(home, ".config", "gh");
  const data = env.XDG_DATA_HOME
    ? path.join(env.XDG_DATA_HOME, "gh")
    : path.join(home, ".local", "share", "gh");
  for (const d of [config, data]) {
    if (!path.isAbsolute(d) || exists(d)) {
      return { ok: false, why: `gh's directory ${d} exists (credentials, aliases or extensions)` };
    }
  }
  const bin = resolveGh(env);
  if (!bin) {
    return { ok: false, why: "gh does not resolve on the session's PATH" };
  }
  for (const root of [o.projectDir, home, o.home]) {
    if (root && isInside(root, bin)) {
      return { ok: false, why: `gh resolves to ${bin}, inside the project or the home directory` };
    }
  }
  return { ok: true };
}

// Read-only forms of gh with the person's own login: GET requests to GitHub.
const READ_FORMS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["repo", new Set(["view"])],
  ["pr", new Set(["view", "list"])],
  ["issue", new Set(["view", "list"])],
  ["run", new Set(["view", "list"])],
  ["release", new Set(["view", "list"])],
]);
// Options of those forms that take a value (a literal; never a file or a template).
const READ_VALUE_OPTS = new Set([
  "-R",
  "--repo",
  "-L",
  "--limit",
  "-s",
  "--state",
  "-q",
  "--jq",
  "--json",
  "-b",
  "--branch",
  "-A",
  "--author",
  "-l",
  "--label",
]);

/**
 * Is `argv` a gh command that only reads from GitHub (a GET): `gh api PATH`
 * with a literal REST path and no other method, field, input or header, with
 * --jq/-q, --paginate, --method GET; or `gh repo view`, `gh pr|issue|run|release
 * view|list` without --web. The word values are literal (the line read them).
 * Null when it is; else why not.
 */
export function ghReadRefusal(argv: readonly string[]): string | null {
  if (argv[0] !== "gh") {
    return "not gh";
  }
  if (argv.some((a) => a === "--web" || a === "-w" || /^-[a-zA-Z]*w/.test(a))) {
    return "it opens a browser";
  }
  const literal = (a: string) => !/[$`\\]/.test(a);
  if (!argv.every(literal)) {
    return "a word of it is not a literal";
  }
  if (argv[1] === "api") {
    let pathSeen: string | null = null;
    for (let i = 2; i < argv.length; i++) {
      const a = argv[i];
      if (a === "--paginate" || a === "--silent" || a === "-i" || a === "--include") {
        continue;
      }
      if (a === "-q" || a === "--jq") {
        i++;
        continue;
      }
      if (a.startsWith("--jq=")) {
        continue;
      }
      if (a === "-X" || a === "--method") {
        if ((argv[i + 1] ?? "").toUpperCase() !== "GET") {
          return `gh api ${a} ${argv[i + 1] ?? ""}`;
        }
        i++;
        continue;
      }
      if (a.startsWith("--method=")) {
        if (a.slice(9).toUpperCase() !== "GET") {
          return `gh api ${a}`;
        }
        continue;
      }
      if (a.startsWith("-")) {
        return `gh api ${a} sends data, a template or a header`;
      }
      if (pathSeen !== null) {
        return "gh api with more than one path";
      }
      pathSeen = a;
    }
    if (pathSeen === null) {
      return "gh api with no path";
    }
    // A REST path of api.github.com: no other host, no GraphQL (a POST).
    if (
      !/^\/?[A-Za-z0-9][A-Za-z0-9._~\-/?=&%,:+]*$/.test(pathSeen) ||
      /^\/?graphql\b/i.test(pathSeen) ||
      pathSeen.includes("://") ||
      pathSeen.includes("..")
    ) {
      return `gh api ${pathSeen.slice(0, 80)} is not a literal REST path of the GitHub API`;
    }
    return null;
  }
  const verbs = READ_FORMS.get(argv[1] ?? "");
  if (!verbs || !verbs.has(argv[2] ?? "")) {
    return "it is not one of gh's read forms";
  }
  for (let i = 3; i < argv.length; i++) {
    const a = argv[i];
    if (READ_VALUE_OPTS.has(a)) {
      i++;
      continue;
    }
    if (/^--(?:repo|limit|state|jq|json|branch|author|label)=/.test(a)) {
      continue;
    }
    if (/^--(?:comments|log|log-failed|exit-status|verbose)$/.test(a) || a === "-v") {
      continue;
    }
    if (a.startsWith("-")) {
      return `gh ${argv[1]} ${argv[2]} ${a} is not an option Enclawed reads`;
    }
  }
  return null;
}
