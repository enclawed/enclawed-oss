import { t as resolveMemoryBackendConfig } from "./backend-config-DBb8bj7C.js";
import "./memory-core-host-runtime-files-Bx8ZPZWA.js";
import { n as getMemorySearchManager, t as closeAllMemorySearchManagers } from "./memory-C_0i2MFJ.js";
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
