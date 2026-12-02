import { a as isReversible, n as CAPABILITY } from "./skill-capabilities-BThLTK0s.js";
//#region src/enclawed/tool-capability-map.ts
const TOOL_CAPABILITIES = Object.freeze({
	read: CAPABILITY.FS_READ,
	memory_search: CAPABILITY.FS_READ,
	memory_get: CAPABILITY.FS_READ,
	image: CAPABILITY.FS_READ,
	sessions_list: CAPABILITY.FS_READ,
	sessions_history: CAPABILITY.FS_READ,
	session_status: CAPABILITY.FS_READ,
	agents_list: CAPABILITY.FS_READ,
	update_plan: CAPABILITY.FS_WRITE_REV,
	sessions_yield: CAPABILITY.FS_WRITE_REV,
	write: CAPABILITY.FS_WRITE_IRREV,
	edit: CAPABILITY.FS_WRITE_IRREV,
	apply_patch: CAPABILITY.FS_WRITE_IRREV,
	exec: CAPABILITY.SPAWN_PROC,
	process: CAPABILITY.SPAWN_PROC,
	code_execution: CAPABILITY.SPAWN_PROC,
	sessions_spawn: CAPABILITY.SPAWN_PROC,
	subagents: CAPABILITY.SPAWN_PROC,
	message: CAPABILITY.PUBLISH,
	sessions_send: CAPABILITY.PUBLISH,
	browser: CAPABILITY.NET_EGRESS,
	web_search: CAPABILITY.NET_EGRESS,
	web_fetch: CAPABILITY.NET_EGRESS,
	x_search: CAPABILITY.NET_EGRESS,
	image_generate: CAPABILITY.NET_EGRESS,
	music_generate: CAPABILITY.NET_EGRESS,
	video_generate: CAPABILITY.NET_EGRESS,
	tts: CAPABILITY.NET_EGRESS,
	canvas: CAPABILITY.TOOL_INVOKE,
	nodes: CAPABILITY.TOOL_INVOKE,
	gateway: CAPABILITY.MUTATE_SCHEMA,
	cron: CAPABILITY.MUTATE_SCHEMA
});
const READ_ONLY_RETRIEVAL = new Set([
	"web_search",
	"web_fetch",
	"x_search"
]);
/** Classify a canonical tool id. Unknown tools are `tool.invoke` (irreversible). */
function classifyToolCall(toolId) {
	const capability = Object.hasOwn(TOOL_CAPABILITIES, toolId) ? TOOL_CAPABILITIES[toolId] : CAPABILITY.TOOL_INVOKE;
	if (READ_ONLY_RETRIEVAL.has(toolId)) return {
		capability,
		reversible: true,
		exemption: "read-only-retrieval"
	};
	return {
		capability,
		reversible: isReversible(capability)
	};
}
const FS_WRITE_TOOLS = new Set([
	"write",
	"edit",
	"apply_patch"
]);
/** Tools whose calls write or delete files, classified per target. */
function isFsWriteTool(toolId) {
	return FS_WRITE_TOOLS.has(toolId);
}
const TOOL_CLASSIFIER_KEY = Symbol.for("enclawed.tool-capability-classifier");
/**
* Publish `classifyToolCall` on the shared classifier slot so plugin-side
* consumers (for example the egress action batcher, which collapses repeats
* only of read-only tools) classify tools by this map instead of a copy.
*/
function publishToolCapabilityClassifier() {
	const globals = globalThis;
	const slot = globals[TOOL_CLASSIFIER_KEY] ?? { classify: null };
	slot.classify = classifyToolCall;
	globals[TOOL_CLASSIFIER_KEY] = slot;
}
//#endregion
export { isFsWriteTool as n, publishToolCapabilityClassifier as r, classifyToolCall as t };
