import { t as enablePluginInConfig } from "./provider-enable-config-Bja6D00U.js";
import { t as createBaseWebSearchProviderContractFields } from "./provider-web-search-contract-fields-Dq9TGrXL.js";
//#region src/plugin-sdk/provider-web-search-contract.ts
function createWebSearchProviderContractFields(options) {
	const selectionPluginId = options.selectionPluginId;
	return {
		...createBaseWebSearchProviderContractFields(options),
		...selectionPluginId ? { applySelectionConfig: (config) => enablePluginInConfig(config, selectionPluginId).config } : {}
	};
}
//#endregion
export { createWebSearchProviderContractFields as t };
