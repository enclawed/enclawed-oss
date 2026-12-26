import { r as logVerbose } from "./globals-BpZzwH2d.js";
import { f as resolveDefaultModelForAgent } from "./model-selection-BXvbZ9Kv.js";
import { t as requireApiKey } from "./model-auth-runtime-shared-BGynPbIA.js";
import "./tokens-DscD3CJK.js";
import "./heartbeat-Bu4lBgkz.js";
import { r as getApiKeyForModel } from "./model-auth-eRiB6vvR.js";
import { n as withEnclawedClientIdentity } from "./pi-client-identity-D8YmrAtC.js";
import "./chunk-BT-bAXqD.js";
import { n as resolveModelAsync } from "./model-2lay6J2R.js";
import "./dispatch-nyG0n907.js";
import "./inbound-dedupe-DcRVkeLI.js";
import "./provider-dispatcher-DvLC3FNF.js";
import "./get-reply-DMV7njru.js";
import "./abort-Md-3PbsM.js";
import "./btw-command-C2ZgzvTO.js";
import { t as prepareModelForSimpleCompletion } from "./simple-completion-transport-DHXHPT8b.js";
import { completeSimple } from "@mariozechner/pi-ai/compat";
//#region src/auto-reply/reply/conversation-label-generator.ts
const DEFAULT_MAX_LABEL_LENGTH = 128;
const TIMEOUT_MS = 15e3;
function isTextContentBlock(block) {
	return block.type === "text";
}
async function generateConversationLabel(params) {
	const { userMessage, prompt, cfg, agentId, agentDir } = params;
	const maxLength = typeof params.maxLength === "number" && Number.isFinite(params.maxLength) && params.maxLength > 0 ? Math.floor(params.maxLength) : DEFAULT_MAX_LABEL_LENGTH;
	const modelRef = resolveDefaultModelForAgent({
		cfg,
		agentId
	});
	const resolved = await resolveModelAsync(modelRef.provider, modelRef.model, agentDir, cfg);
	if (!resolved.model) {
		logVerbose(`conversation-label-generator: failed to resolve model ${modelRef.provider}/${modelRef.model}`);
		return null;
	}
	const completionModel = prepareModelForSimpleCompletion({
		model: resolved.model,
		cfg
	});
	const apiKey = requireApiKey(await getApiKeyForModel({
		model: completionModel,
		cfg,
		agentDir
	}), modelRef.provider);
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
	try {
		const text = (await completeSimple(completionModel, { messages: [{
			role: "user",
			content: `${prompt}\n\n${userMessage}`,
			timestamp: Date.now()
		}] }, withEnclawedClientIdentity({
			apiKey,
			maxTokens: 100,
			temperature: .3,
			signal: controller.signal
		}))).content.filter(isTextContentBlock).map((block) => block.text).join("").trim();
		if (!text) return null;
		return text.slice(0, maxLength);
	} finally {
		clearTimeout(timeout);
	}
}
//#endregion
export { generateConversationLabel as t };
