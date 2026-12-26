import "./subsystem-C7OzemXu.js";
import "./provider-env-vars-C0_3KgiJ.js";
import "./failover-error-HC9XkR1p.js";
import "./provider-registry-C2id_Ig1.js";
import "./runtime-shared-ClCEt0kQ.js";
import "./provider-model-shared-DzzHcSNw.js";
import "./provider-model-defaults-BBoik3y2.js";
//#region src/plugin-sdk/image-generation-core.ts
let imageGenerationCoreAuthRuntimePromise;
async function loadImageGenerationCoreAuthRuntime() {
	imageGenerationCoreAuthRuntimePromise ??= import("./image-generation-core.auth.runtime-DyEnck5R.js");
	return imageGenerationCoreAuthRuntimePromise;
}
async function resolveApiKeyForProvider(...args) {
	return (await loadImageGenerationCoreAuthRuntime()).resolveApiKeyForProvider(...args);
}
//#endregion
export { resolveApiKeyForProvider as t };
