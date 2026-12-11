import { type AuditBuffer } from "./audit.js";
import { type EgressConfig } from "./config.js";
import type { EgressSink, EgressStage, PipelineResult } from "./types.js";
export type EgressRunnerOptions = {
    /** Posture and ledger sizing; falls back to the staged defaults. */
    config?: Partial<EgressConfig>;
    /** Fixed stage list. When omitted the runner drains the shared registry per call. */
    stages?: readonly EgressStage[];
    /** Injectable clock. */
    now?: () => number;
};
export type EgressRunner = {
    (content: string, sink: EgressSink, metadata?: Record<string, unknown>): Promise<PipelineResult>;
    audit: AuditBuffer;
    config: EgressConfig;
};
export declare function createEgressRunner(options?: EgressRunnerOptions): EgressRunner;
