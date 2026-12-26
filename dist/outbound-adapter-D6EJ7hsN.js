import { a as shouldLogVerbose } from "./globals-BpZzwH2d.js";
import { a as chunkText } from "./chunk-BT-bAXqD.js";
import "./runtime-env-L17r01FR.js";
import "./reply-chunking-CRlho6Xx.js";
import { t as resolveWhatsAppOutboundTarget } from "./resolve-outbound-target-CryE9Pts.js";
import { n as normalizeWhatsAppPayloadText } from "./outbound-media-contract-V2rveo22.js";
import { t as createWhatsAppOutboundBase } from "./outbound-base-aJves1EG.js";
//#region extensions/whatsapp/src/outbound-adapter.ts
let whatsAppSendModulePromise;
function loadWhatsAppSendModule() {
	whatsAppSendModulePromise ??= import("./send-BXCpc5Fc.js");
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
