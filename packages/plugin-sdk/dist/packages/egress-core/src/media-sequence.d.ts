import { type MediaExemptionSubject } from "./media-exemption.js";
export type MediaBatchItem = MediaExemptionSubject;
/**
 * Reorder a batch of media items into a canonical, attacker-independent
 * order. Items the host's exemption check accepts keep their relative order
 * (and are emitted first --- they are the trusted stream); every other item
 * is sorted by content hash so the order is a function of the bytes, not the
 * attacker.
 */
export declare function canonicalMediaOrder(batch: readonly MediaBatchItem[]): MediaBatchItem[];
