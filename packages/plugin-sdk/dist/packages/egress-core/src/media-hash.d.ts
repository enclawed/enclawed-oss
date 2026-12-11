import type { AudioPayload, ImagePayload } from "./media.js";
/** SHA-256 hex of the canonical bytes of an image payload (width, height, RGBA). */
export declare function hashImagePayload(image: Pick<ImagePayload, "width" | "height" | "rgba">): string;
/** SHA-256 hex of the canonical bytes of an audio payload (sampleRate, Float32 samples). */
export declare function hashAudioPayload(audio: Pick<AudioPayload, "sampleRate" | "samples">): string;
