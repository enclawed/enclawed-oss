// `enclawed hardware-root status | recover`: the one implementation, shared by the core CLI, the
// executive-assistant installer (--recover-root) and codenclawed (recover-root), which are thin
// callers of it.
//
// The Enclaweder holds the halt latch. This tool only RELAYS what a person types to the device:
// the device verifies both factors itself (an authenticator TOTP code or a FIDO2 assertion, AND a
// one-time recovery code) and decides. Because these are typed on the host -- presumed
// compromised -- each recovery code works once and each TOTP step works once: a captured code is
// worth nothing afterwards. Nothing typed is echoed, logged, written or kept.
//
// There is no flag that skips a factor. The operator path (--operator-key / --operator-offline)
// is the custodial authority for lost factors (Enclawed, or the customer's own quorum after a
// custody handover), itself M-of-N; it is not a user bypass.
import { sign as edSign } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import {
  FIDO_RP_ID,
  fidoChallenge,
  operatorAuthMessage,
  type SecondFactor,
} from "./device-latch.js";
import {
  ENCLAWEDER_ROOT_PUBKEY,
  ENCLAWEDER_ROOT_PUBKEY_PRO,
  type EnclawederSku,
  type OperatorSigner,
} from "./enclaweder-hid.js";
import { FAILURE_WARN_THRESHOLD, type RecoveryAuth } from "./guard.js";
import { hardwareRootStatusStandalone, recoverHardwareRootStandalone } from "./index.js";
import { loadOperatorPrivateKey } from "./operator-keys.js";
import { parseRecoveryCode, parseTotp } from "./recovery-code.js";
import { diagnoseHardwareRoot, renderHardwareRootDiagnosis } from "./status-report.js";

export interface CliIO {
  out: NodeJS.WritableStream;
  err: NodeJS.WritableStream;
  stdin: NodeJS.ReadableStream & { isTTY?: boolean; setRawMode?(on: boolean): unknown };
  stdoutIsTTY: boolean;
}
const defaultIO = (): CliIO => ({
  out: process.stdout,
  err: process.stderr,
  stdin: process.stdin,
  stdoutIsTTY: process.stdout.isTTY,
});

/** Failures above this since the last clean session print a prominent warning. */
export { FAILURE_WARN_THRESHOLD };

/** ENCLW- or ECPRO- with the full 24-hex uid; returns the uid (lower-case) or null. */
export function typedSerialUid(typed: string): string | null {
  const m = /^(ENCLW|ECPRO)-([0-9A-F]{24})$/i.exec(typed.trim());
  return m ? m[2].toLowerCase() : null;
}

async function ask(io: CliIO, q: string): Promise<string> {
  const rl = createInterface({ input: io.stdin, output: io.out, terminal: false });
  try {
    io.out.write(q);
    return (await rl.question("")).trim();
  } finally {
    rl.close();
  }
}

/**
 * Read a line in raw mode. The returned string is all the caller ever holds. Without `echo`
 * nothing is shown. With `echo` the characters are shown while typing (a long code is easier to
 * get right when you can see it), and the line is wiped once Enter is pressed.
 */
export async function askSecret(
  io: CliIO,
  q: string,
  opts: { echo?: boolean } = {},
): Promise<string> {
  io.out.write(q);
  const stdin = io.stdin;
  if (!stdin.isTTY || !stdin.setRawMode) {
    throw new Error("a recovery code is read only from an interactive terminal (no echo)");
  }
  stdin.setRawMode(true);
  stdin.resume();
  return new Promise<string>((resolve, reject) => {
    let buf = "";
    const onData = (d: Buffer | string) => {
      for (const ch of d.toString("utf8")) {
        if (ch === "\r" || ch === "\n") {
          done();
          resolve(buf);
          return;
        }
        if (ch === "\u0003") {
          done();
          reject(new Error("aborted"));
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          if (opts.echo && buf.length > 0) {
            io.out.write("\b \b");
          }
          buf = buf.slice(0, -1);
        } else if (ch >= " ") {
          buf += ch;
          if (opts.echo) {
            io.out.write(ch);
          }
        }
      }
    };
    const done = () => {
      stdin.removeListener("data", onData);
      stdin.setRawMode?.(false);
      stdin.pause();
      // Wipe what was shown: back to the line start, clear it, reprint the prompt only.
      io.out.write(opts.echo ? `\r\u001b[2K${q}(entered)\n` : "\n");
    };
    stdin.on("data", onData);
  });
}

