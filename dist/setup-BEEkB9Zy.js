import "./utils-BcQ7uNrT.js";
import "./links-Ch4QmX0o.js";
import "./types.secrets-DyXfQSGK.js";
import "./setup-helpers-Ck-hmkTt.js";
import "./setup-binary-t3G3YINA.js";
import "./setup-wizard-helpers-itZfVndg.js";
import "./setup-wizard-proxy-DaQ3bB0Z.js";
//#region src/plugin-sdk/resolution-notes.ts
/** Format a short note that separates successfully resolved targets from unresolved passthrough values. */
function formatResolvedUnresolvedNote(params) {
	if (params.resolved.length === 0 && params.unresolved.length === 0) return;
	return [params.resolved.length > 0 ? `Resolved: ${params.resolved.join(", ")}` : void 0, params.unresolved.length > 0 ? `Unresolved (kept as typed): ${params.unresolved.join(", ")}` : void 0].filter(Boolean).join("\n");
}
//#endregion
export { formatResolvedUnresolvedNote as t };
