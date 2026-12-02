import { t as createPluginRuntimeStore } from "./runtime-store-Cxv0IZcw.js";
import "./channel-policy-CKjr8uwB.js";
import "./inbound-reply-dispatch-CS3Xt9B3.js";
import "./ssrf-runtime-BYabTPUe.js";
import "./channel-pairing-Bg29_ZXb.js";
//#region extensions/nextcloud-talk/src/runtime.ts
const { setRuntime: setNextcloudTalkRuntime, getRuntime: getNextcloudTalkRuntime } = createPluginRuntimeStore({
	pluginId: "nextcloud-talk",
	errorMessage: "Nextcloud Talk runtime not initialized"
});
//#endregion
export { setNextcloudTalkRuntime as n, getNextcloudTalkRuntime as t };
