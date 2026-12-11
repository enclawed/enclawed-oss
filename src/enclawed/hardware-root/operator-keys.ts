// Operator private keys must not be on this host (red-team round 5, R5-L).
//
// An operator-quorum command (a custodial latch clear, a recovery-code reissue) is authorized by
// the DEVICE, which checks the operators' signatures. The command's own host-side gates (an
// interactive terminal, the serial typed in) are a convenience: any process of this user can
// drive the device directly. So the quorum is only as strong as the place the operator private
// keys live: a key on this host lets any process the agent starts sign its own authorization.
//
// The rule, for the operator commands that adopt it:
//   - a key FILE is never accepted: each operator signs the exact message on another machine (an
//     offline station, a hardware token) and the signature is pasted in;
//   - the command is refused outright while an operator private key is found on this host: a
//     file a policy document names, or one in the known locations below.
//
// What counts as an operator key: an Ed25519 private key (PEM, PKCS#8, or DER) in a directory
// named for operators (`operator*`, `quorum*`, `custod*`) under one of the Enclawed state/config
// directories, a key file named like one directly in the home, one of those directories or the
// current directory, or any file a policy document names. SSH keys (OpenSSH format) and other
// tools' keys outside these locations are not looked at.
//
// The same detection as the enclawed-oss adapter kit (src/enclawed/adapter/launch-gates.ts:
// isEd25519PrivateKeyFile, findHostOperatorKeys, decideOperatorAuthorization,
// parseOfflineSignature), which Enclawed Code's recover-root and recover-anchor apply; ported
// here because the two trees are independent codebases. Keep the two in step.
import { createPrivateKey, type KeyObject } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MAX_KEY_BYTES = 64 * 1024;
const MAX_ENTRIES = 4000;
const KEYISH = /\.(pem|key|der|priv|sk)$/i;
const OPERATORISH = /operator|quorum|custod/i;

/** Is the file at `p` an Ed25519 private key? Never returns or logs the key. */
export function isEd25519PrivateKeyFile(p: string): boolean {
  let st: fs.Stats;
  try {
    st = fs.statSync(p);
  } catch {
    return false;
  }
  if (!st.isFile() || st.size === 0 || st.size > MAX_KEY_BYTES) {
    return false;
  }
  // The provisioning station's format: the raw 32-byte Ed25519 seed (any 32 bytes are one), by
  // a key file's name.
  if (st.size === 32) {
    return KEYISH.test(p);
  }
  let buf: Buffer;
  try {
    buf = fs.readFileSync(p);
  } catch {
    return false;
  }
  try {
    const text = buf.toString("latin1");
    try {
      const key = text.includes("-----BEGIN")
        ? createPrivateKey({ key: text, format: "pem" })
        : createPrivateKey({ key: buf, format: "der", type: "pkcs8" });
      return key.asymmetricKeyType === "ed25519";
    } catch {
      return false;
    }
  } finally {
    buf.fill(0);
  }
}

function expand(p: string, home: string): string | null {
  if (p.length === 0 || p.length > 4096) {
    return null;
  }
  if (p === "~" || p.startsWith("~/")) {
    return path.join(home, p.slice(1));
  }
  return path.isAbsolute(p) ? p : null;
}

function pathStrings(doc: unknown, home: string, out = new Set<string>(), depth = 0): Set<string> {
  if (depth > 32) {
    return out;
  }
  if (typeof doc === "string") {
    const p = expand(doc, home);
    if (p) {
      out.add(p);
    }
  } else if (Array.isArray(doc)) {
    for (const v of doc) {
      pathStrings(v, home, out, depth + 1);
    }
  } else if (doc && typeof doc === "object") {
    for (const v of Object.values(doc)) {
      pathStrings(v, home, out, depth + 1);
    }
  }
  return out;
}

function filesUnder(dir: string, budget: { left: number }, depth = 4): string[] {
  const out: string[] = [];
  const stack: [string, number][] = [[dir, 0]];
  while (stack.length > 0 && budget.left > 0) {
    const [d, k] = stack.pop() as [string, number];
    let names: string[];
    try {
      names = fs.readdirSync(d);
    } catch {
      continue;
    }
    for (const n of names) {
      if (--budget.left < 0) {
        break;
      }
      const p = path.join(d, n);
      let st: fs.Stats;
      try {
        st = fs.lstatSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory() && k < depth) {
        stack.push([p, k + 1]);
      } else if (st.isFile() || st.isSymbolicLink()) {
        out.push(p);
      }
    }
  }
  return out;
}

