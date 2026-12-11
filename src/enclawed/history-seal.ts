// Every copy the history store keeps is encrypted, post-quantum (owner,
// 2026-12-10: "encrypted post-quantum copy obviously"). Hybrid: a fresh
// AES-256-GCM key per copy, derived (HKDF-SHA256) from both an ML-KEM-768
// shared secret (FIPS 203, ./ml-kem.ts) and an X25519 one, so the copy stays
// sealed unless BOTH are broken: a quantum computer against X25519, or a flaw
// in the newer lattice scheme, is not enough alone.
//
// Writing a copy needs only the public half of the history key; reading one
// needs the private half. The key lives in Enclawed's state folder (0600, in the
// state folder's 0700), never in the history folder: history kept on a second
// disk is unreadable without this computer's key. The key is made once, at the
// first copy, by whichever process gets there first (an exclusive link).
//
// Blob: "ECWH" 0x01 | ML-KEM ciphertext (1088) | X25519 ephemeral public (32)
//       | nonce (12) | GCM tag (16) | ciphertext. The header is authenticated.

import {
  createHmac,
  createCipheriv,
  createDecipheriv,
  createHash,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ML_KEM_768, mlKemDecaps, mlKemEncaps, mlKemKeyGen } from "./ml-kem.js";

const MAGIC = Buffer.from([0x45, 0x43, 0x57, 0x48, 0x02]); // "ECWH" v2: padded content
const MAGIC_V1 = Buffer.from([0x45, 0x43, 0x57, 0x48, 0x01]); // v1 (unpadded): still opened

/**
 * Padmé padding: the stored length reveals at most O(log log n) bits of the content's
 * length (an exact size let the folder's holder tell one small file from another).
 */
function padme(n: number): number {
  if (n < 256) {
    return 256;
  }
  const e = Math.floor(Math.log2(n));
  const s = Math.floor(Math.log2(e)) + 1;
  const mask = 2 ** Math.max(0, e - s) - 1;
  return Math.ceil((n + mask) / (mask + 1)) * (mask + 1);
}
const HEADER = MAGIC.length + ML_KEM_768.ctBytes + 32 + 12;
const INFO = Buffer.from("enclawed history copy v1");
const KEY_FILE = "history-key.json";
/** Bytes a sealed copy adds to its content (header and tag). */
export const SEAL_OVERHEAD = HEADER + 16;
/** The bytes a sealed copy of `n` bytes of content takes (header, tag, padded content). */
export const sealedSize = (n: number) => SEAL_OVERHEAD + padme(n + 8);

export type HistoryKey = Readonly<{
  /** ML-KEM-768 encapsulation key. */
  ek: Buffer;
  /** ML-KEM-768 decapsulation key (absent: this key can seal, not open). */
  dk: Buffer | null;
  /** X25519 public key, raw 32 bytes. */
  xPub: Buffer;
  /** X25519 private key, PKCS#8 DER (absent with dk). */
  xPriv: Buffer | null;
}>;

const rawX25519 = (spkiDer: Buffer) => spkiDer.subarray(spkiDer.length - 32);
const x25519Spki = (raw: Buffer) =>
  createPublicKey({
    key: Buffer.concat([Buffer.from("302a300506032b656e032100", "hex"), raw]),
    format: "der",
    type: "spki",
  });

export function isSealed(blob: Buffer): boolean {
  const head = blob.subarray(0, MAGIC.length);
  return blob.length >= HEADER + 16 && (head.equals(MAGIC) || head.equals(MAGIC_V1));
}

export function newHistoryKey(): HistoryKey {
  const { ek, dk } = mlKemKeyGen();
  const x = generateKeyPairSync("x25519");
  return {
    ek,
    dk,
    xPub: rawX25519(x.publicKey.export({ format: "der", type: "spki" }) as Buffer),
    xPriv: x.privateKey.export({ format: "der", type: "pkcs8" }) as Buffer,
  };
}

function aeadKey(mlSs: Buffer, xSs: Buffer, header: Buffer, key: HistoryKey): Buffer {
  const salt = createHash("sha256")
    .update(header)
    .update(key.xPub)
    .update(createHash("sha3-256").update(key.ek).digest())
    .digest();
  return Buffer.from(hkdfSync("sha256", Buffer.concat([mlSs, xSs]), salt, INFO, 32));
}

