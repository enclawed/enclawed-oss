// Rule B: what the agent may write in the project without a person, by
// default-deny instead of by a list of the files host tools run implicitly
// (which a new tool always extends). One rule for both enforcements: the
// host-side write decisions (../adapter/path-rules.ts: a write that breaks it
// asks) and the name guard's supervisor in every contained run but an install
// (./name-guard.c: refused). The named lists (exec-config files,
// package-manager state, implicit caches) stay, in depth.
//
// A write without a person, below the project:
// no component of its path below the project is hidden (starts with "."), but
// for the data-only names below (no tool executes them or reads code from
// them), the build tools' own state inside a contained build's declared
// output directories (OUTPUT_HIDDEN_NAMES) and the inside of a git directory
// (git's own writes, decided by the git-directory rules). A non-hidden file of
// any name or type is made: traced, and an executable or build file among
// them is kept in history and flagged for review. Protected names (exec-config
// files, package-manager state) stay refused by their own lists; deleting is
// not covered.

/** Hidden names that are data only: ignore lists, placeholders, editor formatting. */
export const HIDDEN_DATA_NAMES: readonly string[] = [
  ".gitignore", // patterns of untracked files
  ".dockerignore", // patterns of files a docker build leaves out
  ".prettierignore",
  ".eslintignore",
  ".npmignore", // patterns of files npm publish leaves out
  ".gitkeep", // empty placeholders that keep a directory in git
  ".keep",
  ".editorconfig", // indentation and line endings; no command, no path to code
  // Templates of an environment file, for a person to copy (dotenv, direnv and the
  // frameworks load .env and .env.<mode>, never these names).
  ".env.example",
  ".env.sample",
  ".env.template",
];

/** Build tools' own state inside their output directories (ninja's logs, cmake's API, cargo's fingerprints). */
export const OUTPUT_HIDDEN_NAMES: readonly string[] = [
  ".deps", // node-gyp's dependency files (build/Release/.deps)
  ".ninja_log",
  ".ninja_deps",
  ".ninja_lock",
  ".cmake",
  ".fingerprint",
  ".cargo-lock",
  ".rustc_info.json",
  ".package-cache",
  ".gitignore",
  ".hgignore",
];

/**
 * Rule B is on (the host-side check and the name guard's "ruleb" config).
 */
export const RULE_B_ENABLED = true;

const isHidden = (c: string) => c.startsWith(".") && c !== "." && c !== "..";

/**
 * Why a write without a person of `rel` (its components below the project)
 * breaks rule B, or null. `inGitDir`: the path lies inside a git directory
 * (decided by the git-directory rules). `inOutput`: inside a contained build's
 * declared output directory.
 */
export function ruleBViolation(
  rel: readonly string[],
  o: { inGitDir?: boolean; inOutput?: boolean } = {},
): string | null {
  if (rel.length === 0 || o.inGitDir) {
    return null;
  }
  for (let i = 0; i < rel.length; i++) {
    const c = rel[i];
    if (!isHidden(c)) {
      continue;
    }
    const last = i === rel.length - 1;
    if (last && HIDDEN_DATA_NAMES.includes(c)) {
      continue;
    }
    if (o.inOutput && OUTPUT_HIDDEN_NAMES.includes(c)) {
      continue;
    }
    // A CI definition (.github/workflows/..., .github/actions/...): run only by the
    // hosting service after a push the person approves; a build file (history,
    // flagged at the commit and the push). Host-side writes only: the name guard
    // keeps refusing it inside a contained run.
    if (
      c.toLowerCase() === ".github" &&
      i + 2 < rel.length &&
      /^(?:workflows|actions)$/i.test(rel[i + 1]) &&
      !rel.slice(i + 1).some(isHidden)
    ) {
      return null;
    }
    return `its path has the hidden name ${c}, which tools may read by themselves`;
  }
  return null;
}
