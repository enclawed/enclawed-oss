import "./file-lock-B6DM0JdK.js";
import { t as createPluginRuntimeStore } from "./runtime-store-Cxv0IZcw.js";
import "./channel-policy-DWssGZlO.js";
import "./channel-reply-pipeline-BzeU7Vox.js";
import "./inbound-reply-dispatch-BkeDXogt.js";
import "./outbound-media-Cn_HVJ5L.js";
import "./ssrf-runtime-wgM14znZ.js";
import "./media-runtime-BvJqx0Ac.js";
import "./channel-lifecycle-DLPKbM0o.js";
import "./channel-pairing-Bs9s3L-C.js";
import "./channel-targets-CTW22RZR.js";
import "./channel-status-Cez3nvOE.js";
import "./webhook-ingress-B1pvhH36.js";
//#region extensions/msteams/src/runtime.ts
const { setRuntime: setMSTeamsRuntime, getRuntime: getMSTeamsRuntime } = createPluginRuntimeStore({
	pluginId: "msteams",
	errorMessage: "MSTeams runtime not initialized"
});
//#endregion
export { setMSTeamsRuntime as n, getMSTeamsRuntime as t };
