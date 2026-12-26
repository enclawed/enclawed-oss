import { n as DEFAULT_MODEL, r as DEFAULT_PROVIDER } from "./defaults-f-wAN2_F.js";
import { d as ensureAgentWorkspace } from "./workspace-B6wVdCZ1.js";
import { b as resolveAgentDir, x as resolveAgentWorkspaceDir } from "./agent-scope-DZ3bSIXO.js";
import { x as resolveThinkingDefault } from "./model-selection-BXvbZ9Kv.js";
import { n as resolveAgentIdentity } from "./identity-CmS4pY25.js";
import { i as saveSessionStore } from "./store-BrXhedWG.js";
import "./sessions-DMOBR9jz.js";
import { i as resolveSessionFilePath, u as resolveStorePath } from "./paths-Ez6gm_XP.js";
import { t as loadSessionStore } from "./store-load-CVu69O8s.js";
import { t as runEmbeddedPiAgent } from "./pi-embedded-runner-DGoyhbmJ.js";
import { t as resolveAgentTimeoutMs } from "./timeout-CfK582CX.js";
import "./pi-embedded-C8Zu1aT3.js";
//#region src/extensionAPI.ts
if (process.env.VITEST !== "true" && process.env.ENCLAWED_SUPPRESS_EXTENSION_API_WARNING !== "1") process.emitWarning("@enclawed/extension-api is deprecated. Migrate to api.runtime.agent.* or focused @enclawed/plugin-sdk/<subpath> imports. See https://github.com/enclawed/enclawed-oss/blob/main/docs/plugins/sdk-migration.md", {
	code: "ENCLAWED_EXTENSION_API_DEPRECATED",
	detail: "This compatibility bridge is temporary. Bundled plugins should use the injected plugin runtime instead of importing host-side agent helpers directly. Migration guide: https://github.com/enclawed/enclawed-oss/blob/main/docs/plugins/sdk-migration.md"
});
//#endregion
export { DEFAULT_MODEL, DEFAULT_PROVIDER, ensureAgentWorkspace, loadSessionStore, resolveAgentDir, resolveAgentIdentity, resolveAgentTimeoutMs, resolveAgentWorkspaceDir, resolveSessionFilePath, resolveStorePath, resolveThinkingDefault, runEmbeddedPiAgent, saveSessionStore };
