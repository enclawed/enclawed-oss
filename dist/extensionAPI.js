import { n as DEFAULT_MODEL, r as DEFAULT_PROVIDER } from "./defaults-Buv_eLth.js";
import { d as ensureAgentWorkspace } from "./workspace-Ce_y7jTw.js";
import { b as resolveAgentDir, x as resolveAgentWorkspaceDir } from "./agent-scope-_D2URXlv.js";
import { x as resolveThinkingDefault } from "./model-selection-DjxCRiai.js";
import { n as resolveAgentIdentity } from "./identity-LvSIpwD7.js";
import { i as saveSessionStore } from "./store-CPjmMDP6.js";
import "./sessions-ThvNlwlo.js";
import { i as resolveSessionFilePath, u as resolveStorePath } from "./paths-CX9cgjxI.js";
import { t as loadSessionStore } from "./store-load-CCJ2ELEi.js";
import { t as runEmbeddedPiAgent } from "./pi-embedded-runner-BT0ymPeR.js";
import { t as resolveAgentTimeoutMs } from "./timeout-C-TVytZI.js";
import "./pi-embedded-Cl563sLs.js";
//#region src/extensionAPI.ts
if (process.env.VITEST !== "true" && process.env.ENCLAWED_SUPPRESS_EXTENSION_API_WARNING !== "1") process.emitWarning("@enclawed/extension-api is deprecated. Migrate to api.runtime.agent.* or focused @enclawed/plugin-sdk/<subpath> imports. See https://github.com/enclawed/enclawed-oss/blob/main/docs/plugins/sdk-migration.md", {
	code: "ENCLAWED_EXTENSION_API_DEPRECATED",
	detail: "This compatibility bridge is temporary. Bundled plugins should use the injected plugin runtime instead of importing host-side agent helpers directly. Migration guide: https://github.com/enclawed/enclawed-oss/blob/main/docs/plugins/sdk-migration.md"
});
//#endregion
export { DEFAULT_MODEL, DEFAULT_PROVIDER, ensureAgentWorkspace, loadSessionStore, resolveAgentDir, resolveAgentIdentity, resolveAgentTimeoutMs, resolveAgentWorkspaceDir, resolveSessionFilePath, resolveStorePath, resolveThinkingDefault, runEmbeddedPiAgent, saveSessionStore };
