import type { McpServerDefinition } from "./contracts.js";
import { type TreeHashCache } from "./tree-digest.js";
export declare const sha256: (b: Buffer | string) => string;
export declare function canonical(v: unknown): string;
export declare function readJson(p: string, loose?: boolean): Record<string, unknown> | null;
export declare const normName: (n: string) => string;
export type RecordEntry = Readonly<{
    rel: string;
    algo: string;
    hash: string;
}>;
export declare function parseRecord(text: string): RecordEntry[];
export declare const b64urlDigest: (algo: string, buf: Buffer) => string;
/**
 * Every distribution in `site` checked against its RECORD (each hashed file
 * has its recorded hash), and no file Python would load that no RECORD lists
 * (a stray .pth or module runs at startup). Returns the distributions, or
 * throws why the tree is not what was installed.
 */
export declare function verifySitePackages(site: string, cache?: TreeHashCache): {
    name: string;
    version: string;
    record: string;
}[];
/** The site-packages directory of a Python environment, or null. */
export declare function sitePackagesIn(env: string): string | null;
/** The npm packages a deno.lock names, each measured in deno's npm cache. Throws when one is missing. */
export declare function denoLockedNpm(lockFile: string, denoDir: string, cache?: TreeHashCache): {
    lockDigest: string;
    packages: number;
};
export declare function denoLockOf(def: McpServerDefinition, root: string, cwd: string): string | null;
/** Where deno's HTTP cache keeps a URL's module: remote/<scheme>/<host[_PORTn]>/<sha256 of path?query>. */
export declare function denoRemoteCacheFile(denoDir: string, url: string): string;
/**
 * Every remote module a deno.lock names, measured in deno's own cache
 * independently of deno: each `remote` URL's cached body has the lock's
 * SHA-256; each `jsr` package's version metadata has the lock's integrity,
 * and every file of the package that is cached has the metadata's checksum.
 * Throws when a locked module is not cached or a cached one differs. (The
 * launcher starts deno with its cache only, so nothing uncached loads.)
 */
export declare function denoLockedRemote(lockFile: string, denoDir: string, jsrUrl?: string): {
    remoteDigest: string;
    modules: number;
};
/**
 * The packages a uv.lock pins: name -> versions (uv.lock is generated TOML:
 * `[[package]]` tables whose first keys are `name = "..."` and `version = "..."`).
 */
export declare function uvLockPackages(lockFile: string): Map<string, Set<string>>;
/**
 * The environment is synced to the lock: every installed distribution is a
 * package uv.lock pins, at a version it pins. Throws what differs.
 */
export declare function uvEnvironmentSynced(dists: readonly {
    name: string;
    version: string;
}[], lockFile: string): void;
