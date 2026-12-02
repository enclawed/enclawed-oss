import { n as DEFAULT_MODEL, r as DEFAULT_PROVIDER } from "./defaults-DeIbgtlK.js";
import { d as ensureAgentWorkspace } from "./workspace-YNPRjvJ0.js";
import { b as resolveAgentDir, x as resolveAgentWorkspaceDir } from "./agent-scope-DxXhfEXZ.js";
import { x as resolveThinkingDefault } from "./model-selection-CV0rkH0d.js";
import { n as resolveAgentIdentity } from "./identity-MxNHTz6k.js";
import { i as saveSessionStore } from "./store-BQtf_BFZ.js";
import "./sessions-XrR9_XF5.js";
import { i as resolveSessionFilePath, u as resolveStorePath } from "./paths-BZK68--M.js";
import { t as loadSessionStore } from "./store-load-DfRMlvl_.js";
import { t as runEmbeddedPiAgent } from "./pi-embedded-runner-BRsmVNyr.js";
import { t as resolveAgentTimeoutMs } from "./timeout-C-TVytZI.js";
import "./pi-embedded-DIizRo71.js";
//#region src/extensionAPI.ts
if (process.env.VITEST !== "true" && process.env.ENCLAWED_SUPPRESS_EXTENSION_API_WARNING !== "1") process.emitWarning("@enclawed/extension-api is deprecated. Migrate to api.runtime.agent.* or focused @enclawed/plugin-sdk/<subpath> imports. See https://github.com/enclawed/enclawed-oss/blob/main/docs/plugins/sdk-migration.md", {
	code: "ENCLAWED_EXTENSION_API_DEPRECATED",
	detail: "This compatibility bridge is temporary. Bundled plugins should use the injected plugin runtime instead of importing host-side agent helpers directly. Migration guide: https://github.com/enclawed/enclawed-oss/blob/main/docs/plugins/sdk-migration.md"
});
//#endregion
export { DEFAULT_MODEL, DEFAULT_PROVIDER, ensureAgentWorkspace, loadSessionStore, resolveAgentDir, resolveAgentIdentity, resolveAgentTimeoutMs, resolveAgentWorkspaceDir, resolveSessionFilePath, resolveStorePath, resolveThinkingDefault, runEmbeddedPiAgent, saveSessionStore };
