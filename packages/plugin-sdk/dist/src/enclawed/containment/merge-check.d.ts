export type MergeDeps = Readonly<{
    git: (top: string, args: string[], input?: string) => Buffer;
    gitBinary: () => string | null;
    env: Record<string, string>;
    safe: readonly string[];
    /** The checkout conversion of the path's content. */
    convert: (b: Buffer) => Buffer;
    /** Undo it (CRLF to LF) for -X renormalize. */
    normalize: (b: Buffer) => Buffer;
}>;
export type Stage = {
    mode: string;
    blob: string;
    stage: string;
};
export type MergeOptions = Readonly<{
    favor: "ours" | "theirs" | "union" | null;
    algos: readonly string[];
    renormalize: boolean;
    /** Whitespace strategy options: rebuilt with git merge-tree (merge-file has none). */
    whitespace: readonly string[];
    /** Options the rebuild cannot follow (the merge is then refused). */
    unsupported: readonly string[];
}>;
/** Whitespace strategy options git's merge machinery takes and merge-tree reproduces. */
export declare const WHITESPACE_OPTIONS: Set<string>;
/** The strategy options a merging git ran with, from its argv and the repository's config. */
export declare function mergeOptions(argv: readonly string[], renormalizeConfig: boolean): MergeOptions;
/** rerere's normalized form of a conflicted text (rerere.c handle_path): no labels, no base, sides in order. */
export declare function rerereNormalize(text: string, size: number): string;
/** `text` with the labels after conflict markers removed (they prove nothing; the content between them does). */
export declare function withoutLabels(text: string, size: number): string;
export type MergeVerdict = Readonly<{
    ok: true;
    how: "merge" | "rerere" | "side";
}> | Readonly<{
    ok: false;
    reason: string;
}>;
/** Is `have` what git's merge (or its rerere replay) wrote for these stages? */
export declare function verifyMerge(d: MergeDeps, top: string, stages: Stage[], have: Buffer, attrs: Readonly<{
    size: number;
    driver: string;
    rel: string;
}>, argv: readonly string[], renormalizeConfig: boolean, written: ReadonlySet<string>): MergeVerdict;
