import { type AuthConfig } from "./config.js";
import { type Fido2Transport } from "./libfido2.js";
import { type PasskeyCeremony } from "./passkey.js";
import { type EnrolledCredential } from "./store.js";
import { type UnlockTicket } from "./ticket.js";
import { type TotpFactorView } from "./totp.js";
import { type PackedTrust } from "./webauthn.js";
export declare const DEFAULT_RP_ID = "enclawed.local";
export declare const CHALLENGE_TTL_MS = 120000;
export type AuthPurpose = "session-start" | "policy-change" | "recovery" | "disable-protection" | "history-restore" | "admin" | "auth-change" | "auth-test" | "unlock";
export type SecondFactorErrorCode = "not-enrolled" | "headless" | "no-ticket" | "backoff" | "no-device" | "device-refused" | "unknown-key" | "verification-failed" | "challenge-expired" | "tools-missing" | "config-invalid" | "store-invalid" | "audit-unavailable" | "last-factor" | "no-such-factor" | "ambiguous-device" | "unbindable-platform" | "busy" | "internal-error";
export declare class SecondFactorError extends Error {
    readonly code: SecondFactorErrorCode;
    constructor(code: SecondFactorErrorCode, message: string);
}
export type AuthAuditEvent = {
    type: string;
    payload: Record<string, unknown>;
};
export type AuthAuditSink = (event: AuthAuditEvent) => Promise<void>;
/**
 * A second factor verified by a bound Enclaweder (enclawed-enclaved): the
 * device, not this host, checks the code against a secret only it holds.
 */
export type DeviceSecondFactor = {
    kind: "device-totp";
    label: string;
    enrolled(): Promise<boolean>;
    verify(params: {
        purpose: AuthPurpose;
        code: string;
    }): Promise<{
        ok: true;
    } | {
        ok: false;
        code: string;
    }>;
};
export type AuthContext = {
    env?: NodeJS.ProcessEnv;
    /** Root state dir; the factor store lives in <stateDir>/auth. */
    stateDir?: string;
    rpId?: string;
    transport?: Fido2Transport;
    /** Runs a platform passkey ceremony (default: the one-time loopback page in the browser). */
    passkey?: PasskeyCeremony;
    audit?: AuthAuditSink;
    now?: () => number;
    interactive?: boolean;
    config?: AuthConfig;
    deviceFactor?: DeviceSecondFactor | null;
    /** Prompt for a device-verified code (TOTP); interactive only. */
    readCode?: (prompt: string) => Promise<string>;
    /** Progress lines for the person at the terminal (stderr by default). */
    say?: (line: string) => void;
    /** How long to wait for another check's lock before refusing (default 120 s). */
    lockWaitMs?: number;
    /** The hardware key models packed attestations chain to: the pinned set unless a caller passes others (tests). */
    packedTrust?: PackedTrust;
};
export type SecondFactorResult = {
    via: "fido2" | "passkey" | "ticket" | "device-totp" | "totp";
    credential: string | null;
    /** For a headless start: the ticket that was presented (its body digest and its credential id). */
    ticket?: {
        digest: string;
        credentialId: string;
    };
    /**
     * Set when the ticket was signed by a device-unlock ticket signer (role
     * "device-unlock-signer"): not a factor, so this result authorizes nothing by itself;
     * only the device-counted grant bound to the ticket does (session.ts deviceActivation
     * refuses the launch unless it spends that grant).
     */
    deviceUnlockSigner?: true;
};
export declare const ENROLL_INSTRUCTIONS: string;
/**
 * Why an enrolled credential is not a second factor, or null when it is. A
 * "packed" enrollment counts only while its stored registration still proves
 * a recognized hardware security key (packedEnrollmentHolds): a software or
 * virtual authenticator, an enrollment from before Enclawed 2.0.3 (which kept
 * no attestation to verify again) or an edited store is refused at use.
 */
