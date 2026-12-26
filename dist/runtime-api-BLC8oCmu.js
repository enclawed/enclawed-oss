import { t as createPluginRuntimeStore } from "./runtime-store-DBMw8JP0.js";
import "./channel-policy-BOFhmi9E.js";
import "./inbound-reply-dispatch-D4c2Nplf.js";
import "./ssrf-runtime-B-7jAqGU.js";
import "./channel-pairing-CmQu5mgH.js";
//#region extensions/nextcloud-talk/src/runtime.ts
const { setRuntime: setNextcloudTalkRuntime, getRuntime: getNextcloudTalkRuntime } = createPluginRuntimeStore({
	pluginId: "nextcloud-talk",
	errorMessage: "Nextcloud Talk runtime not initialized"
});
//#endregion
export { setNextcloudTalkRuntime as n, getNextcloudTalkRuntime as t };
