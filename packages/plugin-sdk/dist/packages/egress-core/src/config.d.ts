import type { EgressMode } from "./types.js";
/** Canonical stage ids — also the per-stage config keys. */
export declare const STAGE_IDS: {
    readonly canonicalizer: "egress-canonicalizer";
    readonly taint: "egress-taint-tracker";
    readonly entropy: "egress-entropy-scanner";
    readonly replay: "egress-replay-sentinel";
    readonly noise: "egress-noise-injector";
    readonly scrambler: "egress-semantic-scrambler";
    readonly scramblerLlm: "egress-llm-scrambler";
    readonly timingScrambler: "egress-timing-scrambler";
    readonly behavioral: "egress-behavioral-invariants";
    readonly actionBatcher: "egress-action-batcher";
    readonly imageScrambler: "egress-image-scrambler";
    readonly audioScrambler: "egress-audio-scrambler";
    readonly mediaOrder: "egress-media-order";
};
/** Stage priorities — lower runs earlier. */
export declare const STAGE_PRIORITY: {
    readonly "egress-canonicalizer": 10;
    readonly "egress-taint-tracker": 20;
    readonly "egress-entropy-scanner": 30;
    readonly "egress-replay-sentinel": 35;
    readonly "egress-noise-injector": 40;
    readonly "egress-semantic-scrambler": 45;
    readonly "egress-llm-scrambler": 46;
    readonly "egress-timing-scrambler": 48;
    readonly "egress-behavioral-invariants": 50;
};
/** Default per-stage mode — encodes the staged-enforcement posture. */
export declare const DEFAULT_STAGE_MODES: Readonly<Record<string, EgressMode>>;
export type EgressStageConfig = {
    mode: EgressMode;
};
export type EgressConfig = {
    enabled: boolean;
    /** Per-sink capacity ledger sizing. */
    ledger: {
        capacityBits: number;
        refillBitsPerSec: number;
    };
    /** Per-stage overrides; falls back to DEFAULT_STAGE_MODES. */
    stages: Record<string, EgressStageConfig>;
};
export declare const defaultEgressConfig: EgressConfig;
/** Resolve the effective mode for a stage from config + defaults. */
export declare function resolveStageMode(config: EgressConfig, stageId: string): EgressMode;
/** Merge a partial (e.g. plugin) config over the defaults. */
export declare function mergeEgressConfig(partial?: Partial<EgressConfig>): EgressConfig;
