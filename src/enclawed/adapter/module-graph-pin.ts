// enclawed adapter kit: a program pinned by the set of files it can load.
//
// A whole-tree pin (./host-program-pins.ts buildHostProgramPin) of an npm
// install is large (an adapter with its dependencies: ~80k entries) and slow
// to check on every use. A module-graph pin covers exactly what the program
// can load instead:
//
//   - files: every file reached from the entry points by the static module
//     graph, ESM and CommonJS alike (import/export from, import "x",
//     import("literal"), require("literal")), each by SHA-256, mode and
//     identity; a bare specifier is resolved as node resolves it (the nearest
//     node_modules up from the importer; the package's package.json, and every
//     target its "exports" entry for the subpath names under any condition, or
//     its "main", or index.js), so the pin holds at least what node picks;
//   - dirs: the entry names of every directory the resolution looks in: each
//     directory holding a pinned file (a file planted beside one, `x` beside
//     `x.js`, is seen) and each node_modules directory a bare specifier was
//     looked up in on its way to the package (a package planted nearer the
//     importer is seen; one that did not exist is recorded absent);
//   - packageFiles, links: every regular file (and symbolic link) of each entry
//     point's own package (the nearest directory up from it with a
//     package.json, its node_modules and .git left out; none: the entry's own
//     directory), by content: what the program reads by path (a data file, a
//     native addon, a WebAssembly module) cannot be swapped under the same
//     name, whatever expression names it;
//   - trees: whole subtrees named by the builder (extraRoots), pinned entry by
//     entry: the only place a computed specifier (import(expr),
//     require(expr)) may load from. A file with a computed specifier outside
//     every extra root makes the build fail: what it would load is not known.
//     So does code loaded or compiled from bytes the text does not name:
//     process.dlopen, WebAssembly, node:vm, eval and new Function (unless the
//     adapter declares what it loads, or the program runs under the guard,
//     which then refuses a native addon or WebAssembly bytes not in the pin).
//
// Checked again before each use: every recorded directory must list exactly
// the recorded names (or still not exist), every file must keep its identity
// (inode, size, modification and change times) or hash to the recorded
// SHA-256. Then node, started on an entry point, resolves every static
// specifier to a pinned file (the directories it looks in are unchanged), and
// a computed one only inside a pinned tree; builtins (node:*) are node's own.
// What the pin does not cover, and the engine decides elsewhere: the node
// binary (pinned here when it is not a system program), and the environment
// and options node starts with (NODE_OPTIONS, --require, --import, loader
// variables), which the engine's environment rules refuse for a host
// read-only run.

import { createHash } from "node:crypto";
import fs from "node:fs";
import { builtinModules } from "node:module";
import os from "node:os";
import path from "node:path";

type Identity = Readonly<{ ino: string; size: string; mtimeNs: string; ctimeNs: string }>;
type FilePin = Readonly<{ sha256: string; mode: number } & Identity>;

export type ModuleGraphPin = Readonly<{
  kind: "module-graph";
  /** The entry points (real paths): the programs this pin verifies. */
  entries: readonly string[];
  files: Readonly<Record<string, FilePin>>;
  /** Directory (real path) -> its sorted entry names, or null when it did not exist. */
  dirs: Readonly<Record<string, readonly string[] | null>>;
  /** Whole subtrees a computed specifier may load from: root -> relative path -> entry. */
  trees: Readonly<Record<string, Readonly<Record<string, TreeEntry>>>>;
  /** Paths that must still not exist (a computed load would pick them first). */
  absent: readonly string[];
  /** The program refuses every module outside the pin at run time (ModuleGraphPinOptions.runtimeGuard). */
  runtimeGuard: boolean;
  /** Pinned files with a computed specifier (allowed only with runtimeGuard). */
  computedIn: readonly string[];
  /** Every regular file of each entry's own package (absent in pins made before 2.0.7). */
  packageFiles?: Readonly<Record<string, FilePin>>;
  /** Every symbolic link of each entry's own package -> its target. */
  links?: Readonly<Record<string, string>>;
  node?: Readonly<{ path: string; sha256: string } & Identity> | null;
}>;

