// The passkey ceremony the gate runs for a device-bound platform passkey:
// the one-time loopback page (loopback-ceremony.ts), opened in the person's
// browser (browser-open.ts). Adapters never run a ceremony themselves; they
// call the gate, which decides (gate.ts).

import os from "node:os";
import {
  type OpenDeps,
  WSL_FORWARDING_HELP,
  detectBrowserHost,
  openBrowser,
  probeWslLocalhost,
} from "./browser-open.js";
import {
  type LoopbackCeremonyRequest,
  type LoopbackCeremonyResult,
  startLoopbackCeremony,
} from "./loopback-ceremony.js";
import { inSshSession } from "./totp.js";

/** Runs one ceremony and returns the browser's answer with the page's exact origin. */
export type PasskeyCeremony = (
  req: LoopbackCeremonyRequest,
  say: (line: string) => void,
) => Promise<LoopbackCeremonyResult>;

/** The ceremony cannot run on this computer (no browser can reach the page). */
export class PasskeyUnavailableError extends Error {
  readonly code = "passkey-unavailable";
  constructor(message: string) {
    super(message);
    this.name = "PasskeyUnavailableError";
  }
}

export function loopbackPasskeyCeremony(
  opts: { timeoutMs: number; deps?: OpenDeps } = { timeoutMs: 120_000 },
): PasskeyCeremony {
  return async (req, say) => {
    const server = await startLoopbackCeremony(req, { timeoutMs: opts.timeoutMs });
    try {
      if (detectBrowserHost(opts.deps) === "wsl") {
        const reach = probeWslLocalhost(server.port, opts.deps);
        // Only a check that ran and failed is evidence the page cannot load. A
        // check that could not run says nothing (the URL is printed below, and
        // the ceremony has its own timeout).
        if (reach === "unreachable") {
          throw new PasskeyUnavailableError(WSL_FORWARDING_HELP);
        }
      }
      const ssh = inSshSession(opts.deps?.env ?? process.env);
      const via = ssh ? null : openBrowser(server.url, opts.deps);
      if (ssh) {
        // The page is on this computer; the person's browser is on theirs.
        say(
          `You are connected through SSH. On your own computer, forward the page's port: ssh -N -L ${server.port}:localhost:${server.port} ${os.userInfo().username}@${os.hostname()}`,
        );
        say(
          "then open the link below there. Without a browser: enroll an authenticator app instead (enclawed auth enroll --totp).",
        );
      }
      say(
        via
          ? `Your browser opens a page for the passkey. If it did not, open: ${server.url}`
          : `Open this page in your browser to use your passkey: ${server.url}`,
      );
      return await server.result;
    } catch (err) {
      server.close();
      throw err;
    }
  };
}
