/** The SHA-256 of a regular file's content, or null (missing, not a file, too large). */
export declare function fileDigest(p: string): string | null;
/** The member paths an archive holds (tar, gzip-compressed tar, zip), or null when it cannot be listed. */
export declare function archiveMembers(file: string): string[] | null;
