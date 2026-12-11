// An authenticator app's code (TOTP, RFC 6238: HMAC-SHA1, 6 digits, 30 s)
// as a second factor, for a person who reaches this computer only through a
// terminal (SSH to a DGX Spark or another server), where neither a security
// key nor a browser for the passkey page is at hand.
//
// It is weaker than a security key or a passkey, and Enclawed says so: the
// shared secret lives on this computer (<state dir>/auth/totp.json, mode 0600
// in the 0700 auth directory), so a program running as this user that can
// read it can make codes. The factor store itself keeps public material only;
// the secret is kept apart from it, in this file alone. An administrator who
// lists allowed authenticator models (enclawed.auth.allowedAuthenticators)
// has asked for hardware: TOTP does not count there.
//
// Each code is accepted once (a step at or before the last one accepted is
// refused) and within one step of this computer's clock. Failures count
// toward the same lockout as every other factor (gate.ts).

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { writePrivateJson } from "./store.js";

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Steps either side of now that are accepted (clock drift between the phone and this computer). */
export const TOTP_WINDOW = 1;
const SECRET_BYTES = 20;
const STORE_VERSION = 1;
const ISSUER = "Enclawed";

export type TotpFactor = {
  /** Short local id (8 hex), used by `enclawed auth remove <id>`. */
  id: string;
  label: string;
  /** base32, no padding. */
  secret: string;
  enrolledAt: number;
  /** The last time step accepted (each code works once), or null. */
  lastStep: number | null;
  lastUsedAt: number | null;
};

/** What may be shown or recorded about a factor: never its secret. */
export type TotpFactorView = Omit<TotpFactor, "secret">;

type TotpStore = { v: typeof STORE_VERSION; factors: TotpFactor[] };

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += B32[(value << (5 - bits)) & 31];
  }
  return out;
}

export function base32Decode(text: string): Uint8Array {
  const clean = text.replace(/[\s=-]/g, "").toUpperCase();
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) {
      throw new Error("not base32");
    }
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Uint8Array.from(out);
}

/** The code for one time step (RFC 4226 HOTP with the step as the counter). */
export function totpAt(secret: Uint8Array, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", secret).update(counter).digest();
  const off = mac[mac.length - 1] & 15;
  const n = (mac.readUInt32BE(off) & 0x7fffffff) % 10 ** TOTP_DIGITS;
  return String(n).padStart(TOTP_DIGITS, "0");
}

export const stepOf = (nowMs: number) => Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);

/** A new secret (160 bits, base32). */
export function newTotpSecret(): string {
  return base32Encode(randomBytes(SECRET_BYTES));
}

/** What an authenticator app scans: otpauth://totp/Enclawed:<account>?secret=…&issuer=Enclawed */
export function otpauthUri(o: { secret: string; account: string }): string {
  const name = encodeURIComponent(`${ISSUER}:${o.account}`);
  const q = new URLSearchParams({
    secret: o.secret,
    issuer: ISSUER,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${name}?${q.toString()}`;
}

/** The secret in groups of four, easier to type into an app by hand. */
export const groupedSecret = (secret: string) => secret.replace(/(.{4})/g, "$1 ").trim();

/**
 * The step a code is valid for, within TOTP_WINDOW of now and after
 * `lastStep`, or null. Every candidate is compared in constant time.
 */
export function matchTotp(
  secret: string,
  code: string,
  nowMs: number,
  lastStep: number | null,
): number | null {
  const typed = code.replace(/\s/g, "");
  if (!new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(typed)) {
    return null;
  }
  const key = base32Decode(secret);
  const now = stepOf(nowMs);
  let found: number | null = null;
  for (let s = now - TOTP_WINDOW; s <= now + TOTP_WINDOW; s++) {
    const same = timingSafeEqual(Buffer.from(totpAt(key, s)), Buffer.from(typed));
    if (same && found === null && (lastStep === null || s > lastStep)) {
      found = s;
    }
  }
  return found;
}

// ─── The secret's file ────────────────────────────────────────────────────

export function totpFile(dir: string): string {
  return path.join(dir, "totp.json");
}

function isFactor(x: unknown): x is TotpFactor {
  const f = x as Record<string, unknown>;
  return (
    typeof f === "object" &&
    f !== null &&
    typeof f.id === "string" &&
    /^[0-9a-f]{8}$/.test(f.id) &&
    typeof f.label === "string" &&
    typeof f.secret === "string" &&
    /^[A-Z2-7]{16,}$/.test(f.secret) &&
    typeof f.enrolledAt === "number" &&
    (f.lastStep === null || typeof f.lastStep === "number") &&
    (f.lastUsedAt === null || typeof f.lastUsedAt === "number")
  );
}

/** The enrolled TOTP factors ([] when none). A file that is not ours, or not private, is refused. */
export function readTotpFactors(dir: string): TotpFactor[] {
  const file = totpFile(dir);
  let st: fs.Stats;
  try {
    st = fs.lstatSync(file);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw err;
  }
  if (!st.isFile()) {
    throw new Error(`${file} is not a regular file`);
  }
  if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
    throw new Error(`${file} belongs to another user`);
  }
  if (process.platform !== "win32" && (st.mode & 0o077) !== 0) {
    throw new Error(
      `${file} is readable by other users (mode ${(st.mode & 0o777).toString(8)}); expected 600`,
    );
  }
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<TotpStore>;
  if (
    parsed.v !== STORE_VERSION ||
    !Array.isArray(parsed.factors) ||
    !parsed.factors.every(isFactor)
  ) {
    throw new Error(`${file} is not a version-${STORE_VERSION} TOTP store`);
  }
  return parsed.factors;
}

export function writeTotpFactors(dir: string, factors: TotpFactor[]): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (factors.length === 0) {
    fs.rmSync(totpFile(dir), { force: true });
    return;
  }
  writePrivateJson(totpFile(dir), { v: STORE_VERSION, factors } satisfies TotpStore);
}

export const totpView = ({ secret: _s, ...rest }: TotpFactor): TotpFactorView => rest;

/**
 * Whether this process runs in an SSH session (where a browser on this
 * computer is not the person's): SSH_CONNECTION, SSH_CLIENT or SSH_TTY.
 */
export function inSshSession(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.SSH_CONNECTION || env.SSH_CLIENT || env.SSH_TTY);
}

/** A QR code of `data` for the terminal (half-height blocks), or null when it cannot be drawn. */
export async function terminalQr(data: string): Promise<string | null> {
  try {
    // Resolved when it runs, never bundled: an app that bundles the framework (Enclawed Code)
    // and lacks the package prints the key alone.
    const specifier = "qrcode-terminal";
    const mod = (await import(/* @vite-ignore */ specifier)) as unknown as {
      default?: { generate: (d: string, o: { small: boolean }, cb: (s: string) => void) => void };
      generate?: (d: string, o: { small: boolean }, cb: (s: string) => void) => void;
    };
    // A method: generate reads its own module's state through `this`.
    const qr = mod.default?.generate ? mod.default : mod.generate ? mod : null;
    if (!qr?.generate) {
      return null;
    }
    return await new Promise((resolve) => qr.generate?.(data, { small: true }, (s) => resolve(s)));
  } catch {
    return null;
  }
}
