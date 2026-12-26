// The mandatory second factor. Every gated operation (starting a session,
// policy changes, recovery and re-baselining, disabling a protection,
// restoring protected history, operator and admin commands) calls
// `assertSecondFactor` and proceeds only when it returns.
//
// Accepted factors:
//   - software-only (no Enclaweder): a roaming FIDO2 authenticator (a
//     hardware security key) with user verification (PIN or on-key
//     biometric) and user presence on every assertion; or a DEVICE-BOUND
//     platform passkey whose key never leaves the device's secure hardware
//     (Windows Hello on a TPM, Apple's or Android's secure hardware),
//     proven at enrollment by the vendor's attestation chained to its
//     pinned root, with the same UP, UV and counter rules, run through a
//     one-time loopback page in the person's browser (passkey.ts). The host
//     holds only the credential's public key and id. A synced passkey
//     (backup-eligible: iCloud Keychain, Google Password Manager ...; a
//     personal Mac makes no other kind) qualifies too since 2.0.20, with UP
//     and UV on every use; it enrolls with no attestation (none exists for
//     it) and is recorded as synced. Nothing else qualifies: not a platform
//     credential that claims to be device-bound without a hardware
//     attestation, not a sudo/OS password or a passphrase;
//   - since 2.0.21, for a person who reaches this computer only through a
//     terminal (SSH): an authenticator app's code (TOTP, totp.ts). Weaker,
//     and reported as such: its shared secret lives on this computer, apart
//     from the factor store. It does not count where an administrator lists
//     allowed authenticator models, and it cannot sign an unlock ticket;
//   - since 2.0.23, also in the terminal alone: a key in this computer's TPM
//     used with a PIN (tpm.ts). Stronger than the app's code (the key cannot
//     be copied out of the TPM, and the TPM itself locks out PIN guessing),
//     weaker than a security key or a passkey (the PIN is typed here, and
//     nothing attests the TPM). Same limits as the app's code: not where an
//     administrator lists authenticator models, never an unlock ticket;
//   - with an Enclaweder bound (enclawed-enclaved only): additionally a TOTP
//     code that the DEVICE verifies against a secret only the device holds,
//     supplied as `deviceFactor`. The open core never constructs one.
//
// There is no bypass: no environment variable, flag, config key, dev mode or
// grace period skips the check, and an install with nothing enrolled is
// refused with enrollment instructions. A headless start (no terminal) is
// admitted only for `session-start`, and only by an unlock ticket issued by
// an interactive assertion (ticket.ts). Every success and every failure is
// appended to the hash-chained audit log, never with a secret; when the audit
// log cannot be written the operation is refused.

import { randomBytes } from "node:crypto";
import { CLOCK_DISAGREES_TEXT } from "../hardware-root/clock-disagrees-text.js";
import { getRuntime } from "../runtime.js";
import { CborError, unwrapCborByteString } from "./cbor.js";
import { type AuthConfig, AuthConfigError, loadAuthConfig } from "./config.js";
import {
  type Fido2DeviceInfo,
  type Fido2Transport,
  INSTALL_HINT,
  TransportError,
  createLibfido2Transport,
  deviceRefusal,
} from "./libfido2.js";
import {
  CeremonyError,
  type LoopbackCeremonyResult,
  PASSKEY_RP_ID,
  isLoopbackOrigin,
} from "./loopback-ceremony.js";
import {
  type PasskeyCeremony,
  PasskeyUnavailableError,
  loopbackPasskeyCeremony,
} from "./passkey.js";
import {
  AuthLockError,
  type AuthStore,
  type EnrolledCredential,
  authStateDir,
  credentialKind,
  readAuthStore,
  withAuthLock,
  writeAuthStore,
} from "./store.js";
import {
  TICKET_MAX_USES,
  type TicketBody,
  type UnlockTicket,
  consumeTicket,
  currentBinding,
  newTicketBody,
  readTicket,
  revokeTicket,
  ticketChallenge,
  ticketDigest,
  ticketMinutes,
  ticketSignatureValid,
  writeSignedTicket,
} from "./ticket.js";
import {
  type TotpFactor,
  type TotpFactorView,
  groupedSecret,
  inSshSession,
  matchTotp,
  newTotpSecret,
  otpauthUri,
  readTotpFactors,
  terminalQr,
  totpView,
  writeTotpFactors,
} from "./totp.js";
import {
  type TpmDriver,
  type TpmFactor,
  type TpmFactorView,
  TPM_PIN_MAX,
  TPM_PIN_MIN,
  createTpm2ToolsDriver,
  readTpmFactors,
  tpmChallenge,
  tpmKeyOf,
  tpmPublicKey,
  tpmSignatureValid,
  tpmView,
  writeTpmFactors,
} from "./tpm.js";
import { readLineFromTty } from "./tty.js";
import {
  WebAuthnError,
  b64url,
  decodeAttestationObject,
  fromB64url,
  type PackedTrust,
  packedEnrollmentHolds,
  sha256,
  tpmCounterExemptionHolds,
  verifyAssertion,
  verifyClientData,
  verifyRegistration,
} from "./webauthn.js";

export const DEFAULT_RP_ID = "enclawed.local";
export const CHALLENGE_TTL_MS = 120_000;
const FREE_FAILURES = 5;
const MAX_LOCKOUT_MS = 3_600_000;

export type AuthPurpose =
  | "session-start"
  | "policy-change"
  | "recovery"
  | "disable-protection"
  | "history-restore"
  | "admin"
  | "auth-change"
  | "auth-test"
  | "unlock";

export type SecondFactorErrorCode =
  | "not-enrolled"
  | "headless"
  | "no-ticket"
  | "backoff"
  | "no-device"
  | "device-refused"
  | "unknown-key"
  | "verification-failed"
  | "challenge-expired"
  | "tools-missing"
  | "config-invalid"
  | "store-invalid"
  | "audit-unavailable"
  | "last-factor"
  | "no-such-factor"
  | "ambiguous-device"
  | "unbindable-platform"
  | "busy"
  | "internal-error";

export class SecondFactorError extends Error {
  constructor(
    readonly code: SecondFactorErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "SecondFactorError";
  }
}

export type AuthAuditEvent = { type: string; payload: Record<string, unknown> };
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
  }): Promise<{ ok: true } | { ok: false; code: string }>;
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
  /** Reaches the TPM (default: tpm2-tools against /dev/tpmrm0); tests pass a software TPM's. */
  tpm?: TpmDriver;
};

export type SecondFactorResult = {
  via: "fido2" | "passkey" | "ticket" | "device-totp" | "totp" | "tpm";
  credential: string | null;
  /** For a headless start: the ticket that was presented (its body digest and its credential id). */
  ticket?: { digest: string; credentialId: string };
  /**
   * Set when the ticket was signed by a device-unlock ticket signer (role
   * "device-unlock-signer"): not a factor, so this result authorizes nothing by itself;
   * only the device-counted grant bound to the ticket does (session.ts deviceActivation
   * refuses the launch unless it spends that grant).
   */
  deviceUnlockSigner?: true;
};

export const ENROLL_INSTRUCTIONS = [
  "Enclawed requires two-factor authentication, and no second factor is enrolled on this install.",
  "Enroll a FIDO2 security key with a PIN (for example a YubiKey 5 or a Google Titan key):",
  "  1. install libfido2's tools (" + INSTALL_HINT + ")",
  "  2. set a PIN on the key if it has none: fido2-token -S <device from fido2-token -L>",
  "  3. enclawed auth enroll --label primary",
  "  4. enroll a second key as a backup: enclawed auth enroll --label backup",
  "Or enroll a passkey (Windows Hello, Touch ID or iCloud Keychain, Google Password Manager, a phone):",
  "  enclawed auth enroll --passkey --label laptop",
  "Or, through SSH or any terminal, an authenticator app's code (weaker: its secret is kept on this computer):",
  "  enclawed auth enroll --totp --label phone",
  "Or, on a Linux computer with a TPM, a key in the TPM used with a PIN (in the terminal alone; stronger than the app's code):",
  "  enclawed auth enroll --tpm --label tpm",
  "See docs/security/two-factor.md.",
].join("\n");

function isInteractiveDefault(): boolean {
  return process.stdin.isTTY && process.stderr.isTTY;
}

function defaultAudit(): AuthAuditSink {
  return async (event) => {
    const runtime = getRuntime();
    if (!runtime) {
      throw new SecondFactorError("audit-unavailable", "the enclawed audit log is not open");
    }
    await runtime.audit.append({
      type: event.type,
      actor: "operator",
      level: null,
      payload: event.payload,
    });
  };
}

type Resolved = {
  env: NodeJS.ProcessEnv;
  dir: string;
  rpId: string;
  origin: string;
  transport: Fido2Transport;
  passkey: PasskeyCeremony;
  audit: AuthAuditSink;
  now: () => number;
  interactive: boolean;
  deviceFactor: DeviceSecondFactor | null;
  readCode?: (prompt: string) => Promise<string>;
  say: (line: string) => void;
  lockWaitMs: number | undefined;
  config: () => AuthConfig;
  packedTrust: PackedTrust | undefined;
  tpm: TpmDriver;
};

function resolve(ctx: AuthContext): Resolved {
  const env = ctx.env ?? process.env;
  const rpId = ctx.rpId ?? DEFAULT_RP_ID;
  return {
    env,
    dir: authStateDir(env, ctx.stateDir),
    rpId,
    origin: `enclawed-cli://${rpId}`,
    transport: ctx.transport ?? createLibfido2Transport({ env }),
    passkey: ctx.passkey ?? loopbackPasskeyCeremony({ timeoutMs: CHALLENGE_TTL_MS }),
    audit: ctx.audit ?? defaultAudit(),
    now: ctx.now ?? Date.now,
    interactive: ctx.interactive ?? isInteractiveDefault(),
    deviceFactor: ctx.deviceFactor ?? null,
    readCode: ctx.readCode ?? readLineFromTty,
    say: ctx.say ?? ((line) => process.stderr.write(`${line}\n`)),
    lockWaitMs: ctx.lockWaitMs,
    packedTrust: ctx.packedTrust,
    tpm: ctx.tpm ?? createTpm2ToolsDriver(),
    config: () => {
      try {
        return ctx.config ?? loadAuthConfig(env);
      } catch (err) {
        throw new SecondFactorError(
          "config-invalid",
          `enclawed.auth is invalid (${err instanceof AuthConfigError ? err.message : String(err)}); fix it before anything gated can run`,
        );
      }
    },
  };
}