export declare function factorRefusal(c: EnrolledCredential, o: {
    rpId: string;
    packedTrust?: PackedTrust;
}): string | null;
/**
 * The counter rule for a stored passkey: the TPM exemption only when its stored registration
 * still proves a non-exportable TPM key for this very credential; a store that claims the
 * exemption without that proof is refused outright (tampering).
 */
export declare function storedCounterPolicy(c: EnrolledCredential): "strict" | "tpm-non-exportable" | "synced";
/**
 * The gate. Resolves when the person proved both factors (or, for a
 * headless session start, presented a valid unlock ticket); throws
 * SecondFactorError otherwise. Audits every outcome.
 */
export declare function assertSecondFactor(ctx: AuthContext, op: {
    purpose: AuthPurpose;
    detail?: string;
    allowTicket?: boolean;
}): Promise<SecondFactorResult>;
/**
 * A headless session start whose ticket may be signed by a device-unlock
 * ticket signer (role "device-unlock-signer") in a device-factor store. For
 * the framework's device activation only (session.ts activateSession): a
 * result with `deviceUnlockSigner` authorizes nothing until the device-counted
 * grant bound to its ticket is spent, which deviceActivation enforces.
 */
export declare function assertSessionStartForDeviceUnlock(ctx: AuthContext, op: {
    detail?: string;
}): Promise<SecondFactorResult>;
export type EnrollResult = {
    credential: EnrolledCredential;
    total: number;
};
export declare function enrollSecurityKey(ctx: AuthContext, opts: {
    label: string;
    alg?: "es256" | "eddsa";
}): Promise<EnrollResult>;
/**
 * Enroll this computer's device-bound platform passkey through the loopback
 * page: a fresh challenge and user id, a "tpm", "apple" or "android-key"
 * attestation (or a security key's "packed" one, when the person used a key
 * through the browser) verified against its pinned vendor root, UP and UV
 * set, not backup-eligible. The credential is kept with kind "passkey".
 */
export declare function enrollPasskey(ctx: AuthContext, opts: {
    label: string;
}): Promise<EnrollResult>;
export type TotpEnrollResult = {
    factor: TotpFactorView;
    total: number;
};
/**
 * Enroll an authenticator app (TOTP) through the terminal alone: a QR code
 * and the key to type, then one code from the app to show it was set up
 * right. For a person on SSH, where no security key is plugged in and no
 * browser of theirs can open the passkey page. Its secret is kept on this
 * computer (totp.ts), so it is the weakest factor Enclawed accepts.
 */
export declare function enrollTotp(ctx: AuthContext, opts: {
    label: string;
}): Promise<TotpEnrollResult>;
export declare function removeSecurityKey(ctx: AuthContext, opts: {
    id: string;
}): Promise<{
    remaining: number;
}>;
export declare function unlockForHeadlessStart(ctx: AuthContext, opts: {
    minutes?: number;
    uses?: number;
}): Promise<UnlockTicket>;
export declare function revokeUnlockTicket(ctx: AuthContext): Promise<boolean>;
export type AuthStatus = {
    rpId: string;
    dir: string;
    credentials: Array<Omit<EnrolledCredential, "publicKeyCose" | "credentialId">>;
    deviceFactor: {
        label: string;
        enrolled: boolean;
    } | null;
    /** Authenticator-app factors (never their secrets); `counted` false where the allowlist excludes them. */
    totp: Array<TotpFactorView & {
        counted: boolean;
    }>;
    failures: number;
    lockedUntil: number | null;
    ticket: {
        expiresAt: number;
        usesLeft: number;
        valid: boolean;
    } | null;
    config: {
        unlockMinutes: number;
        maxUnlockMinutes: number;
        allowlist: string[];
    } | {
        error: string;
    };
    warnings: string[];
};
export declare function secondFactorStatus(ctx: AuthContext): Promise<AuthStatus>;
