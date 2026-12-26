import "./file-lock-VpfKRCeT.js";
import { t as createPluginRuntimeStore } from "./runtime-store-DBMw8JP0.js";
import "./channel-policy-BOFhmi9E.js";
import "./channel-reply-pipeline-49YJwYsU.js";
import "./inbound-reply-dispatch-D4c2Nplf.js";
import "./outbound-media-DuXCVkOm.js";
import "./ssrf-runtime-B-7jAqGU.js";
import "./media-runtime-BpGc4USd.js";
import "./channel-lifecycle-9ITqbiQX.js";
import "./channel-pairing-CmQu5mgH.js";
import "./channel-targets-CJ-j8vZQ.js";
import "./channel-status-Ds7iMgou.js";
import "./webhook-ingress-Fi4R6r11.js";
//#region extensions/msteams/src/runtime.ts
const { setRuntime: setMSTeamsRuntime, getRuntime: getMSTeamsRuntime } = createPluginRuntimeStore({
	pluginId: "msteams",
	errorMessage: "MSTeams runtime not initialized"
});
//#endregion
export { setMSTeamsRuntime as n, getMSTeamsRuntime as t };