function credentialRef(c: EnrolledCredential): Record<string, unknown> {
  return { credential: c.id, label: c.label, aaguid: c.aaguid, kind: credentialKind(c) };
}

/**
 * Why an enrolled credential is not a second factor, or null when it is. A
 * "packed" enrollment counts only while its stored registration still proves
 * a recognized hardware security key (packedEnrollmentHolds): a software or
 * virtual authenticator, an enrollment from before Enclawed 2.0.3 (which kept
 * no attestation to verify again) or an edited store is refused at use.
 */
export function factorRefusal(
  c: EnrolledCredential,
  o: { rpId: string; packedTrust?: PackedTrust },
): string | null {
  if (c.role !== undefined) {
    return `${c.id} (${c.label}) is a device-unlock ticket signer, not a second factor`;
  }
  if (c.attestation.fmt !== "packed") {
    return null;
  }
  const holds = packedEnrollmentHolds({
    rpId: credentialKind(c) === "passkey" ? PASSKEY_RP_ID : o.rpId,
    credentialId: fromB64url(c.credentialId),
    publicKeyCose: fromB64url(c.publicKeyCose),
    evidence: c.packedEvidence,
    enrolledAt: c.enrolledAt,
    ...(o.packedTrust ? { packedTrust: o.packedTrust } : {}),
  });
  if (holds) {
    return null;
  }
  return `${c.id} (${c.label}) is not a second factor: its packed attestation (${c.attestation.certIssuer || "no issuer"}) ${c.packedEvidence ? "does not chain to a recognized hardware security key's certificate authority (a software or virtual authenticator)" : "was enrolled before Enclawed 2.0.3 and kept nothing to verify it against the recognized hardware keys"}. Enroll a hardware security key or this computer's passkey (enclawed auth enroll, or enclawed auth enroll --passkey), then remove it: enclawed auth remove ${c.id}`;
}

/** The store's credentials that are second factors (factorRefusal), and the refusals of the rest. */
function qualifiedStore(
  r: Resolved,
  store: AuthStore,
): {
  store: AuthStore;
  refused: string[];
  legacy: EnrolledCredential[];
  signers: EnrolledCredential[];
} {
  const refused: string[] = [];
  const legacy: EnrolledCredential[] = [];
  const signers: EnrolledCredential[] = [];
  const credentials = store.credentials.filter((c) => {
    // A device-unlock ticket signer is never a factor and never a legacy credential:
    // it may only sign a ticket whose device-counted grant is spent (deviceUnlockSigner).
    if (c.role === "device-unlock-signer") {
      signers.push(c);
      return false;
    }
    const why = factorRefusal(c, { rpId: r.rpId, packedTrust: r.packedTrust });
    if (why) {
      refused.push(why);
      legacy.push(c);
    }
    return why === null;
  });
  return { store: { ...store, credentials }, refused, legacy, signers };
}

/**
 * The gate's operation. `legacyEnrollment` is internal (proveExistingFactor
 * only): the check runs against the legacy packed credentials alone, which may
 * authorize exactly one thing, the enrollment of a replacement factor.
 */
type GateOp = {
  purpose: AuthPurpose;
  detail?: string;
  allowTicket?: boolean;
  legacyEnrollment?: boolean;
  /**
   * Internal (assertSessionStartForDeviceUnlock only): a headless session start
   * may present a ticket signed by a device-unlock ticket signer, in a store
   * that holds no counted credential (a device-factor store) with the device
   * factor enrolled. The result is marked and authorizes nothing until the
   * device-counted grant bound to the ticket is spent.
   */
  deviceUnlockSigner?: boolean;
};

const securityKeys = (s: AuthStore) =>
  s.credentials.filter((c) => credentialKind(c) === "security-key");
const passkeys = (s: AuthStore) => s.credentials.filter((c) => credentialKind(c) === "passkey");

async function record(r: Resolved, type: string, payload: Record<string, unknown>): Promise<void> {
  try {
    await r.audit({ type, payload });
  } catch (err) {
    if (err instanceof SecondFactorError) {
      throw err;
    }
    throw new SecondFactorError("audit-unavailable", `cannot write the audit log: ${String(err)}`);
  }
}

// Errors whose refusal is already in the audit log. Every public operation
// runs inside `guarded`, which audits any failure not yet recorded (a lock
// that cannot be taken, a store that cannot be read or written, an
// unexpected exception) before rethrowing it: no failed attempt goes
// unlogged, and every failure refuses.
const AUDITED = new WeakSet<object>();

function markAudited<E extends object>(err: E): E {
  AUDITED.add(err);
  return err;
}

async function guarded<T>(
  r: Resolved,
  type: string,
  base: Record<string, unknown>,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err && typeof err === "object" && AUDITED.has(err)) {
      throw err;
    }
    if (err instanceof SecondFactorError && err.code === "audit-unavailable") {
      throw err;
    }
    const sfe =
      err instanceof SecondFactorError
        ? err
        : new SecondFactorError(
            err instanceof AuthLockError ? "busy" : "internal-error",
            `second-factor check refused: ${err instanceof Error ? err.message : String(err)}`,
          );
    await record(r, type, {
      ...base,
      outcome: "refused",
      code: failureCode(err) === "error" ? sfe.code : failureCode(err),
    });
    throw markAudited(sfe);
  }
}

/** Count a failure toward the lockout; never throws (a store that cannot be written reports null). */
async function countFailure(r: Resolved): Promise<{ failures: number | null }> {
  try {
    const next = await bumpFailures(r, loadStore(r));
    return { failures: next.failures };
  } catch {
    return { failures: null };
  }
}

function loadStore(r: Resolved): AuthStore {
  try {
    return readAuthStore(r.dir, r.rpId);
  } catch (err) {
    throw new SecondFactorError(
      "store-invalid",
      `the second-factor store is unreadable: ${String(err)}`,
    );
  }
}

/**
 * The enrolled authenticator-app factors that count: none where the
 * administrator lists allowed authenticator models (they asked for hardware).
 */
function loadTotp(r: Resolved): TotpFactor[] {
  let factors: TotpFactor[];
  try {
    factors = readTotpFactors(r.dir);
  } catch (err) {
    throw new SecondFactorError(
      "store-invalid",
      `the authenticator-app store is unreadable: ${String(err)}`,
    );
  }
  return factors.length > 0 && r.config().allowedAuthenticators.length > 0 ? [] : factors;
}

/** Why the enrolled authenticator-app factors do not count here, or null. */
function totpRefusal(r: Resolved): string | null {
  try {
    if (readTotpFactors(r.dir).length > 0 && r.config().allowedAuthenticators.length > 0) {
      return "the enrolled authenticator-app code is not a second factor here: enclawed.auth.allowedAuthenticators lists the authenticator models that may be used";
    }
  } catch {
    // reported by loadTotp where it matters
  }
  return null;
}

/**
 * The enrolled TPM factors that count: none where the administrator lists
 * allowed authenticator models (a TPM is not one of them).
 */
function loadTpm(r: Resolved): TpmFactor[] {
  let factors: TpmFactor[];
  try {
    factors = readTpmFactors(r.dir);
  } catch (err) {
    throw new SecondFactorError(
      "store-invalid",
      `the TPM factor store is unreadable: ${String(err)}`,
    );
  }
  return factors.length > 0 && r.config().allowedAuthenticators.length > 0 ? [] : factors;
}

/** Why the enrolled TPM factors do not count here, or null. */
function tpmRefusal(r: Resolved): string | null {
  try {
    if (readTpmFactors(r.dir).length > 0 && r.config().allowedAuthenticators.length > 0) {
      return "the enrolled TPM key is not a second factor here: enclawed.auth.allowedAuthenticators lists the authenticator models that may be used";
    }
  } catch {
    // reported by loadTpm where it matters
  }
  return null;
}

/** The counted factors typed in the terminal alone: authenticator apps and TPM keys. */
const terminalFactorCount = (r: Resolved): number => loadTotp(r).length + loadTpm(r).length;

type Located = { device: Fido2DeviceInfo; credential: EnrolledCredential };

/** Find a plugged-in, acceptable authenticator that holds one of the enrolled credentials. */
function locateEnrolledKey(r: Resolved, store: AuthStore): Located | SecondFactorError {
  let devices: Fido2DeviceInfo[];
  try {
    devices = r.transport.listDevices();
  } catch (err) {
    return new SecondFactorError(
      err instanceof TransportError && err.code === "tools-missing" ? "tools-missing" : "no-device",
      String(err instanceof Error ? err.message : err),
    );
  }
  const refusals: string[] = [];
  const usable = devices.filter((d) => {
    const why = deviceRefusal(d);
    if (why) {
      refusals.push(why.message);
    }
    return !why;
  });
  if (usable.length === 0) {
    return new SecondFactorError(
      refusals.length > 0 ? "device-refused" : "no-device",
      refusals.length > 0
        ? `no acceptable security key: ${refusals.join("; ")}`
        : "no FIDO2 security key is plugged in; insert an enrolled key",
    );
  }
  for (const device of usable) {
    for (const credential of securityKeys(store)) {
      if (
        r.transport.hasCredential({
          device,
          rpId: r.rpId,
          credentialId: fromB64url(credential.credentialId),
        })
      ) {
        return { device, credential };
      }
    }
  }
  return new SecondFactorError(
    "unknown-key",
    "the security key plugged in is not enrolled on this install",
  );
}

function failureCode(err: unknown): string {
  if (
    err instanceof WebAuthnError ||
    err instanceof TransportError ||
    err instanceof SecondFactorError ||
    err instanceof AuthLockError ||
    err instanceof CeremonyError ||
    err instanceof PasskeyUnavailableError
  ) {
    return err.code;
  }
  if (err instanceof CborError) {
    return "bad-authdata";
  }
  return "error";
}

type CeremonyResult = {
  signCount: number;
  clientDataJSON: Uint8Array;
  authDataRaw: Uint8Array;
  signature: Uint8Array;
};

