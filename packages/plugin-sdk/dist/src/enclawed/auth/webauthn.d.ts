import { X509Certificate } from "node:crypto";
import { type VendorRoots } from "./attestation-platform.js";
import { type PlatformAttestationFormat } from "./attestation-roots.js";
import type { AttestationResult, AttestationStatement, CredentialPublicKey } from "./webauthn-types.js";
export type { AcceptedAttestationFormat, AttestationResult, AttestationStatement, CoseAlg, CredentialPublicKey, } from "./webauthn-types.js";
export { WebAuthnError, type WebAuthnErrorCode } from "./webauthn-error.js";
export declare const COSE_ALG_ES256 = -7;
export declare const COSE_ALG_EDDSA = -8;
/** RSASSA-PKCS1-v1_5 with SHA-256: the credential key Windows Hello makes on most TPMs. */
export declare const COSE_ALG_RS256 = -257;
/** The smallest RSA credential modulus accepted, in bits. */
export declare const MIN_RSA_BITS = 2048;
export type AuthenticatorFlags = {
    up: boolean;
    uv: boolean;
    be: boolean;
    bs: boolean;
    at: boolean;
    ed: boolean;
};
export type ParsedAuthenticatorData = {
    rpIdHash: Uint8Array;
    flags: AuthenticatorFlags;
    signCount: number;
    attested: null | {
        aaguid: string;
        credentialId: Uint8Array;
        publicKey: CredentialPublicKey;
    };
};
export declare function sha256(data: Uint8Array | string): Uint8Array;
export declare function b64url(data: Uint8Array): string;
export declare function fromB64url(text: string): Uint8Array;
/** Turn a COSE_Key (RFC 9052/9053, RFC 8230) into a verification key. ES256, EdDSA and RS256 only. */
export declare function coseToPublicKey(cose: Uint8Array): CredentialPublicKey;
/** Parse raw authenticator data (WebAuthn §6.1). */
export declare function parseAuthenticatorData(raw: Uint8Array): ParsedAuthenticatorData;
export type ExpectedClientData = {
    type: "webauthn.create" | "webauthn.get";
    challenge: Uint8Array;
    origin: string;
};
/** WebAuthn §7.1 steps 5-11 / §7.2 steps 9-15: parse and check clientDataJSON; return its hash. */
export declare function verifyClientData(clientDataJSON: Uint8Array, expected: ExpectedClientData): Uint8Array;
/** Verify one signature with a credential key, per its COSE algorithm. */
export declare function verifyWithCredentialKey(pub: CredentialPublicKey, data: Uint8Array, signature: Uint8Array): boolean;
/** An authenticator model an administrator allows, with the CA(s) its attestation must chain to. */
export type AllowedAuthenticator = {
    aaguid: string;
    description?: string;
    /** PEM certificates: the CA that issues this model's attestation certificates (root or intermediate). */
    attestationCas: string[];
};
export type AttestationPolicy = {
    /**
     * An organization's allowlist, which only narrows: empty, any recognized
     * device-bound model; non-empty, only these models, whose attestation must
     * also chain to the CAs given (in addition to the pinned vendor root).
     */
    allowedAuthenticators: AllowedAuthenticator[];
    now?: number;
};
/** The hardware security key models a packed attestation may come from, with the CAs each chains to. */
export type PackedTrust = Readonly<{
    models: ReadonlyMap<string, Readonly<{
        description: string;
        roots: readonly X509Certificate[];
    }>>;
}>;
/**
 * The pinned packed trust (attestation-roots-packed.ts): each root checked
 * against its fingerprint (a root whose PEM does not match is never trusted),
 * each model with the roots it names.
 */
export declare function pinnedPackedTrust(): PackedTrust;
export declare const PLATFORM_FORMATS: readonly PlatformAttestationFormat[];
/**
 * WebAuthn §8.2 packed attestation, basic (x5c) only: a recognized hardware
 * security key model (by AAGUID) whose attestation chains to that model's
 * pinned root, then the organization's allowlist, which only narrows.
 */
export declare function verifyPackedAttestation(params: {
    authDataRaw: Uint8Array;
    clientDataHash: Uint8Array;
    aaguid: string;
    stmt: AttestationStatement;
    policy: AttestationPolicy;
    /** The pinned packed trust unless a caller passes another (the gate tests' test CA). */
    trust?: PackedTrust;
}): AttestationResult;
export type RegistrationResult = {
    credentialId: Uint8Array;
    publicKey: CredentialPublicKey;
    signCount: number;
    aaguid: string;
    attestation: AttestationResult;
};
/** Decode a WebAuthn attestationObject into its format, authenticator data and statement. */
export declare function decodeAttestationObject(attestationObject: Uint8Array): {
    fmt: string;
    authDataRaw: Uint8Array;
    stmt: AttestationStatement;
};
/**
 * Verify a registration (WebAuthn §7.1) under this deployment's rules. The
 * caller supplies the client data hash it computed itself from the
 * clientDataJSON it issued (see `verifyClientData`).
 */
