import { a as loadConfig } from "./io-C_mDEjSC.js";
import "./config-Ca8auWM7.js";
import { x as readRegistry } from "./docker-BTti7AUg.js";
import { n as resolveSandboxContext } from "./context-D8oJ34rz.js";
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
