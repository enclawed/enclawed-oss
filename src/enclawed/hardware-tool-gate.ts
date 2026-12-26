// enclawed: the hardware halt and the audit gate of the gateway agent tool path (see
// ./agent-tool-guard.ts, which re-exports it), kept in a leaf module so the
// adapter kit's rules can use it without importing the gateway's tool guard.

import {
  hardwareRootHealth,
  hardwareRootInfo,
  hardwareRootPresent,
  hardwareRootRequired,
} from "./hardware-root/index.js";
import { getRuntime } from "./runtime.js";

export type ToolCallGuardContext = Readonly<{
  agentId?: string;
  sessionKey?: string;
  toolCallId?: string;
}>;

export type HardwareHaltCode =
  | "hardware-dirty"
  | "hardware-unavailable"
  | "hardware-required-missing";

export type HardwareGateDecision =
  | { allowed: true }
  | { allowed: false; code: HardwareHaltCode; reason: string };

export function auditAppend(type: string, actor: string | undefined, payload: unknown): void {
  const runtime = getRuntime();
  if (!runtime) {
    return;
  }
  // A failure is latched (and reported once) by the logger itself; the gated
  // paths below refuse while it is latched, so nothing is lost silently.
  runtime.audit.append({ type, actor: actor ?? "process", level: null, payload }).catch(() => {});
}

export type AuditGateDecision = { allowed: true } | { allowed: false; reason: string };

/**
 * Enclaved flavor: refuse a tool call while the audit log cannot record it.
 * Waits for pending records, so a decision just appended is known to be
 * durable (or known to have failed) before the call runs. Open flavor: never
 * blocks (the logger still reports the failure on stderr).
 */
export async function checkAuditLogForToolCall(): Promise<AuditGateDecision> {
  const runtime = getRuntime();
  if (!runtime || runtime.flavor !== "enclaved") {
    return { allowed: true };
  }
  await runtime.audit.flush?.();
  const failure = runtime.audit.failure;
  if (failure) {
    return {
      allowed: false,
      reason: `the audit log cannot be written (${failure.message}); refusing until it is fixed and enclawed restarts`,
    };
  }
  return { allowed: true };
}

/**
 * Refuse a tool call while the hardware root is not CLEAN. Synchronous and
 * O(1): only cached state is read.
 */
export function checkHardwareRootForToolCall(
  toolName: string,
  ctx: ToolCallGuardContext = {},
): HardwareGateDecision {
  let decision: HardwareGateDecision;
  if (hardwareRootPresent()) {
    const health = hardwareRootHealth();
    if (health.status === "CLEAN") {
      return { allowed: true };
    }
    decision = {
      allowed: false,
      code: health.status === "DIRTY" ? "hardware-dirty" : "hardware-unavailable",
      reason: `hardware root ${health.status}: ${health.reason}`,
    };
  } else if (hardwareRootRequired()) {
    decision = {
      allowed: false,
      code: "hardware-required-missing",
      reason: "ENCLAWEDER_ROOT=required but no Enclaweder is bound",
    };
  } else {
    // Software-only deployment: nothing to enforce here.
    return { allowed: true };
  }
  auditAppend("tool.hardware.halt", ctx.agentId, {
    tool: toolName,
    toolCallId: ctx.toolCallId ?? null,
    sessionKey: ctx.sessionKey ?? null,
    code: decision.code,
    reason: decision.reason,
    hardwareRoot: hardwareRootInfo(),
  });
  return decision;
}
