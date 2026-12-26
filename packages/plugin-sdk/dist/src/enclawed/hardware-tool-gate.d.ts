export type ToolCallGuardContext = Readonly<{
    agentId?: string;
    sessionKey?: string;
    toolCallId?: string;
}>;
export type HardwareHaltCode = "hardware-dirty" | "hardware-unavailable" | "hardware-required-missing";
export type HardwareGateDecision = {
    allowed: true;
} | {
    allowed: false;
    code: HardwareHaltCode;
    reason: string;
};
export declare function auditAppend(type: string, actor: string | undefined, payload: unknown): void;
export type AuditGateDecision = {
    allowed: true;
} | {
    allowed: false;
    reason: string;
};
/**
 * Enclaved flavor: refuse a tool call while the audit log cannot record it.
 * Waits for pending records, so a decision just appended is known to be
 * durable (or known to have failed) before the call runs. Open flavor: never
 * blocks (the logger still reports the failure on stderr).
 */
export declare function checkAuditLogForToolCall(): Promise<AuditGateDecision>;
/**
 * Refuse a tool call while the hardware root is not CLEAN. Synchronous and
 * O(1): only cached state is read.
 */
export declare function checkHardwareRootForToolCall(toolName: string, ctx?: ToolCallGuardContext): HardwareGateDecision;