/**
 * One interactive FIDO2 assertion against an enrolled credential. The
 * challenge is fresh random bytes, or (for an unlock ticket) the hash of the
 * ticket body the key is asked to sign.
 */
function fido2Ceremony(
  r: Resolved,
  located: Located,
  challenge: Uint8Array = randomBytes(32),
): CeremonyResult {
  const clientDataJSON = Buffer.from(
    JSON.stringify({
      type: "webauthn.get",
      challenge: b64url(challenge),
      origin: r.origin,
      crossOrigin: false,
    }),
  );
  const clientDataHash = verifyClientData(clientDataJSON, {
    type: "webauthn.get",
    challenge,
    origin: r.origin,
  });
  const issuedAt = performance.now();
  r.say(`Touch your security key (${located.credential.label}) and enter its PIN when asked.`);
  const got = r.transport.getAssertion({
    device: located.device,
    clientDataHash,
    rpId: r.rpId,
    credentialId: fromB64url(located.credential.credentialId),
  });
  if (performance.now() - issuedAt > CHALLENGE_TTL_MS) {
    throw new SecondFactorError(
      "challenge-expired",
      "the challenge expired before the key answered",
    );
  }
  if (
    got.rpId !== r.rpId ||
    Buffer.compare(Buffer.from(got.clientDataHash), Buffer.from(clientDataHash)) !== 0
  ) {
    throw new WebAuthnError(
      "client-data-hash-mismatch",
      "the authenticator answered a different challenge",
    );
  }
  const authDataRaw = unwrapCborByteString(got.authDataCbor);
  // The signature is checked over OUR client data hash, never the echoed one.
  const result = verifyAssertion({
    rpId: r.rpId,
    clientDataHash,
    authDataRaw,
    signature: got.sig,
    credentialPublicKey: fromB64url(located.credential.publicKeyCose),
    storedSignCount: located.credential.signCount,
  });
  return { signCount: result.signCount, clientDataJSON, authDataRaw, signature: got.sig };
}

/** The passkey a ticket is signed with: the most recently used (or enrolled) one. */
function ticketPasskey(store: AuthStore): EnrolledCredential | null {
  const list = passkeys(store);
  if (list.length === 0) {
    return null;
  }
  return list.reduce((a, b) =>
    (b.lastUsedAt ?? b.enrolledAt) > (a.lastUsedAt ?? a.enrolledAt) ? b : a,
  );
}

/**
 * The counter rule for a stored passkey: the TPM exemption only when its stored registration
 * still proves a non-exportable TPM key for this very credential; a store that claims the
 * exemption without that proof is refused outright (tampering).
 */
export function storedCounterPolicy(
  c: EnrolledCredential,
): "strict" | "tpm-non-exportable" | "synced" {
  if (c.counterPolicy === undefined) {
    return "strict";
  }
  // A synced passkey's: only for a passkey enrolled as one (no attestation; webauthn.ts allowSynced).
  if (c.counterPolicy === "synced") {
    if (credentialKind(c) === "passkey" && c.attestation.fmt === "none") {
      return "synced";
    }
    throw new WebAuthnError(
      "attestation-invalid",
      "the stored synced-passkey counter rule is on a credential not enrolled as a synced passkey",
    );
  }
  if (
    c.counterPolicy === "tpm-non-exportable" &&
    tpmCounterExemptionHolds({
      rpId: PASSKEY_RP_ID,
      credentialId: fromB64url(c.credentialId),
      publicKeyCose: fromB64url(c.publicKeyCose),
      evidence: c.tpmCounterEvidence,
      enrolledAt: c.enrolledAt,
    })
  ) {
    return "tpm-non-exportable";
  }
  throw new WebAuthnError(
    "attestation-invalid",
    "the stored counter exemption is not backed by a verified TPM attestation of this passkey",
  );
}

/** Accept a loopback ceremony's answer only from a loopback page, for the ceremony asked. */
function checkCeremonyAnswer(res: LoopbackCeremonyResult, kind: "create" | "get"): void {
  if (res.kind !== kind || !isLoopbackOrigin(res.origin)) {
    throw new WebAuthnError(
      "origin-mismatch",
      "the passkey answer did not come from a loopback page",
    );
  }
}

/**
 * One passkey assertion through the loopback page: a fresh challenge (or a
 * ticket body's hash), verified exactly like a security key's assertion
 * (UP, UV, not backup-eligible, signature, strictly increasing counter)
 * under the RP ID "localhost" and the page's exact origin.
 */
async function passkeyCeremony(
  r: Resolved,
  candidates: EnrolledCredential[],
  purpose: string,
  challenge: Uint8Array = randomBytes(32),
): Promise<{ credential: EnrolledCredential; ceremony: CeremonyResult }> {
  const issuedAt = performance.now();
  const res = await r.passkey(
    {
      kind: "get",
      challenge,
      allowCredentialIds: candidates.map((c) => fromB64url(c.credentialId)),
      title: `Confirm: ${purpose}`,
    },
    r.say,
  );
  if (performance.now() - issuedAt > CHALLENGE_TTL_MS) {
    throw new SecondFactorError(
      "challenge-expired",
      "the challenge expired before the passkey answered",
    );
  }
  checkCeremonyAnswer(res, "get");
  const credential = candidates.find(
    (c) =>
      Buffer.compare(Buffer.from(fromB64url(c.credentialId)), Buffer.from(res.credentialId)) === 0,
  );
  if (!credential) {
    throw new SecondFactorError("unknown-key", "the passkey used is not enrolled on this install");
  }
  if (!res.authenticatorData || !res.signature) {
    throw new WebAuthnError(
      "bad-authdata",
      "the passkey answer lacks authenticator data or a signature",
    );
  }
  const clientDataHash = verifyClientData(res.clientDataJSON, {
    type: "webauthn.get",
    challenge,
    origin: res.origin,
  });
  const result = verifyAssertion({
    rpId: PASSKEY_RP_ID,
    clientDataHash,
    authDataRaw: res.authenticatorData,
    signature: res.signature,
    credentialPublicKey: fromB64url(credential.publicKeyCose),
    storedSignCount: credential.signCount,
    counterPolicy: storedCounterPolicy(credential),
  });
  return {
    credential,
    ceremony: {
      signCount: result.signCount,
      clientDataJSON: res.clientDataJSON,
      authDataRaw: res.authenticatorData,
      signature: res.signature,
    },
  };
}

async function bumpFailures(r: Resolved, store: AuthStore): Promise<AuthStore> {
  const failures = store.failures + 1;
  const lockedUntil =
    failures >= FREE_FAILURES
      ? r.now() + Math.min(MAX_LOCKOUT_MS, 30_000 * 2 ** (failures - FREE_FAILURES))
      : store.lockedUntil;
  const next = { ...store, failures, lockedUntil };
  writeAuthStore(r.dir, next);
  return next;
}

/**
 * The gate. Resolves when the person proved both factors (or, for a
 * headless session start, presented a valid unlock ticket); throws
 * SecondFactorError otherwise. Audits every outcome.
 */
export async function assertSecondFactor(
  ctx: AuthContext,
  op: { purpose: AuthPurpose; detail?: string; allowTicket?: boolean },
): Promise<SecondFactorResult> {
  const { via, credential, ticket } = await runGate(ctx, op, null);
  return { via, credential, ...(ticket ? { ticket } : {}) };
}

/**
 * A headless session start whose ticket may be signed by a device-unlock
 * ticket signer (role "device-unlock-signer") in a device-factor store. For
 * the framework's device activation only (session.ts activateSession): a
 * result with `deviceUnlockSigner` authorizes nothing until the device-counted
 * grant bound to its ticket is spent, which deviceActivation enforces.
 */
export async function assertSessionStartForDeviceUnlock(
  ctx: AuthContext,
  op: { detail?: string },
): Promise<SecondFactorResult> {
  const res = await runGate(
    ctx,
    {
      purpose: "session-start",
      ...(op.detail ? { detail: op.detail } : {}),
      allowTicket: true,
      deviceUnlockSigner: true,
    },
    null,
  );
  const { via, credential, ticket, deviceUnlockSigner } = res;
  return {
    via,
    credential,
    ...(ticket ? { ticket } : {}),
    ...(deviceUnlockSigner ? { deviceUnlockSigner } : {}),
  };
}

type TicketSigning = {
  /** Build the ticket body for the located credential; its hash becomes the challenge. */
  body: (credential: EnrolledCredential) => TicketBody;
};

type GateOutcome = SecondFactorResult & {
  signedTicket?: { body: TicketBody; ceremony: CeremonyResult };
};

async function runGate(
  ctx: AuthContext,
  op: GateOp,
  signing: TicketSigning | null,
): Promise<GateOutcome> {
  const r = resolve(ctx);
  const base = {
    purpose: op.purpose,
    ...(op.detail ? { detail: op.detail } : {}),
    ...(op.legacyEnrollment ? { legacyAuthorization: true } : {}),
  };
  return guarded(r, "auth.second-factor", base, () => runGateChecked(r, base, op, signing));
}

