import { type TreeHashCache } from "./tree-digest.js";
export { filesDigest, treeDigest, type TreeDigest } from "./tree-digest.js";
export declare const TREE_INTEGRITY_PREFIX = "sha256-tree:";
/** The parts of an MCP server definition that say what code it runs (./mcp.ts McpServerDefinition fits). */
export type LocalCodeDefinition = Readonly<{
    command?: string | null;
    args?: readonly unknown[];
    env?: Readonly<Record<string, unknown>>;
}>;
/**
 * The nearest directory at or above `dir` that marks a package; else `dir`.
 * The search stays inside `stop` when `dir` is inside it (the server's working
 * directory), goes up at most `maxUp` levels otherwise, and never takes the
 * home directory or a filesystem root (a stray marker there would pin a whole
 * home).
 */
export declare function packageRootOf(dir: string, o?: {
    stop?: string | null;
    maxUp?: number;
}): string;
/** What local code a definition runs, beyond its executable. */
export type LocalCode = Readonly<{
    kind: "tree";
    root: string;
    entry: string;
    runner?: "uv-run" | "deno";
}> | Readonly<{
    kind: "python-module";
    interpreter: string;
    module: string;
}> | Readonly<{
    kind: "inline";
}>;
/** Find `name` on a PATH; a name with a slash is resolved against `cwd`. */
export declare function resolveCommand(name: string, cwd: string, pathVar: string): string | null;
/**
 * The local code a stdio definition runs, or null when its executable is all
 * there is (a compiled binary; the executable's SHA-256 pins it).
 */
export declare function localCodeOf(def: LocalCodeDefinition, o: {
    cwd: string;
    pathVar: string;
}): LocalCode | null;
/** A dotenv file's variables, as uv run loads them (KEY=VALUE, `export`, quotes, comments). */
export declare function parseEnvFile(text: string): Record<string, string>;
/** How the launcher starts local code without its runner (uv run), or with its cache locked (deno). */
export type LocalLaunch = Readonly<{
    dir: string;
    command: string;
    args: readonly string[];
    /** Variables set for the program (they override the definition's). */
    env: Readonly<Record<string, string>>;
    /** Variables set only when the definition does not set them (an env file's). */
    envDefaults: Readonly<Record<string, string>>;
}>;
/**
 * The launch of a definition whose local code a runner would resolve:
 *
 *   uv run   (after the project was measured: synced to uv.lock, every file
 *            against RECORD) the project's own environment interpreter and
 *            entry, started directly; uv never runs (no sync, no resolution).
 *            A program that is not in the environment (PATH) is refused.
 *   deno     deno itself, but with its lock frozen, its module cache only
 *            (nothing is fetched), no V8 code cache and no transpile cache,
 *            so only the measured modules load.
 *
 * null: the definition runs as written. Throws when uv run cannot be replayed.
 */
export declare function localCodeLaunch(def: LocalCodeDefinition, o: {
    cwd: string;
    pathVar: string;
}): LocalLaunch | null;
/**
 * The files of a Python module as the interpreter resolves it from `cwd`
 * (only the top-level package is located, so no package code runs), with the
 * files of the distributions that provide it.
 */
export declare function pythonModuleFiles(interpreter: string, module: string, o: {
    cwd: string;
    env: Readonly<Record<string, string>>;
}): string[];
/** A measurement of a definition's local code, as the admission record pins it. */
export type LocalCodePin = Readonly<{
    kind: "tree";
    /** What was measured (a root directory, or `python -m <module>`). */
    name: string;
    version: "";
    integrity: string;
}>;
/** Measure a definition's local code (the launcher does this before admission). null: nothing beyond the executable. */
export declare function measureLocalCode(def: LocalCodeDefinition, o: {
    cwd: string;
    pathVar: string;
    env?: Readonly<Record<string, string>>;
    /** deno's cache directory (runner-pins runnerCacheDirs().deno). */
    denoDir?: string;
    /** The jsr registry deno reads (JSR_URL), for the jsr packages of a deno.lock. */
    jsrUrl?: string;
    /** The adapter's file-hash cache (./tree-digest.ts treeHashCache; refreshed at pin time). */
    hashCache?: TreeHashCache;
}): LocalCodePin | null;
/**
 * The admission decision for a definition's local code: null when it may
 * start. `code`: localCodeOf. The record's pin and the launcher's measurement
 * must both be tree pins of the same code.
 */
export declare function localCodeProblem(code: LocalCode | null, recordPin: Readonly<{
    kind: string;
    name: string;
    integrity: string;
}> | null | undefined, measured: Readonly<{
    kind: string;
    name: string;
    integrity: string;
}> | null | undefined): string | null;
export type HostPin = Readonly<{
    host: string;
    integrity: string;
    version?: string | null;
}>;
export type HostMeasurement = Readonly<{
    /** The executable as found on PATH, and its real file. */
    executable: string;
    real: string;
    /** "file": the real file's SHA-256; "tree": a script's package. */
    kind: "file" | "tree";
    root: string;
    integrity: string;
}>;
/** Measure the host agent CLI: a compiled executable by its file, a script by its package's tree. */
export declare function measureHostBinary(executable: string): HostMeasurement;
export type HostAdmission = Readonly<{
    ok: true;
    pin: HostPin;
}> | Readonly<{
    ok: false;
    code: "host-not-pinned";
    message: string;
}>;
/**
 * May this host CLI start? Only when its measured code is in a verified pin
 * for this host (the adapter loads pins with verifyRecord; an unverified pin
 * is never passed here). An update of the CLI needs a new pin.
 */
export declare function admitHost(host: string, measured: HostMeasurement, pins: readonly HostPin[]): HostAdmission;