/**
 * `enclawed hardware-root status`: the user's diagnosis (present, genuine, operational,
 * zeroization, halt state, recovery readiness, and what to do). Read-only: it never changes the
 * device or this computer, and never asks for a factor. Returns the exit code: 0 operational and
 * CLEAN, 2 DIRTY, 3 not operational / zeroized / not genuine / different unit / no device,
 * 1 error.
 */
export async function hardwareRootStatusCli(
  opts: { json?: boolean; statePath?: string } = {},
  io: CliIO = defaultIO(),
): Promise<number> {
  let dx;
  try {
    dx = diagnoseHardwareRoot(await hardwareRootStatusStandalone({ statePath: opts.statePath }));
  } catch (e) {
    io.err.write(`enclawed: hardware-root status failed: ${(e as Error).message ?? String(e)}\n`);
    return 1;
  }
  io.out.write(opts.json ? `${JSON.stringify(dx, null, 2)}\n` : renderHardwareRootDiagnosis(dx));
  return dx.exitCode;
}

export interface RecoverCliOptions {
  statePath?: string;
  /** Operator path: Ed25519 PKCS#8 PEM files (removable media; never on this host). */
  operatorKeys?: string[];
  /** Operator path, keys fully off-host: print the message, read pasted signatures. */
  operatorOffline?: number;
  /** Factor A by FIDO2 security key (needs libfido2's fido2-assert) instead of TOTP. */
  fido?: string;
  /** Pin one device (its hidraw path). */
  hidraw?: string;
  /** Recover only this unit (1-based, as listed); default: every latched one. */
  unit?: number;
  /** Called with what to record in the caller's audit log (never a code). */
  audit?: (ev: {
    outcome: string;
    code?: string;
    serial?: string;
    via?: string;
    detail?: string;
  }) => void | Promise<void>;
}

/**
 * `enclawed hardware-root recover`. Interactive only: stdin and stdout must be a terminal, so no
 * typed code can be piped from or into a file. Returns the exit code.
 */