async function runGateChecked(
  r: Resolved,
  base: Record<string, unknown>,
  op: GateOp,
  signing: TicketSigning | null,
): Promise<GateOutcome> {
  const refuse = async (
    err: SecondFactorError,
    extra: Record<string, unknown> = {},
  ): Promise<never> => {
    await record(r, "auth.second-factor", {
      ...base,
      outcome: "refused",
      code: err.code,
      ...extra,
    });
    throw markAudited(err);
  };
  // A broken `enclawed.auth` block never fails open: validate it first.
  try {
    r.config();
  } catch (err) {
    return refuse(err as SecondFactorError);
  }
  return withAuthLock(r.dir, r.lockWaitMs, async () => {
    let store: AuthStore;
    let refused: string[];
    let signers: EnrolledCredential[];
    let totp: TotpFactor[];
    let tpm: TpmFactor[];
    try {
      // Only credentials that are second factors take part (factorRefusal),
      // except for a legacy enrollment check: the legacy packed ones alone.
      const q = qualifiedStore(r, loadStore(r));
      refused = q.refused;
      signers = q.signers;
      store = op.legacyEnrollment ? { ...q.store, credentials: q.legacy } : q.store;
      totp = op.legacyEnrollment || op.deviceUnlockSigner ? [] : loadTotp(r);
      tpm = op.legacyEnrollment || op.deviceUnlockSigner ? [] : loadTpm(r);
      for (const why of [totpRefusal(r), tpmRefusal(r)]) {
        if (why) {
          refused.push(why);
        }
      }
    } catch (err) {
      return refuse(err as SecondFactorError);
    }
    if (
      op.deviceUnlockSigner &&
      (op.purpose !== "session-start" || op.legacyEnrollment || signing)
    ) {
      return refuse(
        new SecondFactorError(
          "internal-error",
          "a device-unlock ticket signer signs only a headless session start's ticket",
        ),
      );
    }
    if (
      op.legacyEnrollment &&
      (op.purpose !== "auth-change" || op.allowTicket !== false || signing)
    ) {
      return refuse(
        new SecondFactorError(
          "internal-error",
          "a legacy packed credential authorizes only the enrollment of a replacement",
        ),
      );
    }
    const deviceEnrolled =
      !op.legacyEnrollment && r.deviceFactor
        ? await r.deviceFactor.enrolled().catch(() => false)
        : false;
    if (
      store.credentials.length === 0 &&
      !deviceEnrolled &&
      totp.length === 0 &&
      tpm.length === 0
    ) {
      return refuse(
        new SecondFactorError(
          "not-enrolled",
          refused.length > 0
            ? `${refused.join("\n")}\n${ENROLL_INSTRUCTIONS}`
            : ENROLL_INSTRUCTIONS,
        ),
      );
    }
    if (store.lockedUntil !== null && r.now() < store.lockedUntil) {
      return refuse(
        new SecondFactorError(
          "backoff",
          `too many failed second-factor attempts; try again after ${new Date(store.lockedUntil).toISOString()}`,
        ),
        { failures: store.failures },
      );
    }

    if (!r.interactive) {
      if (op.purpose !== "session-start" || op.allowTicket === false) {
        return refuse(
          new SecondFactorError(
            "headless",
            `${op.purpose} needs a person at a terminal with an enrolled security key; unlock tickets cover session starts only`,
          ),
        );
      }
      const binding = currentBinding();
      // The device-unlock ticket signer verifies a ticket only for the internal device
      // unlock path, only in a device-factor store (no counted credential, the device
      // factor enrolled); its result is marked and needs the device's grant.
      const signerAllowed =
        op.deviceUnlockSigner === true && store.credentials.length === 0 && deviceEnrolled;
      const spent = consumeTicket({
        dir: r.dir,
        binding,
        now: r.now(),
        rpId: r.rpId,
        origin: r.origin,
        credentials: signerAllowed ? [...store.credentials, ...signers] : store.credentials,
      });
      if (!spent.ok) {
        return refuse(
          new SecondFactorError(
            spent.reason === "unbindable-platform" ? "unbindable-platform" : "no-ticket",
            spent.reason === "unbindable-platform"
              ? "this platform exposes no boot id, so a headless start cannot be bound to this boot; start interactively"
              : `no valid unlock ticket (${spent.reason}); a person must run: enclawed auth unlock`,
          ),
          { ticket: spent.reason },
        );
      }
      const bySigner = signerAllowed && signers.some((c) => c.id === spent.ticket.credential);
      await record(r, "auth.second-factor", {
        ...base,
        outcome: "verified",
        via: "ticket",
        credential: spent.ticket.credential,
        // The signature only: the launch still needs the device-counted grant (session.ts).
        ...(bySigner ? { deviceUnlockSigner: true, needs: "the device-counted unlock grant" } : {}),
        ticketExpiresAt: spent.ticket.expiresAt,
        ticketUsesLeft: spent.ticket.usesLeft,
      });
      return {
        via: "ticket",
        credential: spent.ticket.credential,
        ...(bySigner ? { deviceUnlockSigner: true as const } : {}),
        ticket: { digest: ticketDigest(spent.ticket), credentialId: spent.ticket.credentialId },
      };
    }

    // An authenticator app's code. Only a code this computer refused is a failed
    // attempt; a prompt cancelled or left empty is not. Each code works once.
    const viaTotp = async (): Promise<GateOutcome> => {
      let code: string | null = null;
      try {
        const which = totp.length === 1 ? ` (${totp[0].label})` : "";
        code = (await (r.readCode ?? readLineFromTty)(`Authenticator app code${which}: `)).trim();
      } catch {
        code = null;
      }
      if (!code) {
        await record(r, "auth.second-factor", {
          ...base,
          outcome: "refused",
          via: "totp",
          code: "cancelled",
          failures: null,
        });
        throw markAudited(
          new SecondFactorError(
            "verification-failed",
            "no authenticator code was entered (not counted as a failed attempt)",
          ),
        );
      }
      const fresh = loadTotp(r);
      const now = r.now();
      let hit: { factor: TotpFactor; step: number } | null = null;
      for (const f of fresh) {
        const step = matchTotp(f.secret, code, now, f.lastStep);
        if (step !== null && !hit) {
          hit = { factor: f, step };
        }
      }
      if (!hit) {
        const { failures } = await countFailure(r);
        await record(r, "auth.second-factor", {
          ...base,
          outcome: "refused",
          via: "totp",
          code: "wrong-code",
          failures,
        });
        throw markAudited(
          new SecondFactorError(
            "verification-failed",
            "the authenticator code is wrong, expired or already used (if the codes never work, check that this computer's clock is right)",
          ),
        );
      }
      const used = hit;
      writeTotpFactors(
        r.dir,
        readTotpFactors(r.dir).map((f) =>
          f.id === used.factor.id ? { ...f, lastStep: used.step, lastUsedAt: now } : f,
        ),
      );
      writeAuthStore(r.dir, { ...loadStore(r), failures: 0, lockedUntil: null });
      await record(r, "auth.second-factor", {
        ...base,
        outcome: "verified",
        via: "totp",
        credential: used.factor.id,
        label: used.factor.label,
        kind: "totp",
      });
      return { via: "totp", credential: used.factor.id };
    };
    // A key in this computer's TPM, used with a PIN. Only a PIN the TPM refused
    // is a failed attempt (it counts here and in the TPM's own lockout); a
    // prompt cancelled or left empty, or a TPM that cannot be reached, is not.
    // Null: no TPM can be used here now, so another factor may be tried.
    const viaTpm = async (): Promise<GateOutcome | null> => {
      const unavailable = r.tpm.unavailable();
      if (unavailable) {
        await record(r, "auth.second-factor", {
          ...base,
          outcome: "refused",
          via: "tpm",
          code: "tpm-unavailable",
          failures: null,
        });
        if (totp.length > 0) {
          r.say(`The TPM cannot be used (${unavailable}); using the authenticator app instead.`);
          return null;
        }
        throw markAudited(
          new SecondFactorError("no-device", `the enrolled TPM key cannot be used: ${unavailable}`),
        );
      }
      let pin: string | null = null;
      try {
        const which = tpm.length === 1 ? ` (${tpm[0].label})` : "";
        pin = await (r.readCode ?? readLineFromTty)(`TPM PIN${which}: `);
      } catch {
        pin = null;
      }
      if (!pin) {
        await record(r, "auth.second-factor", {
          ...base,
          outcome: "refused",
          via: "tpm",
          code: "cancelled",
          failures: null,
        });
        throw markAudited(
          new SecondFactorError(
            "verification-failed",
            "no PIN was entered (not counted as a failed attempt)",
          ),
        );
      }
      const message = tpmChallenge(op.detail ? `${op.purpose} (${op.detail})` : op.purpose);
      let lastError: { code: string; detail: string } | null = null;
      for (const f of loadTpm(r)) {
        const key = tpmKeyOf(f);
        const signed = r.tpm.sign(key, pin, message);
        if (signed.ok) {
          if (!tpmSignatureValid(key.pub, message, signed.signature)) {
            lastError = {
              code: "bad-signature",
              detail: "the TPM's signature is not the enrolled key's",
            };
            break;
          }
          const now = r.now();
          writeTpmFactors(
            r.dir,
            readTpmFactors(r.dir).map((x) => (x.id === f.id ? { ...x, lastUsedAt: now } : x)),
          );
          writeAuthStore(r.dir, { ...loadStore(r), failures: 0, lockedUntil: null });
          await record(r, "auth.second-factor", {
            ...base,
            outcome: "verified",
            via: "tpm",
            credential: f.id,
            label: f.label,
            kind: "tpm",
          });
          return { via: "tpm", credential: f.id };
        }
        lastError = { code: signed.code, detail: signed.detail };
        if (signed.code === "lockout") {
          break;
        }
      }
      const counted = lastError?.code === "wrong-pin" || lastError?.code === "bad-signature";
      const { failures } = counted ? await countFailure(r) : { failures: null };
      await record(r, "auth.second-factor", {
        ...base,
        outcome: "refused",
        via: "tpm",
        code: lastError?.code ?? "tpm-error",
        failures,
      });
      throw markAudited(
        new SecondFactorError(
          "verification-failed",
          lastError?.code === "wrong-pin"
            ? "the TPM refused the PIN"
            : `${lastError?.detail ?? "the TPM could not sign"}${counted ? "" : " (not counted as a failed attempt)"}`,
        ),
      );
    };
    // Through SSH, the person's own computer is elsewhere: no key is plugged in
    // here and no browser here is theirs, so the TPM's PIN, then the app's code, come first.
    if (tpm.length > 0 && !signing && inSshSession(r.env)) {
      const done = await viaTpm();
      if (done) {
        return done;
      }
    }
    if (totp.length > 0 && !signing && inSshSession(r.env)) {
      return viaTotp();
    }

    // Interactive: a FIDO2 key that is plugged in, else an enrolled passkey,
    // else an authenticator app's code, else the device-verified code.
    const located = securityKeys(store).length > 0 ? locateEnrolledKey(r, store) : null;
    if (located && !(located instanceof SecondFactorError)) {
      try {
        const ticketBody = signing ? signing.body(located.credential) : null;
        const ceremony = fido2Ceremony(
          r,
          located,
          ticketBody ? ticketChallenge(ticketBody) : undefined,
        );
        const signCount = ceremony.signCount;
        const fresh = loadStore(r);
        const credentials = fresh.credentials.map((c) =>
          c.id === located.credential.id ? { ...c, signCount, lastUsedAt: r.now() } : c,
        );
        writeAuthStore(r.dir, { ...fresh, credentials, failures: 0, lockedUntil: null });
        await record(r, "auth.second-factor", {
          ...base,
          outcome: "verified",
          via: "fido2",
          ...credentialRef(located.credential),
          signCount,
        });
        return {
          via: "fido2",
          credential: located.credential.id,
          ...(ticketBody ? { signedTicket: { body: ticketBody, ceremony } } : {}),
        };
      } catch (err) {
        if (err instanceof SecondFactorError && err.code === "audit-unavailable") {
          throw err;
        }
        const { failures } = await countFailure(r);
        await record(r, "auth.second-factor", {
          ...base,
          outcome: "refused",
          via: "fido2",
          code: failureCode(err),
          ...credentialRef(located.credential),
          failures,
        });
        throw markAudited(
          new SecondFactorError(
            "verification-failed",
            `second-factor verification failed: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
      }
    }
    let passkeyUnavailable: SecondFactorError | null = null;
    if (passkeys(store).length > 0) {
      const signer = signing ? ticketPasskey(store) : null;
      const ticketBody = signing && signer ? signing.body(signer) : null;
      try {
        const done = await passkeyCeremony(
          r,
          signer ? [signer] : passkeys(store),
          op.detail ? `${op.purpose} (${op.detail})` : op.purpose,
          ticketBody ? ticketChallenge(ticketBody) : undefined,
        );
        const signCount = done.ceremony.signCount;
        const fresh = loadStore(r);
        const credentials = fresh.credentials.map((c) =>
          c.id === done.credential.id ? { ...c, signCount, lastUsedAt: r.now() } : c,
        );
        writeAuthStore(r.dir, { ...fresh, credentials, failures: 0, lockedUntil: null });
        await record(r, "auth.second-factor", {
          ...base,
          outcome: "verified",
          via: "passkey",
          ...credentialRef(done.credential),
          signCount,
        });
        return {
          via: "passkey",
          credential: done.credential.id,
          ...(ticketBody ? { signedTicket: { body: ticketBody, ceremony: done.ceremony } } : {}),
        };
      } catch (err) {
        if (err instanceof SecondFactorError && err.code === "audit-unavailable") {
          throw err;
        }
        if (err instanceof PasskeyUnavailableError) {
          // No browser can reach the page: not an attempt. The device code may still be used.
          passkeyUnavailable = new SecondFactorError("no-device", err.message);
        } else {
          const { failures } = await countFailure(r);
          await record(r, "auth.second-factor", {
            ...base,
            outcome: "refused",
            via: "passkey",
            code: failureCode(err),
            failures,
          });
          throw markAudited(
            new SecondFactorError(
              "verification-failed",
              `second-factor verification failed: ${err instanceof Error ? err.message : String(err)}`,
            ),
          );
        }
      }
    }
    if (signing) {
      // A ticket must be signed by an enrolled security key or passkey; a code cannot sign it.
      return refuse(
        located instanceof SecondFactorError
          ? located
          : (passkeyUnavailable ??
              new SecondFactorError(
                "no-device",
                "an unlock ticket must be signed by an enrolled FIDO2 security key or passkey",
              )),
      );
    }
    if (tpm.length > 0) {
      const done = await viaTpm();
      if (done) {
        return done;
      }
    }
    if (totp.length > 0) {
      return viaTotp();
    }
    if (deviceEnrolled && r.deviceFactor && r.readCode) {
      // Only a code the device refused is a failed attempt. A prompt cancelled, or
      // left empty, sends nothing to the device; a device that errors gave no verdict.
      let verdict: { ok: true } | { ok: false; code: string };
      let code: string | null = null;
      try {
        code = (await r.readCode(`${r.deviceFactor.label}: `)).trim();
      } catch {
        code = null;
      }
      if (!code) {
        verdict = { ok: false, code: "cancelled" };
      } else {
        try {
          verdict = await r.deviceFactor.verify({ purpose: op.purpose, code });
        } catch {
          verdict = { ok: false, code: "device-error" };
        }
      }
      if (!verdict.ok && (verdict.code === "cancelled" || verdict.code === "device-error")) {
        await record(r, "auth.second-factor", {
          ...base,
          outcome: "refused",
          via: "device-totp",
          code: verdict.code,
          failures: null,
        });
        throw markAudited(
          new SecondFactorError(
            "verification-failed",
            verdict.code === "cancelled"
              ? "no authenticator code was entered (not counted as a failed attempt)"
              : "the device could not check the code (not counted as a failed attempt)",
          ),
        );
      }
      if (verdict.ok) {
        writeAuthStore(r.dir, { ...loadStore(r), failures: 0, lockedUntil: null });
        await record(r, "auth.second-factor", { ...base, outcome: "verified", via: "device-totp" });
        return { via: "device-totp", credential: null };
      }
      const { failures } = await countFailure(r);
      await record(r, "auth.second-factor", {
        ...base,
        outcome: "refused",
        via: "device-totp",
        code: verdict.code,
        failures,
      });
      throw markAudited(
        new SecondFactorError(
          "verification-failed",
          verdict.code === "clock-disagrees"
            ? // Enclaweder command set 0.6 (ERR_TIME): the code may well be right; the clocks are not.
              CLOCK_DISAGREES_TEXT
            : "the device refused the code",
        ),
      );
    }
    return refuse(
      passkeyUnavailable ??
        (located instanceof SecondFactorError
          ? located
          : new SecondFactorError("no-device", "no enrolled second factor is available")),
    );
  });
}

// ─── Enrollment, removal, unlock, status ─────────────────────────────────

export type EnrollResult = { credential: EnrolledCredential; total: number };

export async function enrollSecurityKey(
  ctx: AuthContext,
  opts: { label: string; alg?: "es256" | "eddsa" },
): Promise<EnrollResult> {
  const r = resolve(ctx);
  return guarded(r, "auth.enroll", { label: opts.label }, async () => {
    const label = opts.label.trim();
    if (!/^[\w .@-]{1,64}$/.test(label)) {
      throw new SecondFactorError(
        "no-such-factor",
        "a label is 1-64 letters, digits, spaces or . _ @ -",
      );
    }
    const fail = async (code: string, err: SecondFactorError | Error): Promise<never> => {
      await record(r, "auth.enroll", { outcome: "refused", code, label });
      throw markAudited(
        err instanceof SecondFactorError
          ? err
          : new SecondFactorError("verification-failed", `enrollment refused: ${err.message}`),
      );
    };
    if (!r.interactive) {
      return fail(
        "headless",
        new SecondFactorError(
          "headless",
          "enrolling a security key needs a person at the terminal",
        ),
      );
    }
    const config = r.config();
    const authorizedBy = await proveExistingFactor(ctx, r, label);
    return withAuthLock(r.dir, r.lockWaitMs, async () => {
      const store = loadStore(r);
      // A key whose enrollment is no longer a second factor may be enrolled again.
      const factors = qualifiedStore(r, store).store;
      let devices: Fido2DeviceInfo[];
      try {
        devices = r.transport.listDevices();
      } catch (err) {
        return fail("tools-missing", err as Error);
      }
      const usable: Fido2DeviceInfo[] = [];
      const refusals: string[] = [];
      for (const d of devices) {
        const why = deviceRefusal(d);
        if (why) {
          refusals.push(why.message);
          continue;
        }
        const holdsEnrolled = securityKeys(factors).some((c) =>
          r.transport.hasCredential({
            device: d,
            rpId: r.rpId,
            credentialId: fromB64url(c.credentialId),
          }),
        );
        if (!holdsEnrolled) {
          usable.push(d);
        }
      }
      if (usable.length !== 1) {
        const msg =
          usable.length === 0
            ? refusals.length > 0
              ? `no acceptable new security key: ${refusals.join("; ")}`
              : "plug in the new security key (keys already enrolled here are not enrolled twice)"
            : "more than one new security key is plugged in; plug in only the one to enroll";
        return fail(
          usable.length === 0 ? "no-device" : "ambiguous-device",
          new SecondFactorError(usable.length === 0 ? "no-device" : "ambiguous-device", msg),
        );
      }
      const device = usable[0];
      const alg = opts.alg ?? (device.algorithms.includes("es256") ? "es256" : "eddsa");
      const challenge = randomBytes(32);
      const clientDataJSON = Buffer.from(
        JSON.stringify({
          type: "webauthn.create",
          challenge: b64url(challenge),
          origin: r.origin,
          crossOrigin: false,
        }),
      );
      const clientDataHash = verifyClientData(clientDataJSON, {
        type: "webauthn.create",
        challenge,
        origin: r.origin,
      });
      r.say(
        `Enrolling ${device.description || device.path}: touch the key and enter its PIN when asked.`,
      );
      try {
        const issuedAt = performance.now();
        const made = r.transport.makeCredential({
          device,
          clientDataHash,
          rpId: r.rpId,
          userName: `enclawed@${r.rpId}`,
          userId: randomBytes(32),
          alg,
        });
        if (performance.now() - issuedAt > CHALLENGE_TTL_MS) {
          throw new SecondFactorError(
            "challenge-expired",
            "the challenge expired before the key answered",
          );
        }
        if (
          made.rpId !== r.rpId ||
          Buffer.compare(Buffer.from(made.clientDataHash), Buffer.from(clientDataHash)) !== 0
        ) {
          throw new WebAuthnError(
            "client-data-hash-mismatch",
            "the authenticator answered a different challenge",
          );
        }
        const authDataRaw = unwrapCborByteString(made.authDataCbor);
        const reg = verifyRegistration({
          rpId: r.rpId,
          clientDataHash,
          fmt: made.fmt,
          authDataRaw,
          stmt: { sig: made.sig, x5c: made.x5c },
          credentialId: made.credentialId,
          policy: { allowedAuthenticators: config.allowedAuthenticators, now: r.now() },
          ...(r.packedTrust ? { packedTrust: r.packedTrust } : {}),
        });
        if (device.aaguid && device.aaguid.replace(/-/g, "") !== reg.aaguid.replace(/-/g, "")) {
          throw new WebAuthnError(
            "attestation-invalid",
            "the attested AAGUID differs from the key's own report",
          );
        }
        const credential: EnrolledCredential = {
          id: randomBytes(4).toString("hex"),
          label,
          credentialId: b64url(reg.credentialId),
          alg: reg.publicKey.alg,
          publicKeyCose: b64url(reg.publicKey.cose),
          signCount: reg.signCount,
          aaguid: reg.aaguid,
          attestation: reg.attestation,
          ...(reg.attestation.fmt === "packed"
            ? {
                packedEvidence: {
                  authData: b64url(authDataRaw),
                  clientDataHash: b64url(clientDataHash),
                  sig: b64url(made.sig),
                  x5c: made.x5c.map((c) => b64url(c)),
                },
              }
            : {}),
          enrolledAt: r.now(),
          lastUsedAt: null,
        };
        const next = { ...loadStore(r), credentials: [...store.credentials, credential] };
        writeAuthStore(r.dir, next);
        await record(r, "auth.enroll", {
          outcome: "enrolled",
          ...credentialRef(credential),
          alg: credential.alg,
          publicKeySha256: Buffer.from(sha256(reg.publicKey.cose)).toString("hex"),
          attestationCertSha256: reg.attestation.certSha256,
          attestationSubject: reg.attestation.certSubject,
          allowedAs: reg.attestation.allowedAs,
          ...(authorizedBy ? { authorizedByLegacyCredential: authorizedBy.legacyCredential } : {}),
          total: next.credentials.length,
          firstFactor: store.credentials.length === 0,
        });
        return { credential, total: next.credentials.length };
      } catch (err) {
        if (err instanceof SecondFactorError && err.code === "audit-unavailable") {
          throw err;
        }
        return fail(failureCode(err), err as Error);
      }
    });
  });
}

/**
 * Adding a factor changes who can pass the gate: when any factor is
 * enrolled (a key, a passkey or the device-verified code), prove one first.
 */
async function proveExistingFactor(
  ctx: AuthContext,
  r: Resolved,
  label: string,
): Promise<{ legacyCredential: string } | null> {
  const { store: before, legacy } = qualifiedStore(r, loadStore(r));
  const deviceEnrolled = r.deviceFactor
    ? await r.deviceFactor.enrolled().catch(() => false)
    : false;
  if (before.credentials.length > 0 || deviceEnrolled || terminalFactorCount(r) > 0) {
    await assertSecondFactor(ctx, {
      purpose: "auth-change",
      detail: `enroll ${label}`,
      allowTicket: false,
    });
    return null;
  }
  // No counted factor, but packed enrollments that no longer count (factorRefusal):
  // one of them must authorize this enrollment, which is all it may ever authorize.
  // The replacement itself passes the attestation rule like any other enrollment.
  if (legacy.length > 0) {
    const res = await runGate(
      ctx,
      {
        purpose: "auth-change",
        detail: `enroll ${label} (replaces a packed enrollment that no longer counts)`,
        allowTicket: false,
        legacyEnrollment: true,
      },
      null,
    );
    return { legacyCredential: res.credential ?? "unknown" };
  }
  return null;
}

/**
 * Enroll this computer's device-bound platform passkey through the loopback
 * page: a fresh challenge and user id, a "tpm", "apple" or "android-key"
 * attestation (or a security key's "packed" one, when the person used a key
 * through the browser) verified against its pinned vendor root, UP and UV
 * set, not backup-eligible. The credential is kept with kind "passkey".
 */
export async function enrollPasskey(
  ctx: AuthContext,
  opts: { label: string },
): Promise<EnrollResult> {
  const r = resolve(ctx);
  return guarded(r, "auth.enroll", { label: opts.label, kind: "passkey" }, async () => {
    const label = opts.label.trim();
    if (!/^[\w .@-]{1,64}$/.test(label)) {
      throw new SecondFactorError(
        "no-such-factor",
        "a label is 1-64 letters, digits, spaces or . _ @ -",
      );
    }
    const fail = async (code: string, err: SecondFactorError | Error): Promise<never> => {
      await record(r, "auth.enroll", { outcome: "refused", code, label, kind: "passkey" });
      throw markAudited(
        err instanceof SecondFactorError
          ? err
          : new SecondFactorError(
              err instanceof PasskeyUnavailableError ? "no-device" : "verification-failed",
              `enrollment refused: ${err.message}`,
            ),
      );
    };
    if (!r.interactive) {
      return fail(
        "headless",
        new SecondFactorError("headless", "enrolling a passkey needs a person at the terminal"),
      );
    }
    const config = r.config();
    const authorizedBy = await proveExistingFactor(ctx, r, label);
    return withAuthLock(r.dir, r.lockWaitMs, async () => {
      const store = loadStore(r);
      const challenge = randomBytes(32);
      try {
        const issuedAt = performance.now();
        const res = await r.passkey(
          {
            kind: "create",
            challenge,
            userId: randomBytes(32),
            userName: `enclawed ${label}`,
            excludeCredentialIds: passkeys(store).map((c) => fromB64url(c.credentialId)),
            title: `Enroll this device's passkey as "${label}"`,
          },
          r.say,
        );
        if (performance.now() - issuedAt > CHALLENGE_TTL_MS) {
          throw new SecondFactorError(
            "challenge-expired",
            "the challenge expired before the passkey answered",
          );
        }
        checkCeremonyAnswer(res, "create");
        if (!res.attestationObject) {
          throw new WebAuthnError("attestation-format", "the passkey answer lacks an attestation");
        }
        const clientDataHash = verifyClientData(res.clientDataJSON, {
          type: "webauthn.create",
          challenge,
          origin: res.origin,
        });
        const att = decodeAttestationObject(res.attestationObject);
        const reg = verifyRegistration({
          rpId: PASSKEY_RP_ID,
          clientDataHash,
          fmt: att.fmt,
          authDataRaw: att.authDataRaw,
          stmt: att.stmt,
          credentialId: res.credentialId,
          policy: { allowedAuthenticators: config.allowedAuthenticators, now: r.now() },
          ...(r.packedTrust ? { packedTrust: r.packedTrust } : {}),
          // Synced passkeys (iCloud Keychain, Google Password Manager ...) are passkeys too.
          allowSynced: true,
        });
        const id = b64url(reg.credentialId);
        if (store.credentials.some((c) => c.credentialId === id)) {
          throw new WebAuthnError("credential-id-mismatch", "this passkey is already enrolled");
        }
        const credential: EnrolledCredential = {
          id: randomBytes(4).toString("hex"),
          label,
          credentialId: id,
          kind: "passkey",
          // A verified TPM statement proves a key the TPM made and cannot export: no clone to
          // detect, so its counter may stay at 0. Kept with the statement that proves it.
          // A synced passkey: the same key is on several devices by design, so its counter (which
          // these keep at 0) cannot reveal a copy.
          ...(reg.attestation.fmt === "none" ? { counterPolicy: "synced" as const } : {}),
          ...(reg.attestation.fmt === "tpm"
            ? {
                counterPolicy: "tpm-non-exportable" as const,
                tpmCounterEvidence: {
                  attestationObject: b64url(res.attestationObject),
                  clientDataHash: b64url(clientDataHash),
                },
              }
            : {}),
          alg: reg.publicKey.alg,
          publicKeyCose: b64url(reg.publicKey.cose),
          signCount: reg.signCount,
          aaguid: reg.aaguid,
          attestation: reg.attestation,
          ...(reg.attestation.fmt === "packed"
            ? {
                packedEvidence: {
                  authData: b64url(att.authDataRaw),
                  clientDataHash: b64url(clientDataHash),
                  sig: b64url(att.stmt.sig),
                  x5c: att.stmt.x5c.map((c) => b64url(c)),
                  ...(typeof att.stmt.alg === "number" ? { alg: att.stmt.alg } : {}),
                },
              }
            : {}),
          enrolledAt: r.now(),
          lastUsedAt: null,
        };
        const next = { ...loadStore(r), credentials: [...store.credentials, credential] };
        writeAuthStore(r.dir, next);
        await record(r, "auth.enroll", {
          outcome: "enrolled",
          ...credentialRef(credential),
          alg: credential.alg,
          fmt: reg.attestation.fmt,
          attestationAlg: reg.attestation.alg ?? null,
          publicKeySha256: Buffer.from(sha256(reg.publicKey.cose)).toString("hex"),
          attestationCertSha256: reg.attestation.certSha256,
          attestationSubject: reg.attestation.certSubject,
          allowedAs: reg.attestation.allowedAs,
          ...(authorizedBy ? { authorizedByLegacyCredential: authorizedBy.legacyCredential } : {}),
          total: next.credentials.length,
          firstFactor: store.credentials.length === 0,
        });
        return { credential, total: next.credentials.length };
      } catch (err) {
        if (err instanceof SecondFactorError && err.code === "audit-unavailable") {
          throw err;
        }
        return fail(failureCode(err), err as Error);
      }
    });
  });
}