/**
 * The name a copy is stored under: HMAC-SHA256 of its content under a key derived from
 * the private half, so the names in the history folder say nothing about the content
 * (a plain hash lets whoever holds the folder confirm a guess: a PIN, a templated .env).
 */
export function copyName(plain: Buffer, key: HistoryKey): string {
  if (!key.dk || !key.xPriv) {
    throw new Error("naming a history copy needs this computer's private history key");
  }
  const nameKey = Buffer.from(
    hkdfSync(
      "sha256",
      Buffer.concat([key.xPriv, key.dk]),
      Buffer.alloc(0),
      "enclawed history names v1",
      32,
    ),
  );
  return createHmac("sha256", nameKey).update(plain).digest("hex");
}

const LINE = "ECWH2:";
/** Index lines are padded to a multiple of this many bytes (their length says little of the path). */
const LINE_BLOCK = 512;

/**
 * The index key: AES-256-GCM under a key derived from the private half (only this computer's
 * key holder writes or reads the index; a key encapsulation per line made every hook slower
 * as the history grew: red team round 2).
 */
function indexKey(key: HistoryKey): Buffer {
  if (!key.dk || !key.xPriv) {
    throw new Error("the history index needs this computer's private history key");
  }
  return Buffer.from(
    hkdfSync(
      "sha256",
      Buffer.concat([key.xPriv, key.dk]),
      Buffer.alloc(0),
      "enclawed history index v2",
      32,
    ),
  );
}

/** An index line, sealed and padded (its path, size and time are the person's, not the folder's). */
export function sealLine(json: string, key: HistoryKey): string {
  const body = Buffer.from(json, "utf8");
  const padded = Buffer.alloc(Math.ceil((body.length + 4) / LINE_BLOCK) * LINE_BLOCK);
  padded.writeUInt32BE(body.length, 0);
  body.copy(padded, 4);
  const nonce = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", indexKey(key), nonce);
  const ct = Buffer.concat([c.update(padded), c.final()]);
  return `${LINE}${Buffer.concat([nonce, c.getAuthTag(), ct]).toString("base64")}`;
}

/** Whether a line is a sealed index line (of either version). */
export const isSealedLine = (line: string) => line.startsWith(LINE) || line.startsWith("ECWH1:");

