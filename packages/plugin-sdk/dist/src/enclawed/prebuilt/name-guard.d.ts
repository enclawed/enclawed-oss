export type PrebuiltGuard = Readonly<{
    ok: true;
    binary: string;
    sha256: string;
}> | Readonly<{
    ok: false;
    reason: string;
}>;
/** Where the prebuilt guard for an arch may be, relative to this module (source tree, bundle, package). */
export declare function prebuiltCandidates(arch?: string): string[];
/** The digest recorded at build time for an arch, or null when none was built. */
export declare function recordedGuardDigest(arch?: string): string | null;
/**
 * The prebuilt guard, checked byte for byte against the recorded digest and
 * written as a fresh read-only copy in `stateDir/bin`: the copy holds exactly
 * the verified bytes and is the file to execute. A binary that does not match
 * is never used (the caller may still build from source).
 */
export declare function prebuiltNameGuard(stateDir: string, o?: Readonly<{
    arch?: string;
    candidates?: readonly string[];
}>): PrebuiltGuard;
/** Before every exec: does the guard file still hold the verified bytes? null when it does, else why not. */
export declare function nameGuardUnchanged(binary: string, digest: string): string | null;
