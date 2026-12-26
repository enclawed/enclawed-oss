import { type FsProbe } from "./fs-probe.js";
import { type SecretScanCache } from "./secret-scan-cache.js";
export type BuildRead = Readonly<{
    ok: true;
    /** The build tool (its name as the line gives it). */
    tool: string;
    /**
     * Directories the tool writes its outputs into (absolute, as named),
     * each with what marks it as that tool's build tree. History may leave
     * their files git does not track out of the snapshot when they are a
     * build tree already (or do not exist yet): regenerable outputs.
     */
    outputs: readonly Readonly<{
        dir: string;
        marker: readonly string[];
    }>[];
}> | Readonly<{
    ok: false;
    why: string;
}>;
/** The build tools a line may run as a contained build. */
export declare const BUILD_TOOLS: ReadonlySet<string>;
type Ctx = Readonly<{
    cwd: string;
    projectDir: string;
    realpathNearest: (p: string) => string;
    /** The session's scratch directories a build may write in (mounted read-write in its view). */
    scratch?: readonly string[];
}>;
/** The program the containment runs for `name`: a system program, never one in the project or a home. */
export declare function systemBuildProgram(name: string): string | null;
/**
 * Is this simple command a contained build? `prog` is the program word (no
 * path), `args` its arguments, `cwd` where it runs. Never throws.
 */
export declare function readBuildCommand(prog: string, args: readonly string[], ctx: Ctx): BuildRead;
/**
 * The largest file the walk for a contained run's hidden files reads whole (once per file
 * content: verdicts are remembered by the file's identity). Larger ones are hidden unread.
 */
export declare const MASK_READ_MAX: bigint;
export declare function projectSecretMasks(projectDir: string, home: string | null, probe: Pick<FsProbe, "realpathNearest">, o?: Readonly<{
    maxEntries?: number;
    cache?: SecretScanCache | null;
    first?: ReadonlySet<string>;
}>): {
    ok: true;
    masks: string[];
    hardLinked: boolean;
    unread: string[];
} | {
    ok: false;
    why: string;
};
export {};
