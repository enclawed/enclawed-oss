import "./subsystem-C7OzemXu.js";
import "./provider-env-vars-yTTdIRMa.js";
import "./failover-error-BTrIq37s.js";
import "./provider-registry-lL9sCVO-.js";
import "./runtime-shared-Cg9bBgh4.js";
import "./provider-model-shared-Hctvb86n.js";
import "./provider-model-defaults-DWM93Z3c.js";
//#region src/plugin-sdk/image-generation-core.ts
let imageGenerationCoreAuthRuntimePromise;
async function loadImageGenerationCoreAuthRuntime() {
	imageGenerationCoreAuthRuntimePromise ??= import("./image-generation-core.auth.runtime-CfSyGOBp.js");
	return imageGenerationCoreAuthRuntimePromise;
}
async function resolveApiKeyForProvider(...args) {
	return (await loadImageGenerationCoreAuthRuntime()).resolveApiKeyForProvider(...args);
}
//#endregion
export { resolveApiKeyForProvider as t };
