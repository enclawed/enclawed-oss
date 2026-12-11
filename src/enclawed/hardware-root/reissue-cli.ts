// `enclawed hardware-root reissue-recovery`: a fresh set of one-time recovery codes for the
// operator's own Enclaweder, authorized by the device's operator quorum.
//
// Each DIRTY recovery with two factors spends one recovery code. This replaces the whole set:
// the codes are made here (128 random bits each), the device receives only one-way verifiers,
// and the operators authorize exactly that set over the device's one-shot challenge. The device
// checks the quorum and accepts only the next set (no replay of an older authorization, none onto
// another unit), then every earlier code is dead. The enrolled authenticator is kept.
//
// The operator keys never touch this host: the command prints the exact message, each operator
// signs it on an offline machine (scripts/hardware-root-operator-sign.mjs), and the signatures are
// pasted in or read from a file. The command refuses to run while an operator private key is found
// on this host (operator-keys.ts, the same detection Enclawed Code's recover-root applies).
//
// The new codes are shown once, on this terminal only: never written to a file, a log, the audit
// record, the clipboard or a shell history. The person types back one group from the paper copy
// and confirms, the screen and scrollback are erased, and the code buffers are wiped. Only then is
// the set sent to the device, so a paper copy that could not be confirmed never replaces working
// codes. JavaScript strings cannot be wiped in place: the codes are held as Buffers and rendered
// only into the terminal write.
import {
  randomBytes,
  randomInt,
  sign as edSign,
  verify as edVerify,
  createPublicKey,
} from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import { createInterface } from "node:readline";
import { getRuntime } from "../runtime.js";
import { brokerDisabled, brokerSocketPath, ownerAnswers } from "./broker.js";
import {
  DeviceLatchError,
  LT,
  operatorAuthMessage,
  operatorChallenge,
  readCustody,
  readDeviceLatch,
  RECOVERY_CODE_ITERS,
  RECOVERY_CODES_MAX,
  recoveryCodeSetDigest,
  recoveryCodeVerifiers,
  reissueRecoveryCodes,
  type DeviceLatchState,
  type RecoveryCodeSet,
} from "./device-latch.js";
import { Enclaweder, findAllEnclaweders, rawEd25519ToPem, verifyCert } from "./enclaweder-hid.js";
import { recordHostAuthFailure } from "./failure-audit.js";
import { HardwareRootGuard } from "./guard.js";
import { operatorKeyOnHostSetting, type OperatorKeyOnHost } from "./operator-key-policy.js";
import {
  loadOperatorPrivateKey,
  operatorAuthorizationOnThisHost,
  parseOfflineSignature,
} from "./operator-keys.js";
import type { CliIO } from "./recover-cli.js";
import { formatRecoveryCode } from "./recovery-code.js";

/** Codes in a new set unless asked otherwise (the provisioning station's default). */
export const DEFAULT_REISSUE_CODES = 8;
const ERASE = "\u001b[3J\u001b[2J\u001b[H"; // clear scrollback, clear screen, home
const SIGNER_SCRIPT = "scripts/hardware-root-operator-sign.mjs";

export interface ReissueCliOptions {
  statePath?: string;
  /** Pin one device (its hidraw path). */
  hidraw?: string;
  /** How many codes in the new set (1..16). */
  count?: number;
  /** Operator signatures (hex, one per line) instead of pasting them. */
  signaturesFile?: string;
  /**
   * Operator key files (PKCS#8 PEM/DER or the raw 32-byte seed): the command signs the device's
   * live challenge itself. Only where the policy allows operator keys on this host.
   */
  operatorKeys?: readonly string[];
  /** The policy's hardwareRoot.operatorKeyOnHost (default: the resolved policy's). */
  operatorKeyOnHost?: OperatorKeyOnHost;
  /** Demand one manufacturer root instead of the pinned domains (tests, single-SKU deployments). */
  rootPubkey?: Buffer;
  /** Where to look for operator keys on this host (defaults: process.env, process.cwd()). */
  env?: NodeJS.ProcessEnv;
  cwd?: string;
  /** Called with what to record in the caller's audit log (never a code). */
  audit?: (ev: ReissueAuditEvent) => void | Promise<void>;
}

export interface ReissueAuditEvent {
  outcome: "issued" | "refused" | "aborted" | "device-refused";
  code?: string;
  serial?: string;
  /** The device's re-issue counter of the new set. */
  set?: number;
  count?: number;
  /** The device's latch sequence number after the reissue. */
  deviceSeq?: string;
  custody?: number;
  operators?: string;
  by: string;
  at: string;
  detail?: string;
}