/** An index line's JSON: opened when sealed, as written otherwise (lines kept before 2.0.23). */
export function openLine(line: string, key: () => HistoryKey): string {
  if (line.startsWith(LINE)) {
    const raw = Buffer.from(line.slice(LINE.length), "base64");
    const d = createDecipheriv("aes-256-gcm", indexKey(key()), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    const padded = Buffer.concat([d.update(raw.subarray(28)), d.final()]);
    const n = padded.readUInt32BE(0);
    if (n > padded.length - 4) {
      throw new Error("a sealed index line's length is wrong");
    }
    return padded.subarray(4, 4 + n).toString("utf8");
  }
  if (line.startsWith("ECWH1:")) {
    return openCopy(Buffer.from(line.slice("ECWH1:".length), "base64"), key()).toString("utf8");
  }
  return line;
}

export class HistoryKeyMissingError extends Error {
  readonly code = "key-missing" as const;
  constructor(file: string) {
    super(
      `the history key (${file}) is missing, so kept versions sealed with it cannot be opened; put back the key you exported (ecwctl history key import FILE), or start over with a new history`,
    );
    this.name = "HistoryKeyMissingError";
  }
}

/** Seal `plain` to the key's public half. */
export function sealCopy(plain: Buffer, key: HistoryKey): Buffer {
  const { ss: mlSs, ct } = mlKemEncaps(key.ek);
  const eph = generateKeyPairSync("x25519");
  const ephRaw = rawX25519(eph.publicKey.export({ format: "der", type: "spki" }) as Buffer);
  const xSs = diffieHellman({ privateKey: eph.privateKey, publicKey: x25519Spki(key.xPub) });
  const nonce = randomBytes(12);
  const header = Buffer.concat([MAGIC, ct, ephRaw, nonce]);
  const cipher = createCipheriv("aes-256-gcm", aeadKey(mlSs, xSs, header, key), nonce);
  cipher.setAAD(header);
  const framed = Buffer.alloc(padme(plain.length + 8));
  framed.writeBigUInt64BE(BigInt(plain.length), 0);
  plain.copy(framed, 8);
  const body = Buffer.concat([cipher.update(framed), cipher.final()]);
  return Buffer.concat([header, cipher.getAuthTag(), body]);
}

/** Open a sealed copy (throws when it is not this key's, or was changed). */
export function openCopy(blob: Buffer, key: HistoryKey): Buffer {
  if (!isSealed(blob)) {
    throw new Error("not a sealed history copy");
  }
  if (!key.dk || !key.xPriv) {
    throw new Error("this history key can seal copies, not open them");
  }
  let o = MAGIC.length;
  const ct = blob.subarray(o, (o += ML_KEM_768.ctBytes));
  const ephRaw = blob.subarray(o, (o += 32));
  const nonce = blob.subarray(o, (o += 12));
  const header = blob.subarray(0, o);
  const tag = blob.subarray(o, (o += 16));
  const body = blob.subarray(o);
  const mlSs = mlKemDecaps(key.dk, ct);
  const xSs = diffieHellman({
    privateKey: createPrivateKey({ key: key.xPriv, format: "der", type: "pkcs8" }),
    publicKey: x25519Spki(Buffer.from(ephRaw)),
  });
  const decipher = createDecipheriv("aes-256-gcm", aeadKey(mlSs, xSs, header, key), nonce);
  decipher.setAAD(header);
  decipher.setAuthTag(tag);
  const out = Buffer.concat([decipher.update(body), decipher.final()]);
  if (blob[4] === 0x01) {
    return out;
  }
  const n = Number(out.readBigUInt64BE(0));
  if (n > out.length - 8) {
    throw new Error("a sealed copy's length is wrong");
  }
  return out.subarray(8, 8 + n);
}

function parseKey(text: string): HistoryKey {
  const j = JSON.parse(text) as Record<string, unknown>;
  const b = (k: string) => (typeof j[k] === "string" ? Buffer.from(j[k], "base64") : null);
  const ek = b("ek");
  const xPub = b("xPub");
  if (j.v !== 1 || !ek || ek.length !== ML_KEM_768.ekBytes || !xPub || xPub.length !== 32) {
    throw new Error("not a version-1 history key");
  }
  return { ek, dk: b("dk"), xPub, xPriv: b("xPriv") };
}

/**
 * This computer's history key in `stateDir`. Made only when `create` (a copy is about to
 * be kept); reading a copy never makes one (a new key would not open the old copies:
 * HistoryKeyMissingError says so instead). A file that is not this user's own, or that
 * others can read, is refused.
 */
export function historyKeyAt(
  stateDir: string,
  opts: { create?: boolean } = { create: true },
): HistoryKey {
  const file = path.join(stateDir, KEY_FILE);
  const read = (): HistoryKey => {
    const st = fs.lstatSync(file);
    if (!st.isFile()) {
      throw new Error(`${file} is not a regular file`);
    }
    if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
      throw new Error(`${file} belongs to another user`);
    }
    if (process.platform !== "win32" && (st.mode & 0o077) !== 0) {
      throw new Error(`${file} is readable by other users; expected mode 600`);
    }
    return parseKey(fs.readFileSync(file, "utf8"));
  };
  try {
    return read();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      throw err;
    }
  }
  if (opts.create === false) {
    throw new HistoryKeyMissingError(file);
  }
  fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  const k = newHistoryKey();
  const tmp = path.join(stateDir, `.${KEY_FILE}.${process.pid}.${randomBytes(4).toString("hex")}`);
  fs.writeFileSync(
    tmp,
    JSON.stringify({
      v: 1,
      ek: k.ek.toString("base64"),
      dk: k.dk?.toString("base64"),
      xPub: k.xPub.toString("base64"),
      xPriv: k.xPriv?.toString("base64"),
    }),
    { mode: 0o600, flag: "wx" },
  );
  try {
    // Exclusive: when another process made the key first, its key is the one.
    fs.linkSync(tmp, file);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
      throw err;
    }
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return read();
}
