import type { EgressStageContext } from "./types.js";
type SegmentContext = Pick<EgressStageContext, "segmentBoundary">;
/** Apply `fn` to each segment of `content` (or to the whole of it when unsegmented). */
export declare function mapSegments(content: string, ctx: SegmentContext, fn: (segment: string) => string): string;
/** Async `mapSegments`; segments are processed one at a time, in order. */
export declare function mapSegmentsAsync(content: string, ctx: SegmentContext, fn: (segment: string) => Promise<string>): Promise<string>;
export {};