export type TotpEnrollResult = { factor: TotpFactorView; total: number };

/**
 * Enroll an authenticator app (TOTP) through the terminal alone: a QR code
 * and the key to type, then one code from the app to show it was set up
 * right. For a person on SSH, where no security key is plugged in and no
 * browser of theirs can open the passkey page. Its secret is kept on this
 * computer (totp.ts), so it is the weakest factor Enclawed accepts.
 */
export async function enrollTotp(
  ctx: AuthContext,
  opts: { label: string },
): Promise<TotpEnrollResult> {
  const r = resolve(ctx);
  return guarded(r, "auth.enroll", { label: opts.label, kind: "totp" }, async () => {
    const label = opts.label.trim();
    if (!/^[\w .@-]{1,64}$/.test(label)) {
      throw new SecondFactorError(
        "no-such-factor",
        "a label is 1-64 letters, digits, spaces or . _ @ -",
      );
    }
    const fail = async (code: string, err: SecondFactorError): Promise<never> => {
      await record(r, "auth.enroll", { outcome: "refused", code, label, kind: "totp" });
      throw markAudited(err);
    };
    if (!r.interactive) {
      return fail(
        "headless",
        new SecondFactorError(
          "headless",
          "enrolling an authenticator app needs a person at the terminal",
        ),
      );
    }
    if (r.config().allowedAuthenticators.length > 0) {
      return fail(
        "not-allowed",
        new SecondFactorError(
          "config-invalid",
          "an authenticator app cannot be enrolled here: enclawed.auth.allowedAuthenticators lists the authenticator models that may be used",
        ),
      );
    }
    const authorizedBy = await proveExistingFactor(ctx, r, label);
    const secret = newTotpSecret();
    const uri = otpauthUri({ secret, account: label });
    const qr = await terminalQr(uri);
    r.say(
      "Add Enclawed to your authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, Authy ...).",
    );
    if (qr) {
      r.say("Scan this code with the app:");
      r.say("");
      r.say(qr.replace(/\n+$/, ""));
      r.say("");
      r.say("Or add it by hand:");
    }
    r.say(`  account:  Enclawed:${label}`);
    r.say(`  key:      ${groupedSecret(secret)}`);
    r.say("  type:     time-based, 6 digits, every 30 seconds");
    r.say("");
    r.say("Keep this key private: anyone with it can make codes. It is shown only now.");
    let step: number | null = null;
    for (let attempt = 1; attempt <= 3 && step === null; attempt++) {
      let code = "";
      try {
        code = (await (r.readCode ?? readLineFromTty)("Code the app shows now: ")).trim();
      } catch {
        code = "";
      }
      if (!code) {
        return fail(
          "cancelled",
          new SecondFactorError("verification-failed", "enrollment cancelled: no code was entered"),
        );
      }
      step = matchTotp(secret, code, r.now(), null);
      if (step === null && attempt < 3) {
        r.say(
          "That code does not match. Check that the app's entry was added as above and that this computer's clock is right, then try the next code.",
        );
      }
    }
    if (step === null) {
      return fail(
        "wrong-code",
        new SecondFactorError(
          "verification-failed",
          "enrollment refused: the app's codes did not match (check this computer's clock: date -u)",
        ),
      );
    }
    const enrolledStep = step;
    return withAuthLock(r.dir, r.lockWaitMs, async () => {
      const existing = readTotpFactors(r.dir);
      const factor: TotpFactor = {
        id: randomBytes(4).toString("hex"),
        label,
        secret,
        enrolledAt: r.now(),
        // The code typed to enroll is spent: it cannot also pass the gate.
        lastStep: enrolledStep,
        lastUsedAt: null,
      };
      writeTotpFactors(r.dir, [...existing, factor]);
      const counted = qualifiedStore(r, loadStore(r)).store.credentials.length;
      const total = counted + existing.length + 1;
      await record(r, "auth.enroll", {
        outcome: "enrolled",
        credential: factor.id,
        label,
        kind: "totp",
        ...(authorizedBy ? { authorizedByLegacyCredential: authorizedBy.legacyCredential } : {}),
        total,
        firstFactor: total === 1,
      });
      return { factor: totpView(factor), total };
    });
  });
}