function who(): string {
  let user = "unknown";
  try {
    user = os.userInfo().username;
  } catch {
    /* no passwd entry */
  }
  const sudo = process.env.SUDO_USER;
  return sudo && sudo !== user ? `${user} (sudo from ${sudo})` : user;
}

/** One line reader for the whole interaction (no history, no echo handling of its own). */
function lineReader(io: CliIO) {
  const rl = createInterface({ input: io.stdin, terminal: false });
  const it = rl[Symbol.asyncIterator]();
  return {
    async ask(q: string): Promise<string> {
      io.out.write(q);
      const r = await it.next();
      if (r.done) {
        throw new Error("input closed");
      }
      return String(r.value).trim();
    },
    close: () => rl.close(),
  };
}

function verifies(pub: Buffer, msg: Buffer, sig: Buffer): boolean {
  if (sig.length !== 64) {
    return false;
  }
  try {
    return edVerify(null, msg, createPublicKey(rawEd25519ToPem(pub)), sig);
  } catch {
    return false;
  }
}

/** How many DISTINCT custody keys verify a signature over `msg` (the device counts the same way). */
export function distinctOperatorsVerifying(keys: Buffer[], msg: Buffer, sigs: Buffer[]): number {
  const used = new Set<number>();
  for (const s of sigs) {
    const i = keys.findIndex((k, ki) => !used.has(ki) && verifies(k, msg, s));
    if (i >= 0) {
      used.add(i);
    }
  }
  return used.size;
}

function readSignatureFile(file: string): Buffer[] {
  return fs
    .readFileSync(file, "utf8")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .slice(0, 8)
    .map((l) => parseOfflineSignature(l));
}

function refusalText(err: unknown): { code: string; text: string } {
  if (!(err instanceof DeviceLatchError)) {
    return { code: "error", text: (err as Error).message ?? String(err) };
  }
  switch (err.code) {
    case "auth":
      return {
        code: "auth",
        text: "the device did not accept the operator signatures. Its challenge is used once and replaced by any later operator command, and lost when the device is unplugged; run this command again and sign the new message",
      };
    case "rejected":
      return {
        code: "not-next-set",
        text: "the device refused the new set: it is not the next set it expects (another reissue happened meanwhile) or there is no enrolled authenticator to keep",
      };
    case "bad-state":
      return {
        code: "bad-state",
        text: "the device has no operator quorum, or could not store the new set; run `enclawed hardware-root status`",
      };
    case "busy":
      return { code: "busy", text: "the device is busy; try again in a moment" };
    case "no-response":
      return { code: "no-response", text: "the device did not answer" };
    default:
      return { code: err.code, text: err.message };
  }
}

/** Show the codes, have one group typed back from paper, then erase. False: not confirmed. */
async function presentCodes(
  io: CliIO,
  ask: (q: string) => Promise<string>,
  serial: string,
  set: number,
  codes: Buffer[],
): Promise<boolean> {
  let shown =
    `${ERASE}\n  ENCLAWEDER RECOVERY CODES: copy them onto paper now\n` +
    `  Device ${serial}    set #${set}    ${codes.length} one-time codes    ${new Date().toISOString().slice(0, 10)}\n\n`;
  codes.forEach((c, i) => {
    shown += `    #${String(i + 1).padEnd(2)}  ${formatRecoveryCode(c)}\n\n`;
  });
  shown +=
    "  Each code works ONCE. Store the paper offline. Nobody, including Enclawed, keeps a copy.\n" +
    "  The codes are not installed yet: your current codes keep working until you confirm.\n\n";
  io.out.write(shown);
  shown = "";
  let ok = false;
  for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
    const i = randomInt(codes.length);
    const g = randomInt(5);
    const got = (
      await ask(`  From your PAPER copy, type group ${g + 1} of code #${i + 1}: `)
    ).toUpperCase();
    ok = got === formatRecoveryCode(codes[i]).split("-")[g];
    if (!ok) {
      io.out.write(`  That does not match. Check the paper copy (attempt ${attempt} of 3).\n`);
    }
  }
  if (ok) {
    ok =
      (await ask("  Type COPIED to confirm the paper copy is complete and readable: ")) ===
      "COPIED";
  }
  io.out.write(ERASE);
  io.out.write("  Screen and scrollback erased.\n");
  return ok;
}

/**
 * `enclawed hardware-root reissue-recovery`. Interactive only. Returns the exit code: 0 issued,
 * 1 refused, aborted or failed (nothing issued unless it says so).
 */
