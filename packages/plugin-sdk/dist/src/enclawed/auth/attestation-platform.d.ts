import { X509Certificate } from "node:crypto";
import { type PlatformAttestationFormat } from "./attestation-roots.js";
import { type Tlv } from "./der.js";
import type { AttestationResult, AttestationStatement, CredentialPublicKey } from "./webauthn-types.js";
export type VendorRoots = Readonly<Record<PlatformAttestationFormat, readonly X509Certificate[]>>;
/** The pinned vendor roots (attestation-roots.ts), each checked against its fingerprint. */
export declare function pinnedVendorRoots(): VendorRoots;
/**
 * Verify x5c[0] up to one of `roots`: each certificate is inside its
 * validity, each issuer is a CA whose key verifies the certificate below it,
 * and the last link is signed by a pinned root (a copy of the root inside
 * x5c is never trusted for itself). Returns the parsed x5c.
 */
export declare function verifyChainToRoots(x5c: readonly Uint8Array[], roots: readonly X509Certificate[], now: number, what: string): X509Certificate[];
export type PlatformAttestationParams = {
    authDataRaw: Uint8Array;
    clientDataHash: Uint8Array;
    aaguid: string;
    credentialPublicKey: CredentialPublicKey;
    stmt: AttestationStatement;
    roots: VendorRoots;
    now: number;
};
/** Apple anonymous attestation: the credential certificate's nonce extension binds this registration. */
export declare function verifyAppleAttestation(p: PlatformAttestationParams): AttestationResult;
type AuthList = Map<number, Tlv>;
export type AndroidKeyDescription = {
    attestationSecurityLevel: number;
    keymasterSecurityLevel: number;
    attestationChallenge: Uint8Array;
    softwareEnforced: AuthList;
    teeEnforced: AuthList;
};
export declare function parseAndroidKeyDescription(value: Uint8Array): AndroidKeyDescription;
/**
 * Android key attestation: the statement is signed by the credential key's
 * own certificate, whose key description says the key was generated inside
 * a TEE or StrongBox (not imported), for signing only, for this client data
 * hash, on a device whose bootloader is locked with verified boot.
 */
export declare function verifyAndroidKeyAttestation(p: PlatformAttestationParams): AttestationResult;
export type TpmPublic = {
    type: number;
    nameAlg: number;
    objectAttributes: number;
    rsa?: {
        keyBits: number;
        exponent: number;
        modulus: Buffer;
    };
    ecc?: {
        curve: number;
        x: Buffer;
        y: Buffer;
    };
};
/** TPMT_PUBLIC (TPM 2.0 Part 2 §12.2.4), for RSA and ECC signing keys. */
export declare function parseTpmPublic(raw: Uint8Array): TpmPublic;
export type TpmCertifyInfo = {
    magic: number;
    type: number;
    extraData: Buffer;
    attestedName: Buffer;
};
/** TPMS_ATTEST carrying TPMS_CERTIFY_INFO (TPM 2.0 Part 2 §10.12.12). */
export declare function parseTpmCertInfo(raw: Uint8Array): TpmCertifyInfo;
/**
 * TPM attestation (Windows Hello): the TPM certified (TPM2_Certify) that the
 * credential key is a TPM-resident, non-duplicable key it generated, with
 * this registration's hash as qualifying data, signed by an attestation
 * identity key whose certificate chains to the TPM vendor root.
 */
export declare function verifyTpmAttestation(p: PlatformAttestationParams): AttestationResult;
/** Verify a platform format's statement with the given roots. */
export declare function verifyPlatformAttestation(fmt: PlatformAttestationFormat, p: PlatformAttestationParams): AttestationResult;
export {};
