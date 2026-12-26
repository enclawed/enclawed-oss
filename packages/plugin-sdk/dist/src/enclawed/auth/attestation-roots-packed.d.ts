import type { PinnedRoot } from "./attestation-roots.js";
export type PackedModel = Readonly<{
    aaguid: string;
    description: string;
    roots: readonly string[];
}>;
export declare const MDS_SOURCE: {
    readonly url: "https://mds3.fidoalliance.org/";
    readonly no: 303;
    readonly fetched: "2026-11-26";
};
export declare const PACKED_HARDWARE_ROOTS: readonly PinnedRoot[];
export declare const PACKED_HARDWARE_MODELS: readonly PackedModel[];
