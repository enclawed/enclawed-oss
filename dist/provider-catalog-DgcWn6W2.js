import { n as buildManifestModelProviderConfig } from "./provider-catalog-shared-BP9GL_iq.js";
import { t as modelCatalog } from "./enclawed.plugin-BIwJzBFe.js";
//#region extensions/together/provider-catalog.ts
function buildTogetherProvider() {
	return buildManifestModelProviderConfig({
		providerId: "together",
		catalog: modelCatalog.providers.together
	});
}
//#endregion
export { buildTogetherProvider as t };