export async function hardwareRootRecoverCli(
  opts: RecoverCliOptions = {},
  io: CliIO = defaultIO(),
): Promise<number> {
  const audit = async (ev: Parameters<NonNullable<RecoverCliOptions["audit"]>>[0]) => {
    try {
      await opts.audit?.(ev);
    } catch {
      /* the caller's log is best effort; the device keeps its own */
    }
  };
  if (!io.stdin.isTTY || !io.stdoutIsTTY) {
    io.err.write(
      "enclawed: recovery requires an interactive terminal (stdin and stdout); run it yourself at a console, with the Enclaweder plugged in\n",
    );
    await audit({ outcome: "refused", code: "no-tty" });
    return 1;
  }
  const st = await hardwareRootStatusStandalone({ statePath: opts.statePath });
  if (st.owner) {
    io.err.write(
      "enclawed: an Enclawed process on this machine owns the Enclaweder; stop it first\n",
    );
    await audit({ outcome: "refused", code: "owner-running" });
    return 1;
  }
  // --hidraw pins one unit.
  const units = opts.hidraw ? st.devices.filter((d) => d.path === opts.hidraw) : st.devices;
  if (units.length === 0) {
    io.err.write("enclawed: no Enclaweder detected on the bus\n");
    return 1;
  }
  // Every unit of this computer, numbered; the latched ones are recovered (or the one chosen).
  const latchOf = (d: (typeof st.devices)[number]) =>
    st.hostLatches.find((l) => l.bound?.uid?.toLowerCase() === d.uid.toLowerCase()) ?? null;
  const dirty = (d: (typeof st.devices)[number]) =>
    d.latch?.state === "SET" || latchOf(d)?.status === "DIRTY";
  const single = units.length === 1;
  // One unit and a DIRTY record of this computer that names no unit: that unit.
  const hostDirty = single ? st.hostLatches.find((l) => l.status === "DIRTY") : undefined;
  if (!single) {
    io.out.write("Enclaweders on this computer:\n");
    units.forEach((d, k) => {
      io.out.write(
        `  ${k + 1}. ${d.serial}  ${d.latch ? (dirty(d) ? `DIRTY (${d.latch.state === "SET" ? d.latch.reasonText : (latchOf(d)?.dirty?.reason ?? "recorded by this computer")})` : "CLEAN") : `unreadable (${d.latchError ?? "no answer"})`}\n`,
      );
    });
  }
  if (
    opts.unit !== undefined &&
    (!Number.isInteger(opts.unit) || opts.unit < 1 || opts.unit > units.length)
  ) {
    io.err.write(`enclawed: --unit must be a number from 1 to ${units.length}\n`);
    return 1;
  }
  const targets =
    opts.unit !== undefined
      ? [units[opts.unit - 1]]
      : units.filter((d) => dirty(d) || (single && hostDirty));
  if (targets.length === 0) {
    io.out.write(
      single
        ? `Nothing to recover: enclaweder ${units[0].serial} reports its latch CLEAN.\n`
        : "Nothing to recover: every Enclaweder on this computer reports its latch CLEAN.\n",
    );
    return 0;
  }
  // Operator keys given as a provisioning directory: each unit's own root's key (std or Pro).
  let keyFiles: string[] | null = null;
  if (opts.operatorKeys?.length) {
    keyFiles = [...opts.operatorKeys];
  }
  let failed = 0;
  for (const dev of targets) {
    if (!dev.latch) {
      io.err.write(`enclawed: ${dev.serial}: ${dev.latchError}\n`);
      await audit({ outcome: "refused", code: "latch-unavailable", serial: dev.serial });
      failed++;
      continue;
    }
    const recorded = latchOf(dev) ?? hostDirty;
    if (dev.latch.state !== "SET" && recorded?.status !== "DIRTY") {
      io.out.write(`Nothing to recover: enclaweder ${dev.serial} reports its latch CLEAN.\n`);
      continue;
    }
    io.out.write(
      `\nHardware root is DIRTY: accreditation is halted.\n  device: ${dev.serial}\n  reason: ${dev.latch.state === "SET" ? dev.latch.reasonText : (recorded?.dirty?.reason ?? "(unrecorded)")}\n`,
    );
    let auth: RecoveryAuth;
    if (keyFiles || opts.operatorOffline) {
      let signers: OperatorSigner[];
      if (keyFiles) {
        try {
          signers = operatorKeyFilesFor(keyFiles, dev.sku).map((f) => {
            // PKCS#8 PEM or DER, or the provisioning station's raw 32-byte seed (as the signer).
            const k = loadOperatorPrivateKey(f);
            return (msg: Buffer) => edSign(null, msg, k);
          });
        } catch (e) {
          io.err.write(`enclawed: operator keys: ${(e as Error).message}\n`);
          await audit({ outcome: "refused", code: "operator-keys", serial: dev.serial });
          return 1;
        }
      } else {
        // Offline signers: show the exact message for each operator to sign elsewhere.
        const count = Math.max(1, Math.min(8, opts.operatorOffline ?? 1));
        signers = Array.from({ length: count }, (_v, i) => async (msg: Buffer) => {
          io.out.write(
            `\nOperator ${i + 1} of ${count}: sign this message (hex) with your operator key, on your own device:\n${msg.toString("hex")}\n`,
          );
          const hex = (await ask(io, "Paste the 64-byte Ed25519 signature (hex): ")).replace(
            /\s/g,
            "",
          );
          return Buffer.from(/^[0-9a-f]{128}$/i.test(hex) ? hex : "", "hex");
        });
      }
      auth = { kind: "operator-quorum", signers };
    } else {
      io.out.write(
        `\nTwo factors for ${dev.serial}, both checked by the Enclaweder itself:\n` +
          "  1. a current code from its authenticator app (or its security key, with --fido)\n" +
          "  2. one of its one-time recovery codes (used once, then dead)\n" +
          "Both are typed on this computer: that is why each works only once.\n\n",
      );
      let factorA: SecondFactor;
      if (opts.fido) {
        const a = await fidoAssert(opts.fido, dev.path, io);
        if (!a) {
          await audit({ outcome: "refused", code: "fido-unavailable", serial: dev.serial });
          failed++;
          continue;
        }
        factorA = a;
      } else {
        const t = parseTotp(await askSecret(io, "Authenticator code (6 digits): "));
        if (t === null) {
          io.out.write("That is not a 6-digit code. Nothing was sent.\n");
          failed++;
          continue;
        }
        factorA = { kind: "totp", code: t, hostTimeS: Math.floor(Date.now() / 1000) };
      }
      const typed = await askSecret(io, "Recovery code (dashes optional, shown while you type): ", {
        echo: true,
      });
      const parsed = parseRecoveryCode(typed);
      if (!parsed.ok) {
        io.out.write(
          `That recovery code is not valid (${parsed.code}): check it against your paper copy. Nothing was sent to the device.\n`,
        );
        await audit({ outcome: "refused", code: `code-${parsed.code}`, serial: dev.serial });
        failed++;
        continue;
      }
      auth = { kind: "two-factor", recoveryCode: parsed.bytes, factorA };
    }
    try {
      const r = await recoverHardwareRootStandalone({
        auth,
        statePath: latchOf(dev)?.path ?? opts.statePath,
        hidraw: dev.path,
      });
      await audit({
        outcome: r.recovered ? "recovered" : "not-recovered",
        serial: r.serial ?? dev.serial,
        via: auth.kind,
      });
      io.out.write(
        r.recovered
          ? `Recovered: enclaweder ${r.serial ?? dev.serial} reports its latch CLEAN again.\n`
          : `Recovery of ${dev.serial} did not complete; its latch is unchanged.\n`,
      );
      if (!r.recovered) {
        failed++;
      }
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      await audit({
        outcome: "refused",
        code: "device-refused",
        serial: dev.serial,
        via: auth.kind,
        detail: msg.slice(0, 300),
      });
      io.err.write(
        `enclawed: recovery of ${dev.serial} REFUSED: ${msg}\nThe device keeps its latch and counts the attempt; repeated failures back off and then lock the two-factor path (operator quorum only).\n`,
      );
      failed++;
    }
  }
  return failed ? 1 : 0;
}

