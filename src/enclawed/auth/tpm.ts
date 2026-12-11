// A key in this computer's TPM, used with a PIN, as a second factor in the
// terminal alone (SSH to a DGX Spark or another Linux server) where neither a
// security key nor a browser for the passkey page is at hand.
//
// Enrollment has the TPM generate a P-256 signing key that never leaves it
// (fixedTPM, fixedParent, sensitiveDataOrigin), usable only with the PIN
// (userWithAuth) and under the TPM's dictionary-attack protection (noDA
// clear): wrong PINs put the TPM itself into lockout, so a program running as
// this user cannot try PINs without bound. This computer keeps the key's
// public area and its TPM-wrapped private part (<state dir>/auth/tpm.json,
// mode 0600), which no other TPM can load. Each check signs a fresh random
// challenge in the TPM and verifies the signature here against the public key
// enrolled.
//
// Stronger than an authenticator app's code (whose secret a program running
// as this user can read and copy), weaker than a security key or a passkey:
// the PIN is typed on this computer, and nothing attests that the TPM is a
// hardware one. Enclawed reports it as such. It does not count where an
// administrator lists allowed authenticator models, and it cannot sign an
// unlock ticket.
//
// The TPM is reached through tpm2-tools (tpm2-software.github.io), run from
// the system's own directories (never PATH), always against the kernel's TPM
// resource manager (/dev/tpmrm0): no environment variable, flag or config key
// points it elsewhere. Only a caller in code (tests, with a software TPM)
// passes another driver.

import { spawnSync } from "node:child_process";
import { createPublicKey, randomBytes, verify } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writePrivateJson } from "./store.js";

const STORE_VERSION = 1;
export const TPM_PIN_MIN = 6;
export const TPM_PIN_MAX = 64;
export const TPM_DEVICE = "/dev/tpmrm0";
const TOOL_DIRS = ["/usr/bin", "/usr/local/bin", "/bin"];

export type TpmFactor = {
  /** Short local id (8 hex), used by `enclawed auth remove <id>`. */
  id: string;
  label: string;
  /** The key's TPM2B_PUBLIC, base64. */
  pub: string;
  /** The key's TPM2B_PRIVATE, base64: wrapped by this TPM, loadable by it alone. */
  priv: string;
  enrolledAt: number;
  lastUsedAt: number | null;
};

/** What may be shown or recorded about a factor. */
export type TpmFactorView = Omit<TpmFactor, "pub" | "priv">;

type TpmStore = { v: typeof STORE_VERSION; factors: TpmFactor[] };

export type TpmKey = { pub: Buffer; priv: Buffer };

export type TpmSignResult =
  | { ok: true; signature: Buffer }
  | { ok: false; code: "wrong-pin" | "lockout" | "tpm-error"; detail: string };

/** How the gate reaches a TPM. The default runs tpm2-tools against /dev/tpmrm0. */
export type TpmDriver = {
  /** Why no TPM can be used here (for the person), or null. */
  unavailable(): string | null;
  /** Generate a key in the TPM, usable with `pin`. Throws with a reason. */
  createKey(pin: string): TpmKey;
  /** Sign `message` (SHA-256, ECDSA) with the key in the TPM, using `pin`. */
  sign(key: TpmKey, pin: string, message: Buffer): TpmSignResult;
};

// ─── The key's public area (TPM 2.0 Part 2: TPM2B_PUBLIC) ─────────────────

const ATTR = {
  fixedTPM: 1 << 1,
  fixedParent: 1 << 4,
  sensitiveDataOrigin: 1 << 5,
  userWithAuth: 1 << 6,
  noDA: 1 << 10,
  restricted: 1 << 16,
  decrypt: 1 << 17,
  sign: 1 << 18,
} as const;
const TPM_ALG_ECC = 0x0023;
const TPM_ALG_SHA256 = 0x000b;
const TPM_ALG_NULL = 0x0010;
const TPM_ALG_ECDSA = 0x0018;
const TPM_ECC_NIST_P256 = 0x0003;

