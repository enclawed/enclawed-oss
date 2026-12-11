import "./errors-D8p6rxH8.js";
import "./tmp-enclawed-dir-Dv5ezX8B.js";
import "./env-BcEUD-Hp.js";
import "./file-lock-DTsMFZLq.js";
import "./fetch-guard-BLY4LWYV.js";
import "./ssrf-DtBc2DPd.js";
import "./fs-safe-q-7CCUsv.js";
import "./exec-approvals-k9HK1WME.js";
import "./proxy-fetch-BOFGBWvM.js";
import { n as drainPendingDeliveries$1 } from "./delivery-queue-D-Fluxz3.js";
import "./system-events-DOCHHib0.js";
import "./retry-CcOYEZna.js";
import "./undici-global-dispatcher-BlvcDTLi.js";
import "./secret-file-BriVV7qw.js";
import "./exec-approval-reply-Bi6XSYfZ.js";
import "./approval-native-runtime-BtAcBGNi.js";
import "./exec-approval-command-display-BnAiKF9J.js";
import "./exec-approval-session-target-CPXigdI-.js";
import "./heartbeat-visibility-M0VfcpCJ.js";
import "./transport-ready-3jbwR7bG.js";
import "./identity-Dx38FtJz.js";
import "./http-body-1CAuCS7y.js";
import "./retry-policy-C1rj0IZ3.js";
import "./ssrf-policy-D8zNrC-I.js";
//#region src/plugin-sdk/infra-runtime.ts
function normalizeWhatsAppReconnectAccountId(accountId) {
	return (accountId ?? "").trim() || "default";
}
const WHATSAPP_NO_LISTENER_ERROR_RE = /No active WhatsApp Web listener/i;
let outboundDeliverRuntimePromise = null;
async function loadOutboundDeliverRuntime() {
	outboundDeliverRuntimePromise ??= import("./deliver-runtime-CNCbnLJ9.js");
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