async function removeTotp(
  ctx: AuthContext,
  r: Resolved,
  id: string,
  store: AuthStore,
): Promise<{ remaining: number }> {
  const target = readTotpFactors(r.dir).find((f) => f.id === id);
  if (!target) {
    throw new SecondFactorError("no-such-factor", `no enrolled factor has id ${id}`);
  }
  const deviceEnrolled = r.deviceFactor
    ? await r.deviceFactor.enrolled().catch(() => false)
    : false;
  const counted = loadTotp(r);
  const targetIsFactor = counted.some((f) => f.id === id);
  const keys = qualifiedStore(r, store).store.credentials.length;
  const ref = { credential: id, label: target.label, kind: "totp" };
  if (targetIsFactor && keys + counted.length + loadTpm(r).length + (deviceEnrolled ? 1 : 0) <= 1) {
    await record(r, "auth.remove", { outcome: "refused", code: "last-factor", ...ref });
    throw markAudited(
      new SecondFactorError(
        "last-factor",
        "refusing to remove the last enrolled second factor; enroll a replacement first (enclawed auth enroll)",
      ),
    );
  }
  await assertSecondFactor(ctx, {
    purpose: "auth-change",
    detail: `remove ${id}`,
    allowTicket: false,
  });
  return withAuthLock(r.dir, r.lockWaitMs, async () => {
    const left = readTotpFactors(r.dir).filter((f) => f.id !== id);
    writeTotpFactors(r.dir, left);
    const remaining = loadStore(r).credentials.length + left.length + readTpmFactors(r.dir).length;
    await record(r, "auth.remove", { outcome: "removed", ...ref, remaining });
    return { remaining };
  });
}

