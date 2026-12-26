import "./store-Bz8ce8KE.js";
import { n as resolveAuthProfileMetadata } from "./identity-DMRysgE8.js";
import "./oauth-BbkiYjc0.js";
import "./profiles-B9pjyL3y.js";
import "./order-BrSY6Gy2.js";
//#region src/agents/auth-profiles/display.ts
function resolveAuthProfileDisplayLabel(params) {
	const { displayName, email } = resolveAuthProfileMetadata(params);
	if (displayName) return `${params.profileId} (${displayName})`;
	if (email) return `${params.profileId} (${email})`;
	return params.profileId;
}
//#endregion
export { resolveAuthProfileDisplayLabel as t };