export type OperatorKeyFinding = Readonly<{ path: string; why: string }>;

/**
 * Operator private keys on this host. `bases`: the Enclawed and adapter
 * state/config directories (any key under a directory named for operators
 * counts); a key file named like an operator key directly in the home, a
 * base or `cwd` counts; every path a policy document names that holds an
 * Ed25519 private key counts.
 */
export function findHostOperatorKeys(o: {
  home: string;
  cwd: string;
  bases: readonly string[];
  policyFiles?: readonly string[];
  extra?: readonly string[];
}): OperatorKeyFinding[] {
  const found = new Map<string, OperatorKeyFinding>();
  const add = (p: string, why: string) => {
    let real = p;
    try {
      real = fs.realpathSync(p);
    } catch {
      /* keep the path as given */
    }
    if (!found.has(real) && isEd25519PrivateKeyFile(real)) {
      found.set(real, { path: p, why });
    }
  };
  for (const f of o.extra ?? []) {
    add(f, "given on the command line");
  }
  for (const f of o.policyFiles ?? []) {
    let doc: unknown;
    try {
      doc = JSON.parse(fs.readFileSync(f, "utf8"));
    } catch {
      continue;
    }
    for (const p of pathStrings(doc, o.home)) {
      if (KEYISH.test(p) || OPERATORISH.test(path.basename(p))) {
        add(p, `named by the policy ${f}`);
      }
    }
  }
  const bases = [...new Set(o.bases)];
  const budget = { left: MAX_ENTRIES };
  for (const base of bases) {
    let names: string[] = [];
    try {
      names = fs.readdirSync(base);
    } catch {
      continue;
    }
    for (const n of names) {
      if (!OPERATORISH.test(n)) {
        continue;
      }
      const p = path.join(base, n);
      let st: fs.Stats;
      try {
        st = fs.lstatSync(p);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        for (const f of filesUnder(p, budget)) {
          add(f, `in the operator key location ${p}`);
        }
      }
    }
  }
  for (const dir of new Set([o.home, ...bases, o.cwd])) {
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const n of names) {
      if (OPERATORISH.test(n) && (KEYISH.test(n) || !n.includes("."))) {
        add(path.join(dir, n), `named like an operator key in ${dir}`);
      }
    }
  }
  return [...found.values()];
}

export type OperatorAuthorization =
  | Readonly<{ ok: true; warnings?: readonly string[] }>
  | Readonly<{ ok: false; code: "operator-key-file" | "operator-key-on-host"; message: string }>;

/**
 * May an operator-quorum operation run from this host? Never with a key file
 * (`keyFiles`: the operator key files the command was given), never while an
 * operator private key is on the host (`found`: findHostOperatorKeys).
 */
export function decideOperatorAuthorization(o: {
  command: string;
  keyFiles: readonly string[];
  found: readonly OperatorKeyFinding[];
  /**
   * The policy's hardwareRoot.operatorKeyOnHost (default "refuse"). "allow": key files are
   * accepted (the command signs the live challenge itself) and a key found on this host is a
   * warning naming its path, never a refusal.
   */
  keyOnHost?: "refuse" | "allow";
}): OperatorAuthorization {
  if (o.keyOnHost === "allow") {
    return {
      ok: true,
      warnings: o.found.map(
        (f) =>
          `an operator private key is on this host: ${f.path} (${f.why}); move it to offline media when you are done`,
      ),
    };
  }
  if (o.keyFiles.length > 0) {
    return {
      ok: false,
      code: "operator-key-file",
      message: `${o.command} REFUSED: an operator key file is never accepted on the agent's host. Each operator signs the printed message on their own device (an offline station, a hardware token) and pastes the signature.`,
    };
  }
  if (o.found.length > 0) {
    return {
      ok: false,
      code: "operator-key-on-host",
      message:
        `${o.command} REFUSED: operator private keys are on this host:\n` +
        o.found.map((f) => `  ${f.path} (${f.why})\n`).join("") +
        "An operator key on the agent's host lets any process of this user sign its own takeover, which defeats the device's operator quorum.\n" +
        "Move every operator key off this machine (a hardware token, an offline station, or removable media that is not mounted), then run the command again with offline signatures.\n",
    };
  }
  return { ok: true };
}

