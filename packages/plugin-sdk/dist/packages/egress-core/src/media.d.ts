/** A decoded raster image: RGBA, 8 bits per channel, row-major. */
export type ImagePayload = {
    width: number;
    height: number;
    /** Length width*height*4. */
    rgba: Uint8ClampedArray;
    /**
     * Opaque, host-defined exemption evidence. The open core never reads it; a
     * host-installed media-exemption check (see `media-exemption.ts`) may.
     */
    exemption?: unknown;
};
/** Decoded mono PCM audio with samples in [-1, 1]. */
export type AudioPayload = {
    sampleRate: number;
    samples: Float32Array;
    /**
     * Opaque, host-defined exemption evidence. The open core never reads it; a
     * host-installed media-exemption check (see `media-exemption.ts`) may.
     */
    exemption?: unknown;
};
export type MediaScrambler = {
    kind: "image";
    id: string;
    scramble: (image: ImagePayload) => ImagePayload;
} | {
    kind: "audio";
    id: string;
    scramble: (audio: AudioPayload) => AudioPayload;
};
export type MediaKind = MediaScrambler["kind"];
/** Register a media scrambler. Returns an unregister function. */
export declare function registerMediaScrambler(scrambler: MediaScrambler): () => void;
/** All registered media scramblers, optionally filtered by media kind. */
export declare function getMediaScramblers(kind?: MediaKind): readonly MediaScrambler[];
/** Test-only: clear the media registry. */
export declare function resetMediaRegistry(): void;
