import "./utils-BcQ7uNrT.js";
import "./links-BZYSPUVf.js";
import "./types.secrets-1TxQAYWr.js";
import "./setup-helpers-D-OHgc8V.js";
import "./setup-binary-B9hF_GIQ.js";
import "./setup-wizard-helpers-Ck7El6xj.js";
import "./setup-wizard-proxy-D2biBzXS.js";
//#region src/plugin-sdk/resolution-notes.ts
/** Format a short note that separates successfully resolved targets from unresolved passthrough values. */
function formatResolvedUnresolvedNote(params) {
	if (params.resolved.length === 0 && params.unresolved.length === 0) return;
	return [params.resolved.length > 0 ? `Resolved: ${params.resolved.join(", ")}` : void 0, params.unresolved.length > 0 ? `Unresolved (kept as typed): ${params.unresolved.join(", ")}` : void 0].filter(Boolean).join("\n");
}
//#endregion
export { formatResolvedUnresolvedNote as t };
