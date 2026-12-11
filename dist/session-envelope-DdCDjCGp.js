import { n as readSessionUpdatedAt } from "./store-CPjmMDP6.js";
import "./sessions-ThvNlwlo.js";
import { u as resolveStorePath } from "./paths-CX9cgjxI.js";
import { a as resolveEnvelopeFormatOptions } from "./envelope-BSqsr2Xt.js";
//#region src/channels/session-envelope.ts
function resolveInboundSessionEnvelopeContext(params) {
	const storePath = resolveStorePath(params.cfg.session?.store, { agentId: params.agentId });
	return {
		storePath,
		envelopeOptions: resolveEnvelopeFormatOptions(params.cfg),
		previousTimestamp: readSessionUpdatedAt({
			storePath,
			sessionKey: params.sessionKey
		})
	};
}
//#endregion
export { resolveInboundSessionEnvelopeContext as t };
