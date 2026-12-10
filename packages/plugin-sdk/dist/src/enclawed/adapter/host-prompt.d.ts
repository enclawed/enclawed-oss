import type { HistoryStore } from "../history-store.js";
import { type HostModeOrder } from "./host-modes.js";
import type { Decision, PreActionEvent, ReasonCode } from "./types.js";
/**
 * What the host's own permission check allows by itself, in some mode a
 * person can switch to while its prompt is open (host data the adapter
 * declares; every list errs on the side of "can").
 */
export type HostSelfApproval = Readonly<{
    /** Host modes in which a pending ask waits for the person's answer. */
    personModes: readonly string[];
    /**
     * The order of the host's modes (the same data as the mode binding's,
     * LaunchContext.modeOrder): a declared person mode counts only when it is
     * the narrowest rank in which the host prompts, never the plan mode
     * (isPersonHeldMode).
     */
    modeOrder?: HostModeOrder | null;
    /**
     * Action kinds (other than shell, fetch and mcp, decided below) whose calls
     * the host may allow by itself in any mode, a person-held one included,
     * whatever their input.
     */
    kinds: readonly PreActionEvent["kind"][];
    /**
     * Action kinds the host allows by itself only in a mode that is not
     * person-held (for example file edits in a mode that accepts edits): a call that then
     * ran in a person-held mode was answered by the person. A kind in neither
     * list is one the host always asks about.
     */
    otherModeKinds: readonly PreActionEvent["kind"][];
    /**
     * Shell commands the host may allow by itself, as word prefixes ("rm",
     * "git log"). A command line is the host's to allow only when every simple
     * command in it starts with one of them (the host allows a compound command
     * only when it allows each part).
     */
    shellPrefixes: readonly string[];
    /** Shell dialects whose commands the host may allow by itself, whatever they are. */
    shellDialects: readonly ("posix" | "powershell")[];
    /** Hosts ("docs.python.org") or host/path prefixes ("go.dev/doc") the host fetches without asking. */
    fetchHosts: readonly string[];
    /**
     * Host tool names its allow rules name ("*": rules the adapter cannot see
     * may name any tool), and prefixes that name a group of tools (an MCP
     * server's tools).
     */
    ruleTools: readonly string[];
    ruleToolPrefixes: readonly string[];
}>;
export type HostPromptGuard = Readonly<{
    /** One directory per host session (created 0700): the grants and the hold. */
    dir: string;
    /** Where a write that ran without the person's answer is kept before the file is put back. */
    quarantineDir: string;
    host: HostSelfApproval;
    /** Why something other than the person may answer the host's prompt; null when only the person can. */
    promptAnswerer: string | null;
}>;
type TargetRecord = Readonly<{
    path: string;
    prior: "absent" | "content";
    snapshot: string | null;
}>;
/**
 * When the host's own permission check may allow this call by itself:
 * "never"; only in a mode that is not person-held ("other-mode", which the
 * mode the call ran in reveals afterwards); or in "any-mode" (an allow rule,
 * a read-only command, a preapproved host: no mode reveals it). Errs on the
 * wider answer.
 */
export declare function hostSelfApproval(event: PreActionEvent, h: HostSelfApproval): "never" | "other-mode" | "any-mode";
/** Could the host's own permission check allow this call by itself, in some mode? */
export declare function hostMaySelfApprove(event: PreActionEvent, h: HostSelfApproval): boolean;
/** The targets to put back if the write ran without the person's answer, or null (not revertible). */
export declare function revertibleTargets(event: PreActionEvent, d: Decision): readonly TargetRecord[] | null;
export type HostPromptAsk = Readonly<{
    answer: "ask";
    selfApprovable: boolean;
}> | Readonly<{
    answer: "deny";
    code: ReasonCode;
    reason: string;
    selfApprovable: boolean;
}>;
/**
 * The kit decided "ask" and only the host's prompt can ask: ask there (the
 * grant is written), or deny with why.
 */
export declare function askAtHostPrompt(g: HostPromptGuard, event: PreActionEvent, d: Decision, digest: string, now?: () => number): HostPromptAsk;
export type HostPromptCompletion = Readonly<{
    ok: true;
    selfApprovable: boolean;
}> | Readonly<{
    ok: false;
    code: "approval-not-from-person";
    reason: string;
    /** Files put back from their snapshot (or removed: they did not exist before). */
    reverted: readonly string[];
    /** Where each written file was kept before it was put back. */
    quarantined: readonly {
        path: string;
        to: string;
    }[];
    /** Files that could not be put back, and why. */
    failures: readonly {
        path: string;
        error: string;
    }[];
}>;
/**
 * The host ran a call (its post-tool event): spend the call's grant. A call
 * the host could approve by itself must have run in a person-held mode, with
 * the input that was asked; otherwise its writes are quarantined and put
 * back from their snapshots, and the host session is held. `null`: nothing
 * was asked at the host's prompt for this call.
 */
export declare function completeHostPromptAsk(g: HostPromptGuard, call: Readonly<{
    callId: string | null;
    /** The host's mode when it ran the call. */
    hostMode: string | null;
    /** Digest of the input that ran (inputDigest). */
    digest: string;
    store: Pick<HistoryStore, "readVerified">;
    now?: () => number;
}>): Promise<HostPromptCompletion | null>;
/** Why the host session is held (a call ran without the person's answer), or null. An unreadable hold holds. */
export declare function hostPromptHold(g: HostPromptGuard): string | null;
export {};
