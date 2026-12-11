// ML-KEM-768 (FIPS 203, Module-Lattice-Based Key-Encapsulation Mechanism), with
// no dependency: SHA3-256, SHA3-512, SHAKE128 and SHAKE256 come from node:crypto.
// Parameter set ML-KEM-768: k = 3, eta1 = eta2 = 2, du = 10, dv = 4
// (encapsulation key 1184 bytes, decapsulation key 2400, ciphertext 1088,
// shared secret 32). Algorithm numbers below are FIPS 203's.
//
// Checked against OpenSSL 3.5's ML-KEM (ml-kem.test.ts): the same keys from the
// same seed, and each side decapsulates the other's ciphertexts to the same secret.
// Decapsulation compares ciphertexts in constant time and selects the implicit-
// rejection key without branching on secret data; the arithmetic itself is plain
// JavaScript numbers (not hardened against timing at the instruction level).

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const N = 256;
const Q = 3329;
const K = 3;
const ETA1 = 2;
const ETA2 = 2;
const DU = 10;
const DV = 4;

export const ML_KEM_768 = Object.freeze({
  ekBytes: 1184,
  dkBytes: 2400,
  ctBytes: 1088,
  ssBytes: 32,
});

type Poly = Int32Array;

const H = (b: Uint8Array) => createHash("sha3-256").update(b).digest();
const G = (b: Uint8Array) => {
  const d = createHash("sha3-512").update(b).digest();
  return [d.subarray(0, 32), d.subarray(32, 64)] as const;
};
const J = (b: Uint8Array) => createHash("shake256", { outputLength: 32 }).update(b).digest();
const PRF = (eta: number, s: Uint8Array, b: number) =>
  createHash("shake256", { outputLength: 64 * eta })
    .update(s)
    .update(Uint8Array.of(b))
    .digest();

const mod = (x: number) => {
  const r = x % Q;
  return r < 0 ? r + Q : r;
};

function bitRev7(i: number): number {
  let r = 0;
  for (let b = 0; b < 7; b++) {
    r |= ((i >> b) & 1) << (6 - b);
  }
  return r;
}

function powMod(b: number, e: number): number {
  let r = 1;
  let x = b % Q;
  while (e > 0) {
    if (e & 1) {
      r = (r * x) % Q;
    }
    x = (x * x) % Q;
    e >>= 1;
  }
  return r;
}

// zeta = 17, the 256th primitive root of unity mod q.
const ZETAS = Int32Array.from({ length: 128 }, (_, i) => powMod(17, bitRev7(i)));
const GAMMAS = Int32Array.from({ length: 128 }, (_, i) => powMod(17, 2 * bitRev7(i) + 1));

/** Algorithm 9: NTT, in place. */
function ntt(f: Poly): Poly {
  let k = 1;
  for (let len = 128; len >= 2; len >>= 1) {
    for (let start = 0; start < N; start += 2 * len) {
      const zeta = ZETAS[k++];
      for (let j = start; j < start + len; j++) {
        const t = (zeta * f[j + len]) % Q;
        f[j + len] = mod(f[j] - t);
        f[j] = (f[j] + t) % Q;
      }
    }
  }
  return f;
}

/** Algorithm 10: inverse NTT, in place. */
function invNtt(f: Poly): Poly {
  let k = 127;
  for (let len = 2; len <= 128; len <<= 1) {
    for (let start = 0; start < N; start += 2 * len) {
      const zeta = ZETAS[k--];
      for (let j = start; j < start + len; j++) {
        const t = f[j];
        f[j] = (t + f[j + len]) % Q;
        f[j + len] = (zeta * mod(f[j + len] - t)) % Q;
      }
    }
  }
  for (let i = 0; i < N; i++) {
    f[i] = (f[i] * 3303) % Q; // 3303 = 128^-1 mod q
  }
  return f;
}

/** Algorithms 11 and 12: multiplication in the NTT domain. */
function mulNtt(f: Poly, g: Poly): Poly {
  const h = new Int32Array(N);
  for (let i = 0; i < 128; i++) {
    const a0 = f[2 * i];
    const a1 = f[2 * i + 1];
    const b0 = g[2 * i];
    const b1 = g[2 * i + 1];
    h[2 * i] = (a0 * b0 + ((a1 * b1) % Q) * GAMMAS[i]) % Q;
    h[2 * i + 1] = (a0 * b1 + a1 * b0) % Q;
  }
  return h;
}

function add(a: Poly, b: Poly): Poly {
  const r = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    r[i] = (a[i] + b[i]) % Q;
  }
  return r;
}

function sub(a: Poly, b: Poly): Poly {
  const r = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    r[i] = mod(a[i] - b[i]);
  }
  return r;
}

