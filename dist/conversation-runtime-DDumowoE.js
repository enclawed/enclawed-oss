import "./session-binding-service-Dcnj4pjj.js";
import "./conversation-binding-DGE1Jjxm.js";
import "./session-Dp4Ir_nG.js";
import "./pairing-store-CkfeItGH.js";
import "./dm-policy-shared-BocaSS2J.js";
import "./binding-registry-B2mS4bDy.js";
import "./binding-targets-CgK8XpYo.js";
import "./binding-routing-BRTDckYC.js";
import "./thread-bindings-policy-DLZwsjBi.js";
import "./pairing-labels-Dtz6KtMz.js";
//#region src/channels/session-meta.ts
let inboundSessionRuntimePromise = null;
function loadInboundSessionRuntime() {
	inboundSessionRuntimePromise ??= import("./inbound.runtime-Dx2UMsyz.js");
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
