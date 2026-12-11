import { a as shouldLogVerbose } from "./globals-t2b2h0G5.js";
import { a as chunkText } from "./chunk-yqSpofvg.js";
import "./runtime-env-BE1o0FHF.js";
import "./reply-chunking-CTJjyqqD.js";
import { t as resolveWhatsAppOutboundTarget } from "./resolve-outbound-target-9tvwE7U2.js";
import { n as normalizeWhatsAppPayloadText } from "./outbound-media-contract-DVR0_K0T.js";
import { t as createWhatsAppOutboundBase } from "./outbound-base-hpPErOZG.js";
//#region extensions/whatsapp/src/outbound-adapter.ts
let whatsAppSendModulePromise;
function loadWhatsAppSendModule() {
	whatsAppSendModulePromise ??= import("./send-DA9C2JL_.js");
	return whatsAppSendModulePromise;
}
function normalizeOutboundText(text) {
	return normalizeWhatsAppPayloadText(text);
}
const whatsappOutbound = createWhatsAppOutboundBase({
	chunker: chunkText,
	sendMessageWhatsApp: async (to, text, options) => await (await loadWhatsAppSendModule()).sendMessageWhatsApp(to, normalizeOutboundText(text), { ...options }),
	sendPollWhatsApp: async (to, poll, options) => await (await loadWhatsAppSendModule()).sendPollWhatsApp(to, poll, options),
	shouldLogVerbose: () => shouldLogVerbose(),
	resolveTarget: ({ to, allowFrom, mode }) => resolveWhatsAppOutboundTarget({
		to,
		allowFrom,
		mode
	}),
	normalizeText: normalizeOutboundText,
	skipEmptyText: true
});
//#endregion
export { whatsappOutbound as t };
