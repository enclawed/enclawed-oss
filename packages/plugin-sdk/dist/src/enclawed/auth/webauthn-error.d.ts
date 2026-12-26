export type WebAuthnErrorCode = "bad-authdata" | "bad-client-data" | "type-mismatch" | "challenge-mismatch" | "origin-mismatch" | "client-data-hash-mismatch" | "rp-mismatch" | "no-user-presence" | "no-user-verification" | "backup-eligible" | "no-attested-credential" | "credential-id-mismatch" | "unsupported-alg" | "bad-public-key" | "bad-signature" | "counter-regressed" | "counter-unsupported" | "attestation-format" | "attestation-missing" | "attestation-invalid" | "attestation-not-allowed" | "zero-aaguid";
export declare class WebAuthnError extends Error {
    readonly code: WebAuthnErrorCode;
    constructor(code: WebAuthnErrorCode, message: string);
}