/** Algorithm 5: ByteEncode_d. */
function byteEncode(d: number, f: Poly): Buffer {
  const out = Buffer.alloc(32 * d);
  let bit = 0;
  for (let i = 0; i < N; i++) {
    const a = f[i];
    for (let j = 0; j < d; j++, bit++) {
      out[bit >> 3] |= ((a >> j) & 1) << (bit & 7);
    }
  }
  return out;
}

/** Algorithm 6: ByteDecode_d (d = 12: reduced mod q). */
function byteDecode(d: number, b: Uint8Array): Poly {
  const f = new Int32Array(N);
  let bit = 0;
  for (let i = 0; i < N; i++) {
    let a = 0;
    for (let j = 0; j < d; j++, bit++) {
      a |= ((b[bit >> 3] >> (bit & 7)) & 1) << j;
    }
    f[i] = d === 12 ? a % Q : a;
  }
  return f;
}

const compress = (d: number, f: Poly): Poly =>
  f.map((x) => Math.floor((x * 2 ** d + 1664) / Q) % 2 ** d) as Poly;
const decompress = (d: number, f: Poly): Poly =>
  f.map((y) => Math.floor((y * Q + 2 ** (d - 1)) / 2 ** d)) as Poly;

/** Algorithm 7: SampleNTT from SHAKE128(rho || j || i). */
function sampleNtt(rho: Uint8Array, j: number, i: number): Poly {
  const seed = Buffer.concat([rho, Uint8Array.of(j, i)]);
  const a = new Int32Array(N);
  let len = 168 * 5;
  for (;;) {
    // An XOF's output for a longer length extends the shorter one: start over with more.
    const c = createHash("shake128", { outputLength: len }).update(seed).digest();
    let n = 0;
    for (let p = 0; p + 3 <= c.length && n < N; p += 3) {
      const d1 = c[p] + 256 * (c[p + 1] & 15);
      const d2 = (c[p + 1] >> 4) + 16 * c[p + 2];
      if (d1 < Q) {
        a[n++] = d1;
      }
      if (d2 < Q && n < N) {
        a[n++] = d2;
      }
    }
    if (n === N) {
      return a;
    }
    len += 168 * 2;
  }
}

/** Algorithm 8: SamplePolyCBD_eta. */
function cbd(eta: number, b: Uint8Array): Poly {
  const f = new Int32Array(N);
  const bit = (k: number) => (b[k >> 3] >> (k & 7)) & 1;
  for (let i = 0; i < N; i++) {
    let x = 0;
    let y = 0;
    for (let j = 0; j < eta; j++) {
      x += bit(2 * i * eta + j);
      y += bit(2 * i * eta + eta + j);
    }
    f[i] = mod(x - y);
  }
  return f;
}

function matrix(rho: Uint8Array): Poly[][] {
  return Array.from({ length: K }, (_, i) =>
    Array.from({ length: K }, (_, j) => sampleNtt(rho, j, i)),
  );
}

/** Algorithm 13: K-PKE.KeyGen. */
function pkeKeyGen(d: Uint8Array): { ek: Buffer; dk: Buffer } {
  const [rho, sigma] = G(Buffer.concat([d, Uint8Array.of(K)]));
  const A = matrix(rho);
  let n = 0;
  const s = Array.from({ length: K }, () => ntt(cbd(ETA1, PRF(ETA1, sigma, n++))));
  const e = Array.from({ length: K }, () => ntt(cbd(ETA1, PRF(ETA1, sigma, n++))));
  const t = Array.from({ length: K }, (_, i) => {
    let acc: Poly = new Int32Array(N);
    for (let j = 0; j < K; j++) {
      acc = add(acc, mulNtt(A[i][j], s[j]));
    }
    return add(acc, e[i]);
  });
  return {
    ek: Buffer.concat([...t.map((p) => byteEncode(12, p)), rho]),
    dk: Buffer.concat(s.map((p) => byteEncode(12, p))),
  };
}

