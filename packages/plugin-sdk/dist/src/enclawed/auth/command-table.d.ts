import type { AuthPurpose } from "./gate.js";
export type GateEntry = {
    path: readonly string[];
    purpose: AuthPurpose;
    when?: (argv: string[]) => boolean;
};
export declare const GATED_COMMANDS: readonly GateEntry[];
/** The purpose a command needs the second factor for, or null when it is not gated. */
export declare function gatedPurposeForCommand(commandPath: readonly string[], argv?: string[]): AuthPurpose | null;
/**
 * True when this invocation starts a session (the table's "session-start" entries), the only
 * kind of command that binds the hardware root. Help, version, status and every other read-only
 * or configuration command never opens the Enclaweder and never writes its latch state: running
 * `enclawed auth --help` once bound the founder's real device and wrote its latch.
 */
export declare function invocationStartsSession(argv: string[], commandPath: readonly string[]): boolean;
