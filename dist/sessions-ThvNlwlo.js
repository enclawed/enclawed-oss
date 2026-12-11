import { a as loadConfig } from "./io-C_mDEjSC.js";
import "./store-CPjmMDP6.js";
import { i as resolveMainSessionKey } from "./main-session-CuUHeuzW.js";
import { u as resolveStorePath } from "./paths-CX9cgjxI.js";
import "./reset-hrPyZQTd.js";
import "./session-key-Dygi_V6w.js";
import { t as deliveryContextFromSession } from "./delivery-context.shared-ZjuAalU-.js";
import { t as loadSessionStore } from "./store-load-CCJ2ELEi.js";
import { a as parseSessionThreadInfo } from "./transcript-Dw0o_HmW.js";
import "./targets-DRR9IP8f.js";
//#region src/config/sessions/main-session.runtime.ts
function resolveMainSessionKeyFromConfig() {
	return resolveMainSessionKey(loadConfig());
}
//#endregion
//#region src/config/sessions/delivery-info.ts
function extractDeliveryInfo(sessionKey) {
	const hasRoutableDeliveryContext = (context) => Boolean(context?.channel && context?.to);
	const { baseSessionKey, threadId } = parseSessionThreadInfo(sessionKey);
	if (!sessionKey || !baseSessionKey) return {
		deliveryContext: void 0,
		threadId
	};
	let deliveryContext;
	try {
		const store = loadSessionStore(resolveStorePath(loadConfig().session?.store));
		let entry = store[sessionKey];
		let storedDeliveryContext = deliveryContextFromSession(entry);
		if (!hasRoutableDeliveryContext(storedDeliveryContext) && baseSessionKey !== sessionKey) {
			entry = store[baseSessionKey];
			storedDeliveryContext = deliveryContextFromSession(entry);
		}
		if (hasRoutableDeliveryContext(storedDeliveryContext)) deliveryContext = {
			channel: storedDeliveryContext.channel,
			to: storedDeliveryContext.to,
			accountId: storedDeliveryContext.accountId,
			threadId: storedDeliveryContext.threadId != null ? String(storedDeliveryContext.threadId) : void 0
		};
	} catch {}
	return {
		deliveryContext,
		threadId
	};
}
//#endregion
export { resolveMainSessionKeyFromConfig as n, extractDeliveryInfo as t };
