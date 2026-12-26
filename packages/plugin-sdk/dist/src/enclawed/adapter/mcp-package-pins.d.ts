import type { McpServerDefinition } from "./contracts.js";
import { type TreeHashCache } from "./tree-digest.js";
/** What a record pins about a server's code, and what a launcher measured. */
export type McpCodePin = Readonly<{
    /** tree: local code measured by ./code-pins.ts (a script's package, a Python module). */
    kind: "npm" | "pypi" | "oci" | "tree";
    name: string;
    version: string;
    /** npm: the tarball's `integrity` (sha512-...); pypi: sorted "sha256:..." hashes joined by ","; oci: the image digest. */
    integrity: string;
    /**
     * npm, measured in the package runner's cache (measureNpxPackage): a digest
     * over every package's version, integrity and source in the lockfile, the
     * tree digest of the installed node_modules, and the bin file that runs.
     * When either the record or the measurement carries them, both must, equal.
     */
    lockDigest?: string;
    treeDigest?: string;
    bin?: string;
}>;
export type CodeResolution = Readonly<{
    kind: "static";
}> | Readonly<{
    kind: "pinned-form";
    expected: Pick<McpCodePin, "kind" | "name" | "version">;
}> | Readonly<{
    kind: "unpinned";
    reason: string;
    howToPin: string;
}>;
/**
 * A Python runner's package and command: `uvx [--from SPEC] NAME_OR_SPEC
 * ARGS`, `uv tool run ...` the same, `pipx run [--spec SPEC] NAME_OR_SPEC
 * ARGS`. `spec`: what is installed; `command`: the console script that runs;
 * `rest`: the index in `args` after the command. null: not a Python runner.
 */
export declare function pythonRunnerForm(def: McpServerDefinition): {
    spec: string | null;
    command: string | null;
    rest: number;
    at: boolean;
} | null;
/** How a definition gets its code: fixed files, an exact package form, or resolved at launch. */
export declare function codeResolution(def: McpServerDefinition): CodeResolution;
/**
 * The admission's code decision for one candidate: null when it may start,
 * else why not (the record's pin, the launcher's measurement and the
 * definition must all name the same code).
 */
export declare function codePinProblem(def: McpServerDefinition, recordPin: McpCodePin | null | undefined, measured: McpCodePin | null | undefined): string | null;
/** npm's cache directory: `npm_config_cache` / `NPM_CONFIG_CACHE`, else `<home>/.npm`. */
export declare function npmCacheDir(env: Readonly<Record<string, string | undefined>>, home: string): string;
/** One cache entry (`<cache>/_npx/<hash>/`) that installed exactly NAME@VERSION, measured. */
export type NpxInstall = Readonly<{
    dir: string;
    integrity: string;
    lockDigest: string;
    treeDigest: string;
    bin: string;
}>;
/**
 * The entries of npm's npx cache that hold exactly `name@version`: their
 * package.json depends on the package, their lockfile installs exactly that version
 * with an integrity, and the package names a bin inside its own directory.
 * Each is measured (lockfile digest, tree digest of node_modules).
 */
export declare function npxInstalls(name: string, version: string, cacheDir: string, cache?: TreeHashCache): NpxInstall[];
/**
 * Several cached copies of one release: at launch, the copy the record pins
 * is the one measured (the others are never started); at pin time they must
 * all be the same.
 */
export declare function pinnedCopy<T extends Readonly<{
    integrity: string;
    lockDigest: string;
    treeDigest: string;
    bin: string;
}>>(installs: readonly T[], pinned: McpCodePin | null | undefined): T[];
export type NpxMeasurement = Readonly<{
    ok: true;
    pin: McpCodePin;
    /** What to start instead of the runner: the verified tree's bin, with Node (the runner never resolves anything). */
    launch: Readonly<{
        dir: string;
        script: string;
        args: readonly string[];
    }>;
}> | Readonly<{
    ok: false;
    code: "not-npx" | "unpinned-form" | "not-installed" | "inconsistent-copies";
    reason: string;
}>;
/**
 * Measure what an `npx -y NAME@X.Y.Z` definition would run, from npm's cache
 * (the launcher runs this at pin time and before every launch; codePinProblem
 * compares it with the record). Every cached copy of NAME@VERSION must be the
 * same tree; the measurement names the first.
 */
export declare function measureNpxPackage(def: McpServerDefinition, cacheDir: string | readonly string[], o?: Readonly<{
    pinned?: McpCodePin | null;
    hashCache?: TreeHashCache;
}>): NpxMeasurement;
