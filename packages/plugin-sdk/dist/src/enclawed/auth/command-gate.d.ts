import { type AuthContext, type SecondFactorResult } from "./gate.js";
export { GATED_COMMANDS, gatedPurposeForCommand } from "./command-table.js";
/**
 * Enforce the second factor for a CLI command. Resolves with null for an
 * ungated command, or with the proof; throws SecondFactorError when refused.
 */
export declare function enforceCommandSecondFactor(commandPath: readonly string[], argv: string[], ctx?: AuthContext): Promise<SecondFactorResult | null>;