export type TpmEnrollResult = { factor: TpmFactorView; total: number };

/**
 * Enroll a key in this computer's TPM, used with a PIN, through the terminal
 * alone (tpm.ts). The PIN is asked twice; the TPM then signs a challenge with
 * it, checked against the public key, before anything is stored.
 */
export async function enrollTpm(
  ctx: AuthContext,
  opts: { label: string },
): Promise<TpmEnrollResult> {
  const r = resolve(ctx);
  return guarded(r, "auth.enroll", { label: opts.label, kind: "tpm" }, async () => {
    const label = opts.label.trim();
    if (!/^[\w .@-]{1,64}$/.test(label)) {
      throw new SecondFactorError(
        "no-such-factor",
        "a label is 1-64 letters, digits, spaces or . _ @ -",
      );
    }
    const fail = async (code: string, err: SecondFactorError): Promise<never> => {
      await record(r, "auth.enroll", { outcome: "refused", code, label, kind: "tpm" });
      throw markAudited(err);
    };
    if (!r.interactive) {
      return fail(
        "headless",
        new SecondFactorError("headless", "enrolling a TPM key needs a person at the terminal"),
      );
    }
    if (r.config().allowedAuthenticators.length > 0) {
      return fail(
        "not-allowed",
        new SecondFactorError(
          "config-invalid",
          "a TPM key cannot be enrolled here: enclawed.auth.allowedAuthenticators lists the authenticator models that may be used",
        ),
      );
    }
    const unavailable = r.tpm.unavailable();
    if (unavailable) {
      return fail(
        "tpm-unavailable",
        new SecondFactorError("no-device", `no TPM can be used: ${unavailable}`),
      );
    }
    const authorizedBy = await proveExistingFactor(ctx, r, label);
    r.say(
      `Choose a PIN for the TPM key (${TPM_PIN_MIN}-${TPM_PIN_MAX} characters). The TPM locks itself after repeated wrong PINs, so it cannot be guessed.`,
    );
    const ask = async (prompt: string): Promise<string> => {
      try {
        return await (r.readCode ?? readLineFromTty)(prompt);
      } catch {
        return "";
      }
    };
    const pin = await ask("New TPM PIN: ");
    if (!pin) {
      return fail(
        "cancelled",
        new SecondFactorError("verification-failed", "enrollment cancelled: no PIN was entered"),
      );
    }
    if (pin.length < TPM_PIN_MIN || pin.length > TPM_PIN_MAX) {
      return fail(
        "weak-pin",
        new SecondFactorError(
          "verification-failed",
          `the PIN must be ${TPM_PIN_MIN}-${TPM_PIN_MAX} characters`,
        ),
      );
    }
    if ((await ask("The same PIN again: ")) !== pin) {
      return fail(
        "pin-mismatch",
        new SecondFactorError("verification-failed", "the two PINs differ; nothing was enrolled"),
      );
    }
    let key: { pub: Buffer; priv: Buffer };
    try {
      key = r.tpm.createKey(pin);
    } catch (err) {
      return fail(
        "tpm-error",
        new SecondFactorError(
          "no-device",
          `the TPM could not create the key: ${(err as Error).message}`,
        ),
      );
    }
    const shape = tpmPublicKey(key.pub);
    if ("error" in shape) {
      return fail(
        "tpm-error",
        new SecondFactorError(
          "no-device",
          `the TPM's key is not one Enclawed accepts: ${shape.error}`,
        ),
      );
    }
    // The key works with this PIN before it is kept.
    const message = tpmChallenge("enroll");
    const signed = r.tpm.sign(key, pin, message);
    if (!signed.ok || !tpmSignatureValid(key.pub, message, signed.signature)) {
      return fail(
        "tpm-error",
        new SecondFactorError(
          "no-device",
          `the TPM's key did not sign with the PIN: ${signed.ok ? "bad signature" : signed.detail}`,
        ),
      );
    }
    return withAuthLock(r.dir, r.lockWaitMs, async () => {
      const existing = readTpmFactors(r.dir);
      const factor: TpmFactor = {
        id: randomBytes(4).toString("hex"),
        label,
        pub: key.pub.toString("base64"),
        priv: key.priv.toString("base64"),
        enrolledAt: r.now(),
        lastUsedAt: null,
      };
      writeTpmFactors(r.dir, [...existing, factor]);
      const counted = qualifiedStore(r, loadStore(r)).store.credentials.length;
      const total = counted + loadTotp(r).length + existing.length + 1;
      await record(r, "auth.enroll", {
        outcome: "enrolled",
        credential: factor.id,
        label,
        kind: "tpm",
        ...(authorizedBy ? { authorizedByLegacyCredential: authorizedBy.legacyCredential } : {}),
        total,
        firstFactor: total === 1,
      });
      return { factor: tpmView(factor), total };
    });
  });
}

async function removeTpm(
  ctx: AuthContext,
  r: Resolved,
  id: string,
  store: AuthStore,
): Promise<{ remaining: number }> {
  const target = readTpmFactors(r.dir).find((f) => f.id === id);
  if (!target) {
    throw new SecondFactorError("no-such-factor", `no enrolled factor has id ${id}`);
  }
  const deviceEnrolled = r.deviceFactor
    ? await r.deviceFactor.enrolled().catch(() => false)
    : false;
  const counted = loadTpm(r);
  const targetIsFactor = counted.some((f) => f.id === id);
  const keys = qualifiedStore(r, store).store.credentials.length;
  const ref = { credential: id, label: target.label, kind: "tpm" };
  if (
    targetIsFactor &&
    keys + counted.length + loadTotp(r).length + (deviceEnrolled ? 1 : 0) <= 1
  ) {
    await record(r, "auth.remove", { outcome: "refused", code: "last-factor", ...ref });
    throw markAudited(
      new SecondFactorError(
        "last-factor",
        "refusing to remove the last enrolled second factor; enroll a replacement first (enclawed auth enroll)",
      ),
    );
  }
  await assertSecondFactor(ctx, {
    purpose: "auth-change",
    detail: `remove ${id}`,
    allowTicket: false,
  });
  return withAuthLock(r.dir, r.lockWaitMs, async () => {
    const left = readTpmFactors(r.dir).filter((f) => f.id !== id);
    writeTpmFactors(r.dir, left);
    const remaining = loadStore(r).credentials.length + left.length + readTotpFactors(r.dir).length;
    await record(r, "auth.remove", { outcome: "removed", ...ref, remaining });
    return { remaining };
  });
}

