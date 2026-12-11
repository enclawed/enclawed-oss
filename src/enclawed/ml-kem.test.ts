// ML-KEM-768 (ml-kem.ts) against an independent implementation: OpenSSL 3.5's ML-KEM.
// For random seeds: the same encapsulation key from the same seed, each side decapsulates
// the other's ciphertext to the same shared secret, and a tampered ciphertext gives the same
// implicit-rejection key on both sides.
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ML_KEM_768, mlKemDecaps, mlKemEkValid, mlKemEncaps, mlKemKeyGen } from "./ml-kem.js";

const openssl = spawnSync("openssl", ["list", "-kem-algorithms"], { encoding: "utf8" });
const haveOpenssl = openssl.status === 0 && /ML-KEM-768/.test(openssl.stdout);

describe("ML-KEM-768 by itself", () => {
  it("round-trips, has FIPS 203's sizes, and rejects a malformed key", () => {
    const { ek, dk } = mlKemKeyGen();
    expect([ek.length, dk.length]).toEqual([ML_KEM_768.ekBytes, ML_KEM_768.dkBytes]);
    const { ss, ct } = mlKemEncaps(ek);
    expect(ct.length).toBe(ML_KEM_768.ctBytes);
    expect(mlKemDecaps(dk, ct).equals(ss)).toBe(true);
    const bad = Buffer.from(ek);
    bad[0] = 0xff;
    bad[1] = 0xff; // a coefficient of 4095, not below q
    expect(mlKemEkValid(bad)).toBe(false);
    expect(() => mlKemEncaps(bad)).toThrow();
    const otherDk = Buffer.from(dk);
    otherDk[1200] ^= 1; // the embedded ek no longer matches its hash
    expect(() => mlKemDecaps(otherDk, ct)).toThrow();
  });
});

describe.skipIf(!haveOpenssl)("ML-KEM-768 against OpenSSL 3.5", () => {
  it("agrees on keys, secrets and implicit rejection for 12 random seeds", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mlkem-"));
    try {
      const f = (n: string) => path.join(dir, n);
      for (let i = 0; i < 12; i++) {
        const seed = randomBytes(64);
        execFileSync("openssl", [
          "genpkey",
          "-algorithm",
          "ML-KEM-768",
          "-pkeyopt",
          `hexseed:${seed.toString("hex")}`,
          "-out",
          f("k.pem"),
        ]);
        execFileSync("openssl", [
          "pkey",
          "-in",
          f("k.pem"),
          "-pubout",
          "-outform",
          "DER",
          "-out",
          f("pub.der"),
        ]);
        execFileSync("openssl", ["pkey", "-in", f("k.pem"), "-pubout", "-out", f("pub.pem")]);
        const { ek, dk } = mlKemKeyGen(seed);
        const der = fs.readFileSync(f("pub.der"));
        expect(der.subarray(der.length - ML_KEM_768.ekBytes).equals(ek)).toBe(true);
        execFileSync("openssl", [
          "pkeyutl",
          "-encap",
          "-pubin",
          "-inkey",
          f("pub.pem"),
          "-secret",
          f("ss.bin"),
          "-out",
          f("ct.bin"),
        ]);
        expect(
          mlKemDecaps(dk, fs.readFileSync(f("ct.bin"))).equals(fs.readFileSync(f("ss.bin"))),
        ).toBe(true);
        const mine = mlKemEncaps(ek);
        fs.writeFileSync(f("ct2.bin"), mine.ct);
        execFileSync("openssl", [
          "pkeyutl",
          "-decap",
          "-inkey",
          f("k.pem"),
          "-in",
          f("ct2.bin"),
          "-secret",
          f("ss2.bin"),
        ]);
        expect(fs.readFileSync(f("ss2.bin")).equals(mine.ss)).toBe(true);
        const bad = Buffer.from(mine.ct);
        bad[i * 7] ^= 1 << (i % 8);
        fs.writeFileSync(f("ct3.bin"), bad);
        execFileSync("openssl", [
          "pkeyutl",
          "-decap",
          "-inkey",
          f("k.pem"),
          "-in",
          f("ct3.bin"),
          "-secret",
          f("ss3.bin"),
        ]);
        const rejected = mlKemDecaps(dk, bad);
        expect(rejected.equals(mine.ss)).toBe(false);
        expect(rejected.equals(fs.readFileSync(f("ss3.bin")))).toBe(true);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);
});
