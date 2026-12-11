// Which CLI commands need the second factor. A command matches when its path
// starts with an entry's path; the first match wins. Read-only commands
// (status, list, show, verify, logs) are not gated; everything that starts a
// session, changes policy, recovers or re-baselines, disables a protection,
// restores protected history, or acts as operator/admin is.
//
// `enclawed auth ...` is not in this table: its subcommands call the gate
// themselves with the purpose that fits (enroll/remove: auth-change, unlock,
// test), and `auth status` / `auth lock` only read or narrow.

import { resolveRequiredOperatorScopeForMethod } from "../../gateway/method-scopes.js";
import { READ_SCOPE } from "../../gateway/operator-scopes.js";
import type { AuthPurpose } from "./gate.js";

export type GateEntry = {
  path: readonly string[];
  purpose: AuthPurpose;
  /** The arguments from the command's first word on (global options before it left out). */
  when?: (argv: string[]) => boolean;
  /** Only the command itself, not its subcommands (bare `gateway` runs the gateway). */
  exact?: boolean;
};

const hasAny = (flags: string[]) => (argv: string[]) => argv.some((a) => flags.includes(a));

export const GATED_COMMANDS: readonly GateEntry[] = [
  // Starting a session: the gateway / agent runtime and its service forms. Bare `gateway`
  // runs it too (its run action is the command's own; red team round 1).
  { path: ["gateway"], purpose: "session-start", exact: true },
  { path: ["gateway", "run"], purpose: "session-start" },
  { path: ["gateway", "start"], purpose: "session-start" },
  { path: ["gateway", "restart"], purpose: "session-start" },
  { path: ["gateway", "install"], purpose: "session-start" },
  { path: ["daemon", "start"], purpose: "session-start" },
  { path: ["daemon", "restart"], purpose: "session-start" },
  { path: ["daemon", "install"], purpose: "session-start" },
  { path: ["node", "run"], purpose: "session-start" },
  { path: ["node", "install"], purpose: "session-start" },
  { path: ["node", "restart"], purpose: "session-start" },
  { path: ["agent"], purpose: "session-start" },
  { path: ["run"], purpose: "session-start" },
  { path: ["swarm"], purpose: "session-start" },
  // `infer model run` (alias of `capability model run`) runs an embedded agent turn in this
  // process unless it goes through the (already gated) gateway.
  {
    path: ["infer", "model", "run"],
    purpose: "session-start",
    when: (a) => !a.includes("--gateway"),
  },
  {
    path: ["capability", "model", "run"],
    purpose: "session-start",
    when: (a) => !a.includes("--gateway"),
  },
  // `gateway call <method>` reaches every gateway method, the config and approval writers
  // (config.set/patch/apply, exec.approvals.set) included: anything but a method the gateway
  // classifies as read-only needs the factor, as `config set` and `approvals set` do. A method
  // this process cannot classify (a plugin's) counts as a write.
  {
    path: ["gateway", "call"],
    purpose: "policy-change",
    when: (argv) => !gatewayCallReadsOnly(argv),
  },
  // Policy changes.
  { path: ["config", "set"], purpose: "policy-change" },
  // The `models` commands that write the config: which model and provider receive the
  // session's data, and the provider credentials. Listing and status only read.
  { path: ["models", "set"], purpose: "policy-change" },
  { path: ["models", "set-image"], purpose: "policy-change" },
  { path: ["models", "scan"], purpose: "policy-change" },
  { path: ["models", "aliases", "add"], purpose: "policy-change" },
  { path: ["models", "aliases", "remove"], purpose: "policy-change" },
  { path: ["models", "fallbacks", "add"], purpose: "policy-change" },
  { path: ["models", "fallbacks", "remove"], purpose: "policy-change" },
  { path: ["models", "fallbacks", "clear"], purpose: "policy-change" },
  { path: ["models", "image-fallbacks", "add"], purpose: "policy-change" },
  { path: ["models", "image-fallbacks", "remove"], purpose: "policy-change" },
  { path: ["models", "image-fallbacks", "clear"], purpose: "policy-change" },
  { path: ["models", "auth", "add"], purpose: "policy-change" },
  { path: ["models", "auth", "login"], purpose: "policy-change" },
  { path: ["models", "auth", "setup-token"], purpose: "policy-change" },
  { path: ["models", "auth", "paste-token"], purpose: "policy-change" },
  { path: ["models", "auth", "login-github-copilot"], purpose: "policy-change" },
  { path: ["models", "auth", "order", "set"], purpose: "policy-change" },
  { path: ["models", "auth", "order", "clear"], purpose: "policy-change" },
  { path: ["config", "unset"], purpose: "policy-change" },
  { path: ["configure"], purpose: "policy-change" },
  { path: ["onboard"], purpose: "policy-change" },
  { path: ["setup"], purpose: "policy-change" },
  { path: ["trust", "add"], purpose: "policy-change" },
  { path: ["trust", "remove"], purpose: "policy-change" },
  { path: ["exec-policy", "set"], purpose: "policy-change" },
  { path: ["exec-policy", "preset"], purpose: "policy-change" },
  { path: ["approvals", "set"], purpose: "policy-change" },
  { path: ["approvals", "allowlist"], purpose: "policy-change" },
  { path: ["plugins", "install"], purpose: "policy-change" },
  { path: ["plugins", "enable"], purpose: "policy-change" },
  { path: ["plugins", "disable"], purpose: "policy-change" },
  { path: ["plugins", "uninstall"], purpose: "policy-change" },
  { path: ["plugins", "update"], purpose: "policy-change" },
  { path: ["hooks", "enable"], purpose: "policy-change" },
  { path: ["hooks", "disable"], purpose: "policy-change" },
  { path: ["hooks", "install"], purpose: "policy-change" },
  { path: ["hooks", "update"], purpose: "policy-change" },
  { path: ["skills", "install"], purpose: "policy-change" },
  { path: ["skills", "update"], purpose: "policy-change" },
  { path: ["mcp", "set"], purpose: "policy-change" },
  { path: ["mcp", "unset"], purpose: "policy-change" },
  { path: ["secrets", "configure"], purpose: "policy-change" },
  { path: ["secrets", "apply"], purpose: "policy-change" },
  { path: ["agents", "add"], purpose: "policy-change" },
  { path: ["agents", "delete"], purpose: "policy-change" },
  { path: ["agents", "bind"], purpose: "policy-change" },
  { path: ["agents", "unbind"], purpose: "policy-change" },
  // Only `update status` reads; `update --tag status` installs (the subcommand, not any word, decides).
  { path: ["update"], purpose: "admin", when: (argv) => argv[1] !== "status" },
  // Repairs rewrite config and state, as do the flags that write without asking
  // (a new gateway token, forced or non-interactive repairs). Plain `doctor` at a
  // terminal asks the person before each write.
  {
    path: ["doctor"],
    purpose: "policy-change",
    when: hasAny([
      "--fix",
      "--repair",
      "--yes",
      "--generate-gateway-token",
      "--force",
      "--non-interactive",
    ]),
  },
  // The configuration wizard (bare `config`, `config --section ...`) writes the config.
  {
    path: ["config"],
    purpose: "policy-change",
    when: (argv) => argv[1] === undefined || argv[1].startsWith("-"),
  },
  // Channels hold bot tokens and decide who reaches the agent.
  { path: ["channels", "add"], purpose: "policy-change" },
  { path: ["channels", "remove"], purpose: "policy-change" },
  { path: ["channels", "login"], purpose: "policy-change" },
  { path: ["channels", "logout"], purpose: "policy-change" },
  // Scheduled and triggered agent runs, and the agent's identity.
  { path: ["cron", "add"], purpose: "policy-change" },
  { path: ["cron", "edit"], purpose: "policy-change" },
  { path: ["cron", "rm"], purpose: "policy-change" },
  { path: ["cron", "run"], purpose: "session-start" },
  { path: ["webhooks"], purpose: "policy-change", when: (argv) => argv.includes("setup") },
  { path: ["agents", "set-identity"], purpose: "policy-change" },
  { path: ["security", "audit"], purpose: "policy-change", when: hasAny(["--fix"]) },
  { path: ["secrets", "reload"], purpose: "policy-change" },
  { path: ["dns", "setup"], purpose: "policy-change" },
  { path: ["nodes", "rename"], purpose: "admin" },
  { path: ["nodes", "invoke"], purpose: "admin" },
  // Deleting records: session transcripts, captured traffic.
  { path: ["sessions", "cleanup"], purpose: "history-restore", when: hasAny(["--enforce"]) },
  { path: ["proxy", "purge"], purpose: "history-restore" },
  // `gateway stop` / `daemon stop` are not gated: stopping ends the agents too, and a
  // runaway gateway must be stoppable without a factor at hand.
  // Disabling protections.
  { path: ["reset"], purpose: "disable-protection" },
  { path: ["uninstall"], purpose: "disable-protection" },
  { path: ["gateway", "uninstall"], purpose: "disable-protection" },
  { path: ["daemon", "uninstall"], purpose: "disable-protection" },
  { path: ["node", "uninstall"], purpose: "disable-protection" },
  // Restoring (or discarding) protected history.
  { path: ["history", "restore"], purpose: "history-restore" },
  { path: ["history", "prune"], purpose: "history-restore" },
  // Operator and admin commands.
  { path: ["devices", "approve"], purpose: "admin" },
  { path: ["devices", "reject"], purpose: "admin" },
  { path: ["devices", "remove"], purpose: "admin" },
  { path: ["devices", "clear"], purpose: "admin" },
  { path: ["devices", "rotate"], purpose: "admin" },
  { path: ["devices", "revoke"], purpose: "admin" },
  { path: ["pairing", "approve"], purpose: "admin" },
  { path: ["nodes", "approve"], purpose: "admin" },
  { path: ["nodes", "reject"], purpose: "admin" },
  { path: ["sandbox", "recreate"], purpose: "admin" },
  // Reaching out: a message to a channel, a node's tools, a capturing proxy, a browser,
  // the session transcripts exported (red team round 1).
  { path: ["message", "send"], purpose: "admin" },
  { path: ["message", "broadcast"], purpose: "admin" },
  {
    path: ["nodes"],
    purpose: "admin",
    when: (argv) => !["list", "status", "describe", "pending", "help"].includes(argv[1] ?? ""),
  },
  { path: ["proxy", "start"], purpose: "admin" },
  { path: ["browser", "start"], purpose: "admin" },
  { path: ["sessions", "export"], purpose: "history-restore" },
  { path: ["system", "heartbeat"], purpose: "policy-change" },
];

