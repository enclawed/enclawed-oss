import { n as readSessionUpdatedAt } from "./store-BQtf_BFZ.js";
import "./sessions-XrR9_XF5.js";
import { u as resolveStorePath } from "./paths-BZK68--M.js";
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
