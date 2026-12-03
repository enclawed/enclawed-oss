import type { Decision } from "./adapter/types.js";
import { type FsWriteTarget, type SandboxTarget } from "./fs-reversibility.js";
import type { HistoryStore } from "./history-store.js";
import type { Policy } from "./policy.js";
export type GatewayFsWriteParams = Readonly<{
    tool: string;
    targets: readonly FsWriteTarget[];
    fsRoot?: string;
    sandbox?: SandboxTarget;
    policy: Policy;
    agentId?: string;
    sessionKey?: string;
    toolCallId?: string;
    /** Tests: the history store and the gateway temp dir override. */
    store?: HistoryStore;
    gatewayTmpDir?: string | null;
}>;
/**
 * The file-write decision for one gateway call, or null when no target maps
 * to a host path (sandbox-only writes: the history alone decides).
 */
export declare function decideGatewayFsWrite(p: GatewayFsWriteParams): Promise<Decision | null>;