export declare function verifyRegistration(params: {
    rpId: string;
    clientDataHash: Uint8Array;
    fmt: string;
    authDataRaw: Uint8Array;
    stmt: AttestationStatement;
    /** The credential id the transport reported separately, if any; must match the attested one. */
    credentialId?: Uint8Array;
    policy: AttestationPolicy;
    /**
     * The vendor roots platform formats chain to; the pinned roots unless a
     * caller passes others (the verification vectors' test roots).
     */
    roots?: VendorRoots;
    /** The hardware key models packed attestations chain to; the pinned set unless a caller passes others (tests). */
    packedTrust?: PackedTrust;
    /**
     * Accept a synced passkey: attestation "none" with the backup-eligible flag set (no vendor
     * attests a key copied between devices). Never with an allowlist of authenticators (an
     * administrator's list names hardware an unattested key cannot prove it is).
     */
    allowSynced?: boolean;
}): RegistrationResult;
export type AssertionResult = {
    signCount: number;
    flags: AuthenticatorFlags;
};
/**
 * How an assertion's signature counter is judged: strictly increasing, the TPM exemption, or a
 * synced passkey's (a counter that stays at 0 is accepted; one that moves must increase).
 */
export type CounterPolicy = "strict" | "tpm-non-exportable" | "synced";
/** What enrollment keeps to prove the TPM counter exemption later: the registration itself. */
export type TpmCounterEvidence = {
    attestationObject: string;
    clientDataHash: string;
};
/**
 * Does the stored registration evidence prove, for THIS credential, a key generated in and fixed
 * to a TPM (a "tpm" statement chained to the pinned Microsoft TPM root, fixedTPM, fixedParent,
 * sensitiveDataOrigin, attested name over the public area)? Re-verified at its enrollment time
 * on every use, so a store edited to claim the exemption without that statement gets the strict
 * counter rule's refusal. False on anything else.
 */
export declare function tpmCounterExemptionHolds(p: {
    rpId: string;
    credentialId: Uint8Array;
    publicKeyCose: Uint8Array;
    evidence: TpmCounterEvidence | undefined;
    enrolledAt: number;
    roots?: VendorRoots;
}): boolean;
/**
 * What enrollment keeps of a "packed" registration, so every use can verify
 * it again: the authenticator data, the client data hash, and the statement.
 */
export type PackedEnrollmentEvidence = {
    authData: string;
    clientDataHash: string;
    sig: string;
    x5c: string[];
    alg?: number;
};
/**
 * Does the stored packed registration still prove, for THIS credential, a
 * recognized hardware security key whose attestation chains to that model's
 * pinned root (verified as at its enrollment time)? False when there is no
 * evidence (an enrollment from before Enclawed 2.0.3 kept none), when it was
 * a software or virtual authenticator, or when the store was edited.
 */
export declare function packedEnrollmentHolds(p: {
    rpId: string;
    credentialId: Uint8Array;
    publicKeyCose: Uint8Array;
    evidence: PackedEnrollmentEvidence | undefined;
    enrolledAt: number;
    packedTrust?: PackedTrust;
}): boolean;
/**
 * Everything in an assertion check except the counter: rpIdHash, UP and UV,
 * no attested data, and the signature over
 * authData || clientDataHash. Used on its own only to re-check an assertion
 * whose counter was already accepted once (a signed unlock ticket).
 */
export declare function verifySignedAssertion(params: {
    rpId: string;
    clientDataHash: Uint8Array;
    authDataRaw: Uint8Array;
    signature: Uint8Array;
    credentialPublicKey: Uint8Array;
}): ParsedAuthenticatorData;
/**
 * Verify an assertion (WebAuthn §7.2) under this deployment's rules: rpIdHash,
 * UP and UV, the signature over authData || clientDataHash,
 * and a strictly increasing signature counter.
 */
export declare function verifyAssertion(params: {
    rpId: string;
    clientDataHash: Uint8Array;
    authDataRaw: Uint8Array;
    signature: Uint8Array;
    credentialPublicKey: Uint8Array;
    storedSignCount: number;
    /**
     * "tpm-non-exportable": the caller verified (tpmCounterExemptionHolds) that the credential's
     * registration proved a key the TPM made and cannot export, so a counter that stays at 0 is
     * accepted. Once the counter has moved, it must strictly increase like any other.
     */
    counterPolicy?: CounterPolicy;
}): AssertionResult;
