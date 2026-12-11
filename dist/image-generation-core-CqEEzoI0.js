import "./subsystem-C7OzemXu.js";
import "./provider-env-vars-BCxZSRbI.js";
import "./failover-error-DHSFf7mw.js";
import "./provider-registry-BQwCeXJb.js";
import "./runtime-shared-KpRx4jGP.js";
import "./provider-model-shared-Dlnh-Om_.js";
import "./provider-model-defaults-DJdpn48y.js";
//#region src/plugin-sdk/image-generation-core.ts
let imageGenerationCoreAuthRuntimePromise;
async function loadImageGenerationCoreAuthRuntime() {
	imageGenerationCoreAuthRuntimePromise ??= import("./image-generation-core.auth.runtime-By62N3vR.js");
	return imageGenerationCoreAuthRuntimePromise;
}
async function resolveApiKeyForProvider(...args) {
	return (await loadImageGenerationCoreAuthRuntime()).resolveApiKeyForProvider(...args);
}
//#endregion
export { resolveApiKeyForProvider as t };
