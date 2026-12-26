import { n as getDiagnosticSessionState } from "./diagnostic-session-state-DZIDU6V6.js";
import { c as logToolLoopAction } from "./diagnostic-BsBBdMOn.js";
import { n as recordToolCall, r as recordToolCallOutcome, t as detectToolCallLoop } from "./tool-loop-detection-Dwsl1LRN.js";
//#region src/agents/pi-tools.before-tool-call.runtime.ts
const beforeToolCallRuntime = {
	getDiagnosticSessionState,
	logToolLoopAction,
	detectToolCallLoop,
	recordToolCall,
	recordToolCallOutcome
};
//#endregion
export { beforeToolCallRuntime };
