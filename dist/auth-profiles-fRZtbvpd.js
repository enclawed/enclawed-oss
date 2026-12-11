import "./store-B2XqUcgV.js";
import { n as resolveAuthProfileMetadata } from "./identity-ByWyMjN7.js";
import "./oauth-BuCgmw7p.js";
import "./profiles-CoPmEOnJ.js";
import "./order-CAU5dNAe.js";
//#region src/agents/auth-profiles/display.ts
function resolveAuthProfileDisplayLabel(params) {
	const { displayName, email } = resolveAuthProfileMetadata(params);
	if (displayName) return `${params.profileId} (${displayName})`;
	if (email) return `${params.profileId} (${email})`;
	return params.profileId;
}
//#endregion
export { resolveAuthProfileDisplayLabel as t };
