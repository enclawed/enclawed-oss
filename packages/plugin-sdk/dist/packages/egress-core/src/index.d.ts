export type { CapacityLedger, EgressDecision, EgressMode, EgressSink, EgressSinkKind, EgressStage, EgressStageContext, Finding, PipelineResult, } from "./types.js";
export { getEgressStages, registerEgressStage, resetEgressRegistry } from "./registry.js";
export { createCapacityLedger, createLedgerStore, type LedgerOptions } from "./ledger.js";
export { monotonicNow } from "./clock.js";
export { createAuditBuffer, type AuditBuffer, type AuditRecord } from "./audit.js";
export { DEFAULT_STAGE_MODES, STAGE_IDS, STAGE_PRIORITY, defaultEgressConfig, mergeEgressConfig, resolveStageMode, type EgressConfig, type EgressStageConfig, } from "./config.js";
export { runEgressPipeline, type PipelineBase, type PipelineOptions } from "./pipeline.js";
export { createEgressRunner, type EgressRunner, type EgressRunnerOptions } from "./runner.js";
export { emitOutbound, hasLlmCompleter, hasOutboundEmitter, llmComplete, resetEgressHostSeams, setLlmCompleter, setOutboundEmitter, type CoverTrafficMessage, type LlmCompleter, } from "./host-seams.js";
export { getMediaScramblers, registerMediaScrambler, resetMediaRegistry, type AudioPayload, type ImagePayload, type MediaKind, type MediaScrambler, } from "./media.js";
export { hashAudioPayload, hashImagePayload } from "./media-hash.js";
export { hasMediaExemptionCheck, isMediaExempt, resetMediaExemption, setMediaExemptionCheck, type MediaExemptionCheck, type MediaExemptionSubject, } from "./media-exemption.js";
export { canonicalMediaOrder, type MediaBatchItem } from "./media-sequence.js";
export { mediateMediaBatch, type MediaEgressOptions, type MediaEgressResult, } from "./media-egress.js";
export { createPluginConfigReader, type PluginConfigReader } from "./config-validation.js";
export { mapSegments, mapSegmentsAsync } from "./segments.js";
export { actionKey, canonicalActionEncoding, classifyActionIdempotency, currentToolReplayCall, getToolRequestClient, hasToolCapabilityClassifier, httpOrigin, isSafeHttpMethod, notifyToolRequestIssued, onToolRequestIssued, outboundGetUrl, requestToolIssueSlot, setToolCapabilityClassifier, setToolRequestClient, wireRequestUrl, type ActionIdempotency, type EgressAction, type ToolCapabilityClassifier, type ToolCapabilityInfo, type ToolIssueListener, type ToolReplayCall, type ToolReplayDirective, type ToolReplayOutcome, type ToolRequestCheck, type ToolRequestClient, } from "./action.js";
export { ACTION_BATCHER_STAGE_ID, DEFAULT_ACTION_BATCHER_OPTIONS, DEFAULT_BATCHED_TOOLS, PADDING_TOOL, REFRESH_DEFAULTS, createActionBatcher, getActionBatcher, registerActionBatcher, resetActionBatcher, resolveActionBatcherOptions, unmappedToolReason, type ActionBatcher, type ActionBatcherDeps, type ActionBatcherOptions, type ActionRelease, type ActionSubmission, type RecordedOutcome, type RefreshFn, type RefreshTuning, } from "./action-batcher.js";
export { createSeededRandomInt, deriveScopeSeed, setRefreshEntropySource, type RefreshEntropySource, } from "./refresh-entropy.js";
/** Shannon entropy (bits per symbol) of a string's code-unit distribution. */
export declare function shannonEntropyBits(text: string): number;
/** Rough covert-capacity estimate (bits) of a string: entropy × length. */
export declare function estimateCovertBits(text: string): number;
