import type { AudioPayload, ImagePayload } from "./media.js";
export type MediaExemptionSubject = {
    kind: "image";
    payload: ImagePayload;
} | {
    kind: "audio";
    payload: AudioPayload;
};
/**
 * Returns true only when the payload is known-legitimate and may skip
 * scrambling. Must be pure and fast; it runs on every media egress.
 */
export type MediaExemptionCheck = (subject: MediaExemptionSubject) => boolean;
/** Install the host's media-exemption check. Replaces any previous check. */
export declare function setMediaExemptionCheck(check: MediaExemptionCheck): void;
/** Whether a host media-exemption check is installed. */
export declare function hasMediaExemptionCheck(): boolean;
/**
 * Whether a payload is exempt from media scrambling. False when no check is
 * installed, and false when the check throws (fail-secure: scramble).
 */
export declare function isMediaExempt(subject: MediaExemptionSubject): boolean;
/** Test-only: remove the installed check. */
export declare function resetMediaExemption(): void;
