/**
 * The digest of every file in the skill's directory (SKILL.md included). A
 * symbolic link, a special file or an oversized file is a problem: its
 * content is not pinned.
 */
export declare function contentDigest(dir: string): {
    digest: string;
    files: Record<string, string>;
    problems: string[];
};
