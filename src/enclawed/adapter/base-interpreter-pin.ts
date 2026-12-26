// enclawed adapter kit: a virtual environment's base interpreter trusted by
// content.
//
// A project virtual environment runs the Python its pyvenv.cfg names (home):
// the interpreter binary and its standard library. A system Python (its whole
// path root-owned, ./fs-probe.ts untrustedBinaryReason) is the machine's. A
// Python of the person's own (pyenv, uv, conda under $HOME) is writable by the
// person's uid, so by any session whose project holds it: it is trusted only
// by content, a pin recorded in the same trust record as the environment's
// fingerprint (./venv-trust.ts) when a person approves trusting the
// environment at Enclawed's prompt or a decided install into it completes.
// The pin holds the interpreter binary's SHA-256 and the digest of its
// standard library tree (every entry's path, kind, mode and, for files, the
// SHA-256 of its bytes, bytecode included), plus the identities (inode, size,
// modification and change times) they had: while every identity is the
// recorded one the hashes stand; otherwise the bytes are hashed again.
// Nothing of it is ever run to read it (the version comes from pyvenv.cfg).

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type BaseInterpreterPin = Readonly<{
  /** The interpreter binary's real path. */
  interpreter: string;
  sha256: string;
  /** The binary's identity when hashed. */
  identity: string;
  /** The standard library directory (<prefix>/lib/pythonX.Y), real path. */
  stdlib: string;
  /** SHA-256 over every stdlib entry's path, kind, mode and content hash. */
  stdlibDigest: string;
  /** SHA-256 over every stdlib entry's path and identity when digested. */
  stdlibIdentity: string;
}>;

const MAX_ENTRIES = 200_000;

function identityOf(st: fs.BigIntStats): string {
  return `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}:${Number(st.mode) & 0o7777}`;
}

function sha256File(file: string): string {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const h = createHash("sha256");
    const buf = Buffer.allocUnsafe(1 << 20);
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) {
        break;
      }
      h.update(buf.subarray(0, n));
    }
    return h.digest("hex");
  } finally {
    fs.closeSync(fd);
  }
}

/** The identity digest of a tree (lstat only) and, with `content`, its content digest. */
function treeDigests(root: string, content: boolean): { identity: string; digest: string | null } {
  const ih = createHash("sha256");
  const ch = content ? createHash("sha256") : null;
  let count = 0;
  const go = (rel: string) => {
    const abs = rel ? path.join(root, rel) : root;
    const st = fs.lstatSync(abs, { bigint: true });
    if (++count > MAX_ENTRIES) {
      throw new Error(`${root} has more than ${MAX_ENTRIES} entries`);
    }
    ih.update(`${rel}\0${identityOf(st)}\0`);
    const mode = (Number(st.mode) & 0o7777).toString(8);
    if (st.isSymbolicLink()) {
      ch?.update(`L\0${rel}\0${fs.readlinkSync(abs)}\0`);
    } else if (st.isDirectory()) {
      ch?.update(`D\0${rel}\0${mode}\0`);
      for (const n of fs.readdirSync(abs).toSorted()) {
        go(rel ? path.join(rel, n) : n);
      }
    } else if (st.isFile()) {
      ch?.update(`F\0${rel}\0${mode}\0${content ? sha256File(abs) : ""}\0`);
    } else {
      throw new Error(`${abs} is not a file, a directory or a link`);
    }
  };
  go("");
  return { identity: ih.digest("hex"), digest: ch ? ch.digest("hex") : null };
}

/** The base interpreter and its version a virtual environment's pyvenv.cfg names, or null. */
export function venvBaseInterpreter(
  venvDir: string,
): { interpreter: string; version: readonly [number, number] } | null {
  let text: string;
  try {
    text = fs.readFileSync(path.join(venvDir, "pyvenv.cfg"), "utf8");
  } catch {
    return null;
  }
  const cfg = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z0-9_.-]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) {
      cfg.set(m[1].toLowerCase(), m[2]);
    }
  }
  const home = cfg.get("home");
  const ver = /^(\d+)\.(\d+)/.exec(cfg.get("version_info") ?? cfg.get("version") ?? "");
  if (!home || !path.isAbsolute(home) || !ver) {
    return null;
  }
  for (const n of [`python${ver[1]}.${ver[2]}`, `python${ver[1]}`, "python"]) {
    try {
      return {
        interpreter: fs.realpathSync(path.join(home, n)),
        version: [Number(ver[1]), Number(ver[2])],
      };
    } catch {
      /* next name */
    }
  }
  return null;
}