/** The P-256 public key of a TPM2B_PUBLIC holding the key Enclawed enrolls, or a reason it is not one. */
export function tpmPublicKey(
  pubArea: Buffer,
): { key: ReturnType<typeof createPublicKey> } | { error: string } {
  try {
    let o = 0;
    const u16 = () => {
      const v = pubArea.readUInt16BE(o);
      o += 2;
      return v;
    };
    const b2b = () => {
      const n = u16();
      const v = pubArea.subarray(o, o + n);
      if (v.length !== n) {
        throw new Error("truncated");
      }
      o += n;
      return v;
    };
    const size = u16();
    if (size !== pubArea.length - 2) {
      return { error: "the public area's size does not match" };
    }
    if (u16() !== TPM_ALG_ECC || u16() !== TPM_ALG_SHA256) {
      return { error: "not an ECC key with SHA-256 names" };
    }
    const attrs = pubArea.readUInt32BE(o);
    o += 4;
    const must =
      ATTR.fixedTPM | ATTR.fixedParent | ATTR.sensitiveDataOrigin | ATTR.userWithAuth | ATTR.sign;
    if ((attrs & must) !== must) {
      return {
        error: "the key is not fixed to the TPM, generated in it, PIN-protected and for signing",
      };
    }
    if (attrs & (ATTR.noDA | ATTR.restricted | ATTR.decrypt)) {
      return { error: "the key is outside the TPM's PIN lockout, restricted, or for decryption" };
    }
    b2b(); // authPolicy: not used (the PIN authorizes)
    if (u16() !== TPM_ALG_NULL) {
      return { error: "a signing key has no symmetric algorithm" };
    }
    if (u16() !== TPM_ALG_ECDSA || u16() !== TPM_ALG_SHA256) {
      return { error: "not an ECDSA-SHA256 key" };
    }
    if (u16() !== TPM_ECC_NIST_P256 || u16() !== TPM_ALG_NULL) {
      return { error: "not a P-256 key" };
    }
    const x = b2b();
    const y = b2b();
    if (x.length !== 32 || y.length !== 32 || o !== pubArea.length) {
      return { error: "the key's point is malformed" };
    }
    const key = createPublicKey({
      key: { kty: "EC", crv: "P-256", x: x.toString("base64url"), y: y.toString("base64url") },
      format: "jwk",
    });
    return { key };
  } catch {
    return { error: "the public area is malformed" };
  }
}

/** The bytes the TPM signs for one check: bound to its purpose and a fresh nonce. */
export function tpmChallenge(purpose: string, nonce: Buffer = randomBytes(32)): Buffer {
  return Buffer.concat([Buffer.from(`enclawed tpm-pin second factor v1\n${purpose}\n`), nonce]);
}

/** Whether `signature` (DER) is the enrolled key's over `message`. */
export function tpmSignatureValid(pubArea: Buffer, message: Buffer, signature: Buffer): boolean {
  const k = tpmPublicKey(pubArea);
  if ("error" in k) {
    return false;
  }
  try {
    return verify("sha256", message, k.key, signature);
  } catch {
    return false;
  }
}

// ─── tpm2-tools ───────────────────────────────────────────────────────────

/** The TPM response code in tpm2-tools' error output ("Esys_Sign(0x98E)"), or null. */
export function tpmResponseCode(stderr: string): number | null {
  const all = [...stderr.matchAll(/\b(?:Esys|Tss2)_\w+\((0x[0-9a-fA-F]+)\)/g)];
  const last = all.at(-1);
  return last ? Number.parseInt(last[1], 16) : null;
}

/** wrong-pin for TPM_RC_AUTH_FAIL / TPM_RC_BAD_AUTH (any session), lockout for TPM_RC_LOCKOUT. */
export function classifyTpmCode(rc: number | null): "wrong-pin" | "lockout" | "tpm-error" {
  if (rc === null) {
    return "tpm-error";
  }
  const layerless = rc & 0xffff;
  if (layerless === 0x0921) {
    return "lockout";
  }
  // Format-one codes (bit 7) carry a handle, parameter or session number in bits 8-11.
  if (layerless & 0x080) {
    const err = layerless & 0x0bf;
    if (err === 0x08e || err === 0x0a2) {
      return "wrong-pin";
    }
  }
  return "tpm-error";
}

