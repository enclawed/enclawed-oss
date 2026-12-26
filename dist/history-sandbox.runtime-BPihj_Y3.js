import { a as loadConfig } from "./io-DHbhMBpf.js";
import "./config-BkAmHCyC.js";
import { x as readRegistry } from "./docker-BDQsNjTV.js";
import { n as resolveSandboxContext } from "./context-ROHf7Fyn.js";
//#region src/cli/history-sandbox.runtime.ts
const openSnapshotSandbox = async (origin) => {
	if (!(await readRegistry()).entries.some((e) => e.containerName === origin.runtimeId)) return null;
	const context = await resolveSandboxContext({
		config: loadConfig(),
		sessionKey: origin.sessionKey
	});
	if (!context?.fsBridge || context.runtimeId !== origin.runtimeId) return null;
	return context.fsBridge;
};
//#endregion
export { openSnapshotSandbox };
