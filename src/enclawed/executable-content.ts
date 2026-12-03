// Executable content: a file whose change can make something run.
//
// The owner's rule (2026-11-27): before any change to such a file (an edit,
// a deletion, a rename over it, a mode change) a history version of it is
// always kept, with no size cap, no build-directory or regenerable-tree
// exclusion and no no-history opt-out; if it cannot be kept, the change waits
// for a person (fail closed). Executable content is:
//   - a file with any execute bit set;
//   - a file that begins with `#!` (a script, whatever its name);
//   - a binary executable (ELF, Mach-O, PE);
//   - a shell-like script by type (.sh .bash .zsh .fish .ksh .csh .ps1 .bat .cmd ...);
//   - a build file (Makefile, CMakeLists.txt, *.cmake, meson.build, pom.xml,
//     setup.py, pyproject.toml, build.rs, Cargo.toml, *.bzl, justfile, ...):
//     its recipes run when a person builds outside Enclawed;
//   - a file a test runner or tool loads on its own (conftest.py at any depth,
//     pytest.ini, setup.cfg, tox.ini, jest/vitest/playwright/karma/babel/
//     webpack/vite/rollup/esbuild/eslint configs, .babelrc, tsconfig.json);
//   - a package's entry module (package.json main, module, bin, exports):
//     `require('./')` or the package's command runs it.
// Source code run by an interpreter it does not name (.py, .js) is not, unless
// one of the above holds.

import fs from "node:fs";
import path from "node:path";
import { isAgentInstructionPath, isBuildFilePath } from "./adapter/rule-decisions.js";

export type ExecutableKind =
  | "exec-bit"
  | "shebang"
  | "binary"
  | "script-type"
  | "build-file"
  | "tool-config"
  | "package-entry"
  | "agent-instructions";

// Files a test runner, bundler, transpiler, linter or editor loads and runs on
// its own when the person runs it (pytest's conftest.py at any depth, a
// jest/vitest/playwright/karma config, babel, webpack/vite/rollup/esbuild,
// eslint, tsconfig's language-service plugins): exact names, and base names
// before any extension (`jest.config` covers .js .ts .mjs .cjs .json).
const TOOL_CONFIG_FILES = new Set([
  "conftest.py",
  "pytest.ini",
  ".pytest.ini",
  "setup.cfg",
  "tox.ini",
  "noxfile.py",
  ".babelrc",
  ".babelrc.json",
  ".babelrc.js",
  ".babelrc.cjs",
  ".babelrc.mjs",
  ".eslintrc",
  ".eslintrc.json",
  ".eslintrc.js",
  ".eslintrc.cjs",
  ".eslintrc.yml",
  ".eslintrc.yaml",
  "tsconfig.json",
  "jsconfig.json",
  ".mocharc.js",
  ".mocharc.cjs",
  ".mocharc.json",
  ".mocharc.yml",
]);
const TOOL_CONFIG_STEMS = new Set([
  "jest.config",
  "vitest.config",
  "vitest.workspace",
  "karma.conf",
  "playwright.config",
  "cypress.config",
  "babel.config",
  "webpack.config",
  "vite.config",
  "rollup.config",
  "esbuild.config",
  "eslint.config",
  "prettier.config",
  "postcss.config",
  "tailwind.config",
  "svelte.config",
  "astro.config",
  "next.config",
  "nuxt.config",
  "metro.config",
]);

/** A file a test runner or tool loads on its own (TOOL_CONFIG_*). */
export function isToolConfigPath(p: string): boolean {
  const base = path.basename(p).normalize("NFC").toLowerCase();
  if (TOOL_CONFIG_FILES.has(base) || /^tsconfig\..+\.json$/.test(base)) {
    return true;
  }
  for (let i = base.indexOf("."); i > 0; i = base.indexOf(".", i + 1)) {
    if (TOOL_CONFIG_STEMS.has(base.slice(0, i))) {
      return true;
    }
  }
  return false;
}

/**
 * The entry modules a package.json names (main, module, browser, bin, and
 * every string target of exports): what `require('./')`, `import` of the
 * package or its command runs. Absolute paths; empty when it names none.
 */
