import { ApprovalGrantLedger } from "../approval-binding.js";
import type { ContainmentEvent } from "../containment/index.js";
import { type HostModeOrder } from "./host-modes.js";
export type RepoConfigChange = Readonly<{
    path: string;
    sha256: string;
    blob?: string;
    /** checked-out, conflicted (git's own merge with markers), git-config (.git/config saved by git), resolved (a person's approved write). */
    state?: "checked-out" | "conflicted" | "git-config" | "resolved";
    /** git-config: the entries git added (none can run or load anything). */
    added?: readonly string[];
}>;
export type RepoConfigHoldState = Readonly<{
    reason: "repo-config-changed" | "repo-config-refused";
    since: number;
    paths: readonly RepoConfigChange[];
    /** Why re-admission did not pass (the hold stays). */
    refusals?: readonly string[];
}>;
export interface HoldStore {
    get(): RepoConfigHoldState | null | Promise<RepoConfigHoldState | null>;
    set(s: RepoConfigHoldState | null): void | Promise<void>;
}
export declare function memoryHoldStore(): HoldStore;
/** A hold kept in one file of the session directory (mode 0600). A file that cannot be read is a hold. */
export declare function fileHoldStore(file: string): HoldStore;
/** The adapter's repository admission, re-run over the host's files (the kit's launch rules). */
export type RepoConfigAdmission = (paths: readonly string[]) => Promise<Readonly<{
    ok: true;
} | {
    ok: false;
    refusals: readonly string[];
}>>;
export type RepoConfigOutcome = Readonly<{
    action: "none";
}> | Readonly<{
    action: "resumed";
    paths: readonly string[];
    /** .git/config entries git added (for the audit log). */
    gitConfigAdded?: readonly string[];
}> | Readonly<{
    action: "held";
    code: "repo-config-digest-mismatch" | "repo-config-conflicted" | "repo-config-inadmissible";
    refusals: readonly string[];
    paths: readonly string[];
}> | Readonly<{
    action: "stopped";
    code: "repo-config-refused";
    paths: readonly string[];
}>;
/**
 * Handle a containment event for the session's repository configuration.
 * Returns what happened; the hold store says what every later decision sees.
 */
export declare function handleRepoConfigEvent(event: ContainmentEvent, o: Readonly<{
    hold: HoldStore;
    admit: RepoConfigAdmission;
    /** Inadmissible files: revert or quarantine them per the adapter's policy. */
    onInadmissible?: (paths: readonly string[], refusals: readonly string[]) => void | Promise<void>;
    now?: () => number;
}>): Promise<RepoConfigOutcome>;
/**
 * A person resolves a conflicted repository-configuration file: the adapter's
 * approval UI asks (`ask`), the grant is issued, approved and spent through
 * the framework's ApprovalGrantLedger (single use, bound to this path and to
 * the file as it is when asked), and only then is the containment told to let
 * the contained process write it (`approveWrite`, the containment's
 * approveRepoConfigWrite). The write is reported again as "resolved" and
 * admitted like any other change.
 */
export declare function approveConflictResolution(o: Readonly<{
    path: string;
    ledger: ApprovalGrantLedger;
    ask: (question: string) => Promise<boolean>;
    approveWrite: (path: string) => void | boolean;
    ttlMs?: number;
}>): Promise<Readonly<{
    ok: true;
} | {
    ok: false;
    code: string;
    reason: string;
}>>;
/** Why the session is held, for a denial (null when it is not). */
export declare function repoConfigHoldReason(hold: HoldStore | null | undefined): Promise<string | null>;
/** A file-backed ApprovalGrantLedger and the call each grant was issued for. */
/**
 * Where the grants live, and what the host's prompt guarantees (host data
 * the adapter declares): the host modes in which an ask reaches a person and
 * the host does not approve it by itself (`personModes`; in another mode, a
 * mode switch while the prompt is open lets the host re-check and approve the
 * pending call). The conflict write is asked only in such a mode, and its
 * grant is spent only when the host ran the call in such a mode.
 */
export type ConflictGrants = Readonly<{
    file: string;
    personModes: readonly string[];
    /** The order of the host's modes: a declared person mode counts only when it is the narrowest prompting rank (isPersonHeldMode). */
    modeOrder?: HostModeOrder | null;
}>;
export type ConflictWriteCall = Readonly<{
    callId: string | null;
    /** Absolute paths the call writes. */
    writes: readonly string[];
    /** A person answers the host's prompt in this session. */
    person: boolean;
    /** The host's mode word for this call (ConflictGrants.personModes). */
    hostMode?: string | null;
}>;
/**
 * Is this call the write that resolves a held conflict? Returns the question
 * for the host's prompt (the grant is issued), or why not (null: not a write
 * of a conflicted file at all, and the hold's denial stands).
 */
export declare function askConflictResolution(hold: HoldStore, grants: ConflictGrants, call: ConflictWriteCall, o?: Readonly<{
    now?: () => number;
}>): Promise<Readonly<{
    ask: true;
    question: string;
} | {
    ask: false;
    reason: string;
}> | null>;
/**
 * The host ran the call a conflict question was asked for (its post-tool
 * event): spend the grant, then admit the file as it is now. `null`: this
 * call had no grant (nothing happens).
 */
export declare function completeConflictResolution(o: Readonly<{
    hold: HoldStore;
    grants: ConflictGrants;
    callId: string | null;
    /** The host's mode word when it ran the call (its post-tool event). */
    hostMode: string | null;
    admit: RepoConfigAdmission;
    onInadmissible?: (paths: readonly string[], refusals: readonly string[]) => void | Promise<void>;
    now?: () => number;
}>): Promise<RepoConfigOutcome | Readonly<{
    action: "refused";
    code: string;
    reason: string;
}> | null>;
