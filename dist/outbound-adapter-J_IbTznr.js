import { a as shouldLogVerbose } from "./globals-Ce6lgDcr.js";
import { a as chunkText } from "./chunk-D-l1aoNT.js";
import "./runtime-env-Bs3ff5Mo.js";
import "./reply-chunking-B8hl0a58.js";
import { t as resolveWhatsAppOutboundTarget } from "./resolve-outbound-target-jqYG3hTi.js";
import { n as normalizeWhatsAppPayloadText } from "./outbound-media-contract-bkNkI5LD.js";
import { t as createWhatsAppOutboundBase } from "./outbound-base-CsexnxC6.js";
//#region extensions/whatsapp/src/outbound-adapter.ts
let whatsAppSendModulePromise;
function loadWhatsAppSendModule() {
	whatsAppSendModulePromise ??= import("./send-CwiAUXuX.js");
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
