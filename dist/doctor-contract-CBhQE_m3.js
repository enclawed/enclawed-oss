import { r as createLegacyPrivateNetworkDoctorContract } from "./ssrf-policy-DLThaTIq.js";
import "./ssrf-runtime-B-7jAqGU.js";
//#region extensions/tlon/src/doctor-contract.ts
const contract = createLegacyPrivateNetworkDoctorContract({ channelKey: "tlon" });
const legacyConfigRules = contract.legacyConfigRules;
const normalizeCompatibilityConfig = contract.normalizeCompatibilityConfig;
//#endregion
export { normalizeCompatibilityConfig as n, legacyConfigRules as t };
