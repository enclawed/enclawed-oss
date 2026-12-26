// Every operator-key input reads the formats the offline signer reads: PKCS#8 PEM, PKCS#8 DER
// and the provisioning station's raw 32-byte seed, with the same file-mode check; a raw seed on
// this host is also found by the "no operator key on this host" check.
import { generateKeyPairSync, sign, verify } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it } from "vitest";
import {
  isEd25519PrivateKeyFile,
  loadOperatorPrivateKey,
  operatorAuthorizationOnThisHost,
} from "./operator-keys.js";

const base = fs.mkdtempSync(path.join(os.tmpdir(), "operator-key-formats-"));
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const k = generateKeyPairSync("ed25519");
const der = k.privateKey.export({ format: "der", type: "pkcs8" });
const seed = der.subarray(der.length - 32);
const put = (name: string, data: Buffer | string, mode = 0o600) => {
  const p = path.join(base, name);
  fs.writeFileSync(p, data, { mode });
  fs.chmodSync(p, mode);
  return p;
};

it("PKCS#8 PEM, PKCS#8 DER and the raw 32-byte seed are the same key", () => {
  const msg = Buffer.from("operator message");
  for (const f of [
    put("root_ed25519.key", seed),
    put("op.pem", k.privateKey.export({ format: "pem", type: "pkcs8" })),
    put("op.der", der),
  ]) {
    const sig = sign(null, msg, loadOperatorPrivateKey(f));
    expect(verify(null, msg, k.publicKey, sig), f).toBe(true);
  }
});

it("attack: a key others can read, another length, or another algorithm is refused", () => {
  expect(() => loadOperatorPrivateKey(put("open.key", seed, 0o644))).toThrow(
    /readable or writable by others/,
  );
  expect(() => loadOperatorPrivateKey(put("short.key", seed.subarray(0, 31)))).toThrow(
    /not an Ed25519/,
  );
  const rsa = generateKeyPairSync("rsa", { modulusLength: 1024 });
  expect(() =>
    loadOperatorPrivateKey(put("rsa.pem", rsa.privateKey.export({ format: "pem", type: "pkcs8" }))),
  ).toThrow(/not an Ed25519/);
});

it("a raw seed on this host is found as an operator key", () => {
  const home = fs.mkdtempSync(path.join(base, "home-"));
  const f = path.join(home, ".enclawed", "operator", "root_ed25519.key");
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, seed, { mode: 0o600 });
  expect(isEd25519PrivateKeyFile(f)).toBe(true);
  expect(isEd25519PrivateKeyFile(path.join(base, "op.der"))).toBe(true);
  const a = operatorAuthorizationOnThisHost("reissue-recovery", { env: { HOME: home }, cwd: home });
  expect(a.ok).toBe(false);
  // 32 bytes not named as a key file: not taken for one.
  fs.writeFileSync(path.join(home, "data.bin"), seed);
  expect(isEd25519PrivateKeyFile(path.join(home, "data.bin"))).toBe(false);
});
