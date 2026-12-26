import { t as createPluginRuntimeStore } from "./runtime-store-DBMw8JP0.js";
import "./channel-policy-BOFhmi9E.js";
import "./channel-reply-pipeline-49YJwYsU.js";
import "./outbound-media-DuXCVkOm.js";
import "./ssrf-runtime-B-7jAqGU.js";
import "./media-runtime-BpGc4USd.js";
import "./channel-config-primitives-Bldq7ZRn.js";
import "./channel-actions-DtwkmDzi.js";
import "./channel-feedback-CC36Fi9B.js";
import "./channel-inbound-n8z8If07.js";
import "./channel-lifecycle-9ITqbiQX.js";
import "./channel-pairing-CmQu5mgH.js";
import "./channel-status-Ds7iMgou.js";
import "./webhook-request-guards-DTEDD_Th.js";
import "./webhook-targets-CBM05lu6.js";
import "./bundled-channel-config-schema-QPXk2T1F.js";
//#region extensions/googlechat/src/runtime.ts
const { setRuntime: setGoogleChatRuntime, getRuntime: getGoogleChatRuntime } = createPluginRuntimeStore({
	pluginId: "googlechat",
	errorMessage: "Google Chat runtime not initialized"
});
//#endregion
export { setGoogleChatRuntime as n, getGoogleChatRuntime as t };
