import { o as resolveRequiredOperatorScopeForMethod } from "./method-scopes-c5EMKCB8.js";
//#region src/enclawed/auth/command-table.ts
const hasAny = (flags) => (argv) => argv.some((a) => flags.includes(a));
const GATED_COMMANDS = [
	{
		path: ["gateway"],
		purpose: "session-start",
		exact: true
	},
	{
		path: ["gateway", "run"],
		purpose: "session-start"
	},
	{
		path: ["gateway", "start"],
		purpose: "session-start"
	},
	{
		path: ["gateway", "restart"],
		purpose: "session-start"
	},
	{
		path: ["gateway", "install"],
		purpose: "session-start"
	},
	{
		path: ["daemon", "start"],
		purpose: "session-start"
	},
	{
		path: ["daemon", "restart"],
		purpose: "session-start"
	},
	{
		path: ["daemon", "install"],
		purpose: "session-start"
	},
	{
		path: ["node", "run"],
		purpose: "session-start"
	},
	{
		path: ["node", "install"],
		purpose: "session-start"
	},
	{
		path: ["node", "restart"],
		purpose: "session-start"
	},
	{
		path: ["agent"],
		purpose: "session-start"
	},
	{
		path: ["run"],
		purpose: "session-start"
	},
	{
		path: ["swarm"],
		purpose: "session-start"
	},
	{
		path: [
			"infer",
			"model",
			"run"
		],
		purpose: "session-start",
		when: (a) => !a.includes("--gateway")
	},
	{
		path: [
			"capability",
			"model",
			"run"
		],
		purpose: "session-start",
		when: (a) => !a.includes("--gateway")
	},
	{
		path: ["gateway", "call"],
		purpose: "policy-change",
		when: (argv) => !gatewayCallReadsOnly(argv)
	},
	{
		path: ["config", "set"],
		purpose: "policy-change"
	},
	{
		path: ["models", "set"],
		purpose: "policy-change"
	},
	{
		path: ["models", "set-image"],
		purpose: "policy-change"
	},
	{
		path: ["models", "scan"],
		purpose: "policy-change"
	},
	{
		path: [
			"models",
			"aliases",
			"add"
		],
		purpose: "policy-change"
	},
	{
		path: [
			"models",
			"aliases",
			"remove"
		],
		purpose: "policy-change"
	},
	{
		path: [
			"models",
			"fallbacks",
			"add"
		],
		purpose: "policy-change"
	},
	{
		path: [
			"models",
			"fallbacks",
			"remove"
		],
		purpose: "policy-change"
	},
	{
		path: [
			"models",
			"fallbacks",
			"clear"
		],
		purpose: "policy-change"
	},
	{
		path: [
			"models",
			"image-fallbacks",
			"add"
		],
		purpose: "policy-change"
	},
	{
		path: [
			"models",
			"image-fallbacks",
			"remove"
		],
		purpose: "policy-change"
	},
	{
		path: [
			"models",
			"image-fallbacks",
			"clear"
		],
		purpose: "policy-change"
	},
	{
		path: [
			"models",
			"auth",
			"add"
		],
		purpose: "policy-change"
	},
	{
		path: [
			"models",
			"auth",
			"login"
		],
		purpose: "policy-change"
	},
	{
		path: [
			"models",
			"auth",
			"setup-token"
		],
		purpose: "policy-change"
	},
	{
		path: [
			"models",
			"auth",
			"paste-token"
		],
		purpose: "policy-change"
	},
	{
		path: [
			"models",
			"auth",
			"login-github-copilot"
		],
		purpose: "policy-change"
	},
	{
		path: [
			"models",
			"auth",
			"order",
			"set"
		],
		purpose: "policy-change"
	},
	{
		path: [
			"models",
			"auth",
			"order",
			"clear"
		],
		purpose: "policy-change"
	},
	{
		path: ["config", "unset"],
		purpose: "policy-change"
	},
	{
		path: ["configure"],
		purpose: "policy-change"
	},
	{
		path: ["onboard"],
		purpose: "policy-change"
	},
	{
		path: ["setup"],
		purpose: "policy-change"
	},
	{
		path: ["trust", "add"],
		purpose: "policy-change"
	},
	{
		path: ["trust", "remove"],
		purpose: "policy-change"
	},
	{
		path: ["exec-policy", "set"],
		purpose: "policy-change"
	},
	{
		path: ["exec-policy", "preset"],
		purpose: "policy-change"
	},
	{
		path: ["approvals", "set"],
		purpose: "policy-change"
	},
	{
		path: ["approvals", "allowlist"],
		purpose: "policy-change"
	},
	{
		path: ["plugins", "install"],
		purpose: "policy-change"
	},
	{
		path: ["plugins", "enable"],
		purpose: "policy-change"
	},
	{
		path: ["plugins", "disable"],
		purpose: "policy-change"
	},
	{
		path: ["plugins", "uninstall"],
		purpose: "policy-change"
	},
	{
		path: ["plugins", "update"],
		purpose: "policy-change"
	},
	{
		path: ["hooks", "enable"],
		purpose: "policy-change"
	},
	{
		path: ["hooks", "disable"],
		purpose: "policy-change"
	},
	{
		path: ["hooks", "install"],
		purpose: "policy-change"
	},
	{
		path: ["hooks", "update"],
		purpose: "policy-change"
	},
	{
		path: ["skills", "install"],
		purpose: "policy-change"
	},
	{
		path: ["skills", "update"],
		purpose: "policy-change"
	},
	{
		path: ["mcp", "set"],
		purpose: "policy-change"
	},
	{
		path: ["mcp", "unset"],
		purpose: "policy-change"
	},
	{
		path: ["secrets", "configure"],
		purpose: "policy-change"
	},
	{
		path: ["secrets", "apply"],
		purpose: "policy-change"
	},
	{
		path: ["agents", "add"],
		purpose: "policy-change"
	},
	{
		path: ["agents", "delete"],
		purpose: "policy-change"
	},
	{
		path: ["agents", "bind"],
		purpose: "policy-change"
	},
	{
		path: ["agents", "unbind"],
		purpose: "policy-change"
	},
	{
		path: ["update"],
		purpose: "admin",
		when: (argv) => argv[1] !== "status"
	},
	{
		path: ["doctor"],
		purpose: "policy-change",
		when: hasAny([
			"--fix",
			"--repair",
			"--yes",
			"--generate-gateway-token",
			"--force",
			"--non-interactive"
		])
	},
	{
		path: ["config"],
		purpose: "policy-change",
		when: (argv) => argv[1] === void 0 || argv[1].startsWith("-")
	},
	{
		path: ["channels", "add"],
		purpose: "policy-change"
	},
	{
		path: ["channels", "remove"],
		purpose: "policy-change"
	},
	{
		path: ["channels", "login"],
		purpose: "policy-change"
	},
	{
		path: ["channels", "logout"],
		purpose: "policy-change"
	},
	{
		path: ["cron", "add"],
		purpose: "policy-change"
	},
	{
		path: ["cron", "edit"],
		purpose: "policy-change"
	},
	{
		path: ["cron", "rm"],
		purpose: "policy-change"
	},
	{
		path: ["cron", "run"],
		purpose: "session-start"
	},
	{
		path: ["webhooks"],
		purpose: "policy-change",
		when: (argv) => argv.includes("setup")
	},
	{
		path: ["agents", "set-identity"],
		purpose: "policy-change"
	},
	{
		path: ["security", "audit"],
		purpose: "policy-change",
		when: hasAny(["--fix"])
	},
	{
		path: ["secrets", "reload"],
		purpose: "policy-change"
	},
	{
		path: ["dns", "setup"],
		purpose: "policy-change"
	},
	{
		path: ["nodes", "rename"],
		purpose: "admin"
	},
	{
		path: ["nodes", "invoke"],
		purpose: "admin"
	},
	{
		path: ["sessions", "cleanup"],
		purpose: "history-restore",
		when: hasAny(["--enforce"])
	},
	{
		path: ["proxy", "purge"],
		purpose: "history-restore"
	},
	{
		path: ["reset"],
		purpose: "disable-protection"
	},
	{
		path: ["uninstall"],
		purpose: "disable-protection"
	},
	{
		path: ["gateway", "uninstall"],
		purpose: "disable-protection"
	},
	{
		path: ["daemon", "uninstall"],
		purpose: "disable-protection"
	},
	{
		path: ["node", "uninstall"],
		purpose: "disable-protection"
	},
	{
		path: ["history", "restore"],
		purpose: "history-restore"
	},
	{
		path: ["history", "prune"],
		purpose: "history-restore"
	},
	{
		path: ["devices", "approve"],
		purpose: "admin"
	},
	{
		path: ["devices", "reject"],
		purpose: "admin"
	},
	{
		path: ["devices", "remove"],
		purpose: "admin"
	},
	{
		path: ["devices", "clear"],
		purpose: "admin"
	},
	{
		path: ["devices", "rotate"],
		purpose: "admin"
	},
	{
		path: ["devices", "revoke"],
		purpose: "admin"
	},
	{
		path: ["pairing", "approve"],
		purpose: "admin"
	},
	{
		path: ["nodes", "approve"],
		purpose: "admin"
	},
	{
		path: ["nodes", "reject"],
		purpose: "admin"
	},
	{
		path: ["sandbox", "recreate"],
		purpose: "admin"
	},
	{
		path: ["message", "send"],
		purpose: "admin"
	},
	{
		path: ["message", "broadcast"],
		purpose: "admin"
	},
	{
		path: ["nodes"],
		purpose: "admin",
		when: (argv) => ![
			"list",
			"status",
			"describe",
			"pending",
			"help"
		].includes(argv[1] ?? "")
	},
	{
		path: ["proxy", "start"],
		purpose: "admin"
	},
	{
		path: ["browser", "start"],
		purpose: "admin"
	},
	{
		path: ["sessions", "export"],
		purpose: "history-restore"
	},
	{
		path: ["system", "heartbeat"],
		purpose: "policy-change"
	}
];
const CALL_FLAGS = new Set([
	"--expect-final",
	"--json",
	"--help",
	"-h"
]);
/**
* Whether `gateway call` names a method the gateway itself classifies as read-only
* (operator.read): its words read as commander reads them (an option's value is not the
* method: `--timeout health config.apply` calls config.apply; red team round 1), exactly one
* method, and that one read-only.
*/
function gatewayCallReadsOnly(argv) {
	const at = argv.indexOf("call");
	if (at < 0) return false;
	const words = argv.slice(at + 1);
	const methods = [];
	for (let i = 0; i < words.length; i++) {
		const w = words[i];
		if (w === "--") {
			methods.push(...words.slice(i + 1));
			break;
		}
		if (w.startsWith("-")) {
			if (!CALL_FLAGS.has(w) && !w.includes("=")) i++;
			continue;
		}
		methods.push(w);
	}
	return methods.length === 1 && resolveRequiredOperatorScopeForMethod(methods[0]) === "operator.read";
}
/** The arguments from the command's first word on: global options before it are left out. */
function fromCommand(args, commandPath) {
	for (let k = 0; k < args.length; k++) if (commandPath.length && commandPath.every((seg, i) => args[k + i] === seg)) return args.slice(k);
	return args;
}
/** The purpose a command needs the second factor for, or null when it is not gated. */
function gatedPurposeForCommand(commandPath, argv = []) {
	for (const entry of GATED_COMMANDS) {
		if (entry.path.length > commandPath.length) continue;
		if (!entry.path.every((seg, i) => commandPath[i] === seg)) continue;
		if (entry.exact && commandPath.length !== entry.path.length) continue;
		if (entry.when && !entry.when(fromCommand(argv.slice(2), commandPath))) continue;
		return entry.purpose;
	}
	return null;
}
/** Flags that only print (help, version): such an invocation never starts anything. */
const PRINT_ONLY_FLAGS = new Set([
	"--help",
	"-h",
	"--version",
	"-V"
]);
/**
* True when this invocation starts a session (the table's "session-start" entries), the only
* kind of command that binds the hardware root. Help, version, status and every other read-only
* or configuration command never opens the Enclaweder and never writes its latch state: running
* `enclawed auth --help` once bound the founder's real device and wrote its latch.
*/
function invocationStartsSession(argv, commandPath) {
	if (argv.slice(2).some((a) => PRINT_ONLY_FLAGS.has(a)) || commandPath[0] === "help") return false;
	return gatedPurposeForCommand(commandPath, argv) === "session-start";
}
//#endregion
export { gatedPurposeForCommand as n, invocationStartsSession as r, GATED_COMMANDS as t };
