export type TrackedVerdict = Readonly<{
    ok: true;
    path: string;
    state: "checked-out" | "conflicted";
    blob: string;
    sha256: string;
}> | Readonly<{
    ok: true;
    path: string;
    absent: true;
}> | Readonly<{
    ok: false;
    path: string;
    reason: string;
    tracked?: {
        blob: string;
        mode: string;
    };
}>;
export declare const GIT_ENV: {
    PATH: string;
    GIT_CONFIG_NOSYSTEM: string;
    GIT_CONFIG_GLOBAL: string;
    GIT_PAGER: string;
    GIT_TERMINAL_PROMPT: string;
    LC_ALL: string;
};
export declare function gitBinary(): string | null;
/** The work tree that holds `p` (nearest directory above it with a .git). */
export declare function workTreeOf(p: string): string | null;
/** Run host git read-only; throws on failure. */
export declare function git(top: string, args: string[], input?: string | Buffer): Buffer;
export type Crlf = "always" | "auto" | "never";
export type Conversion = {
    ok: true;
    crlf: Crlf;
} | {
    ok: false;
    reason: string;
};
/**
 * How git checks `rel` out (convert.c): refused for filter drivers,
 * working-tree-encoding and ident; otherwise the end-of-line conversion.
 */
export declare function checkoutConversion(top: string, rel: string): Conversion;
/** The bytes git writes for `blob` under the conversion `crlf`. */
export declare function applyConversion(blob: Buffer, crlf: Crlf): Buffer;
/** Is the file at `p` exactly what git checks out (or merges) there? */
/**
 * What the repository held before a contained run (captured before it ran):
 * the index's blob for each path and the trees of HEAD and every ref. A
 * contained run may write .git's index and add objects; a blob it checked out
 * must be one of these, not one the run put in the index itself.
 */
export type PriorRepo = Readonly<{
    index: ReadonlyMap<string, string>;
    trees: readonly string[];
}>;
export declare function capturePriorRepo(top: string): PriorRepo | null;
export declare function verifyTracked(p: string, ctx?: Readonly<{
    argv?: readonly string[];
    written?: ReadonlySet<string>;
    prior?: (top: string) => PriorRepo | null;
}>): TrackedVerdict;
/** Put the tracked blob back at `p` (after what was there went to quarantine). */
export declare function restoreTracked(p: string, tracked: {
    blob: string;
    mode: string;
}): boolean;
export type GuardWrite = {
    kind: "G" | "C" | "A";
    pid: number;
    path: string;
    /** The argv the writing git ran with (from its "V" line). */
    argv?: readonly string[];
};
/** The name guard's journal lines for its exceptions (G, C, A), from `offset`. */
export declare function readGitWrites(file: string, offset: number): {
    entries: GuardWrite[];
    offset: number;
};
/** Is `sha256` still the content of `p`? */
export declare const sha256Of: (p: string) => string | null;
