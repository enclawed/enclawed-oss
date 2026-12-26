// Which programs a version probe (`PROG --version`) may ever be: ./contained-exec.ts versionProbe
// (contained, in a run of code Enclawed read) and hostVersionProbe (on the host, uncontained),
// and ./shell-readonly.ts VERSION_ONLY (the strict read-only allowlist).
//
// A probe is the exact argument vector [PROG, "--version"] (or PROG's own entry in
// VERSION_FLAGS), and never for a program that can load code or configuration of the project
// from its arguments, its working directory or files it finds there: interpreters and shells
// (a file named `version`), build tools (`make version` runs the Makefile's `version` target,
// `cmake version` configures version/CMakeLists.txt), debuggers and editors (.gdbinit, exrc),
// pagers, package managers and their launchers (.yarnrc's yarn-path, .npmrc, packageManager),
// toolchain proxies that read the project's choice of toolchain (rust-toolchain.toml,
// global.json, go.mod's toolchain), git, and the programs that run other programs (awk, sed,
// find, xargs, env). Those lines go through containment like any other. The program is
// judged by the name as written and by the file it leads to (its real path's name, a version
// suffix taken off): `foo -> make` is make.

import path from "node:path";
import { UNGUARDED_INTERPRETERS } from "../containment/code-guard.js";
import { PROJECT_SCRIPT_PROGRAMS } from "../containment/mcp.js";

const LOADS_PROJECT_CODE =
  /^(?:node|nodejs|npm|npx|pnpm|pnpx|yarn|yarnpkg|corepack|bun|bunx|deno|tsx|ts-node|python|python[23]|pythonw|pip|pip[23]|pipx|uv|uvx|poetry|pdm|hatch|conda|mamba|pytest|tox|nox|sh|bash|dash|zsh|ksh|mksh|ash|fish|csh|tcsh|busybox|toybox|make|gmake|bmake|cmake|ctest|cpack|ninja|meson|scons|bazel|bazelisk|buck|buck2|pants|gradle|gradlew|mvn|mvnw|ant|sbt|lein|cargo|rustc|rustup|rustdoc|go|gofmt|dotnet|msbuild|xcodebuild|swift|swiftc|java|javac|jar|jshell|kotlin|kotlinc|scala|groovy|ruby|gem|bundle|bundler|rake|irb|perl|cpan|php|composer|lua|luajit|R|Rscript|julia|elixir|mix|erl|rebar3|ghc|ghci|cabal|stack|dune|opam|ocaml|gdb|lldb|valgrind|strace|ltrace|vim|vi|nvim|view|ex|emacs|nano|less|more|most|man|git|gh|hg|svn|awk|gawk|mawk|nawk|sed|gsed|find|xargs|env|mpirun|mpiexec|docker-compose|terraform|ansible|vagrant|helm)$/;

/** Version flags other than `--version`, per program (its real name), where that flag only prints the version. */
const VERSION_FLAGS: ReadonlyMap<string, readonly string[]> = new Map([["nvcc", ["-V"]]]);

// A program's name: its file's name without a script's extension, a "-cli" ending (npm-cli.js
// is npm) or a version suffix (python3.14, gcc-15).
const base = (p: string) => {
  const b = path
    .basename(p)
    .replace(/\.(?:c?js|mjs|py|pl|rb|sh)$/, "")
    .replace(/-cli$/, "");
  return b.replace(/(?:[-.]?\d+)+$/, "") || b;
};

/** Can this program (by a name or a path to it) load code or configuration of the project? */
export function loadsProjectCode(nameOrPath: string): boolean {
  const b = base(nameOrPath);
  return (
    LOADS_PROJECT_CODE.test(b) ||
    LOADS_PROJECT_CODE.test(path.basename(nameOrPath)) ||
    UNGUARDED_INTERPRETERS.test(b) ||
    UNGUARDED_INTERPRETERS.test(path.basename(nameOrPath)) ||
    PROJECT_SCRIPT_PROGRAMS.some(
      (p) => path.basename(p) === path.basename(nameOrPath) || path.basename(p) === b,
    )
  );
}

/**
 * Is `args` a version probe of the program named `prog` whose file is `real` (its real path,
 * when known): exactly `--version`, or the program's own entry in VERSION_FLAGS, and neither
 * the name nor the file a program that loads the project's code?
 */
export function versionProbeArgs(
  prog: string,
  args: readonly string[],
  real: string | null,
): boolean {
  if (args.length !== 1 || loadsProjectCode(prog) || (real !== null && loadsProjectCode(real))) {
    return false;
  }
  if (args[0] === "--version") {
    return true;
  }
  const flags = VERSION_FLAGS.get(base(real ?? prog));
  return !!flags && flags.includes(args[0]) && base(real ?? prog) === base(prog);
}

/** The version flags of programs that load project code, each its own exact one (never python -v). */
const LOADER_VERSION_FLAGS: ReadonlyMap<string, readonly string[]> = new Map([
  ["node", ["--version", "-v"]],
  ["nodejs", ["--version", "-v"]],
  ["npm", ["--version", "-v"]],
  ["pnpm", ["--version", "-v"]],
  ["yarn", ["--version", "-v"]],
  ["python", ["--version", "-V"]],
  ["python3", ["--version", "-V"]],
  ["bash", ["--version"]],
  ["make", ["--version"]],
  ["gmake", ["--version"]],
  ["cmake", ["--version"]],
  ["ninja", ["--version"]],
  ["meson", ["--version"]],
  ["gawk", ["--version"]],
  ["awk", ["--version"]],
  ["git", ["--version"]],
]);

/**
 * A version probe of a program that loads project code (`node --version`, `make --version`):
 * never on the host, never as a "toolchain version probe"; a line of a contained run (its
 * program's own guard or wrapper, where there is one, starts it with that flag alone).
 */
export function loaderVersionFlag(prog: string, args: readonly string[], real: string): boolean {
  if (args.length !== 1) {
    return false;
  }
  const b = base(real);
  const flags = LOADER_VERSION_FLAGS.get(base(prog));
  // (The file a name leads to: itself, another program of this table, or a package's script.)
  return (
    !!flags &&
    flags.includes(args[0]) &&
    (b === base(prog) ||
      LOADER_VERSION_FLAGS.has(b) ||
      /^[a-z]+(?:-cli)?\.c?js$/.test(path.basename(real)))
  );
}
