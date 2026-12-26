/**
 * This user's uid outside any user namespace this process runs in (/proc/self/uid_map): under
 * `unshare -r` or a test runner's namespace the uid inside is 0 for everyone, so a name keyed by
 * it would collide between users. No map (not Linux) or no mapping: the uid as seen.
 */
export declare function outsideUid(uidMap?: string | null): number | null;
/** The fallback in /var/tmp, used when the user's cache dir lies in a scratch place (by the real uid). */
export declare function realCopiesFallbackDir(): string;
/**
 * Every directory the copies may be kept in, whichever one realCopiesDir
 * picks: `<cache>/enclawed` (the copies' own dir and Enclawed's cache beside
 * it) and the /var/tmp fallback. Enclawed-owned (../enclawed-owned-roots.ts):
 * no agent write reaches them.
 */
export declare function realCopiesCandidateDirs(env?: NodeJS.ProcessEnv): string[];
/**
 * Where the copies are kept: the user's cache directory, unless that lies in a
 * scratch place (a contained run's own /tmp shows there, and the prefix links
 * beside each copy must stay visible): then a directory of this user's own in
 * /var/tmp, which must be the user's and writable by no one else.
 */
export declare function realCopiesDir(): string;
/**
 * The execute-only copy of `program` (a real path) whose prefix is `prefix`:
 * an existing one when it is still the inode its record names, unchanged
 * since (size, modification and change times: a write or a mode change moves
 * the change time, which only root can set back), and its twin (the same
 * bytes, owner-readable, made with it) still hashes to the program's SHA-256;
 * else made now. Nothing changes a copy in place: a new one is moved over the
 * old name (a run already starting the old one keeps its inode), so two
 * sessions sharing the copies never see one in another mode. The cache path
 * is walked with no symbolic link on the way.
 */
export declare function realProgramCopy(program: string, prefix: string, dir?: string): string;
