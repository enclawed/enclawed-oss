#!/usr/bin/env node
// Offline operator signer for Enclaweder operator-quorum commands.
//
// Run this on the operator's OFFLINE machine (an air-gapped station, or a laptop that holds the
// operator key on removable media), never on the computer the Enclaweder is plugged into. That
// computer's command (`enclawed hardware-root reissue-recovery`, `enclawed hardware-root recover
// --operator-offline N`) prints a message in hex; this script shows what the message authorizes
// (the command and the device serial), asks for confirmation, and prints the 64-byte Ed25519
// signature in hex to paste back. Nothing is written to disk; the key bytes are wiped after use.
// Node.js 22+ only, no other dependencies: copy this one file to the offline machine.
//
//   node hardware-root-operator-sign.mjs --key <file> --message <hex>
//   node hardware-root-operator-sign.mjs --key <file> --message-file <file>
//   node hardware-root-operator-sign.mjs --key <file> --public-key
//
// --key: the operator's Ed25519 private key, as PKCS#8 PEM, PKCS#8 DER, or the raw 32-byte seed
// (the provisioning station's file format). It must not be readable by other users.
// --sku pro: print the serial as ECPRO-... (default ENCLW-...); the device is named by its UID.
// --yes: sign without the confirmation prompt (the message is still decoded and shown).
//
// Only operator-authorization messages are signed: anything else is refused, so this key cannot
// be used to sign arbitrary data through this tool.
import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import fs from "node:fs";
import { createInterface } from "node:readline/promises";

const OPER_AUTH = Buffer.from("ECW-OPER-AUTH-01", "latin1");
const COMMANDS = {
  0x21: "clear the device's halt state (operator recovery)",
  0x23: "replace every recovery code with a new set",
  0x25: "move operator authority to a new set of keys",
};
const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

function usage(msg) {
  if (msg) {
    process.stderr.write(`operator-sign: ${msg}\n`);
  }
  process.stderr.write(
    "usage: node hardware-root-operator-sign.mjs --key <file> (--message <hex> | --message-file <file> | --public-key) [--sku pro] [--yes]\n",
  );
  process.exit(2);
}

function parseArgs(argv) {
  const o = { yes: false, publicKey: false, sku: "base" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) {
        usage(`${a} needs a value`);
      }
      return argv[++i];
    };
    if (a === "--key") {
      o.key = next();
    } else if (a === "--message") {
      o.message = next();
    } else if (a === "--message-file") {
      o.messageFile = next();
    } else if (a === "--sku") {
      o.sku = next();
    } else if (a === "--yes") {
      o.yes = true;
    } else if (a === "--public-key") {
      o.publicKey = true;
    } else if (a === "-h" || a === "--help") {
      usage();
    } else {
      usage(`unknown argument ${a}`);
    }
  }
  if (!o.key) {
    usage("--key is required");
  }
  if (!o.publicKey && !o.message === !o.messageFile) {
    usage("give exactly one of --message or --message-file");
  }
  return o;
}

/** The operator key, from PEM, PKCS#8 DER or a raw 32-byte seed. */
function loadKey(file) {
  const st = fs.statSync(file);
  if (process.platform !== "win32" && st.mode & 0o077) {
    throw new Error(
      `refusing operator key ${file}: readable or writable by others (mode ${(st.mode & 0o777).toString(8)}); chmod 600 it`,
    );
  }
  const buf = fs.readFileSync(file);
  try {
    let key;
    if (buf.length === 32) {
      const der = Buffer.concat([PKCS8_ED25519_PREFIX, buf]);
      key = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
      der.fill(0);
    } else if (buf.toString("latin1").includes("-----BEGIN")) {
      key = createPrivateKey({ key: buf, format: "pem" });
    } else {
      key = createPrivateKey({ key: buf, format: "der", type: "pkcs8" });
    }
    if (key.asymmetricKeyType !== "ed25519") {
      throw new Error(`${file} is not an Ed25519 private key`);
    }
    return key;
  } finally {
    buf.fill(0);
  }
}

function publicKeyHex(key) {
  return createPublicKey(key).export({ format: "der", type: "spki" }).subarray(12).toString("hex");
}

/** Decode an operator-authorization message; throws on anything else. */
function decodeOperatorMessage(msg) {
  if (msg.length < 16 + 16 + 1 + 12 || !msg.subarray(0, 16).equals(OPER_AUTH)) {
    throw new Error(
      "this is not an Enclaweder operator-authorization message: refusing to sign it",
    );
  }
  const cmd = msg[32];
  return {
    nonce: msg.subarray(16, 32).toString("hex"),
    cmd,
    command:
      COMMANDS[cmd] ?? `command 0x${cmd.toString(16).padStart(2, "0")} (unknown to this tool)`,
    uid: msg.subarray(33, 45).toString("hex").toUpperCase(),
    args: msg.subarray(45).toString("hex"),
  };
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const key = loadKey(o.key);
  if (o.publicKey) {
    process.stdout.write(`${publicKeyHex(key)}\n`);
    return 0;
  }
  const hex = (o.message ?? fs.readFileSync(o.messageFile, "utf8")).replace(/\s/g, "");
  if (!/^([0-9a-f]{2})+$/i.test(hex)) {
    throw new Error("the message must be hex");
  }
  const msg = Buffer.from(hex, "hex");
  const d = decodeOperatorMessage(msg);
  if (!(d.cmd in COMMANDS)) {
    throw new Error(`${d.command}: refusing to sign`);
  }
  const serial = `${o.sku === "pro" ? "ECPRO" : "ENCLW"}-${d.uid}`;
  process.stdout.write(
    `This authorizes:\n  ${d.command}\n  on device ${serial}\n  for one run only (device challenge ${d.nonce})\n` +
      (d.args ? `  request digest ${d.args}\n` : "") +
      `  signed by operator key ${publicKeyHex(key)}\n`,
  );
  if (!o.yes) {
    if (!process.stdin.isTTY) {
      throw new Error("confirmation needs a terminal (or pass --yes)");
    }
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: false });
    process.stdout.write(
      `Check the serial against the unit and the command's screen. Sign? Type yes: `,
    );
    const ans = (await rl.question("")).trim();
    rl.close();
    if (ans !== "yes") {
      process.stdout.write("Not signed.\n");
      return 1;
    }
  }
  const sig = sign(null, msg, key);
  process.stdout.write(`\nSignature (paste this into the command):\n${sig.toString("hex")}\n`);
  return 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    process.stderr.write(`operator-sign: ${e.message ?? e}\n`);
    process.exit(1);
  },
);