export async function hardwareRootReissueRecoveryCli(
  opts: ReissueCliOptions,
  io: CliIO,
): Promise<number> {
  const at = () => new Date().toISOString();
  const by = who();
  const audit = async (ev: Omit<ReissueAuditEvent, "by" | "at">) => {
    const full: ReissueAuditEvent = { ...ev, by, at: at() };
    try {
      await getRuntime()?.audit.append({
        type: "hardware.recovery-reissue",
        actor: "enclawed",
        level: null,
        payload: { ...full },
      });
    } catch {
      /* no runtime audit log in this process */
    }
    try {
      await opts.audit?.(full);
    } catch {
      /* the caller's log is best effort; the device keeps its own */
    }
  };
  if (!io.stdin.isTTY || !io.stdoutIsTTY) {
    io.err.write(
      "enclawed: reissue-recovery requires an interactive terminal (stdin and stdout): the new codes are shown on screen only. Run it yourself at a console, with the Enclaweder plugged in\n",
    );
    await audit({ outcome: "refused", code: "no-tty" });
    return 1;
  }
  const count = opts.count ?? DEFAULT_REISSUE_CODES;
  if (!Number.isInteger(count) || count < 1 || count > RECOVERY_CODES_MAX) {
    io.err.write(`enclawed: --codes must be a whole number from 1 to ${RECOVERY_CODES_MAX}\n`);
    return 1;
  }
  // Before anything touches the device: operator keys on this host, as the policy says.
  const keySetting = opts.operatorKeyOnHost ?? operatorKeyOnHostSetting(opts.env ?? process.env);
  const keyFiles = opts.operatorKeys ?? [];
  if (keyFiles.length && keySetting !== "allow") {
    io.err.write(
      'enclawed: --operator-key is refused: the policy keeps operator keys off this host (hardwareRoot.operatorKeyOnHost is "refuse"). Sign on the offline machine and paste the signatures, or have the policy set it to "allow".\n',
    );
    await audit({ outcome: "refused", code: "operator-key-file" });
    return 1;
  }
  const authz = operatorAuthorizationOnThisHost("reissue-recovery", {
    env: opts.env,
    cwd: opts.cwd,
  });
  if (!authz.ok && keySetting === "allow") {
    // Allowed by the policy: said, never refused.
    for (const f of authz.found) {
      io.err.write(
        `enclawed: warning: an operator private key is on this host (${f.path}); move it to offline media when you are done.\n`,
      );
    }
  } else if (!authz.ok) {
    io.err.write(
      `enclawed: ${authz.message.trimEnd()}\nSign on the offline machine with ${SIGNER_SCRIPT} and paste the signatures here.\n`,
    );
    await audit({ outcome: "refused", code: authz.code, detail: `${authz.found.length} key(s)` });
    return 1;
  }
  if (!brokerDisabled() && (await ownerAnswers(brokerSocketPath()))) {
    io.err.write(
      "enclawed: an Enclawed process on this machine owns the Enclaweder; stop it first\n",
    );
    await audit({ outcome: "refused", code: "owner-running" });
    return 1;
  }
  const statePath =
    opts.statePath ??
    process.env.ENCLAWEDER_STATE ??
    `${process.env.HOME ?? "/var/lib/enclawed"}/.enclawed-hw-root.state`;
  const guard = new HardwareRootGuard({ statePath, rootPubkey: opts.rootPubkey });
  // The host's append-only hardware-root history (beside the latch cache) gets every outcome
  // the device was part of; never a code.
  const note = (
    e: { serial: string; deviceSeq: string; detail: string },
    issued?: { epoch: number; count: number },
  ) => guard.noteRecoveryReissue(e, issued);
  const paths = opts.hidraw ? [opts.hidraw] : findAllEnclaweders();
  if (paths.length === 0) {
    io.err.write("enclawed: no Enclaweder detected on the bus\n");
    return 1;
  }
  const devs = paths.map((p) => new Enclaweder(p));
  const lines = lineReader(io);
  const codes: Buffer[] = [];
  let set: RecoveryCodeSet | null = null;
  try {
    // The bound unit when this computer has one; otherwise exactly one device must be present.
    const ids = await Promise.all(devs.map((d) => d.getIdentity().catch(() => null)));
    let k = ids.findIndex((id) => id && id.pubkeyRaw.toString("hex") === guard.bound?.pubkey);
    if (k < 0) {
      if (guard.bound?.pubkey && ids.some(Boolean)) {
        io.err.write(
          `enclawed: the Enclaweder this computer is bound to (${guard.bound.serial ?? "unknown serial"}) is not plugged in; refusing to reissue codes for a different unit\n`,
        );
        await audit({ outcome: "refused", code: "not-bound-unit" });
        return 1;
      }
      if (devs.length > 1) {
        io.err.write("enclawed: more than one Enclaweder is plugged in; pin one with --hidraw\n");
        return 1;
      }
      k = 0;
    }
    const dev = devs[k];
    const id = ids[k];
    if (!id) {
      io.err.write("enclawed: the Enclaweder did not answer; unplug it, plug it back in, retry\n");
      return 1;
    }
    const cert = await dev.getCert().catch(() => null);
    const parsed = cert ? verifyCert(cert, id.uid, id.pubkeyRaw, opts.rootPubkey ?? null) : null;
    if (!parsed) {
      io.err.write(
        "enclawed: the Enclaweder is not GENUINE (its certificate does not verify); do not use it\n",
      );
      await audit({ outcome: "refused", code: "not-genuine", serial: id.serial });
      return 1;
    }
    const serial =
      (parsed.sku === "pro" ? "ECPRO-" : "ENCLW-") + id.uid.toString("hex").toUpperCase();
    let latch: DeviceLatchState;
    let custody: { counter: number; m: number; keys: Buffer[] };
    try {
      latch = await readDeviceLatch(dev, id.pubkeyRaw, id.uid);
      custody = await readCustody(dev, id.pubkeyRaw, id.uid);
    } catch (e) {
      io.err.write(`enclawed: ${(e as Error).message}\n`);
      await audit({ outcome: "refused", code: "latch-unavailable", serial });
      return 1;
    }
    if (!latch.operatorAuthority || custody.m < 1 || custody.keys.length === 0) {
      io.err.write(
        `enclawed: enclaweder ${serial} has no operator quorum, so it accepts no reissue. Nothing was changed.\n`,
      );
      await audit({ outcome: "refused", code: "no-operator-quorum", serial });
      return 1;
    }
    if (latch.factorKind === "none") {
      io.err.write(
        `enclawed: two-factor recovery is not set up on enclaweder ${serial} (no authenticator enrolled); setting it up is a provisioning step. Nothing was changed.\n`,
      );
      await audit({ outcome: "refused", code: "not-enrolled", serial });
      return 1;
    }
    io.out.write(
      `Reissue recovery codes\n` +
        `  device:     ${serial}\n` +
        `  halt state: ${latch.state === "SET" ? `DIRTY (${latch.reasonText})` : "CLEAN"}\n` +
        `  now:        set #${latch.codeEpoch}, ${latch.factorsValid ? latch.codesLeft : 0} code(s) left\n` +
        `  operators:  ${custody.m} of ${custody.keys.length} must sign (${custody.counter ? `your organization's quorum, custody #${custody.counter}` : "Enclawed"})\n` +
        `  new set:    #${latch.codeEpoch + 1}, ${count} codes; the enrolled authenticator is kept\n` +
        `When the new set is installed, every earlier recovery code stops working.\n`,
    );
    for (let i = 0; i < count; i++) {
      codes.push(randomBytes(16));
    }
    const salt = randomBytes(16);
    set = {
      epoch: latch.codeEpoch + 1,
      flags: 0,
      ts: BigInt(Math.floor(Date.now() / 1000)),
      iters: RECOVERY_CODE_ITERS,
      salt,
      verifiers: recoveryCodeVerifiers(codes, salt, RECOVERY_CODE_ITERS),
    };
    const nonce = await operatorChallenge(dev);
    const msg = operatorAuthMessage(nonce, LT.REISSUE_RECOVERY, id.uid, recoveryCodeSetDigest(set));
    let signed: Buffer[] | null = null;
    if (keyFiles.length) {
      // The policy allows operator keys here: sign the live challenge with each key given.
      try {
        signed = keyFiles.map((f) => edSign(null, msg, loadOperatorPrivateKey(f)));
      } catch (e) {
        io.err.write(`enclawed: operator keys: ${(e as Error).message}\n`);
        await audit({ outcome: "refused", code: "operator-keys", serial });
        return 1;
      }
    }
    if (!signed) {
      io.out.write(
        `\nOperator signatures: ${custody.m} of ${custody.keys.length}. Each operator signs this message on their own offline machine (never on this one):\n\n` +
          `  ${msg.toString("hex")}\n\n` +
          `  node ${SIGNER_SCRIPT} --key <operator key> --message <the hex above>\n\n` +
          `Keep this command running until the signatures are in: the message is good for this run only, and for no other device.\n`,
      );
    }
    let sigs: Buffer[];
    if (signed) {
      sigs = signed;
    } else if (opts.signaturesFile) {
      try {
        sigs = readSignatureFile(opts.signaturesFile);
      } catch (e) {
        io.err.write(`enclawed: --signatures: ${(e as Error).message}\n`);
        await audit({ outcome: "refused", code: "signatures-unreadable", serial });
        return 1;
      }
    } else {
      sigs = [];
      for (let i = 0; i < custody.m; i++) {
        sigs.push(
          parseOfflineSignature(
            await lines.ask(
              `Operator ${i + 1} of ${custody.m}: paste the 64-byte Ed25519 signature (hex): `,
            ),
          ),
        );
      }
    }
    // A convenience check before any code is shown; the device is the authority and checks again.
    const good = distinctOperatorsVerifying(custody.keys, msg, sigs);
    if (good < custody.m) {
      io.out.write(
        `Refused: ${good} of the ${custody.m} required operator signatures verify over this request. ` +
          "A signature made for an earlier run, for another device, or with a key that is not one of this device's operators does not count. " +
          "Nothing was issued; your current recovery codes are unchanged.\n",
      );
      note({
        serial,
        deviceSeq: String(latch.seq),
        detail: `refused: insufficient-quorum (${good}-of-${custody.m}), by ${by}; nothing issued`,
      });
      await audit({
        outcome: "refused",
        code: "insufficient-quorum",
        serial,
        operators: `${good}-of-${custody.m}`,
        custody: custody.counter,
      });
      return 1;
    }
    if (!(await presentCodes(io, (q) => lines.ask(q), serial, set.epoch, codes))) {
      io.out.write(
        "Aborted: the paper copy was not confirmed. Nothing was installed; your current recovery codes keep working. Destroy that paper.\n",
      );
      note({
        serial,
        deviceSeq: String(latch.seq),
        detail: `aborted: paper-not-confirmed, by ${by}; nothing issued`,
      });
      await audit({ outcome: "aborted", code: "paper-not-confirmed", serial });
      return 1;
    }
    for (const c of codes) {
      c.fill(0);
    }
    let installed: { epoch: number; count: number };
    try {
      installed = await reissueRecoveryCodes(dev, nonce, set, sigs.slice(0, 8));
    } catch (e) {
      const r = refusalText(e);
      const detail = `refused by the device: ${r.code}, set #${set.epoch}, by ${by}`;
      note({ serial, deviceSeq: String(latch.seq), detail });
      if (r.code === "auth") {
        await recordHostAuthFailure({
          op: "operator-tool",
          reason: "reissue-recovery:auth",
          serial,
        });
      }
      await audit({ outcome: "device-refused", code: r.code, serial, set: set.epoch, count });
      io.err.write(
        `enclawed: reissue REFUSED: ${r.text}.\n` +
          (r.code === "bad-state"
            ? "If status reports no valid recovery codes, run this command again.\n"
            : "Nothing was installed; your current recovery codes keep working. Destroy the paper you just wrote.\n"),
      );
      return 1;
    }
    const after = await readDeviceLatch(dev, id.pubkeyRaw, id.uid).catch(() => null);
    const confirmed =
      !!after &&
      after.codeEpoch === set.epoch &&
      after.factorsValid &&
      after.codesLeft === count &&
      installed.epoch === set.epoch;
    const operators = `${good}-of-${custody.m}`;
    note(
      {
        serial,
        deviceSeq: String(after?.seq ?? latch.seq),
        detail: `set #${set.epoch}, ${count} codes, custody #${custody.counter}, ${operators} operators, by ${by}${confirmed ? "" : " (device did not confirm the new set)"}`,
      },
      confirmed ? { epoch: set.epoch, count } : undefined,
    );
    await audit({
      outcome: "issued",
      serial,
      set: set.epoch,
      count,
      deviceSeq: String(after?.seq ?? ""),
      custody: custody.counter,
      operators,
      ...(confirmed ? {} : { code: "unconfirmed" }),
    });
    if (!confirmed) {
      io.err.write(
        `enclawed: the device accepted the reissue but does not report set #${set.epoch} with ${count} codes; run \`enclawed hardware-root status\`\n`,
      );
      return 1;
    }
    io.out.write(
      `Issued: set #${set.epoch}, ${count} new one-time recovery codes on enclaweder ${serial}.\n` +
        "Every earlier recovery code is now invalid. Keep the paper offline, then close this terminal.\n" +
        "Check: enclawed hardware-root status\n",
    );
    return 0;
  } finally {
    for (const c of codes) {
      c.fill(0);
    }
    set?.verifiers.fill(0);
    lines.close();
    for (const d of devs) {
      d.close();
    }
  }
}
