import type { Command } from "commander";
import { defaultRuntime } from "../runtime.js";

/**
 * `enclawed hardware-root status|recover|reissue-recovery`: the Enclaweder's DEVICE-held halt latch, from the core
 * CLI. The implementation lives in src/enclawed/hardware-root/recover-cli.ts and is shared with
 * the installer and codenclawed. `wsl-setup` (src/enclawed/platform/wsl-usb.ts) gives WSL
 * automatic USB access to the device.
 */
export function registerHardwareRootCli(program: Command) {
  const hw = program
    .command("hardware-root")
    .description("Enclaweder hardware root: diagnose the device and recover its halt state");

  hw.command("status")
    .description(
      "Diagnose the Enclaweder: present, genuine, operational, zeroized, halt state (CLEAN/DIRTY), recovery readiness, and what to do. Read-only; never asks for a factor",
    )
    .addHelpText(
      "after",
      "\nExit codes:\n  0  operational and CLEAN\n  2  DIRTY: run `enclawed hardware-root recover`\n  3  not operational, zeroized, not genuine, a different unit, or no device\n  1  error\n",
    )
    .option("--json", "Output JSON", false)
    .option(
      "--state <path>",
      "This computer's halt record to report (default: ENCLAWEDER_STATE or ~/.enclawed-hw-root.state)",
    )
    .action(async (opts: { json?: boolean; state?: string }) => {
      if (!opts.json) {
        await printWslUsbStatusIfWsl();
      }
      const { hardwareRootStatusCli } = await import("../enclawed/hardware-root/recover-cli.js");
      defaultRuntime.exit(await hardwareRootStatusCli({ json: opts.json, statePath: opts.state }));
    });

  hw.command("wsl-setup")
    .description(
      "On Windows with WSL: let WSL see the Enclaweder by itself after every reboot and replug (usbipd-win bind + a logon auto-attach task, one administrator prompt; plugdev group and udev rule on the Linux side). Idempotent",
    )
    .option("--yes", "Install usbipd-win with winget without asking", false)
    .option(
      "--non-interactive",
      "Only report what is missing; never prompt, elevate or sudo",
      false,
    )
    .option("--installer", "Installer mode: skip quietly when no Enclaweder is plugged in", false)
    .action(async (opts: { yes?: boolean; nonInteractive?: boolean; installer?: boolean }) => {
      const { wslUsbSetupCli } = await import("../enclawed/platform/wsl-usb-cli.js");
      defaultRuntime.exit(
        await wslUsbSetupCli({
          yes: opts.yes,
          nonInteractive: opts.nonInteractive,
          installer: opts.installer,
        }),
      );
    });

  hw.command("recover")
    .description(
      "Clear a DIRTY halt state on the device: your authenticator code (or --fido security key) AND one recovery code, both verified by the Enclaweder; or your operators, for lost factors",
    )
    .option("--state <path>", "This computer's halt record to update")
    .option(
      "--fido <device>",
      "Use the registered FIDO2 security key (libfido2 device path) instead of the authenticator app",
    )
    .option(
      "--operator-key <file...>",
      "Operator quorum: operator key files on removable media, or your provisioning directory (the right root's key is picked for each unit); lost factors only",
    )
    .option(
      "--unit <n>",
      "Recover only this Enclaweder (its number in the list); default: every one that is DIRTY",
    )
    .option(
      "--operator-offline <count>",
      "Operator quorum with keys off this host: print each message, paste each signature",
    )
    .option("--hidraw <path>", "Pin one Enclaweder")
    .action(
      async (opts: {
        state?: string;
        fido?: string;
        operatorKey?: string[];
        operatorOffline?: string;
        unit?: string;
        hidraw?: string;
      }) => {
        const { hardwareRootRecoverCli } = await import("../enclawed/hardware-root/recover-cli.js");
        defaultRuntime.exit(
          await hardwareRootRecoverCli({
            statePath: opts.state,
            fido: opts.fido,
            operatorKeys: opts.operatorKey,
            operatorOffline: opts.operatorOffline ? Number(opts.operatorOffline) : undefined,
            unit: opts.unit ? Number(opts.unit) : undefined,
            hidraw: opts.hidraw,
          }),
        );
      },
    );

  hw.command("reissue-recovery")
    .description(
      "Issue a new set of one-time recovery codes, authorized by your operators' signatures made on an offline machine. Every earlier recovery code stops working; the codes are shown once, on this terminal only",
    )
    .option("--codes <count>", "How many codes in the new set (1 to 16)", "8")
    .option(
      "--signatures <file>",
      "Read the operators' signatures (hex, one per line) from a file instead of pasting them",
    )
    .option(
      "--operator-key <file...>",
      "Sign with operator key files yourself, in one step (only where your policy allows operator keys on this computer)",
    )
    .option("--state <path>", "This computer's halt record (where the reissue is recorded)")
    .option("--hidraw <path>", "Pin one Enclaweder")
    .action(
      async (opts: {
        codes?: string;
        signatures?: string;
        operatorKey?: string[];
        state?: string;
        hidraw?: string;
      }) => {
        const { hardwareRootReissueRecoveryCli } =
          await import("../enclawed/hardware-root/reissue-cli.js");
        defaultRuntime.exit(
          await hardwareRootReissueRecoveryCli(
            {
              count: Number(opts.codes ?? "8"),
              signaturesFile: opts.signatures,
              operatorKeys: opts.operatorKey,
              statePath: opts.state,
              hidraw: opts.hidraw,
            },
            {
              out: process.stdout,
              err: process.stderr,
              stdin: process.stdin,
              stdoutIsTTY: Boolean(process.stdout.isTTY),
            },
          ),
        );
      },
    );
}

/** Under WSL the device first has to reach Linux at all; say so before the device diagnosis. */
async function printWslUsbStatusIfWsl(): Promise<void> {
  const { isWslHost, wslUsbStatus, describeWslUsbStatus } =
    await import("../enclawed/platform/wsl-usb-cli.js");
  if (!isWslHost()) {
    return;
  }
  const { lines } = describeWslUsbStatus(await wslUsbStatus());
  defaultRuntime.log("WSL USB access:");
  for (const line of lines) {
    defaultRuntime.log(`  ${line}`);
  }
  defaultRuntime.log("");
}
