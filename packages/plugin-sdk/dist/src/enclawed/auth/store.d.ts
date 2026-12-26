import type { AttestationResult, CoseAlg, PackedEnrollmentEvidence, TpmCounterEvidence } from "./webauthn.js";
export declare const AUTH_STORE_VERSION = 1;
export type CredentialKind = "security-key" | "passkey";
export declare function credentialKind(c: {
    kind?: CredentialKind;
}): CredentialKind;
/** Roles of credentials that are not second factors (closed). */
export type CredentialRole = "device-unlock-signer";
export type EnrolledCredential = {
    /** Short local id (8 hex), used by `enclawed auth remove <id>`. */
    id: string;
    label: string;
    /** base64url credential id. */
    credentialId: string;
    /**
     * How the credential is reached: a security key over libfido2 (absent or
     * "security-key", RP ID the deployment's), or a device-bound platform
     * passkey through the loopback page ("passkey", RP ID "localhost").
     */
    kind?: CredentialKind;
    /**
     * Set only at enrollment from a verified "tpm" attestation of a non-exportable TPM key: a
     * counter that stays at 0 is accepted. Never trusted by itself: every use re-verifies
     * `tpmCounterEvidence` (tpmCounterExemptionHolds) and refuses when it does not hold.
     */
    counterPolicy?: "tpm-non-exportable" | "synced";
    tpmCounterEvidence?: TpmCounterEvidence;
    /**
     * A "packed" enrollment's registration (authenticator data, client data hash, statement), kept
     * so every use verifies again that it came from a recognized hardware security key
     * (packedEnrollmentHolds). A packed credential without it is not a second factor.
     */
    packedEvidence?: PackedEnrollmentEvidence;
    /**
     * A credential that is not a second factor. "device-unlock-signer": the key an adapter
     * makes to sign device-unlock tickets in its device-factor store (Enclawed Code's
     * device activation); never counted, never enrollable through enrollment, never subject
     * to attestation; it verifies a ticket only when the device-counted grant bound to that
     * ticket is then spent (gate.ts assertSessionStartForDeviceUnlock, session.ts).
     */
    role?: CredentialRole;
    alg: CoseAlg;
    /** base64url COSE_Key. */
    publicKeyCose: string;
    signCount: number;
    aaguid: string;
    attestation: AttestationResult;
    enrolledAt: number;
    lastUsedAt: number | null;
};
export type AuthStore = {
    v: typeof AUTH_STORE_VERSION;
    rpId: string;
    credentials: EnrolledCredential[];
    failures: number;
    lockedUntil: number | null;
};
export declare function authStateDir(env?: NodeJS.ProcessEnv, stateDir?: string): string;
export declare function emptyStore(rpId: string): AuthStore;
export declare function writePrivateJson(file: string, value: unknown): void;
/**
 * Read the store. A missing file is an empty store; a file that exists but
 * does not parse, or carries a different relying party id, is an error (it is
 * never silently treated as "nothing enrolled", which would read the same as
 * a fresh install).
 */
export declare function readAuthStore(dir: string, rpId: string): AuthStore;
export declare function writeAuthStore(dir: string, store: AuthStore): void;
/** The store's lock could not be taken (another check in progress, or a lock that is not a file). */
export declare class AuthLockError extends Error {
    readonly code = "busy";
    constructor(message: string);
}
/** Exclusive lock beside the store. A holder that died, or one older than 15 minutes, is broken. */
export declare function withAuthLock<T>(dir: string, waitMs: number | undefined, fn: () => Promise<T>): Promise<T>;