/**
 * The operator key files for one unit. A key file is used as given. A provisioning directory
 * (its `secrets/root_ed25519.key` with `root_pub.hex`, and `pro/secrets/root_ed25519_pro.key`
 * with `pro/root_pub_pro.hex`) gives the key of the unit's own root: the standard or the Pro one,
 * chosen by the unit's certified root (its SKU from the verified certificate) and checked
 * against that root's public file, which alone is read to choose.
 */
export function operatorKeyFilesFor(files: readonly string[], sku: EnclawederSku | null): string[] {
  return files.map((f) => {
    let st: fs.Stats;
    try {
      st = fs.statSync(f);
    } catch {
      return f;
    }
    if (!st.isDirectory()) {
      return f;
    }
    if (sku === null) {
      throw new Error(`${f}: the unit's certified root is not known, so its key cannot be chosen`);
    }
    const pro = sku === "pro";
    const pubFile = pro ? path.join(f, "pro", "root_pub_pro.hex") : path.join(f, "root_pub.hex");
    const keyFile = pro
      ? path.join(f, "pro", "secrets", "root_ed25519_pro.key")
      : path.join(f, "secrets", "root_ed25519.key");
    const pinned = (pro ? ENCLAWEDER_ROOT_PUBKEY_PRO : ENCLAWEDER_ROOT_PUBKEY).toString("hex");
    let pub: string;
    try {
      pub = fs.readFileSync(pubFile, "utf8").trim().toLowerCase();
    } catch {
      throw new Error(`${f} is not a provisioning directory (no ${path.relative(f, pubFile)})`);
    }
    if (pub !== pinned) {
      throw new Error(
        `${pubFile} is not the ${pro ? "Pro" : "standard"} root that certified this unit`,
      );
    }
    return keyFile;
  });
}

