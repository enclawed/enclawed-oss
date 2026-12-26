// Scheduling priority: what checks the hardware root runs ahead of what the agent causes.
// Unprivileged by design: everything the agent starts is lowered (nice AGENT_NICE, idle-ish
// I/O class where ionice exists); the device's owner is raised only where the system
// already grants it (RLIMIT_NICE / CAP_SYS_NICE). No setting, no prompt, silent when refused.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";

/** The niceness of everything the agent causes (inherited by every descendant). */
export const AGENT_NICE = 5;
/** The niceness the device's owner asks for, where the system grants it. */
const DEVICE_OWNER_NICE = -5;
// The system's own ionice (util-linux), by absolute path only.
const IONICE = ["/usr/bin/ionice", "/bin/ionice"];

/**
 * Lower this process (and so everything it starts from now on) to at least AGENT_NICE, and its
 * I/O to best-effort priority 7 where ionice exists. Never raises; errors are ignored.
 */
export function lowerForAgentWork(): void {
  try {
    if (os.getPriority() < AGENT_NICE) {
      os.setPriority(AGENT_NICE);
    }
  } catch {
    /* not permitted here: unchanged */
  }
  const ionice = IONICE.find((p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  });
  if (ionice) {
    try {
      spawnSync(ionice, ["-c2", "-n7", "-p", String(process.pid)], {
        stdio: "ignore",
        env: {},
        timeout: 2_000,
      });
    } catch {
      /* unchanged */
    }
  }
}

/**
 * Raise this process (the hardware root's owner) to DEVICE_OWNER_NICE when the system grants
 * it; otherwise leave it as it is. Returns the niceness in effect.
 */
export function raiseForDeviceWork(): number {
  try {
    if (os.getPriority() > DEVICE_OWNER_NICE) {
      os.setPriority(DEVICE_OWNER_NICE);
    }
  } catch {
    /* not granted: stays at its niceness */
  }
  try {
    return os.getPriority();
  } catch {
    return 0;
  }
}
