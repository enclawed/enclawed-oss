import type { ToolObservation } from "../../agents/tool-replay.js";
import type { ChannelMessageObservation } from "../../channels/plugins/types.public.js";
import { type MessageActionHandoff, type RunMessageActionParams } from "./message-action-runner.js";
/** The batcher's `send` observation shape. */
export type MessageSendObservation = Extract<ToolObservation, {
    type: "send";
}>;
/** Returned for a call that sends nothing; the batcher has nothing to key. */
export declare const MESSAGE_ACTION_SENDS_NOTHING: {
    type: "none";
};
/** Combine one or more channel observations into the batcher's `send` shape. */
export declare function combineChannelObservations(channel: string, observations: readonly ChannelMessageObservation[]): MessageSendObservation | null;
/** The observation of one resolved hand-off, or null when it is not declared. */
export declare function observeMessageActionHandoff(handoff: MessageActionHandoff): Promise<MessageSendObservation | {
    type: "none";
} | null>;
/**
 * The egress observation of a message action, or null when the call sends
 * nothing (dry run) or its channel does not declare what it sends. A call
 * that would fail before sending also gives null (it sends nothing).
 */
export declare function observeMessageAction(input: RunMessageActionParams): Promise<MessageSendObservation | {
    type: "none";
} | null>;