/**
 * FIDO2 factor through libfido2's `fido2-assert` (package fido2-tools): the device's one-shot
 * nonce is the clientDataHash, the RP id is fixed, user verification (PIN or biometric) required.
 */
async function fidoAssert(token: string, hidraw: string | undefined, io: CliIO) {
  const { spawnSync } = await import("node:child_process");
  const { Enclaweder } = await import("./enclaweder-hid.js");
  const { findAllEnclaweders } = await import("./enclaweder-hid.js");
  const path = hidraw ?? findAllEnclaweders()[0];
  if (!path) {
    return null;
  }
  const d = new Enclaweder(path);
  let ch;
  try {
    ch = await fidoChallenge(d);
  } catch (e) {
    io.err.write(`enclawed: the device issued no FIDO2 challenge: ${(e as Error).message}\n`);
    return null;
  } finally {
    d.close();
  }
  const input = `${ch.clientDataHash.toString("base64")}\n${FIDO_RP_ID}\n${ch.credentialId.toString("base64")}\n`;
  io.out.write("Touch your security key and enter its PIN when asked.\n");
  const r = spawnSync("fido2-assert", ["-G", "-v", "-t", "up=true", token], {
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "inherit"],
  });
  if (r.error || r.status !== 0) {
    io.err.write(
      `enclawed: fido2-assert failed${r.error ? ` (${r.error.message}; install fido2-tools)` : ""}\n`,
    );
    return null;
  }
  // fido2-assert -G output: clientDataHash, rp id, authenticatorData (CBOR byte string, base64), signature (base64)
  const lines = r.stdout.trim().split("\n");
  const cbor = Buffer.from(lines[2] ?? "", "base64");
  const authData = cbor[0] === 0x58 ? cbor.subarray(2, 2 + cbor[1]) : cbor;
  return {
    kind: "fido2" as const,
    authenticatorData: Buffer.from(authData),
    signature: Buffer.from(lines[3] ?? "", "base64"),
  };
}

export { operatorAuthMessage };

/** One Enclaweder of this computer, as `hardware-root recover` lists it (its number is 1-based). */
export type HardwareRootUnit = Readonly<{
  number: number;
  serial: string;
  uid: string;
  path: string;
  sku: EnclawederSku | null;
  state: "CLEAN" | "DIRTY" | "unknown";
  reason: string | null;
}>;

/**
 * The Enclaweders of this computer with their halt state (the device's latch, or this computer's
 * record of it), numbered as `hardware-root recover --unit N` takes them.
 */
export async function listHardwareRootUnits(
  opts: { statePath?: string } = {},
): Promise<HardwareRootUnit[]> {
  const st = await hardwareRootStatusStandalone({ statePath: opts.statePath });
  return st.devices.map((d, k) => {
    const recorded =
      st.hostLatches.find((l) => l.bound?.uid?.toLowerCase() === d.uid.toLowerCase()) ?? null;
    const dirty = d.latch?.state === "SET" || recorded?.status === "DIRTY";
    return {
      number: k + 1,
      serial: d.serial,
      uid: d.uid,
      path: d.path,
      sku: d.sku,
      state: d.latch || recorded ? (dirty ? "DIRTY" : "CLEAN") : "unknown",
      reason:
        d.latch?.state === "SET"
          ? d.latch.reasonText
          : dirty
            ? (recorded?.dirty?.reason ?? null)
            : null,
    };
  });
}
