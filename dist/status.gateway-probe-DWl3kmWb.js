import { t as pickGatewaySelfPresence } from "./gateway-presence-DwBT1cvw.js";
import { t as resolveGatewayProbeTarget } from "./probe-target-DuBPF_lS.js";
import { r as resolveGatewayProbeAuthSafeWithSecretInputs } from "./probe-auth-t7Q9yOD9.js";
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
