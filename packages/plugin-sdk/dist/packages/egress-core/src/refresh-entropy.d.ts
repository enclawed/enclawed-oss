/** Optional extra entropy: up to `maxBytes` bytes, or null when unavailable. */
export type RefreshEntropySource = (maxBytes: number) => Promise<Uint8Array | null>;
/** Longest a scope's seeding waits for the extra source. */
export declare const EXTRA_ENTROPY_TIMEOUT_MS = 200;
/** Most extra bytes asked for per scope. */
export declare const EXTRA_ENTROPY_MAX_BYTES = 64;
/** Install (or with null remove) the optional extra entropy source. The host does this. */
export declare function setRefreshEntropySource(source: RefreshEntropySource | null): void;
export type ScopeSeedDeps = {
    /** Host CSPRNG; defaults to `crypto.randomBytes`. */
    hostBytes?: (n: number) => Uint8Array;
    /** Extra source; defaults to the installed one. */
    extra?: RefreshEntropySource | null;
};
/** The seed of one scope's jitter stream (see header). */
export declare function deriveScopeSeed(scope: string, deps?: ScopeSeedDeps): Promise<Buffer>;
/** Uniform integers in [min, max) from an HMAC-SHA256 counter-mode stream keyed by `seed`. */
export declare function createSeededRandomInt(seed: Uint8Array): (min: number, max: number) => number;