/** The standard library directory of `interpreter` (a real path) for `version`. */
function stdlibOf(interpreter: string, version: readonly [number, number]): string {
  return fs.realpathSync(
    path.join(path.dirname(path.dirname(interpreter)), "lib", `python${version[0]}.${version[1]}`),
  );
}

/** Pin `interpreter` (a real path) and its standard library as they are now. */
export function buildBaseInterpreterPin(
  interpreter: string,
  version: readonly [number, number],
): BaseInterpreterPin {
  const real = fs.realpathSync(interpreter);
  const st = fs.lstatSync(real, { bigint: true });
  if (!st.isFile()) {
    throw new Error(`${real} is not a file`);
  }
  const stdlib = stdlibOf(real, version);
  const t = treeDigests(stdlib, true);
  return {
    interpreter: real,
    sha256: sha256File(real),
    identity: identityOf(st),
    stdlib,
    stdlibDigest: t.digest ?? "",
    stdlibIdentity: t.identity,
  };
}

/** Why the interpreter or its standard library no longer hold what `pin` recorded, or null. */
export function baseInterpreterPinMismatch(pin: BaseInterpreterPin): string | null {
  try {
    const st = fs.lstatSync(pin.interpreter, { bigint: true });
    if (!st.isFile()) {
      return `${pin.interpreter} is not a file`;
    }
    if (identityOf(st) !== pin.identity && sha256File(pin.interpreter) !== pin.sha256) {
      return `${pin.interpreter} changed since it was trusted`;
    }
    const ids = treeDigests(pin.stdlib, false);
    if (ids.identity !== pin.stdlibIdentity) {
      const now = treeDigests(pin.stdlib, true);
      if (now.digest !== pin.stdlibDigest) {
        return `the standard library ${pin.stdlib} changed since it was trusted`;
      }
    }
  } catch (err) {
    return `${pin.interpreter} or its standard library could not be read whole (${(err as Error).message})`;
  }
  return null;
}

/** A pin as stored in the trust record file (a string value), and back. */
export function encodeBasePin(pin: BaseInterpreterPin): string {
  return JSON.stringify(pin);
}
export function decodeBasePin(text: string | null): BaseInterpreterPin | null {
  if (!text) {
    return null;
  }
  try {
    const v = JSON.parse(text) as Record<string, unknown>;
    const keys = [
      "interpreter",
      "sha256",
      "identity",
      "stdlib",
      "stdlibDigest",
      "stdlibIdentity",
    ] as const;
    return keys.every((k) => typeof v[k] === "string")
      ? (v as unknown as BaseInterpreterPin)
      : null;
  } catch {
    return null;
  }
}

/** The trust record key a base interpreter's pin is kept under. */
export const basePinKey = (interpreter: string) => `base-interpreter:${interpreter}`;

// Base interpreters of trusted environments that are not system programs,
// admitted during one decision once their pin was checked (cleared at the
// start of every decision), with the identity
// they had then: one whose identity changed since is not admitted until its
// pin is checked again (../adapter/python-reader.ts runs only these and
// system interpreters).
const admitted = new Map<string, string>();

function binaryIdentity(program: string): string | null {
  try {
    const st = fs.lstatSync(program, { bigint: true });
    return st.isFile() ? identityOf(st) : null;
  } catch {
    return null;
  }
}

/** Admit `program` (a real path) whose pin was just verified. */
export function admitPinnedInterpreter(program: string): void {
  const k = binaryIdentity(program);
  if (k) {
    admitted.set(program, k);
  }
}

/** Was `program` admitted by its pin and is it still the file it was then? */
export function isAdmittedInterpreter(program: string): boolean {
  const k = admitted.get(program);
  return k !== undefined && k === binaryIdentity(program);
}

/** Forget every admitted interpreter: each decision checks the pins it relies on again. */
export function clearAdmittedInterpreters(): void {
  admitted.clear();
}
