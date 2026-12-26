// `recover --operator-key <provisioning directory>`: each unit gets its own root's key, the
// standard or the Pro one, chosen by the unit's certified root and checked against that root's
// public file (the only file read to choose).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it } from "vitest";
import { ENCLAWEDER_ROOT_PUBKEY, ENCLAWEDER_ROOT_PUBKEY_PRO } from "./enclaweder-hid.js";
import { operatorKeyFilesFor } from "./recover-cli.js";

const base = fs.mkdtempSync(path.join(os.tmpdir(), "operator-key-dir-"));
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const prov = (stdPub: Buffer, proPub: Buffer) => {
  const d = fs.mkdtempSync(path.join(base, "prov-"));
  fs.mkdirSync(path.join(d, "secrets"));
  fs.mkdirSync(path.join(d, "pro", "secrets"), { recursive: true });
  fs.writeFileSync(path.join(d, "root_pub.hex"), `${stdPub.toString("hex")}\n`);
  fs.writeFileSync(path.join(d, "pro", "root_pub_pro.hex"), `${proPub.toString("hex")}\n`);
  return d;
};

it("the standard unit gets the standard root's key, the Pro unit the Pro one; a key file stays as given", () => {
  const d = prov(ENCLAWEDER_ROOT_PUBKEY, ENCLAWEDER_ROOT_PUBKEY_PRO);
  expect(operatorKeyFilesFor([d], "base")).toEqual([path.join(d, "secrets", "root_ed25519.key")]);
  expect(operatorKeyFilesFor([d], "pro")).toEqual([
    path.join(d, "pro", "secrets", "root_ed25519_pro.key"),
  ]);
  const f = path.join(base, "op.key");
  fs.writeFileSync(f, "x");
  expect(operatorKeyFilesFor([f], "pro")).toEqual([f]);
});

it("attack: a directory whose public root is not the unit's, or a unit of unknown root, is refused", () => {
  const swapped = prov(ENCLAWEDER_ROOT_PUBKEY_PRO, ENCLAWEDER_ROOT_PUBKEY);
  expect(() => operatorKeyFilesFor([swapped], "base")).toThrow(/not the standard root/);
  expect(() => operatorKeyFilesFor([swapped], "pro")).toThrow(/not the Pro root/);
  const d = prov(ENCLAWEDER_ROOT_PUBKEY, ENCLAWEDER_ROOT_PUBKEY_PRO);
  expect(() => operatorKeyFilesFor([d], null)).toThrow(/certified root is not known/);
  expect(() => operatorKeyFilesFor([base], "base")).toThrow(/not a provisioning directory/);
});
