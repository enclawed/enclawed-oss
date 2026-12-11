import fs from "node:fs";
import { IMPLICIT_EXEC_CACHES, VENV_PACKAGE_PAIRS } from "./exec-caches.js";
/**
 * The names the name guard protects in a contained run: the engine's single
 * list of what configures what runs later (EXEC_CONFIG_NAMES), with the
 * containment's own, less two kinds of name a contained run must still write:
 * .git (git writes its objects, refs and index there; its hooks, config and
 * info stay protected, EXEC_CONFIG_PAIRS) and package.json, with the .pth
 * files of site directories (package installs write them).
 */
export declare function guardedNames(): Readonly<{
    dirs: string[];
    files: string[];
    pairs: [string, string][];
    suffixes: string[];
    affixes: [string, string][];
}>;
export { IMPLICIT_EXEC_CACHES, VENV_PACKAGE_PAIRS };
/** Dependency trees nobody reads as configuration: names inside them are not refused. */
export declare const NAME_GUARD_EXEMPT: string[];
export type NameGuardAvailability = Readonly<{
    ok: true;
    binary: string;
    sha256: string;
}> | Readonly<{
    ok: false;
    reason: string;
}>;
/** The digest a guard binary had when this process made it ready (null: not one of ours). */
export declare function nameGuardDigest(binary: string): string | null;
/**
 * Can the guard get its seccomp listener on this host? Probed once per binary (cached).
 * Fails closed: anything but the shim's byte is "no".
 */
export declare function nameGuardListener(binary: string): Readonly<{
    ok: true;
}> | Readonly<{
    ok: false;
    reason: string;
}>;
/** For tests: forget the listener probes. */
export declare function resetNameGuardListenerForTest(): void;
/**
 * The guard binary: the prebuilt static one (../prebuilt/name-guard.ts,
 * checked against the digest recorded at build time) when it was built from
 * this very source; else built once per process from the shipped source
 * into Enclawed's state directory (a fresh name each time, so nothing
 * another process left there is ever run). Before every exec the caller
 * checks the file still has the digest returned here (nameGuardUnchanged).
 */
export declare function ensureNameGuard(stateDir: string): NameGuardAvailability;
/** The supervisor's policy file: read-write roots, operator exceptions and the names refused. */
export declare function nameGuardConfig(rwRoots: readonly string[], writable: readonly string[], gitExes?: readonly string[], approvals?: string | null, realPrograms?: readonly Readonly<{
    view: string;
    host: string;
}>[], readPins?: readonly Readonly<{
    path: string;
    sha256: string;
}>[], gitWritable?: boolean, kind?: "mcp-server" | "project-script" | "package-install" | null, modeChanges?: readonly string[], o?: Readonly<{
    build?: boolean;
    /** Removing or renaming away what existed before the run is refused (a run of read interpreter code). */
    provenance?: boolean;
    /** The project's secret files (the run's masks): no link to one, no second name for one. */
    secretFiles?: readonly string[];
    execPins?: readonly string[];
    protectPaths?: readonly string[];
    outputDirs?: readonly string[];
    newRoots?: readonly string[];
    /** Files there before the run the line deletes, as Enclawed decided them (provenance lets only these go). */
    deletes?: readonly string[];
}>): string;
/**
 * What a contained build's name guard refuses besides guardedNames(): every
 * path inside a .git directory (hooks of submodules and worktrees, config,
 * objects and refs: a build changes no repository), package.json (its
 * scripts run at the next install, on the host) and every .pth file (Python
 * runs a site directory's .pth import lines at each start; a build writes
 * none). Coarser than the engine's own rules on purpose: unread code gets
 * the strictest form.
 */
export declare const BUILD_GUARDED_NAMES: {
    readonly dirs: readonly [".git"];
    readonly files: readonly ["package.json"];
    readonly suffixes: readonly [".pth"];
};
/** Identity of an inode as the journal records it. */
export declare function inodeKey(st: fs.BigIntStats): string;
/**
 * Every inode the contained process created or opened for writing, from the
 * journal (written by the supervisor before each call returns, so after the
 * sandbox is frozen it is complete).
 */
export declare function readJournal(file: string): Set<string>;
