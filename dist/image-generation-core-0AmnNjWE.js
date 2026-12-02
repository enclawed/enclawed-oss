import "./subsystem-C7OzemXu.js";
import "./provider-env-vars-yTTdIRMa.js";
import "./failover-error-BTrIq37s.js";
import "./provider-registry-D6oayAT9.js";
import "./runtime-shared-B9IXM9sk.js";
import "./provider-model-shared-Hctvb86n.js";
import "./provider-model-defaults-B80lx7je.js";
//#region src/plugin-sdk/image-generation-core.ts
let imageGenerationCoreAuthRuntimePromise;
async function loadImageGenerationCoreAuthRuntime() {
	imageGenerationCoreAuthRuntimePromise ??= import("./image-generation-core.auth.runtime-CENiNGmz.js");
	return imageGenerationCoreAuthRuntimePromise;
}
async function resolveApiKeyForProvider(...args) {
	return (await loadImageGenerationCoreAuthRuntime()).resolveApiKeyForProvider(...args);
}
//#endregion
export { resolveApiKeyForProvider as t };
