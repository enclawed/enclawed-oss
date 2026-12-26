import { type MediaBatchItem } from "./media-sequence.js";
import { type MediaScrambler } from "./media.js";
import type { EgressMode, Finding } from "./types.js";
export type MediaEgressOptions = {
    /** Resolve the effective mode for a scrambler id or `STAGE_IDS.mediaOrder`. */
    modeFor: (stageId: string) => EgressMode;
    /** Optional external audit sink (in addition to the returned findings). */
    audit?: (finding: Finding) => void;
    /** Fixed scrambler list. When omitted the shared media registry is drained. */
    scramblers?: readonly MediaScrambler[];
};
export type MediaEgressResult<T extends MediaBatchItem> = {
    cancelled: true;
    reason: string;
    findings: Finding[];
} | {
    cancelled: false;
    /** The batch after enforcing scramblers and ordering, as new item objects. */
    items: T[];
    /** Whether any payload or the order changed. */
    changed: boolean;
    findings: Finding[];
};
/**
 * Scramble and canonically order one outbound media batch. Items are matched
 * by object identity across the ordering step, so callers may attach their
 * own fields (for example the original file name) to each item.
 */
export declare function mediateMediaBatch<T extends MediaBatchItem>(batch: readonly T[], opts: MediaEgressOptions): MediaEgressResult<T>;
