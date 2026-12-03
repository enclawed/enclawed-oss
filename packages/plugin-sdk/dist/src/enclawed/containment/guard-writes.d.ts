import { type ConfigEntry } from "./git-config-check.js";
type Emit = (e: Record<string, unknown> & {
    type: string;
}) => void;
export type ChangedPath = Readonly<{
    path: string;
    state: "checked-out" | "conflicted" | "git-config" | "resolved";
    sha256: string | null;
    blob?: string;
    added?: readonly ConfigEntry[];
}>;
export declare function createGuardWriteChecker(o: {
    journal: string;
    quarantineDir: string;
    /** .git/config files of the read-write roots, read before anything ran. */
    configs: readonly string[];
    /** The work trees whose index and refs are recorded before anything ran (repo-config.ts PriorRepo). */
    repos?: readonly string[];
    emit: Emit;
    /** Called once when a check fails: the run must stop. */
    refuse: () => void;
}): {
    /** Check what exited processes wrote (`all`: every process is gone). */
    check(all: boolean): void;
    /** Every path an exception let through so far (the host-change watch leaves them to this checker). */
    excepted(): Set<string>;
};
/** The .git/config files of the read-write roots. */
export declare function rootConfigs(roots: readonly string[]): string[];
export {};
