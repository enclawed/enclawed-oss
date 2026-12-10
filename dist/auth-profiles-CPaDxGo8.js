import "./store-BRCdH3Ao.js";
import { n as resolveAuthProfileMetadata } from "./identity-ByWyMjN7.js";
import "./oauth-aW_3sBOe.js";
import "./profiles-CaYJuR9E.js";
import "./order-B03p48cJ.js";
//#region src/agents/auth-profiles/display.ts
function resolveAuthProfileDisplayLabel(params) {
	const { displayName, email } = resolveAuthProfileMetadata(params);
	if (displayName) return `${params.profileId} (${displayName})`;
	if (email) return `${params.profileId} (${email})`;
	return params.profileId;
}
//#endregion
export { resolveAuthProfileDisplayLabel as t };
