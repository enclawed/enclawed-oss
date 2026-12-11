import "./utils-BcQ7uNrT.js";
import "./links-BE0Ta5dJ.js";
import "./types.secrets-D9GBhTem.js";
import "./setup-helpers-D_nQBuIJ.js";
import "./setup-binary-6uVnN7LZ.js";
import "./setup-wizard-helpers-DqxlF44S.js";
import "./setup-wizard-proxy-Cqxpt5MR.js";
//#region src/plugin-sdk/resolution-notes.ts
/** Format a short note that separates successfully resolved targets from unresolved passthrough values. */
function formatResolvedUnresolvedNote(params) {
	if (params.resolved.length === 0 && params.unresolved.length === 0) return;
	return [params.resolved.length > 0 ? `Resolved: ${params.resolved.join(", ")}` : void 0, params.unresolved.length > 0 ? `Unresolved (kept as typed): ${params.unresolved.join(", ")}` : void 0].filter(Boolean).join("\n");
}
//#endregion
export { formatResolvedUnresolvedNote as t };