function toolDir(): string | null {
  for (const d of TOOL_DIRS) {
    try {
      fs.accessSync(path.join(d, "tpm2_sign"), fs.constants.X_OK);
      fs.accessSync(path.join(d, "tpm2_create"), fs.constants.X_OK);
      return d;
    } catch {
      // next
    }
  }
  return null;
}

/**
 * The default driver: tpm2-tools from the system's directories, against the
 * kernel's resource manager. `tcti` is for tests alone (a software TPM:
 * "swtpm:port=…"); nothing outside code can set it.
 */
export function createTpm2ToolsDriver(opts: { tcti?: string } = {}): TpmDriver {
  const tcti = opts.tcti ?? `device:${TPM_DEVICE}`;
  const device = tcti.startsWith("device:") ? tcti.slice("device:".length) : null;

  const unavailable = (): string | null => {
    if (process.platform !== "linux") {
      return "a TPM with a PIN is available on Linux";
    }
    if (!toolDir()) {
      return "tpm2-tools is not installed (sudo apt install tpm2-tools, or your distribution's tpm2-tools)";
    }
    if (device) {
      if (!fs.existsSync(device)) {
        return `this computer has no TPM that Linux exposes (${device} is missing; on WSL 2 there is none)`;
      }
      try {
        fs.accessSync(device, fs.constants.R_OK | fs.constants.W_OK);
      } catch {
        return `you may not use the TPM (${device}): add yourself to its group (sudo usermod -aG tss "$USER"), then log in again`;
      }
    }
    return null;
  };

  const withTools = <T>(fn: (run: Runner, dir: string) => T): T => {
    const why = unavailable();
    if (why) {
      throw new Error(why);
    }
    const bin = toolDir() as string;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-tpm-"));
    const run: Runner = (tool, args, input) => {
      const r = spawnSync(path.join(bin, tool), args, {
        cwd: dir,
        input: input ?? "",
        // The TPM is the kernel's (or a test's): never what the caller's environment names.
        env: { PATH: TOOL_DIRS.join(":"), TPM2TOOLS_TCTI: tcti, LANG: "C" },
        encoding: "utf8",
        timeout: 60_000,
      });
      // A TPM reached without a resource manager (a test's software TPM) keeps
      // loaded objects until they are flushed; the resource manager drops them itself.
      spawnSync(path.join(bin, "tpm2_flushcontext"), ["-t"], {
        cwd: dir,
        env: { PATH: TOOL_DIRS.join(":"), TPM2TOOLS_TCTI: tcti },
        timeout: 30_000,
      });
      return { ok: r.status === 0, stderr: `${r.stderr ?? ""}${r.error ? String(r.error) : ""}` };
    };
    try {
      return fn(run, dir);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  // The storage key: the TCG's ECC template under the owner hierarchy,
  // derived from the TPM's owner seed, so the same on every call until the TPM is cleared.
  const primary = (run: Runner): void => {
    const p = run("tpm2_createprimary", [
      "-Q",
      "-C",
      "o",
      "-g",
      "sha256",
      "-G",
      "ecc256:aes128cfb",
      "-c",
      "p.ctx",
    ]);
    if (!p.ok) {
      throw new Error(
        /0x9a2|0x98e|authoriz/i.test(p.stderr)
          ? "the TPM's owner hierarchy has a password, so Enclawed cannot create its key under it"
          : `the TPM refused to create its storage key (${firstLine(p.stderr)})`,
      );
    }
  };

  return {
    unavailable,
    createKey(pin) {
      return withTools((run, dir) => {
        primary(run);
        const c = run(
          "tpm2_create",
          [
            "-Q",
            "-C",
            "p.ctx",
            "-G",
            "ecc256:ecdsa-sha256",
            "-a",
            "fixedtpm|fixedparent|sensitivedataorigin|userwithauth|sign",
            // The PIN through stdin: never in the arguments other processes can read.
            "-p",
            "file:-",
            "-u",
            "k.pub",
            "-r",
            "k.priv",
          ],
          pin,
        );
        if (!c.ok) {
          throw new Error(`the TPM refused to create the key (${firstLine(c.stderr)})`);
        }
        return {
          pub: fs.readFileSync(path.join(dir, "k.pub")),
          priv: fs.readFileSync(path.join(dir, "k.priv")),
        };
      });
    },
    sign(key, pin, message) {
      try {
        return withTools((run, dir): TpmSignResult => {
          fs.writeFileSync(path.join(dir, "k.pub"), key.pub);
          fs.writeFileSync(path.join(dir, "k.priv"), key.priv);
          fs.writeFileSync(path.join(dir, "m.bin"), message);
          primary(run);
          const l = run("tpm2_load", [
            "-Q",
            "-C",
            "p.ctx",
            "-u",
            "k.pub",
            "-r",
            "k.priv",
            "-c",
            "k.ctx",
          ]);
          if (!l.ok) {
            return {
              ok: false,
              code: "tpm-error",
              detail:
                "this TPM cannot load the enrolled key: the TPM was cleared, or this is another computer. Enroll again (enclawed auth enroll --tpm)",
            };
          }
          const s = run(
            "tpm2_sign",
            [
              "-Q",
              "-c",
              "k.ctx",
              "-p",
              "file:-",
              "-g",
              "sha256",
              "-f",
              "plain",
              "-o",
              "s.bin",
              "m.bin",
            ],
            pin,
          );
          if (!s.ok) {
            const code = classifyTpmCode(tpmResponseCode(s.stderr));
            return {
              ok: false,
              code,
              detail:
                code === "wrong-pin"
                  ? "the TPM refused the PIN"
                  : code === "lockout"
                    ? "the TPM is locked after too many wrong PINs (its own protection); it unlocks by itself after its recovery time"
                    : `the TPM could not sign (${firstLine(s.stderr)})`,
            };
          }
          return { ok: true, signature: fs.readFileSync(path.join(dir, "s.bin")) };
        });
      } catch (err) {
        return { ok: false, code: "tpm-error", detail: (err as Error).message };
      }
    },
  };
}

type Runner = (tool: string, args: string[], input?: string) => { ok: boolean; stderr: string };

const firstLine = (s: string) =>
  (s.split("\n").find((l) => l.startsWith("ERROR")) ?? s.split("\n")[0] ?? "").trim().slice(0, 200);

// ─── The factor's file ────────────────────────────────────────────────────

export function tpmFile(dir: string): string {
  return path.join(dir, "tpm.json");
}

function isFactor(x: unknown): x is TpmFactor {
  const f = x as Record<string, unknown>;
  return (
    typeof f === "object" &&
    f !== null &&
    typeof f.id === "string" &&
    /^[0-9a-f]{8}$/.test(f.id) &&
    typeof f.label === "string" &&
    typeof f.pub === "string" &&
    /^[A-Za-z0-9+/]+=*$/.test(f.pub) &&
    typeof f.priv === "string" &&
    /^[A-Za-z0-9+/]+=*$/.test(f.priv) &&
    typeof f.enrolledAt === "number" &&
    (f.lastUsedAt === null || typeof f.lastUsedAt === "number")
  );
}

/** The enrolled TPM factors ([] when none). A file that is not ours, or not private, is refused. */
export function readTpmFactors(dir: string): TpmFactor[] {
  const file = tpmFile(dir);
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
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<TpmStore>;
  if (
    parsed.v !== STORE_VERSION ||
    !Array.isArray(parsed.factors) ||
    !parsed.factors.every(isFactor)
  ) {
    throw new Error(`${file} is not a version-${STORE_VERSION} TPM store`);
  }
  return parsed.factors;
}

export function writeTpmFactors(dir: string, factors: TpmFactor[]): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (factors.length === 0) {
    fs.rmSync(tpmFile(dir), { force: true });
    return;
  }
  writePrivateJson(tpmFile(dir), { v: STORE_VERSION, factors } satisfies TpmStore);
}

export const tpmView = ({ pub: _p, priv: _r, ...rest }: TpmFactor): TpmFactorView => rest;

export const tpmKeyOf = (f: TpmFactor): TpmKey => ({
  pub: Buffer.from(f.pub, "base64"),
  priv: Buffer.from(f.priv, "base64"),
});
