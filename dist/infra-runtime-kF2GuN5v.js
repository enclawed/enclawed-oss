import "./errors-D8p6rxH8.js";
import "./tmp-enclawed-dir-Dv5ezX8B.js";
import "./env-BcEUD-Hp.js";
import "./file-lock-C02OiZIu.js";
import "./fetch-guard-D4ulcnXk.js";
import "./ssrf-C5usNd2b.js";
import "./fs-safe-CeqdtObH.js";
import "./exec-approvals-DFzNuUu4.js";
import "./proxy-fetch-asdoc0XC.js";
import { n as drainPendingDeliveries$1 } from "./delivery-queue-Dp_4caRN.js";
import "./system-events-D2ZPHuuZ.js";
import "./retry-CyhUqZ_b.js";
import "./undici-global-dispatcher-BXMa-GHR.js";
import "./secret-file-BP4MXGgv.js";
import "./exec-approval-reply-BhEjSq6C.js";
import "./approval-native-runtime-D32M39IA.js";
import "./exec-approval-command-display-DZysWzUT.js";
import "./exec-approval-session-target-Dr0O0KqW.js";
import "./heartbeat-visibility-Dn60QcpL.js";
import "./transport-ready-B3q8J5it.js";
import "./identity-DLxOChM3.js";
import "./http-body-OcWsKPuI.js";
import "./retry-policy-BesmnjZO.js";
import "./ssrf-policy-DLThaTIq.js";
//#region src/plugin-sdk/infra-runtime.ts
function normalizeWhatsAppReconnectAccountId(accountId) {
	return (accountId ?? "").trim() || "default";
}
const WHATSAPP_NO_LISTENER_ERROR_RE = /No active WhatsApp Web listener/i;
let outboundDeliverRuntimePromise = null;
async function loadOutboundDeliverRuntime() {
	outboundDeliverRuntimePromise ??= import("./deliver-runtime-BH23n_5t.js");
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
