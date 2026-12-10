import { n as buildManifestModelProviderConfig } from "./provider-catalog-shared-B2AFjiEe.js";
import { t as modelCatalog } from "./enclawed.plugin-D7LA6zH7.js";
//#region extensions/together/provider-catalog.ts
function buildTogetherProvider() {
	return buildManifestModelProviderConfig({
		providerId: "together",
		catalog: modelCatalog.providers.together
	});
}
//#endregion
export { buildTogetherProvider as t };