type TreeEntry = Readonly<
  | ({ kind: "file"; mode: number; sha256: string } & Identity)
  | { kind: "link"; target: string }
  | { kind: "dir"; names: readonly string[] }
>;

const MAX_FILES = 100_000;
const CODE = /\.(?:m?js|cjs)$/;
const BUILTIN = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));

const identityOf = (st: fs.BigIntStats): Identity => ({
  ino: String(st.ino),
  size: String(st.size),
  mtimeNs: String(st.mtimeNs),
  ctimeNs: String(st.ctimeNs),
});
const sameIdentity = (a: Identity, b: Identity) =>
  a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;

function sha256File(file: string): string {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const h = createHash("sha256");
    const buf = Buffer.allocUnsafe(1 << 20);
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) {
        break;
      }
      h.update(buf.subarray(0, n));
    }
    return h.digest("hex");
  } finally {
    fs.closeSync(fd);
  }
}

const listing = (dir: string): string[] | null => {
  try {
    return fs.readdirSync(dir).toSorted();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw err;
  }
};

// Specifiers in a module's text. Literal ones are followed; a computed
// import()/require() is reported (its file must lie in an extra root).
// Comments and strings are not stripped: a match there is followed too
// (more files pinned, never fewer).
const STATIC_SPECIFIERS = [
  // import/export ... from "x", minified (`import{a}from"./x"`) or across lines.
  /\b(?:import|export)(?=[\s{*])[^'"`;]*?\bfrom\s*(['"])([^'"\n]+)\1/g,
  /\bimport\s*(['"])([^'"\n]+)\1/g,
  // require("x"), require.resolve("x"), module.require("x").
  /\brequire(?:\.resolve)?\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g,
  // new URL("./x", import.meta.url): a worker's or a forked child's module.
  /\bnew\s+URL\s*\(\s*(['"])([^'"\n]+)\1\s*,\s*import\.meta\.url\s*\)/g,
];
// import("literal"): a module loaded only when that code runs.
const LAZY_SPECIFIER = /\bimport\s*\(\s*(['"])([^'"\n]+)\1\s*[,)]/g;
// A load by a name the text does not spell: import(expr), require(expr), a
// URL or a worker built from an expression, and createRequire's require under
// any other name (every call of it cannot be told from the text).
const COMPUTED = [
  /\b(?:import|require)\s*\(\s*(?!['"\s)])/,
  /\bnew\s+URL\s*\(\s*(?!['"])/,
  /\bnew\s+Worker\s*\(\s*(?!['"]|new\s+URL\s*\(\s*['"])/,
  /\bcreateRequire\b/,
  // Code from bytes: a native addon by path, WebAssembly, node:vm, eval, Function.
  /\bdlopen\b/,
  /\bWebAssembly\b/,
  /\b(?:runInNewContext|runInThisContext|runInContext|compileFunction|SourceTextModule|SyntheticModule)\b/,
  /\bnew\s+(?:vm\.)?Script\s*\(/,
  /(?<![\w$.])eval\s*\(/,
  /(?<![\w$])Function\s*\(/,
  /(['"])(?:node:)?vm\1/,
];
// With createRequire in the text: every call with a relative literal (r("./x")) is followed too.
const RELATIVE_CALL = /\b[A-Za-z_$][\w$]*\s*\(\s*(['"])(\.{1,2}\/[^'"\n]+)\1\s*\)/g;

function specifiersOf(text: string, lazy: boolean): { literal: string[]; computed: boolean } {
  const out = new Set<string>();
  for (const re of lazy ? [...STATIC_SPECIFIERS, LAZY_SPECIFIER] : STATIC_SPECIFIERS) {
    for (const m of text.matchAll(re)) {
      out.add(m[2]);
    }
  }
  if (/\bcreateRequire\b/.test(text)) {
    for (const m of text.matchAll(RELATIVE_CALL)) {
      out.add(m[2]);
    }
  }
  return { literal: [...out], computed: COMPUTED.some((re) => re.test(text)) };
}

/** Every string leaf of a package.json "exports" value (all conditions). */
function exportTargets(v: unknown, out: string[]): void {
  if (typeof v === "string") {
    out.push(v);
  } else if (Array.isArray(v)) {
    for (const x of v) {
      exportTargets(x, out);
    }
  } else if (v && typeof v === "object") {
    for (const x of Object.values(v)) {
      exportTargets(x, out);
    }
  }
}

/** The exports entry for `sub` ("." or "./x"), patterns with one `*` included. */
function exportsFor(exp: unknown, sub: string): unknown {
  if (typeof exp === "string" || Array.isArray(exp)) {
    return sub === "." ? exp : undefined;
  }
  if (!exp || typeof exp !== "object") {
    return undefined;
  }
  const map = exp as Record<string, unknown>;
  if (!Object.keys(map).some((k) => k.startsWith("."))) {
    return sub === "." ? exp : undefined; // conditions only
  }
  if (sub in map) {
    return map[sub];
  }
  for (const [k, val] of Object.entries(map)) {
    const star = k.indexOf("*");
    if (star >= 0 && sub.startsWith(k.slice(0, star)) && sub.endsWith(k.slice(star + 1))) {
      const fill = sub.slice(star, sub.length - (k.length - star - 1));
      const sub2: string[] = [];
      exportTargets(val, sub2);
      return sub2.map((t) => t.replace("*", fill));
    }
  }
  return undefined;
}

const EXTS = ["", ".js", ".mjs", ".cjs", ".json", ".node"];

/** A file at `base` as CommonJS probes it (exact, extensions, index files), or null. */
function probeFile(base: string, dirsSeen: Set<string>): string | null {
  dirsSeen.add(path.dirname(base));
  for (const e of EXTS) {
    try {
      const st = fs.statSync(base + e);
      if (st.isFile()) {
        return fs.realpathSync(base + e);
      }
    } catch {
      /* next */
    }
  }
  for (const idx of ["index.js", "index.mjs", "index.cjs", "index.json"]) {
    const p = path.join(base, idx);
    try {
      if (fs.statSync(p).isFile()) {
        dirsSeen.add(base);
        return fs.realpathSync(p);
      }
    } catch {
      /* next */
    }
  }
  return null;
}

/** The files a bare specifier `spec` names from `fromDir`, as node resolves it (over-inclusive). */
function resolveBare(spec: string, fromDir: string, dirsSeen: Set<string>): string[] | null {
  const parts = spec.split("/");
  const name = spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
  const sub = spec.slice(name.length);
  for (let d = fromDir; ; d = path.dirname(d)) {
    const nm = path.join(d, "node_modules");
    dirsSeen.add(nm);
    if (name.startsWith("@")) {
      dirsSeen.add(path.join(nm, name.split("/")[0]));
    }
    const pkgDir = path.join(nm, name);
    let pkg: Record<string, unknown> | null = null;
    try {
      if (fs.statSync(pkgDir).isDirectory()) {
        try {
          pkg = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8")) as Record<
            string,
            unknown
          >;
        } catch {
          pkg = {};
        }
      }
    } catch {
      /* not here */
    }
    if (pkg) {
      const real = fs.realpathSync(pkgDir);
      const out: string[] = [];
      if (fs.existsSync(path.join(real, "package.json"))) {
        out.push(path.join(real, "package.json"));
      }
      const targets: string[] = [];
      if (pkg.exports !== undefined) {
        exportTargets(exportsFor(pkg.exports, sub ? `.${sub}` : "."), targets);
      } else if (sub) {
        targets.push(`.${sub}`);
      } else {
        targets.push(typeof pkg.main === "string" ? pkg.main : "./index.js");
        if (typeof pkg.module === "string") {
          targets.push(pkg.module);
        }
      }
      for (const t of targets) {
        if (t.includes("*")) {
          continue;
        }
        const f = probeFile(path.resolve(real, t), dirsSeen);
        if (f) {
          out.push(f);
        }
      }
      return out.length > (out[0]?.endsWith("package.json") ? 1 : 0) ? out : null;
    }
    if (path.dirname(d) === d) {
      return null;
    }
  }
}

function pinTree(root: string): Record<string, TreeEntry> {
  const out: Record<string, TreeEntry> = {};
  let count = 0;
  const go = (rel: string) => {
    const abs = rel ? path.join(root, rel) : root;
    const st = fs.lstatSync(abs, { bigint: true });
    if (++count > MAX_FILES) {
      throw new Error(`${root} has more than ${MAX_FILES} entries`);
    }
    if (st.isSymbolicLink()) {
      out[rel] = { kind: "link", target: fs.readlinkSync(abs) };
    } else if (st.isDirectory()) {
      const names = fs.readdirSync(abs).toSorted();
      out[rel] = { kind: "dir", names };
      for (const n of names) {
        go(rel ? path.join(rel, n) : n);
      }
    } else if (st.isFile()) {
      out[rel] = {
        kind: "file",
        mode: Number(st.mode) & 0o7777,
        sha256: sha256File(abs),
        ...identityOf(st),
      };
    } else {
      throw new Error(`${abs} is not a file, a directory or a link`);
    }
  };
  go("");
  return out;
}

/** The entry's own package: the nearest directory up with a package.json (never home, / or above home), else its directory. */
function packageRootOf(entry: string): string {
  const home = (() => {
    try {
      return fs.realpathSync(os.homedir());
    } catch {
      return null;
    }
  })();
  const tooWide = (d: string) =>
    d === path.dirname(d) || (home !== null && (d === home || home.startsWith(`${d}/`)));
  for (let d = path.dirname(entry); !tooWide(d); d = path.dirname(d)) {
    if (path.basename(d) === "node_modules") {
      break;
    }
    if (fs.existsSync(path.join(d, "package.json"))) {
      return d;
    }
  }
  return path.dirname(entry);
}

/** Every regular file and link of `root` (node_modules and .git left out), its directories recorded. */
function pinPackage(
  root: string,
  files: Record<string, FilePin>,
  links: Record<string, string>,
  dirsSeen: Set<string>,
): void {
  const stack = [root];
  let count = 0;
  while (stack.length) {
    const d = stack.pop() as string;
    dirsSeen.add(d);
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (++count > MAX_FILES) {
        throw new Error(`${root} has more than ${MAX_FILES} entries`);
      }
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name !== "node_modules" && e.name !== ".git") {
          stack.push(p);
        }
      } else if (e.isSymbolicLink()) {
        links[p] = fs.readlinkSync(p);
      } else if (e.isFile()) {
        const st = fs.lstatSync(p, { bigint: true });
        files[p] = { sha256: sha256File(p), mode: Number(st.mode) & 0o7777, ...identityOf(st) };
      }
    }
  }
}

export type ModuleGraphPinOptions = Readonly<{
  /** The node binary the entries run with (a real path), pinned when it is not a system program. */
  node?: Readonly<{ path: string; sha256: string } & Identity> | null;
  /** Subtrees a computed specifier may load from, pinned whole. */
  extraRoots?: readonly string[];
  /**
   * The adapter's account of a file of its own that loads a module by a
   * computed name: the files it loads (graph entries from then on) and the
   * paths whose existence would change what it loads (they must stay absent).
   * Keyed by the file's path; the file itself is pinned with the rest, so the
   * account holds while its bytes do.
   */
  computed?: Readonly<
    Record<string, Readonly<{ loads: readonly string[]; absent?: readonly string[] }>>
  >;
  /**
   * The program refuses, at run time, every module outside this pin (its
   * entry installs a load guard first: node:module registerHooks over
   * resolve and load, for import and require alike, reading this pin). Then a
   * computed specifier the builder cannot follow is allowed: it can load only
   * a pinned file or nothing. Without it, such a specifier fails the build.
   */
  runtimeGuard?: boolean;
  /** More files the program loads (for instance a traced load set), pinned with the graph. */
  files?: readonly string[];
  /**
   * With runtimeGuard only: false leaves out what is reachable only through
   * import("literal") (code loaded only when it runs); the guard refuses such
   * a module at run time unless `files` lists it, so the program fails
   * closed rather than load an unpinned file. Default true.
   */
  followLazy?: boolean;
}>;

/**
 * Build the pin of everything the entry points can load. Throws when a file
 * outside every extra root has a computed specifier the adapter did not
 * account for (computed) and the program has no runtime guard.
 */
export function buildModuleGraphPin(
  entries: readonly string[],
  o: ModuleGraphPinOptions = {},
): ModuleGraphPin {
  const extra = (o.extraRoots ?? []).map((r) => fs.realpathSync(r));
  const computedOf = new Map(
    Object.entries(o.computed ?? {}).map(([k, v]) => [fs.realpathSync(k), v] as const),
  );
  const absent = new Set<string>();
  const inExtra = (f: string) => extra.some((r) => f === r || f.startsWith(`${r}/`));
  const files: Record<string, FilePin> = {};
  const dirsSeen = new Set<string>();
  const queue = [...entries, ...(o.files ?? [])].map((e) => fs.realpathSync(e));
  const computedIn: string[] = [];
  const done = new Set<string>();
  while (queue.length > 0) {
    const f = queue.pop()!;
    if (done.has(f)) {
      continue;
    }
    done.add(f);
    if (done.size > MAX_FILES) {
      throw new Error(`the module graph has more than ${MAX_FILES} files`);
    }
    const st = fs.lstatSync(f, { bigint: true });
    if (!st.isFile()) {
      throw new Error(`${f} is not a regular file`);
    }
    files[f] = { sha256: sha256File(f), mode: Number(st.mode) & 0o7777, ...identityOf(st) };
    dirsSeen.add(path.dirname(f));
    if (!CODE.test(f) && !entries.some((e) => fs.realpathSync(e) === f)) {
      continue;
    }
    if (inExtra(f)) {
      continue; // its whole tree is pinned
    }
    const { literal, computed } = specifiersOf(
      fs.readFileSync(f, "utf8"),
      o.followLazy !== false || !o.runtimeGuard,
    );
    if (computed) {
      const account = computedOf.get(f);
      if (!account && o.runtimeGuard) {
        computedIn.push(f);
      } else if (!account) {
        throw new Error(
          `${f} loads a module by a computed name; declare what it loads (computed) or pin the directory it loads from as an extra root`,
        );
      }
      for (const l of account?.loads ?? []) {
        queue.push(fs.realpathSync(l));
      }
      for (const a of account?.absent ?? []) {
        if (fs.existsSync(a)) {
          throw new Error(`${a} exists, and ${f} would load it`);
        }
        absent.add(path.resolve(a));
      }
    }
    for (const spec of literal) {
      if (BUILTIN.has(spec) || spec.startsWith("node:") || /^[a-z][a-z0-9+.-]*:/i.test(spec)) {
        if (spec.startsWith("file:") && !o.runtimeGuard) {
          throw new Error(`${f} imports a file: URL (${spec}); not followed`);
        }
        continue;
      }
      if (spec.startsWith(".") || spec.startsWith("/")) {
        // A specifier that names no file (a match inside a string, or a load
        // that fails at run time) pins nothing more: the directory it would
        // be found in is recorded, so a file planted there later is seen.
        const target = probeFile(path.resolve(path.dirname(f), spec), dirsSeen);
        if (target) {
          queue.push(target);
        }
        continue;
      }
      if (spec.startsWith("#")) {
        if (!o.runtimeGuard) {
          throw new Error(`${f} imports the package-internal specifier ${spec}; not followed`);
        }
        computedIn.push(f);
        continue;
      }
      const got = resolveBare(spec, path.dirname(f), dirsSeen);
      if (got) {
        queue.push(...got);
      }
      // A bare specifier found nowhere fails at run time: the node_modules
      // directories it was looked up in are recorded (absent or listed).
    }
  }
  const packageFiles: Record<string, FilePin> = {};
  const links: Record<string, string> = {};
  const packages = new Set(entries.map((e) => packageRootOf(fs.realpathSync(e))));
  for (const r of packages) {
    if (!inExtra(r)) {
      pinPackage(r, packageFiles, links, dirsSeen);
    }
  }
  const dirs: Record<string, readonly string[] | null> = {};
  for (const d of [...dirsSeen].toSorted()) {
    dirs[d] = listing(d);
  }
  const trees: Record<string, Record<string, TreeEntry>> = {};
  for (const r of extra) {
    trees[r] = pinTree(r);
  }
  return {
    kind: "module-graph",
    entries: entries.map((e) => fs.realpathSync(e)),
    files,
    dirs,
    trees,
    absent: [...absent].toSorted(),
    runtimeGuard: o.runtimeGuard === true,
    computedIn: computedIn.toSorted(),
    packageFiles,
    links,
    node: o.node ?? null,
  };
}

/** Why what the program can load is no longer what `pin` recorded, or null. */
export function moduleGraphPinMismatch(pin: ModuleGraphPin): string | null {
  try {
    for (const a of pin.absent) {
      try {
        fs.lstatSync(a);
        return `${a} appeared after the recorded install`;
      } catch {
        /* still absent */
      }
    }
    for (const [d, names] of Object.entries(pin.dirs)) {
      const now = listing(d);
      if (names === null) {
        if (now !== null) {
          return `${d} appeared after the recorded install`;
        }
        continue;
      }
      if (now === null || now.length !== names.length || now.some((n, i) => n !== names[i])) {
        return `${d} changed after the recorded install`;
      }
      if (!fs.lstatSync(d).isDirectory()) {
        return `${d} is no longer a directory`;
      }
    }
    for (const [l, t] of Object.entries(pin.links ?? {})) {
      const st = fs.lstatSync(l);
      if (!st.isSymbolicLink() || fs.readlinkSync(l) !== t) {
        return `${l} changed after the recorded install`;
      }
    }
    for (const [f, e] of [
      ...Object.entries(pin.files),
      ...Object.entries(pin.packageFiles ?? {}),
    ]) {
      const big = fs.lstatSync(f, { bigint: true });
      if (!big.isFile() || (Number(big.mode) & 0o7777) !== e.mode) {
        return `${f} changed after the recorded install`;
      }
      if (!sameIdentity(identityOf(big), e) && sha256File(f) !== e.sha256) {
        return `${f} changed after the recorded install`;
      }
    }
    for (const [root, tree] of Object.entries(pin.trees)) {
      for (const [rel, e] of Object.entries(tree)) {
        const abs = rel ? path.join(root, rel) : root;
        const st = fs.lstatSync(abs, { bigint: true });
        const changed =
          e.kind === "link"
            ? !st.isSymbolicLink() || fs.readlinkSync(abs) !== e.target
            : e.kind === "dir"
              ? !st.isDirectory() ||
                (() => {
                  const now = fs.readdirSync(abs).toSorted();
                  return now.length !== e.names.length || now.some((n, i) => n !== e.names[i]);
                })()
              : !st.isFile() ||
                (Number(st.mode) & 0o7777) !== e.mode ||
                (!sameIdentity(identityOf(st), e) && sha256File(abs) !== e.sha256);
        if (changed) {
          return `${abs} changed after the recorded install`;
        }
      }
    }
  } catch (err) {
    return `what the program loads could not be read whole (${(err as Error).message})`;
  }
  return null;
}

/** Is `p` a module-graph pin (not a whole-tree one)? */
export function isModuleGraphPin(p: object): p is ModuleGraphPin {
  return (p as { kind?: unknown }).kind === "module-graph";
}

/** Is the file (a real path) one the pin lets the program load? */
export function moduleGraphPinAllows(pin: ModuleGraphPin, file: string): boolean {
  if (Object.prototype.hasOwnProperty.call(pin.files, file)) {
    return true;
  }
  return Object.keys(pin.trees).some((r) => file === r || file.startsWith(`${r}/`));
}

/**
 * The runtime guard a pinned program's entry installs before it loads
 * anything else (ModuleGraphPinOptions.runtimeGuard): node:module
 * registerHooks over resolve and load, for import and require alike. A module
 * that is not node's own and not a file the pin allows (by its real path) is
 * refused; so is any non-file URL (data:, http:). A native addon
 * (process.dlopen) or WebAssembly bytes not in the pin are refused too.
 * Throws when this node has no registerHooks (the program must not run
 * unguarded).
 *
 * The entry must load the rest of the program only after this returns (a
 * dynamic import): a static import is resolved before the entry's own code
 * runs.
 */
export async function installModuleLoadGuard(pin: ModuleGraphPin): Promise<void> {
  const mod = (await import("node:module")) as unknown as {
    registerHooks?: (hooks: {
      resolve?: (
        s: string,
        c: unknown,
        next: (s: string, c?: unknown) => { url: string },
      ) => {
        url: string;
      };
      load?: (u: string, c: unknown, next: (u: string, c?: unknown) => unknown) => unknown;
    }) => unknown;
  };
  const { fileURLToPath } = await import("node:url");
  if (typeof mod.registerHooks !== "function") {
    throw new Error("this node has no module.registerHooks: the pinned program cannot be guarded");
  }
  const check = (url: string) => {
    if (url.startsWith("node:")) {
      return;
    }
    if (!url.startsWith("file:")) {
      throw Object.assign(new Error(`refused to load ${url}: not a pinned file`), {
        code: "ERR_ENCLAWED_UNPINNED_MODULE",
      });
    }
    let real: string;
    try {
      real = fs.realpathSync(fileURLToPath(url));
    } catch {
      real = fileURLToPath(url);
    }
    if (!moduleGraphPinAllows(pin, real)) {
      throw Object.assign(new Error(`refused to load ${real}: not in the program's pinned files`), {
        code: "ERR_ENCLAWED_UNPINNED_MODULE",
      });
    }
  };
  mod.registerHooks({
    resolve: (specifier, context, next) => {
      const r = next(specifier, context);
      if (!BUILTIN.has(specifier)) {
        check(r.url);
      }
      return r;
    },
    load: (url, context, next) => {
      check(url);
      return next(url, context);
    },
  });
  guardCodeFromBytes(pin);
}

const refusedBytes = (what: string) =>
  Object.assign(new Error(`refused to ${what}: not in the program's pinned files`), {
    code: "ERR_ENCLAWED_UNPINNED_MODULE",
  });

/**
 * The other ways node runs native or compiled code from a file or bytes:
 * process.dlopen (every native addon, require of a .node file included) loads
 * only a pinned file that still has its recorded content; WebAssembly
 * compiles only bytes equal to a pinned file's (compile, instantiate, Module,
 * and their streaming forms).
 */
function guardCodeFromBytes(pin: ModuleGraphPin): void {
  const pinned = new Map<string, FilePin | null>();
  const hashes = new Set<string>();
  for (const [f, e] of [...Object.entries(pin.files), ...Object.entries(pin.packageFiles ?? {})]) {
    pinned.set(f, e);
    hashes.add(e.sha256);
  }
  for (const [root, tree] of Object.entries(pin.trees)) {
    for (const [rel, e] of Object.entries(tree)) {
      if (e.kind === "file") {
        pinned.set(rel ? path.join(root, rel) : root, e);
        hashes.add(e.sha256);
      }
    }
  }
  const dlopen = process.dlopen.bind(process);
  // Any code in the process can call it: the file name is whatever a caller passes.
  const guardedDlopen = (module: unknown, filename: unknown, flags?: number) => {
    let real: string;
    try {
      real = fs.realpathSync(String(filename));
    } catch {
      throw refusedBytes(`load the native addon ${String(filename)}`);
    }
    const e = pinned.get(real);
    const st = e ? fs.statSync(real, { bigint: true }) : null;
    if (!e || !st || (!sameIdentity(identityOf(st), e) && sha256File(real) !== e.sha256)) {
      throw refusedBytes(`load the native addon ${real}`);
    }
    return flags === undefined
      ? dlopen(module as never, real)
      : dlopen(module as never, real, flags);
  };
  Object.defineProperty(process, "dlopen", {
    value: guardedDlopen,
    writable: false,
    configurable: false,
  });
  const W = globalThis.WebAssembly as unknown as Record<string, unknown> | undefined;
  if (!W) {
    return;
  }
  const bytesOf = (src: unknown): Buffer | null => {
    if (
      src instanceof ArrayBuffer ||
      (typeof SharedArrayBuffer !== "undefined" && src instanceof SharedArrayBuffer)
    ) {
      return Buffer.from(new Uint8Array(src));
    }
    if (ArrayBuffer.isView(src)) {
      return Buffer.from(new Uint8Array(src.buffer, src.byteOffset, src.byteLength));
    }
    return null;
  };
  const checkBytes = (src: unknown) => {
    const b = bytesOf(src);
    if (b === null || !hashes.has(createHash("sha256").update(b).digest("hex"))) {
      throw refusedBytes("compile WebAssembly bytes");
    }
  };
  const OrigModule = W.Module as new (b: unknown) => object;
  const compile = W.compile as (b: unknown) => Promise<object>;
  const instantiate = W.instantiate as (b: unknown, i?: unknown) => Promise<unknown>;
  const define = (k: string, v: unknown) =>
    Object.defineProperty(W, k, {
      value: v,
      writable: false,
      configurable: false,
      enumerable: false,
    });
  define(
    "Module",
    new Proxy(OrigModule, {
      construct(t, args, nt) {
        checkBytes(args[0]);
        return Reflect.construct(t, args, nt) as object;
      },
      apply() {
        throw new TypeError("WebAssembly.Module must be called with new");
      },
    }),
  );
  define("compile", async (b: unknown) => {
    checkBytes(b);
    return compile.call(W, b);
  });
  define("instantiate", async (b: unknown, imports?: unknown) => {
    // An already compiled module was compiled from checked bytes.
    if (!(b instanceof OrigModule)) {
      checkBytes(b);
    }
    return instantiate.call(W, b, imports);
  });
  const fromResponse = async (r: unknown) => {
    const res = (await r) as { arrayBuffer?: () => Promise<ArrayBuffer> } | null;
    if (!res || typeof res.arrayBuffer !== "function") {
      throw refusedBytes("compile WebAssembly from a stream");
    }
    return new Uint8Array(await res.arrayBuffer());
  };
  define("compileStreaming", async (r: unknown) => {
    const b = await fromResponse(r);
    checkBytes(b);
    return compile.call(W, b);
  });
  define("instantiateStreaming", async (r: unknown, imports?: unknown) => {
    const b = await fromResponse(r);
    checkBytes(b);
    return instantiate.call(W, b, imports);
  });
}
