import { n as defaultRuntime } from "./runtime-1ULlIz69.js";
import { c as enrollTotp, d as revokeUnlockTicket, f as secondFactorStatus, i as assertSecondFactor, l as enrollTpm, o as enrollPasskey, p as unlockForHeadlessStart, r as SecondFactorError, s as enrollSecurityKey, u as removeSecurityKey } from "./gate-DAZ5dOfB.js";
import { n as resolveDeviceSecondFactor } from "./command-gate-BXM2saDn.js";
import "./auth-aUt-cIlv.js";
import { r as theme } from "./theme-CjRVGwM2.js";
import { t as formatHelpExamples } from "./help-format-BCBZpEMs.js";
import { n as runCommandWithRuntime } from "./cli-utils-C0m6NpmX.js";
//#region src/cli/program/register.auth.ts
function parseWhole(value, flag) {
	if (!/^\d+$/.test(value)) throw new SecondFactorError("config-invalid", `${flag} takes a whole number`);
	return Number(value);
}
async function context() {
	return { deviceFactor: await resolveDeviceSecondFactor() };
}
async function run(fn) {
	await runCommandWithRuntime(defaultRuntime, async () => {
		try {
			await fn();
		} catch (err) {
			if (err instanceof SecondFactorError) {
				defaultRuntime.error(`enclawed auth: ${err.message}`);
				defaultRuntime.exit(1);
				return;
			}
			throw err;
		}
	});
}
function registerAuthCommand(program) {
	const auth = program.command("auth").description("Manage the mandatory second factor (passkeys, FIDO2 security keys, authenticator apps) and unlock tickets").addHelpText("after", () => `\n${theme.heading("Examples:")}\n${formatHelpExamples([
		["enclawed auth enroll --label primary", "Register your security key."],
		["enclawed auth enroll --label backup", "Register a second key as a backup."],
		["enclawed auth enroll --passkey --label laptop", "Register a passkey (Windows Hello, Touch ID, iCloud Keychain, Google Password Manager, a phone)."],
		["enclawed auth enroll --totp --label phone", "Register an authenticator app's code, in the terminal alone (for SSH)."],
		["enclawed auth unlock --minutes 10", "Allow one headless start in the next 10 minutes."],
		["enclawed auth status", "Show enrolled keys and the unlock ticket."]
	])}\n\n${theme.muted("Docs:")} docs/security/two-factor.md\n`);
	auth.command("enroll").description("Register a FIDO2 security key with a PIN or on-key biometric, a passkey, a TPM key with a PIN (--tpm), or an authenticator app (--totp)").option("--label <name>", "A name for this key (e.g. primary, backup)", "primary").option("--alg <alg>", "Credential algorithm: es256 or eddsa (default: es256 when offered)").option("--passkey", "Enroll a passkey through a one-time page in your browser", false).option("--totp", "Enroll an authenticator app's code, in the terminal alone (for SSH; weaker: its secret is kept on this computer)", false).option("--tpm", "Enroll a key in this computer's TPM, used with a PIN, in the terminal alone (Linux; stronger than --totp)", false).action(async (opts) => {
		await run(async () => {
			if (opts.tpm) {
				if (opts.passkey || opts.totp || opts.alg !== void 0) throw new SecondFactorError("config-invalid", "--tpm takes neither --passkey, --totp nor --alg");
				const t = await enrollTpm(await context(), { label: opts.label });
				defaultRuntime.log(`enrolled TPM key ${t.factor.label} (id ${t.factor.id})`);
				if (t.total === 1) defaultRuntime.log("Only one factor is enrolled. Add a backup now (an authenticator app: enclawed auth enroll --totp --label backup; or a security key or passkey).");
				return;
			}
			if (opts.totp) {
				if (opts.passkey || opts.alg !== void 0) throw new SecondFactorError("config-invalid", "--totp takes neither --passkey nor --alg");
				const t = await enrollTotp(await context(), { label: opts.label });
				defaultRuntime.log(`enrolled authenticator app ${t.factor.label} (id ${t.factor.id})`);
				if (t.total === 1) defaultRuntime.log("Only one factor is enrolled. Add a backup now (another app or device: enclawed auth enroll --totp --label backup; or a security key or passkey, which are stronger).");
				return;
			}
			if (opts.alg !== void 0 && opts.alg !== "es256" && opts.alg !== "eddsa") throw new SecondFactorError("config-invalid", "--alg takes es256 or eddsa");
			if (opts.passkey && opts.alg !== void 0) throw new SecondFactorError("config-invalid", "--alg applies to security keys; a passkey uses its device's algorithm");
			const r = opts.passkey ? await enrollPasskey(await context(), { label: opts.label }) : await enrollSecurityKey(await context(), {
				label: opts.label,
				alg: opts.alg
			});
			const c = r.credential;
			defaultRuntime.log(`enrolled ${c.label} (id ${c.id}, ${c.attestation.certSubject}, AAGUID ${c.aaguid})`);
			if (r.total === 1) defaultRuntime.log("Only one key is enrolled. Enroll a backup key now, and keep it somewhere safe: enclawed auth enroll --label backup");
		});
	});
	auth.command("status").description("Show enrolled keys, the unlock ticket and the configured limits").option("--json", "Output JSON", false).action(async (opts) => {
		await run(async () => {
			const s = await secondFactorStatus(await context());
			if (opts.json) {
				defaultRuntime.writeJson(s);
				return;
			}
			defaultRuntime.log(`second factor: ${s.credentials.length} security key(s) or passkey(s)${s.tpm.length ? `, ${s.tpm.length} TPM key(s)` : ""}${s.totp.length ? `, ${s.totp.length} authenticator app(s)` : ""} enrolled (${s.dir})`);
			for (const c of s.credentials) {
				const used = c.lastUsedAt ? new Date(c.lastUsedAt).toISOString() : "never";
				defaultRuntime.log(`  ${c.id}  ${c.label.padEnd(12)} ${c.kind === "passkey" ? "passkey" : "key    "} ${c.alg === -7 ? "ES256" : c.alg === -257 ? "RS256" : "EdDSA"}  counter ${c.signCount}  last used ${used}  ${c.attestation.certSubject}`);
			}
			for (const t of s.tpm) {
				const used = t.lastUsedAt ? new Date(t.lastUsedAt).toISOString() : "never";
				defaultRuntime.log(`  ${t.id}  ${t.label.padEnd(12)} TPM     PIN    last used ${used}${t.counted ? "" : "  (not counted here)"}`);
			}
			for (const t of s.totp) {
				const used = t.lastUsedAt ? new Date(t.lastUsedAt).toISOString() : "never";
				defaultRuntime.log(`  ${t.id}  ${t.label.padEnd(12)} app     TOTP   last used ${used}${t.counted ? "" : "  (not counted here)"}`);
			}
			if (s.deviceFactor) defaultRuntime.log(`  device-verified: ${s.deviceFactor.label}: ${s.deviceFactor.enrolled ? "enrolled" : "not enrolled"}`);
			defaultRuntime.log(`unlock ticket: ${s.ticket ? `${s.ticket.valid ? "valid" : "not valid here"} until ${new Date(s.ticket.expiresAt).toISOString()}, ${s.ticket.usesLeft} use(s) left` : "none"}`);
			if ("error" in s.config) defaultRuntime.error(`enclawed.auth: ${s.config.error}`);
			else defaultRuntime.log(`limits: unlock ${s.config.unlockMinutes} min by default, at most ${s.config.maxUnlockMinutes} min; allowlist: ${s.config.allowlist.length ? s.config.allowlist.join(", ") : "any recognized hardware key or device-bound passkey"}`);
			if (s.failures) defaultRuntime.log(`consecutive failures: ${s.failures}${s.lockedUntil ? `, locked until ${new Date(s.lockedUntil).toISOString()}` : ""}`);
			for (const w of s.warnings) defaultRuntime.error(`warning: ${w}`);
		});
	});
	auth.command("test").description("Perform one full second-factor check (audited) without changing anything").action(async () => {
		await run(async () => {
			const r = await assertSecondFactor(await context(), {
				purpose: "auth-test",
				allowTicket: false
			});
			defaultRuntime.log(`verified (${r.via}${r.credential ? ` ${r.credential}` : ""})`);
		});
	});
	auth.command("unlock").description("Issue a short-lived unlock ticket for one headless session start").option("--minutes <n>", "Ticket lifetime (default from enclawed.auth.unlockMinutes, 10)").option("--uses <n>", "Number of headless starts it admits (default 1, at most 20)").action(async (opts) => {
		await run(async () => {
			const t = await unlockForHeadlessStart(await context(), {
				minutes: opts.minutes !== void 0 ? parseWhole(opts.minutes, "--minutes") : void 0,
				uses: opts.uses !== void 0 ? parseWhole(opts.uses, "--uses") : void 0
			});
			defaultRuntime.log(`unlock ticket issued: ${t.usesLeft} headless session start(s) until ${new Date(t.expiresAt).toISOString()}, this boot only`);
		});
	});
	auth.command("lock").description("Revoke the unlock ticket now").action(async () => {
		await run(async () => {
			const had = await revokeUnlockTicket(await context());
			defaultRuntime.log(had ? "unlock ticket revoked" : "no unlock ticket to revoke");
		});
	});
	auth.command("remove <id>").description("Unenroll a security key, passkey or authenticator app (needs a second factor; the last one cannot be removed)").action(async (id) => {
		await run(async () => {
			const r = await removeSecurityKey(await context(), { id });
			defaultRuntime.log(`removed ${id}; ${r.remaining} factor(s) remain enrolled`);
		});
	});
}
//#endregion
export { registerAuthCommand };
