/** The private runtime dir, created when missing and checked (owner, 0700, no link). */
export declare function ensurePrivateRuntimeDir(env?: NodeJS.ProcessEnv): string;
/**
 * The content digest of a staged tree: every entry's relative path, type and
 * mode, a file's bytes, a link's target (links are never followed). Any
 * entry added, removed or changed changes it. Throws past MAX_ENTRIES.
 */
export declare function stagedTreeDigest(root: string): Promise<string>;
