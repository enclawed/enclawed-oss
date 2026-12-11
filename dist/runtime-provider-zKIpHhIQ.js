import { t as resolveMemoryBackendConfig } from "./backend-config-Yun_9Bt1.js";
import "./memory-core-host-runtime-files-BiqkAggM.js";
import { n as getMemorySearchManager, t as closeAllMemorySearchManagers } from "./memory-qu1zn9Xj.js";
//#region extensions/memory-core/src/runtime-provider.ts
const memoryRuntime = {
	async getMemorySearchManager(params) {
		const { manager, error } = await getMemorySearchManager(params);
		return {
			manager,
			error
		};
	},
	resolveMemoryBackendConfig(params) {
		return resolveMemoryBackendConfig(params);
	},
	async closeAllMemorySearchManagers() {
		await closeAllMemorySearchManagers();
	}
};
//#endregion
export { memoryRuntime as t };
