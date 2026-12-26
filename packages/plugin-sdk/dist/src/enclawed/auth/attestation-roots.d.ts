import { X509Certificate } from "node:crypto";
export type PlatformAttestationFormat = "tpm" | "apple" | "android-key";
export type PinnedRoot = Readonly<{
    name: string;
    source: string;
    sha256: string;
    pem: string;
}>;
export declare const PINNED_ATTESTATION_ROOTS: Readonly<Record<PlatformAttestationFormat, readonly PinnedRoot[]>>;
/** A pinned root's certificate, or null when its PEM does not match its fingerprint or is not a CA. */
export declare function loadPinnedRoot(r: PinnedRoot): X509Certificate | null;
/** The pinned roots of a format that match their fingerprints. */
export declare function pinnedRoots(fmt: PlatformAttestationFormat): X509Certificate[];
