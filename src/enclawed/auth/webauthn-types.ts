// Types shared by the WebAuthn verifier (webauthn.ts) and the platform
// attestation formats (attestation-platform.ts): a leaf, so neither imports
// the other for its types.

import type { KeyObject } from "node:crypto";
import type { PlatformAttestationFormat } from "./attestation-roots.js";

/** COSE algorithms of credential keys: ES256 (-7), EdDSA (-8), RS256 (-257). */
export type CoseAlg = -7 | -8 | -257;

export type CredentialPublicKey = {
  alg: CoseAlg;
  /** The COSE_Key bytes exactly as the authenticator produced them. */
  cose: Uint8Array;
  key: KeyObject;
};

export type AttestationStatement = {
  /** COSE alg of the attestation signature when the statement carries one. */
  alg?: number;
  sig: Uint8Array;
  x5c: Uint8Array[];
  /** "tpm" only: the TPM version, the TPMS_ATTEST and the TPMT_PUBLIC. */
  ver?: string;
  certInfo?: Uint8Array;
  pubArea?: Uint8Array;
};

/**
 * Attestation formats accepted: a security key's "packed", the device-bound platform formats,
 * and "none" for a synced passkey (iCloud Keychain, Google Password Manager ...: no vendor
 * attests a key that is copied between devices), accepted only where the caller allows synced
 * passkeys and only with the backup-eligible flag set.
 */
export type AcceptedAttestationFormat = "packed" | PlatformAttestationFormat | "none";

export type AttestationResult = {
  fmt: AcceptedAttestationFormat;
  /** COSE alg of the attestation signature, when the format signs. */
  alg?: number;
  aaguid: string;
  certSha256: string;
  certSubject: string;
  certIssuer: string;
  /** Description of the allowlist entry the attestation chained to, when an allowlist is configured. */
  allowedAs: string | null;
};
