import { t as pickGatewaySelfPresence } from "./gateway-presence-DwHh6w5Q.js";
import { t as resolveGatewayProbeTarget } from "./probe-target-BJu7Uv5y.js";
import { r as resolveGatewayProbeAuthSafeWithSecretInputs } from "./probe-auth-ynnW3Wec.js";
//#region src/commands/status.gateway-probe.ts
async function resolveGatewayProbeAuthResolution(cfg) {
	return resolveGatewayProbeAuthSafeWithSecretInputs({
		cfg,
		mode: resolveGatewayProbeTarget(cfg).mode,
		env: process.env
	});
}
async function resolveGatewayProbeAuth(cfg) {
	return (await resolveGatewayProbeAuthResolution(cfg)).auth;
}
//#endregion
export { pickGatewaySelfPresence, resolveGatewayProbeAuth, resolveGatewayProbeAuthResolution };
