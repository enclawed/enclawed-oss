import "./errors-D8p6rxH8.js";
import "./tmp-enclawed-dir-Dv5ezX8B.js";
import "./env-BcEUD-Hp.js";
import "./file-lock-DTsMFZLq.js";
import "./fetch-guard-M6UPpzMh.js";
import "./ssrf-Cri3KlJp.js";
import "./fs-safe-CSpPsKKn.js";
import "./exec-approvals-BXJarFtI.js";
import "./proxy-fetch-BNCZPk39.js";
import { n as drainPendingDeliveries$1 } from "./delivery-queue-BCNVzCv3.js";
import "./system-events-Bt6r3-M1.js";
import "./retry-CcOYEZna.js";
import "./undici-global-dispatcher-BlvcDTLi.js";
import "./secret-file-CWD77OPn.js";
import "./exec-approval-reply-Bq464C_N.js";
import "./approval-native-runtime-BK-6B5vO.js";
import "./exec-approval-command-display-BnAiKF9J.js";
import "./exec-approval-session-target-DtKQpKkF.js";
import "./heartbeat-visibility-M0VfcpCJ.js";
import "./transport-ready-D6eovAU9.js";
import "./identity-CCb9ezou.js";
import "./http-body-1CAuCS7y.js";
import "./retry-policy-C1rj0IZ3.js";
import "./ssrf-policy-DPMwn0y3.js";
//#region src/plugin-sdk/infra-runtime.ts
function normalizeWhatsAppReconnectAccountId(accountId) {
	return (accountId ?? "").trim() || "default";
}
const WHATSAPP_NO_LISTENER_ERROR_RE = /No active WhatsApp Web listener/i;
let outboundDeliverRuntimePromise = null;
async function loadOutboundDeliverRuntime() {
	outboundDeliverRuntimePromise ??= import("./deliver-runtime-CA8giydX.js");
	return await outboundDeliverRuntimePromise;
}
async function drainPendingDeliveries(opts) {
	const deliver = opts.deliver ?? (await loadOutboundDeliverRuntime()).deliverOutboundPayloads;
	await drainPendingDeliveries$1({
		...opts,
		deliver
	});
}
/**
* @deprecated Prefer plugin-owned reconnect policy wired through
* `drainPendingDeliveries(...)`. This compatibility shim preserves the
* historical public SDK symbol for existing plugin callers.
*/
async function drainReconnectQueue(opts) {
	const normalizedAccountId = normalizeWhatsAppReconnectAccountId(opts.accountId);
	await drainPendingDeliveries({
		drainKey: `whatsapp:${normalizedAccountId}`,
		logLabel: "WhatsApp reconnect drain",
		cfg: opts.cfg,
		log: opts.log,
		stateDir: opts.stateDir,
		deliver: opts.deliver,
		selectEntry: (entry) => ({
			match: entry.channel === "whatsapp" && normalizeWhatsAppReconnectAccountId(entry.accountId) === normalizedAccountId && typeof entry.lastError === "string" && WHATSAPP_NO_LISTENER_ERROR_RE.test(entry.lastError),
			bypassBackoff: true
		})
	});
}
//#endregion
export { drainReconnectQueue as n, drainPendingDeliveries as t };
