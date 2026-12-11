import "./session-binding-service-CGvj5qVq.js";
import "./conversation-binding-CmJLZ4Bs.js";
import "./session--oUBj1Jo.js";
import "./pairing-store-BjLWvnXg.js";
import "./dm-policy-shared-C-DUU8L0.js";
import "./binding-registry-DIkXcNMi.js";
import "./binding-targets-BGcLToOU.js";
import "./binding-routing-NJieu9Wd.js";
import "./thread-bindings-policy-CHJDN9ys.js";
import "./pairing-labels-q11dtOzd.js";
//#region src/channels/session-meta.ts
let inboundSessionRuntimePromise = null;
function loadInboundSessionRuntime() {
	inboundSessionRuntimePromise ??= import("./inbound.runtime-DtpA5Buu.js");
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