// `gateway call`'s options that take no value (gateway-cli/call.ts); every other option takes one.
const CALL_FLAGS = new Set(["--expect-final", "--json", "--help", "-h"]);

/**
 * Whether `gateway call` names a method the gateway itself classifies as read-only
 * (operator.read): its words read as commander reads them (an option's value is not the
 * method: `--timeout health config.apply` calls config.apply; red team round 1), exactly one
 * method, and that one read-only.
 */
function gatewayCallReadsOnly(argv: string[]): boolean {
  const at = argv.indexOf("call");
  if (at < 0) {
    return false;
  }
  const words = argv.slice(at + 1);
  const methods: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === "--") {
      methods.push(...words.slice(i + 1));
      break;
    }
    if (w.startsWith("-")) {
      if (!CALL_FLAGS.has(w) && !w.includes("=")) {
        i++; // its value
      }
      continue;
    }
    methods.push(w);
  }
  return methods.length === 1 && resolveRequiredOperatorScopeForMethod(methods[0]) === READ_SCOPE;
}

/** The arguments from the command's first word on: global options before it are left out. */
function fromCommand(args: string[], commandPath: readonly string[]): string[] {
  for (let k = 0; k < args.length; k++) {
    if (commandPath.length && commandPath.every((seg, i) => args[k + i] === seg)) {
      return args.slice(k);
    }
  }
  return args;
}

