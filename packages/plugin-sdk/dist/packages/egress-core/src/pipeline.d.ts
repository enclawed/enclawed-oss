import type { CapacityLedger, EgressMode, EgressSink, EgressStage, Finding, PipelineResult } from "./types.js";
export type PipelineBase = {
    sink: EgressSink;
    metadata?: Record<string, unknown>;
    ledger: CapacityLedger;
    now: () => number;
    /** See `EgressStageContext.segmentBoundary`. */
    segmentBoundary?: string;
};
export type PipelineOptions = {
    /** Resolve the effective mode for a stage id. */
    modeFor: (stageId: string) => EgressMode;
    /** Optional external audit sink (in addition to the returned findings). */
    audit?: (finding: Finding) => void;
};
export declare function runEgressPipeline(content: string, stages: readonly EgressStage[], base: PipelineBase, opts: PipelineOptions): Promise<PipelineResult>;
