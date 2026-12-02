import "./session-binding-service-CdBrMzFn.js";
import "./conversation-binding-CnaUobhT.js";
import "./session-CTk9ZlKF.js";
import "./pairing-store-CSUXb8zK.js";
import "./dm-policy-shared-BS6YyCg9.js";
import "./binding-registry-CmNhtTsh.js";
import "./binding-targets-Dkt1ZdtE.js";
import "./binding-routing-BIm9YJqC.js";
import "./thread-bindings-policy-Dvy3ubIF.js";
import "./pairing-labels-G8PJFfb8.js";
//#region src/channels/session-meta.ts
let inboundSessionRuntimePromise = null;
function loadInboundSessionRuntime() {
	inboundSessionRuntimePromise ??= import("./inbound.runtime-DRr2JwfP.js");
	return inboundSessionRuntimePromise;
}
async function recordInboundSessionMetaSafe(params) {
	const runtime = await loadInboundSessionRuntime();
	const storePath = runtime.resolveStorePath(params.cfg.session?.store, { agentId: params.agentId });
	try {
		await runtime.recordSessionMetaFromInbound({
			storePath,
			sessionKey: params.sessionKey,
			ctx: params.ctx
		});
	} catch (err) {
		params.onError?.(err);
	}
}
//#endregion
export { recordInboundSessionMetaSafe as t };