/** The purpose a command needs the second factor for, or null when it is not gated. */
export function gatedPurposeForCommand(
  commandPath: readonly string[],
  argv: string[] = [],
): AuthPurpose | null {
  for (const entry of GATED_COMMANDS) {
    if (entry.path.length > commandPath.length) {
      continue;
    }
    if (!entry.path.every((seg, i) => commandPath[i] === seg)) {
      continue;
    }
    if (entry.exact && commandPath.length !== entry.path.length) {
      continue;
    }
    if (entry.when && !entry.when(fromCommand(argv.slice(2), commandPath))) {
      continue;
    }
    return entry.purpose;
  }
  return null;
}

/** Flags that only print (help, version): such an invocation never starts anything. */
const PRINT_ONLY_FLAGS = new Set(["--help", "-h", "--version", "-V"]);

/**
 * True when this invocation starts a session (the table's "session-start" entries), the only
 * kind of command that binds the hardware root. Help, version, status and every other read-only
 * or configuration command never opens the Enclaweder and never writes its latch state: running
 * `enclawed auth --help` once bound the founder's real device and wrote its latch.
 */
export function invocationStartsSession(argv: string[], commandPath: readonly string[]): boolean {
  const args = argv.slice(2);
  if (args.some((a) => PRINT_ONLY_FLAGS.has(a)) || commandPath[0] === "help") {
    return false;
  }
  return gatedPurposeForCommand(commandPath, argv) === "session-start";
}
