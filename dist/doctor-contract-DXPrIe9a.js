import { r as createLegacyPrivateNetworkDoctorContract } from "./ssrf-policy-DPMwn0y3.js";
import "./ssrf-runtime-BYabTPUe.js";
//#region extensions/tlon/src/doctor-contract.ts
const contract = createLegacyPrivateNetworkDoctorContract({ channelKey: "tlon" });
const legacyConfigRules = contract.legacyConfigRules;
const normalizeCompatibilityConfig = contract.normalizeCompatibilityConfig;
//#endregion
export { normalizeCompatibilityConfig as n, legacyConfigRules as t };