export function packageEntries(pkgDir: string, pkgJson: string): string[] {
  let j: unknown;
  try {
    j = JSON.parse(pkgJson);
  } catch {
    return [];
  }
  if (!j || typeof j !== "object") {
    return [];
  }
  const o = j as Record<string, unknown>;
  const out = new Set<string>();
  const add = (v: unknown) => {
    if (typeof v === "string" && v && !v.includes("*")) {
      const abs = path.resolve(pkgDir, v);
      out.add(abs);
      if (!path.extname(abs)) {
        for (const x of [".js", ".cjs", ".mjs", ".json", "/index.js"]) {
          out.add(x.startsWith("/") ? path.join(abs, x.slice(1)) : `${abs}${x}`);
        }
      }
    }
  };
  const walk = (v: unknown, depth: number) => {
    if (depth > 8) {
      return;
    }
    if (typeof v === "string") {
      add(v);
    } else if (Array.isArray(v)) {
      v.forEach((x) => walk(x, depth + 1));
    } else if (v && typeof v === "object") {
      Object.values(v).forEach((x) => walk(x, depth + 1));
    }
  };
  add(o.main ?? "index.js");
  add(o.module);
  if (typeof o.browser === "string") {
    add(o.browser);
  }
  walk(o.bin, 0);
  walk(o.exports, 0);
  return [...out];
}

/** Whether `abs` is an entry module of the package.json in its directory or one above it (up to `stop`). */
export function isPackageEntry(abs: string, stop: string | null = null): boolean {
  let dir = path.dirname(abs);
  for (let guard = 0; guard < 64; guard++) {
    let text: string | null = null;
    try {
      text = fs.readFileSync(path.join(dir, "package.json"), "utf8");
    } catch {
      text = null;
    }
    if (text !== null) {
      return packageEntries(dir, text).includes(abs);
    }
    const up = path.dirname(dir);
    if (up === dir || (stop !== null && path.relative(stop, dir) === "")) {
      return false;
    }
    dir = up;
  }
  return false;
}

const SCRIPT_EXTENSIONS = new Set([
  ".sh",
  ".bash",
  ".zsh",
  ".fish",
  ".ksh",
  ".csh",
  ".tcsh",
  ".command",
  ".ps1",
  ".psm1",
  ".bat",
  ".cmd",
]);

/** Whether the first bytes are `#!` or an executable format's magic number. */
export function runnableHead(head: Buffer | null): "shebang" | "binary" | null {
  if (!head || head.length < 2) {
    return null;
  }
  if (head[0] === 0x23 && head[1] === 0x21) {
    return "shebang";
  }
  if (head[0] === 0x4d && head[1] === 0x5a) {
    return "binary"; // PE ("MZ")
  }
  if (head.length >= 4) {
    const w = head.readUInt32BE(0);
    if (
      w === 0x7f454c46 || // ELF
      w === 0xfeedface ||
      w === 0xfeedfacf ||
      w === 0xcefaedfe ||
      w === 0xcffaedfe ||
      w === 0xcafebabe // Mach-O (fat)
    ) {
      return "binary";
    }
  }
  return null;
}

/** What makes `p` executable content, from its name, its mode and its first bytes; null when nothing does. */
export function executableKind(
  p: string,
  mode: number | null,
  head: Buffer | null,
): ExecutableKind | null {
  if (mode !== null && (mode & 0o111) !== 0) {
    return "exec-bit";
  }
  const h = runnableHead(head);
  if (h) {
    return h;
  }
  if (SCRIPT_EXTENSIONS.has(path.extname(p).toLowerCase())) {
    return "script-type";
  }
  return isBuildFilePath(p)
    ? "build-file"
    : isToolConfigPath(p)
      ? "tool-config"
      : isAgentInstructionPath(p)
        ? "agent-instructions"
        : null;
}

/** By name, or as a package's entry module (read from its package.json); no content read. */
export function executableKindOfPath(
  abs: string,
  stop: string | null = null,
): ExecutableKind | null {
  return executableKind(abs, null, null) ?? (isPackageEntry(abs, stop) ? "package-entry" : null);
}

/** The executable kind of an existing regular file (lstat and its first bytes); null for anything else. */
export function executableKindOfFile(realPath: string): ExecutableKind | null {
  let st: fs.Stats;
  try {
    st = fs.lstatSync(realPath);
  } catch {
    return null;
  }
  if (!st.isFile()) {
    return null;
  }
  let head: Buffer | null = null;
  try {
    const fd = fs.openSync(realPath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    try {
      const b = Buffer.alloc(4);
      const n = fs.readSync(fd, b, 0, 4, 0);
      head = b.subarray(0, n);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    head = null;
  }
  return (
    executableKind(realPath, st.mode, head) ?? (isPackageEntry(realPath) ? "package-entry" : null)
  );
}