/** Algorithm 14: K-PKE.Encrypt. */
function pkeEncrypt(ek: Uint8Array, m: Uint8Array, r: Uint8Array): Buffer {
  const t = Array.from({ length: K }, (_, i) =>
    byteDecode(12, ek.subarray(384 * i, 384 * (i + 1))),
  );
  const rho = ek.subarray(384 * K, 384 * K + 32);
  const A = matrix(rho);
  let n = 0;
  const y = Array.from({ length: K }, () => ntt(cbd(ETA1, PRF(ETA1, r, n++))));
  const e1 = Array.from({ length: K }, () => cbd(ETA2, PRF(ETA2, r, n++)));
  const e2 = cbd(ETA2, PRF(ETA2, r, n++));
  const u = Array.from({ length: K }, (_, i) => {
    let acc: Poly = new Int32Array(N);
    for (let j = 0; j < K; j++) {
      acc = add(acc, mulNtt(A[j][i], y[j]));
    }
    return add(invNtt(acc), e1[i]);
  });
  let tv: Poly = new Int32Array(N);
  for (let j = 0; j < K; j++) {
    tv = add(tv, mulNtt(t[j], y[j]));
  }
  const mu = decompress(1, byteDecode(1, m));
  const v = add(add(invNtt(tv), e2), mu);
  return Buffer.concat([
    ...u.map((p) => byteEncode(DU, compress(DU, p))),
    byteEncode(DV, compress(DV, v)),
  ]);
}

/** Algorithm 15: K-PKE.Decrypt. */
function pkeDecrypt(dk: Uint8Array, c: Uint8Array): Buffer {
  const u = Array.from({ length: K }, (_, i) =>
    ntt(decompress(DU, byteDecode(DU, c.subarray(32 * DU * i, 32 * DU * (i + 1))))),
  );
  const v = decompress(DV, byteDecode(DV, c.subarray(32 * DU * K)));
  const s = Array.from({ length: K }, (_, i) =>
    byteDecode(12, dk.subarray(384 * i, 384 * (i + 1))),
  );
  let acc: Poly = new Int32Array(N);
  for (let j = 0; j < K; j++) {
    acc = add(acc, mulNtt(s[j], u[j]));
  }
  return byteEncode(1, compress(1, sub(v, invNtt(acc))));
}

/** Algorithm 16 (19 with a random seed): a key pair from a 64-byte seed d || z. */
export function mlKemKeyGen(seed: Uint8Array = randomBytes(64)): { ek: Buffer; dk: Buffer } {
  if (seed.length !== 64) {
    throw new Error("ML-KEM-768: the seed is 64 bytes (d || z)");
  }
  const d = seed.subarray(0, 32);
  const z = seed.subarray(32, 64);
  const { ek, dk: dkPke } = pkeKeyGen(d);
  return { ek, dk: Buffer.concat([dkPke, ek, H(ek), z]) };
}

/** The encapsulation-key check of FIPS 203 section 7.2 (length and modulus). */
export function mlKemEkValid(ek: Uint8Array): boolean {
  if (ek.length !== ML_KEM_768.ekBytes) {
    return false;
  }
  for (let i = 0; i < K; i++) {
    const part = ek.subarray(384 * i, 384 * (i + 1));
    if (!byteEncode(12, byteDecode(12, part)).equals(Buffer.from(part))) {
      return false;
    }
  }
  return true;
}

/** Algorithms 17 and 20: a shared secret and its ciphertext for `ek` (`m`: tests only). */
export function mlKemEncaps(
  ek: Uint8Array,
  m: Uint8Array = randomBytes(32),
): { ss: Buffer; ct: Buffer } {
  if (!mlKemEkValid(ek)) {
    throw new Error("ML-KEM-768: not a valid encapsulation key");
  }
  const [k, r] = G(Buffer.concat([m, H(ek)]));
  return { ss: Buffer.from(k), ct: pkeEncrypt(ek, m, r) };
}

/** Algorithms 18 and 21: the shared secret of `ct` (implicit rejection: a wrong ciphertext gives a pseudorandom key). */
export function mlKemDecaps(dk: Uint8Array, ct: Uint8Array): Buffer {
  if (dk.length !== ML_KEM_768.dkBytes || ct.length !== ML_KEM_768.ctBytes) {
    throw new Error("ML-KEM-768: wrong key or ciphertext length");
  }
  const dkPke = dk.subarray(0, 384 * K);
  const ekPke = dk.subarray(384 * K, 768 * K + 32);
  const h = dk.subarray(768 * K + 32, 768 * K + 64);
  if (!H(ekPke).equals(Buffer.from(h))) {
    throw new Error("ML-KEM-768: the decapsulation key fails its hash check");
  }
  const z = dk.subarray(768 * K + 64);
  const m = pkeDecrypt(dkPke, ct);
  const [k, r] = G(Buffer.concat([m, h]));
  const kBar = J(Buffer.concat([z, ct]));
  const same = timingSafeEqual(pkeEncrypt(ekPke, m, r), Buffer.from(ct));
  // Select without a data-dependent branch on the key bytes.
  const mask = same ? 0xff : 0x00;
  const out = Buffer.alloc(32);
  for (let i = 0; i < 32; i++) {
    out[i] = (k[i] & mask) | (kBar[i] & ~mask & 0xff);
  }
  return out;
}
