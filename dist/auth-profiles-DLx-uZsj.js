import "./store-DZOMwlF3.js";
import { n as resolveAuthProfileMetadata } from "./identity-ByWyMjN7.js";
import "./oauth-BO84Spug.js";
import "./profiles-CLgVxRoT.js";
import "./order-C9fp2Fa0.js";
//#region src/agents/auth-profiles/display.ts
function resolveAuthProfileDisplayLabel(params) {
	const { displayName, email } = resolveAuthProfileMetadata(params);
	if (displayName) return `${params.profileId} (${displayName})`;
	if (email) return `${params.profileId} (${email})`;
	return params.profileId;
}
//#endregion
export { resolveAuthProfileDisplayLabel as t };
