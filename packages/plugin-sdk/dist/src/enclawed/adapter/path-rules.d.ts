import { type ProtectedSet } from "./fs-probe.js";
import { pathWords } from "./fs-probe.js";
import { type Ctx } from "./rule-kit.js";
import { type Decision, type ReasonCode } from "./types.js";
type SecretHit = {
    secret: string;
    how: string;
};
export declare function meetsSecret(ctx: Ctx, abs: string, secrets: readonly string[], ancestorsToo: boolean): SecretHit | null;
export { pathWords };
export declare function commandNamesSecret(ctx: Ctx, command: string, secrets: readonly string[]): string | null;
/** A protected path a command names, literally or by a word that resolves (symlink, hard link) onto it. */
export declare function commandNamesProtected(ctx: Ctx, command: string, prot: ProtectedSet): string | null;
/** True when this session's history records that the file did not exist before an earlier write by this session. */
export declare function createdThisSession(ctx: Ctx, realPath: string): Promise<boolean>;
/**
 * Overwriting an existing file that git does not track: its only other copy
 * would be Enclawed's own snapshot, so the write is irreversible and waits
 * for a person. Allowed without one: a file git ignores (regenerable build
 * output; credential files excepted), a file under an operator's
 * overwritablePaths entry, a file this session itself created, a file outside
 * any git work tree. git missing or failing asks (fail closed).
 */
export declare function untrackedOverwrite(ctx: Ctx, realPath: string | null): Promise<{
    code: ReasonCode;
    what: string;
} | null>;
/**
 * A write that creates a file (nothing exists at the name, no link either)
 * inside the session's own temporary directory (inSessionTmp). Exec-config,
 * protected and linked targets were decided before this is asked.
 */
export declare function newTempFile(ctx: Ctx, abs: string | null, real: string | null, secrets: readonly string[]): boolean;
/**
 * A directory inside the session's own temporary directory (existing or to be
 * made; inSessionTmp): making it changes nothing that was there.
 */
export declare function tempScratchDir(ctx: Ctx, abs: string, secrets: readonly string[]): boolean;
/**
 * Enclawed's own roots (../enclawed-owned-roots.ts) as a protected set, one
 * object per list so the probe's inode index is built once.
 */
export declare function enclawedOwnedSet(): ProtectedSet;
/** A file an `.envrc` in its directory or above it (up to `root`) loads. */
export declare function loadedByEnvrc(root: string, abs: string): boolean;
/**
 * A file of an agent plugin package inside the project: below a directory that
 * holds a plugin manifest directory (.claude-plugin, or another host's
 * .<host>-plugin), every file loads into the agent when the plugin is used
 * (its hooks, monitors, output styles, skills, commands, agents, MCP and
 * language-server lists), so each is exec-config.
 */
export declare function loadedByAgentPlugin(root: string, abs: string): boolean;
/**
 * Is `abs` the file a yarn configuration of the project names to run in place
 * of yarn (yarnPath, yarn-path)? The configurations yarn reads from the
 * working directory and from the file's own directory, up to the project.
 */
export declare function namedByYarnrc(root: string, abs: string, cwd: string): boolean;
/** Write events of a line that runs contained: rule B is the name guard's to enforce there. */
export declare const GUARD_ENFORCED: WeakSet<object>;
/**
 * Write targets the engine itself made for an append (`>>`, `tee -a`): the
 * file is opened for appending, so none of its existing bytes can be lost.
 * Only engine code can mark one (a host's event cannot carry the mark).
 */
export declare const APPEND_ONLY: WeakSet<object>;
/** A write target for a shell redirection or tee, marked when it appends. */
export declare function redirectTarget(p: string, append: boolean): {
    path: string;
    op: "write" | "edit";
};
export declare function decideFsWrite(ctx: Ctx): Promise<Decision>;
