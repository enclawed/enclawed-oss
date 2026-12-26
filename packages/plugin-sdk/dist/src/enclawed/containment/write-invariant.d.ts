/** Hidden names that are data only: ignore lists, placeholders, editor formatting. */
export declare const HIDDEN_DATA_NAMES: readonly string[];
/** Build tools' own state inside their output directories (ninja's logs, cmake's API, cargo's fingerprints). */
export declare const OUTPUT_HIDDEN_NAMES: readonly string[];
/**
 * Rule B is on (the host-side check and the name guard's "ruleb" config).
 */
export declare const RULE_B_ENABLED = true;
/**
 * Why a write without a person of `rel` (its components below the project)
 * breaks rule B, or null. `inGitDir`: the path lies inside a git directory
 * (decided by the git-directory rules). `inOutput`: inside a contained build's
 * declared output directory.
 */
export declare function ruleBViolation(rel: readonly string[], o?: {
    inGitDir?: boolean;
    inOutput?: boolean;
}): string | null;