export async function removeSecurityKey(
  ctx: AuthContext,
  opts: { id: string },
): Promise<{ remaining: number }> {
  const r = resolve(ctx);
  return guarded(r, "auth.remove", { credential: opts.id }, async () => {
    const store = loadStore(r);
    const target = store.credentials.find((c) => c.id === opts.id);
    const totpCount = terminalFactorCount(r);
    if (!target && readTotpFactors(r.dir).some((f) => f.id === opts.id)) {
      return removeTotp(ctx, r, opts.id, store);
    }
    if (!target && readTpmFactors(r.dir).some((f) => f.id === opts.id)) {
      return removeTpm(ctx, r, opts.id, store);
    }
    if (!target) {
      await record(r, "auth.remove", {
        outcome: "refused",
        code: "no-such-factor",
        credential: opts.id,
      });
      throw markAudited(
        new SecondFactorError(
          "no-such-factor",
          `no enrolled key has id ${opts.id} (see: enclawed auth status)`,
        ),
      );
    }
    const deviceEnrolled = r.deviceFactor
      ? await r.deviceFactor.enrolled().catch(() => false)
      : false;
    // Removing a credential that is no second factor leaves every factor in place.
    const factors = qualifiedStore(r, store).store.credentials;
    const targetIsFactor = factors.some((c) => c.id === target.id);
    if (targetIsFactor && factors.length + totpCount + (deviceEnrolled ? 1 : 0) <= 1) {
      await record(r, "auth.remove", {
        outcome: "refused",
        code: "last-factor",
        ...credentialRef(target),
      });
      throw new SecondFactorError(
        "last-factor",
        "refusing to remove the last enrolled second factor; enroll a replacement first (enclawed auth enroll)",
      );
    }
    await assertSecondFactor(ctx, {
      purpose: "auth-change",
      detail: `remove ${target.id}`,
      allowTicket: false,
    });
    return withAuthLock(r.dir, r.lockWaitMs, async () => {
      const fresh = loadStore(r);
      const credentials = fresh.credentials.filter((c) => c.id !== target.id);
      const left = qualifiedStore(r, { ...fresh, credentials }).store.credentials;
      if (targetIsFactor && left.length + terminalFactorCount(r) + (deviceEnrolled ? 1 : 0) < 1) {
        throw new SecondFactorError(
          "last-factor",
          "refusing to remove the last enrolled second factor",
        );
      }
      writeAuthStore(r.dir, { ...fresh, credentials });
      // A ticket issued before the change does not outlive it.
      revokeTicket(r.dir);
      await record(r, "auth.remove", {
        outcome: "removed",
        ...credentialRef(target),
        remaining: credentials.length,
      });
      return { remaining: credentials.length };
    });
  });
}

export async function unlockForHeadlessStart(
  ctx: AuthContext,
  opts: { minutes?: number; uses?: number },
): Promise<UnlockTicket> {
  const r = resolve(ctx);
  return guarded(r, "auth.ticket", { scope: "session-start" }, async () => {
    const config = r.config();
    const binding = currentBinding();
    if (!binding) {
      await record(r, "auth.ticket", { outcome: "refused", code: "unbindable-platform" });
      throw new SecondFactorError(
        "unbindable-platform",
        "this platform exposes no boot id; unlock tickets are unavailable",
      );
    }
    let minutes: number;
    try {
      minutes = ticketMinutes({
        requested: opts.minutes,
        configuredDefault: config.unlockMinutes,
        configuredMax: config.maxUnlockMinutes,
      });
    } catch (err) {
      await record(r, "auth.ticket", { outcome: "refused", code: "config-invalid" });
      throw markAudited(new SecondFactorError("config-invalid", (err as Error).message));
    }
    const uses = opts.uses ?? 1;
    if (!Number.isInteger(uses) || uses < 1 || uses > TICKET_MAX_USES) {
      await record(r, "auth.ticket", { outcome: "refused", code: "config-invalid" });
      throw markAudited(
        new SecondFactorError("config-invalid", `--uses must be between 1 and ${TICKET_MAX_USES}`),
      );
    }
    // The security key signs the ticket body itself (its hash is the challenge).
    const proof = await runGate(
      ctx,
      { purpose: "unlock", allowTicket: false },
      {
        body: (credential) =>
          newTicketBody({ rpId: r.rpId, binding, minutes, uses, credential, now: r.now() }),
      },
    );
    const signed = proof.signedTicket;
    if (!signed) {
      throw new SecondFactorError(
        "no-device",
        "an unlock ticket must be signed by an enrolled FIDO2 security key or passkey",
      );
    }
    return withAuthLock(r.dir, r.lockWaitMs, async () => {
      writeSignedTicket(r.dir, {
        body: signed.body,
        clientDataJSON: signed.ceremony.clientDataJSON,
        authDataRaw: signed.ceremony.authDataRaw,
        signature: signed.ceremony.signature,
      });
      await record(r, "auth.ticket", {
        outcome: "issued",
        scope: signed.body.scope,
        credential: signed.body.credential,
        expiresAt: signed.body.expiresAt,
        uses: signed.body.uses,
        signCount: signed.ceremony.signCount,
      });
      return { ...signed.body, usesLeft: signed.body.uses };
    });
  });
}

export async function revokeUnlockTicket(ctx: AuthContext): Promise<boolean> {
  const r = resolve(ctx);
  return guarded(r, "auth.ticket", { action: "revoke" }, async () => {
    const had = await withAuthLock(r.dir, r.lockWaitMs, async () => revokeTicket(r.dir));
    await record(r, "auth.ticket", { outcome: "revoked", existed: had });
    return had;
  });
}

export type AuthStatus = {
  rpId: string;
  dir: string;
  credentials: Array<Omit<EnrolledCredential, "publicKeyCose" | "credentialId">>;
  deviceFactor: { label: string; enrolled: boolean } | null;
  /** Authenticator-app factors (never their secrets); `counted` false where the allowlist excludes them. */
  totp: Array<TotpFactorView & { counted: boolean }>;
  /** TPM keys used with a PIN; `counted` false where the allowlist excludes them. */
  tpm: Array<TpmFactorView & { counted: boolean }>;
  failures: number;
  lockedUntil: number | null;
  ticket: { expiresAt: number; usesLeft: number; valid: boolean } | null;
  config:
    | { unlockMinutes: number; maxUnlockMinutes: number; allowlist: string[] }
    | { error: string };
  warnings: string[];
};

export async function secondFactorStatus(ctx: AuthContext): Promise<AuthStatus> {
  const r = resolve(ctx);
  const store = loadStore(r);
  let config: AuthStatus["config"];
  try {
    const c = r.config();
    config = {
      unlockMinutes: c.unlockMinutes,
      maxUnlockMinutes: c.maxUnlockMinutes,
      allowlist: c.allowedAuthenticators.map((a) => a.description ?? a.aaguid),
    };
  } catch (err) {
    config = { error: (err as Error).message };
  }
  const deviceEnrolled = r.deviceFactor
    ? await r.deviceFactor.enrolled().catch(() => false)
    : false;
  const t = readTicket(r.dir);
  const binding = currentBinding();
  const { store: factors, refused } = qualifiedStore(r, store);
  const warnings: string[] = [...refused];
  let totpAll: TotpFactor[] = [];
  let totpCounted = 0;
  try {
    totpAll = readTotpFactors(r.dir);
    totpCounted = loadTotp(r).length;
  } catch (err) {
    warnings.push(`the authenticator-app store is unreadable: ${String(err)}`);
  }
  const whyNotTotp = totpRefusal(r);
  if (whyNotTotp) {
    warnings.push(whyNotTotp);
  }
  let tpmAll: TpmFactor[] = [];
  let tpmCounted = 0;
  try {
    tpmAll = readTpmFactors(r.dir);
    tpmCounted = loadTpm(r).length;
  } catch (err) {
    warnings.push(`the TPM factor store is unreadable: ${String(err)}`);
  }
  const whyNotTpm = tpmRefusal(r);
  if (whyNotTpm) {
    warnings.push(whyNotTpm);
  }
  if (tpmCounted > 0) {
    const unavailable = r.tpm.unavailable();
    if (unavailable) {
      warnings.push(`the enrolled TPM key cannot be used now: ${unavailable}`);
    }
  }
  if (totpCounted > 0) {
    warnings.push(
      "an authenticator app's code is weaker than a security key or a passkey: its secret is kept on this computer. Where you can, enroll a security key or a passkey too",
    );
  }
  const total = factors.credentials.length + totpCounted + tpmCounted + (deviceEnrolled ? 1 : 0);
  if (total === 0) {
    warnings.push(
      "no second factor is enrolled: every gated command is refused until you run `enclawed auth enroll`",
    );
  } else if (total === 1) {
    warnings.push(
      "only one second factor is enrolled: enroll a backup (enclawed auth enroll --label backup, or --passkey, --tpm or --totp)",
    );
  }
  return {
    rpId: r.rpId,
    dir: r.dir,
    credentials: store.credentials.map(({ publicKeyCose: _p, credentialId: _c, ...rest }) => rest),
    deviceFactor: r.deviceFactor ? { label: r.deviceFactor.label, enrolled: deviceEnrolled } : null,
    totp: totpAll.map((f) => ({ ...totpView(f), counted: totpCounted > 0 })),
    tpm: tpmAll.map((f) => ({ ...tpmView(f), counted: tpmCounted > 0 })),
    failures: store.failures,
    lockedUntil: store.lockedUntil,
    ticket: t
      ? {
          expiresAt: t.expiresAt,
          usesLeft: t.usesLeft,
          valid:
            ticketSignatureValid(r.dir, {
              rpId: r.rpId,
              origin: r.origin,
              credentials: store.credentials,
            }) &&
            binding !== null &&
            t.bootId === binding.bootId &&
            t.uid === binding.uid &&
            r.now() < t.expiresAt &&
            t.usesLeft > 0,
        }
      : null,
    config,
    warnings,
  };
}
