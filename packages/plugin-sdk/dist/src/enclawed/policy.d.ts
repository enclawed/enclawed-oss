import { type Label } from "./classification.js";
export type Decision = {
    allowed: true;
} | {
    allowed: false;
    reason: string;
};
/**
 * Network access for the commands a model asks Enclawed to run (the exec
 * tool). "none": they run in a network cage and every attempt to connect is
 * blocked, recorded and reported. "host": they share the host's network.
 */
export type CommandNetwork = "none" | "host";
/**
 * Write history for agent file tools (enclaved flavor). A write whose prior
 * content is kept here is reversible and runs without asking a person; a
 * write opted out of history, or one that would exceed these caps, is
 * irreversible and waits for approval.
 */
export type HistoryPolicy = Readonly<{
    /** Largest single prior-content snapshot kept, in bytes. */
    maxFileBytes: number;
    /** Total bytes the history store may hold. */
    maxTotalBytes: number;
    /**
     * What a snapshot past maxTotalBytes does (the person's choice):
     *   "extend" (default): the store grows past it while the filesystem it is
     *     on stays at or under 80% used (HISTORY_EXTEND_DISK_FRACTION);
     *   "erase": the oldest history is erased until the snapshot fits;
     *   "ask": refused with fs:history-full, and the person chooses (in
     *     Enclawed Code: erase, raise the limit, or writes without a copy).
     */
    whenFull?: HistoryWhenFull;
    /** Snapshots older than this are pruned. */
    maxAgeDays: number;
    /** Absolute paths or globs (`*`, `**`) whose writes keep no history. */
    noHistoryPaths: readonly string[];
    /** Tool ids whose writes keep no history. */
    noHistoryTools: ReadonlySet<string>;
}>;
export type HistoryWhenFull = "extend" | "erase" | "ask";
export declare const HISTORY_WHEN_FULL: readonly HistoryWhenFull[];
/** "extend" grows the store only while its filesystem stays at or under this fraction used. */
export declare const HISTORY_EXTEND_DISK_FRACTION = 0.8;
/**
 * Bounds on history.maxAgeDays (settings audit #1). The floor keeps every
 * restore point for at least a week, far longer than any pending write needs
 * it, and the history store applies it again when it prunes.
 */
export declare const HISTORY_MIN_AGE_DAYS = 7;
export declare const HISTORY_MAX_AGE_DAYS = 365;
export declare const DEFAULT_HISTORY_POLICY: HistoryPolicy;
export type Policy = Readonly<{
    enforceAllowlists: boolean;
    allowedChannels: ReadonlySet<string>;
    allowedProviders: ReadonlySet<string>;
    allowedTools: ReadonlySet<string>;
    allowedHosts: ReadonlySet<string>;
    commandNetwork: CommandNetwork;
    /**
     * Irreversible agent tools (canonical tool ids) the operator pre-approves,
     * so the enclaved flavor runs them without asking a person each time.
     * Empty by default: every irreversible call waits for approval.
     */
    preApprovedIrreversibleTools: ReadonlySet<string>;
    /**
     * Absolute directories where agent writes need no history (scratch), in
     * addition to the gateway's own temp directory.
     */
    scratchPaths: readonly string[];
    history: HistoryPolicy;
    maxOutputClearance: Label;
    defaultDataLabel: Label;
    /** Hardware-root settings. */
    hardwareRoot: HardwareRootPolicy;
}>;
/**
 * operatorKeyOnHost: "refuse" (default): an operator-quorum command refuses while an operator
 * private key is on this host, and operators sign elsewhere (offline signer, pasted signature).
 * "allow": a key file may be given to the command, which signs the device's live challenge
 * itself; a key found on the host is reported as a warning naming its path.
 */
export type HardwareRootPolicy = Readonly<{
    operatorKeyOnHost: "refuse" | "allow";
}>;
export declare function createPolicy(input: {
    enforceAllowlists?: boolean;
    allowedChannels?: Iterable<string>;
    allowedProviders?: Iterable<string>;
    allowedTools?: Iterable<string>;
    allowedHosts?: Iterable<string>;
    commandNetwork?: CommandNetwork;
    preApprovedIrreversibleTools?: Iterable<string>;
    scratchPaths?: Iterable<string>;
    history?: Partial<{
        maxFileBytes: number;
        maxTotalBytes: number;
        whenFull: HistoryWhenFull;
        maxAgeDays: number;
        noHistoryPaths: Iterable<string>;
        noHistoryTools: Iterable<string>;
    }>;
    maxOutputClearance: Label;
    defaultDataLabel: Label;
    hardwareRoot?: Partial<HardwareRootPolicy>;
}): Policy;
export declare function checkChannel(policy: Policy, id: string): Decision;
export declare function checkProvider(policy: Policy, id: string): Decision;
export declare function checkTool(policy: Policy, id: string): Decision;
export declare function defaultEnclavedPolicy(opts?: {
    localModelProviderId?: string;
    controlChannelId?: string;
}): Policy;
export declare function defaultOpenPolicy(): Policy;
export declare const defaultClassifiedPolicy: typeof defaultEnclavedPolicy;
