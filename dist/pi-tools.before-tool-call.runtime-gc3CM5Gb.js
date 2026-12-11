import { n as getDiagnosticSessionState } from "./diagnostic-session-state-DsE3AjDo.js";
import { c as logToolLoopAction } from "./diagnostic-RZTxTuBX.js";
import { n as recordToolCall, r as recordToolCallOutcome, t as detectToolCallLoop } from "./tool-loop-detection-U4tcAlY3.js";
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
