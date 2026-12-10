import type { EnrolledCredential } from "./store.js";
/**
 * The longest a ticket may last, and the most uses it may carry: one person's
 * authorization covers up to 36 h and 65535 launches (the device unlock
 * grant's own limits, a 16-bit use count; with an Enclaweder bound the grant
 * is bound to this ticket and the DEVICE counts the uses). An administrator
 * may lower them (auth config); the defaults stay 10 minutes and 1 use.
 */
export declare const TICKET_HARD_MAX_MINUTES: number;
/**
 * How far this host's wall clock may step back between issuing and using a
 * ticket before the ticket reads as "not yet valid". A ticket's lifetime is
 * enforced on the system-wide monotonic clock (it cannot be lengthened by
 * setting the wall clock back, and a clock that steps does not break it); the
 * wall-clock window is checked too and can only shorten it.
 */
export declare const WALL_CLOCK_STEP_TOLERANCE_MS = 60000;
/** Nanoseconds on the system-wide monotonic clock (Linux CLOCK_MONOTONIC, macOS mach time). */
export declare function monotonicNow(): bigint;
export declare const TICKET_DEFAULT_MINUTES = 10;
export declare const TICKET_MAX_USES = 65535;
export type TicketBinding = {
    uid: number | null;
    hostname: string;
    machineId: string | null;
    bootId: string;
};
/** The signed part of a ticket. */
export type TicketBody = TicketBinding & {
    v: 2;
    rpId: string;
    scope: "session-start";
    nonce: string;
    issuedAt: number;
    expiresAt: number;
    /** The same window on the monotonic clock of this boot (decimal nanoseconds). */
    issuedAtMono: string;
    expiresAtMono: string;
    uses: number;
    /** Local id and credential id of the enrolled key that signed this ticket. */
    credential: string;
    credentialId: string;
};
export type SignedTicket = {
    body: TicketBody;
    clientDataJSON: string;
    authenticatorData: string;
    signature: string;
};
/** Ticket view for callers (status, audit). */
export type UnlockTicket = TicketBody & {
    usesLeft: number;
};
/** This boot's identity, or null when the platform offers none (then no ticket can be bound). */
export declare function currentBootId(platform?: NodeJS.Platform): string | null;
export declare function currentMachineId(platform?: NodeJS.Platform): string | null;
export declare function currentBinding(): TicketBinding | null;
export declare function ticketFile(dir: string): string;
/** Resolve the lifetime: requested (or the configured default) within the configured maximum. */
export declare function ticketMinutes(params: {
    requested?: number;
    configuredDefault: number;
    configuredMax: number;
}): number;
/** Canonical bytes of a ticket body (fixed key order), whose SHA-256 is the WebAuthn challenge. */
export declare function canonicalTicketBody(b: TicketBody): Uint8Array;
/** SHA-256 (hex) of a ticket body's canonical bytes: what a device unlock grant is bound to. */
export declare function ticketDigest(b: TicketBody): string;
export declare function ticketChallenge(b: TicketBody): Uint8Array;
export declare function newTicketBody(params: {
    rpId: string;
    binding: TicketBinding;
    minutes: number;
    uses: number;
    credential: EnrolledCredential;
    now: number;
    mono?: bigint;
}): TicketBody;
export declare function writeSignedTicket(dir: string, t: {
    body: TicketBody;
    clientDataJSON: Uint8Array;
    authDataRaw: Uint8Array;
    signature: Uint8Array;
}): void;
export type TicketRefusal = "no-ticket" | "malformed" | "bad-signature" | "unknown-key" | "expired" | "not-yet-valid" | "spent" | "wrong-uid" | "wrong-host" | "wrong-boot" | "unbindable-platform";
/** Verify a ticket's signature with the enrolled key it names. Throws WebAuthnError / Error. */
export declare function verifyTicketSignature(t: SignedTicket, params: {
    rpId: string;
    origin: string;
    credentials: EnrolledCredential[];
}): EnrolledCredential;
/**
 * Check the ticket and spend one use. Must run under the auth lock. Returns
 * the ticket, or the refusal reason. An expired, spent, forged or
 * wrong-boot ticket is deleted.
 */
export declare function consumeTicket(params: {
    dir: string;
    binding: TicketBinding | null;
    now: number;
    mono?: bigint;
    rpId: string;
    origin: string;
    credentials: EnrolledCredential[];
}): {
    ok: true;
    ticket: UnlockTicket;
} | {
    ok: false;
    reason: TicketRefusal;
};
export declare function readTicket(dir: string): UnlockTicket | null;
/** Does the ticket on disk carry a valid signature by an enrolled key? */
export declare function ticketSignatureValid(dir: string, params: {
    rpId: string;
    origin: string;
    credentials: EnrolledCredential[];
}): boolean;
export declare function revokeTicket(dir: string): boolean;
