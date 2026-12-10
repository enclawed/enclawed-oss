import { t as createPluginRuntimeStore } from "./runtime-store-Cxv0IZcw.js";
import "./channel-policy-CKjr8uwB.js";
import "./channel-reply-pipeline-RtwoUhif.js";
import "./outbound-media-bn1rPDcn.js";
import "./ssrf-runtime-BYabTPUe.js";
import "./media-runtime-By8wWFBm.js";
import "./channel-config-primitives-BDkkPM3m.js";
import "./channel-actions-C3j7J2im.js";
import "./channel-feedback-BFAgW3hx.js";
import "./channel-inbound-DSsogi5U.js";
import "./channel-lifecycle-DLPKbM0o.js";
import "./channel-pairing-Bg29_ZXb.js";
import "./channel-status-Cez3nvOE.js";
import "./webhook-request-guards-DFYJ0Rlg.js";
import "./webhook-targets-CzP9-mRn.js";
import "./bundled-channel-config-schema-BsrI3gek.js";
//#region extensions/googlechat/src/runtime.ts
const { setRuntime: setGoogleChatRuntime, getRuntime: getGoogleChatRuntime } = createPluginRuntimeStore({
	pluginId: "googlechat",
	errorMessage: "Google Chat runtime not initialized"
});
//#endregion
export { setGoogleChatRuntime as n, getGoogleChatRuntime as t };
