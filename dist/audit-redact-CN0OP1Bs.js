import { o as redactSecretAssignments, t as PROVIDER_TOKENS } from "./secret-content-D5peFjJd.js";
//#region src/enclawed/audit-redact.ts
const AUDIT_SECRET_PLACEHOLDER = "[secret removed by Enclawed]";
const EXTRA_FORMATS = [
	/\b(?:AKIA|ASIA)[0-9A-Z]{16,}\b/g,
	/AccountKey=[A-Za-z0-9+/=]{40,}/g,
	/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY-----|$)/g
];
/** `s` with every secret value replaced; the same string when it holds none. */
function redactAuditString(s) {
	if (s.length < 8) return s;
	let out = s;
	for (const { re } of PROVIDER_TOKENS) out = out.replace(re, AUDIT_SECRET_PLACEHOLDER);
	for (const re of EXTRA_FORMATS) out = out.replace(re, AUDIT_SECRET_PLACEHOLDER);
	return redactSecretAssignments(out).text;
}
//#endregion
export { redactAuditString as n, AUDIT_SECRET_PLACEHOLDER as t };