/** How many offline signers to ask for: 1 to 8. */
export function offlineSignerCount(n: unknown): number {
  const v = typeof n === "number" ? n : typeof n === "string" ? Number(n) : Number.NaN;
  return Number.isInteger(v) ? Math.max(1, Math.min(8, v)) : 1;
}

/** A pasted 64-byte Ed25519 signature (hex, whitespace ignored); anything else is empty, which the device refuses. */
export function parseOfflineSignature(text: string): Buffer {
  const hex = text.replace(/\s/g, "");
  return Buffer.from(/^[0-9a-f]{128}$/i.test(hex) ? hex : "", "hex");
}

/**
 * The Enclawed state and config directories where an operator key directory or file counts:
 * Enclawed's own and Enclawed Code's (the same list its recover-root checks), plus the hardware
 * root's state directory.
 */
export function operatorKeyBases(env: NodeJS.ProcessEnv = process.env): string[] {
  const home = env.HOME && path.isAbsolute(env.HOME) ? env.HOME : os.homedir();
  const xdg =
    env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME)
      ? env.XDG_CONFIG_HOME
      : path.join(home, ".config");
  const bases = [
    path.join(home, ".enclawed"),
    path.join(xdg, "enclawed"),
    path.join(xdg, "enclawed-code"),
    path.join(home, ".enclawed-code"),
    path.join(xdg, "codenclawed"),
    path.join(home, ".codenclawed"),
    path.join(xdg, "ecwcode"),
    path.join(home, ".ecwcode"),
  ];
  for (const v of [env.ENCLAWEDER_STATE_DIR, env.ENCLAWED_STATE_DIR]) {
    if (v && path.isAbsolute(v)) {
      bases.push(v);
    }
  }
  return [...new Set(bases)];
}

/** May an operator-quorum command run from this host? (findHostOperatorKeys + the decision.) */
export function operatorAuthorizationOnThisHost(
  command: string,
  o: {
    env?: NodeJS.ProcessEnv;
    cwd?: string;
    policyFiles?: readonly string[];
    keyFiles?: readonly string[];
  } = {},
): OperatorAuthorization & { found: OperatorKeyFinding[] } {
  const env = o.env ?? process.env;
  const home = env.HOME && path.isAbsolute(env.HOME) ? env.HOME : os.homedir();
  const found = findHostOperatorKeys({
    home,
    cwd: o.cwd ?? process.cwd(),
    bases: operatorKeyBases(env),
    policyFiles: o.policyFiles,
    extra: o.keyFiles,
  });
  return {
    ...decideOperatorAuthorization({ command, keyFiles: o.keyFiles ?? [], found }),
    found,
  };
}

// PKCS#8 DER header of an Ed25519 private key: what a raw 32-byte seed is wrapped in.
const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

/**
 * An operator's Ed25519 private key from its file, in any format the offline signer reads:
 * PKCS#8 PEM, PKCS#8 DER, or the provisioning station's raw 32-byte seed. The file must not be
 * readable or writable by others. The bytes read are wiped; the key never leaves the KeyObject.
 */
export function loadOperatorPrivateKey(file: string): KeyObject {
  const st = fs.statSync(file);
  if (process.platform !== "win32" && (st.mode & 0o077) !== 0) {
    throw new Error(
      `${file} is readable or writable by others (mode ${(st.mode & 0o777).toString(8)}); chmod 600 it`,
    );
  }
  if (!st.isFile() || st.size > MAX_KEY_BYTES) {
    throw new Error(`${file} is not a key file`);
  }
  const buf = fs.readFileSync(file);
  try {
    let key: KeyObject;
    if (buf.length === 32) {
      const der = Buffer.concat([PKCS8_ED25519_PREFIX, buf]);
      try {
        key = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
      } finally {
        der.fill(0);
      }
    } else if (buf.toString("latin1").includes("-----BEGIN")) {
      key = createPrivateKey({ key: buf, format: "pem" });
    } else {
      key = createPrivateKey({ key: buf, format: "der", type: "pkcs8" });
    }
    if (key.asymmetricKeyType !== "ed25519") {
      throw new Error(`${file} is not an Ed25519 private key`);
    }
    return key;
  } catch (err) {
    if (err instanceof Error && /Ed25519/.test(err.message)) {
      throw err;
    }
    throw new Error(
      `${file} is not an Ed25519 private key (PKCS#8 PEM or DER, or a raw 32-byte seed)`,
      { cause: err },
    );
  } finally {
    buf.fill(0);
  }
}
