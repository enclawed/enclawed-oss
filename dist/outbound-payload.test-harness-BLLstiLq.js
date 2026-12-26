import { n as vi } from "./test.DNmyFkvJ-BJBCF7n7.js";
import { r as primeChannelOutboundSendMock } from "./inbound-testkit-BKXvyv-R.js";
import "./channel-contract-testing-DZDtIzZk.js";
import { t as slackOutbound } from "./outbound-adapter-B66qW1ha.js";
//#region extensions/slack/src/outbound-payload.test-harness.ts
function createSlackOutboundPayloadHarness(params) {
	const sendSlack = vi.fn();
	primeChannelOutboundSendMock(sendSlack, {
		messageId: "sl-1",
		channelId: "C12345",
		ts: "1234.5678"
	}, params.sendResults);
	const ctx = {
		cfg: {},
		to: "C12345",
		text: "",
		payload: params.payload,
		deps: { sendSlack }
	};
	return {
		run: async () => await slackOutbound.sendPayload(ctx),
		sendMock: sendSlack,
		to: ctx.to
	};
}
//#endregion
export { createSlackOutboundPayloadHarness as t };
