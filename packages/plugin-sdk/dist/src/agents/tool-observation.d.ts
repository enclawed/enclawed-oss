import type { SandboxTarget } from "../enclawed/fs-reversibility.js";
import type { ToolObservation } from "./tool-replay.js";
type Where = {
    fsRoot?: string;
    fsSandbox?: SandboxTarget;
};
/**
 * The observation declaration of a host tool, or undefined when the host
 * declares none (the batcher then refuses the tool if it is batched).
 */
export declare function hostToolObservation(toolName: string, where: Where): ((params: Record<string, unknown>) => Promise<ToolObservation | null>) | undefined;
export {};
