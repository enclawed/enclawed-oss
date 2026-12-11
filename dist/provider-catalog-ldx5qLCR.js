import { n as buildManifestModelProviderConfig } from "./provider-catalog-shared-CJZJAOm6.js";
import { t as modelCatalog } from "./enclawed.plugin-CjVLxKCz.js";
//#region extensions/mistral/provider-catalog.ts
function buildMistralProvider() {
	return buildManifestModelProviderConfig({
		providerId: "mistral",
		catalog: modelCatalog.providers.mistral
	});
}
//#endregion
export { buildMistralProvider as t };
