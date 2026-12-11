import { t as createPluginRuntimeStore } from "./runtime-store-Cxv0IZcw.js";
import "./channel-policy-DWssGZlO.js";
import "./channel-reply-pipeline-BzeU7Vox.js";
import "./outbound-media-Cn_HVJ5L.js";
import "./ssrf-runtime-wgM14znZ.js";
import "./media-runtime-BvJqx0Ac.js";
import "./channel-config-primitives-DoaveeRM.js";
import "./channel-actions-Crd_ciGT.js";
import "./channel-feedback-DaJMfcuH.js";
import "./channel-inbound-DGv27BMa.js";
import "./channel-lifecycle-DLPKbM0o.js";
import "./channel-pairing-Bs9s3L-C.js";
import "./channel-status-Cez3nvOE.js";
import "./webhook-request-guards-DFYJ0Rlg.js";
import "./webhook-targets-CkFtCJy9.js";
import "./bundled-channel-config-schema-EQXUCTh8.js";
//#region extensions/googlechat/src/runtime.ts
const { setRuntime: setGoogleChatRuntime, getRuntime: getGoogleChatRuntime } = createPluginRuntimeStore({
	pluginId: "googlechat",
	errorMessage: "Google Chat runtime not initialized"
});
//#endregion
export { setGoogleChatRuntime as n, getGoogleChatRuntime as t };
