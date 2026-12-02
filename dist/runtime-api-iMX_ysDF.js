import "./file-lock-B6DM0JdK.js";
import { t as createPluginRuntimeStore } from "./runtime-store-Cxv0IZcw.js";
import "./channel-policy-CKjr8uwB.js";
import "./channel-reply-pipeline-RtwoUhif.js";
import "./inbound-reply-dispatch-CS3Xt9B3.js";
import "./outbound-media-bn1rPDcn.js";
import "./ssrf-runtime-BYabTPUe.js";
import "./media-runtime-Qa3oh51t.js";
import "./channel-lifecycle-DLPKbM0o.js";
import "./channel-pairing-Bg29_ZXb.js";
import "./channel-targets-CGthT_kJ.js";
import "./channel-status-Cez3nvOE.js";
import "./webhook-ingress-m120eJRI.js";
//#region extensions/msteams/src/runtime.ts
const { setRuntime: setMSTeamsRuntime, getRuntime: getMSTeamsRuntime } = createPluginRuntimeStore({
	pluginId: "msteams",
	errorMessage: "MSTeams runtime not initialized"
});
//#endregion
export { setMSTeamsRuntime as n, getMSTeamsRuntime as t };
