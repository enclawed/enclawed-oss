/** Where Enclawed stages its own runtime files (see ./private-runtime-dir.ts). */
export declare function privateRuntimeDirPath(env?: NodeJS.ProcessEnv): string;
/** Every Enclawed-owned root, as given and as real path. */
export declare function enclawedOwnedRoots(env?: NodeJS.ProcessEnv): string[];
/** The Enclawed-owned root one of `paths` (absolute; given and real) is in, or null. */
export declare function enclawedOwnedRootOf(paths: readonly (string | null | undefined)[], roots?: readonly string[]): string | null;
