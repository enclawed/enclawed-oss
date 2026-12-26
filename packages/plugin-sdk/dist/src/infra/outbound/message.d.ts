import type { ChannelOutboundAdapter, ChannelOutboundObservedPoll } from "../../channels/plugins/types.adapters.js";
import type { EnclawedConfig } from "../../config/types.enclawed.js";
import { type GatewayClientMode, type GatewayClientName } from "../../utils/message-channel.js";
import { type OutboundDeliveryResult, type OutboundSendDeps, type PlannedOutboundDelivery } from "./deliver.js";
import type { OutboundMirror } from "./mirror.js";
export type MessageGatewayOptions = {
    url?: string;
    token?: string;
    timeoutMs?: number;
    clientName?: GatewayClientName;
    clientDisplayName?: string;
    mode?: GatewayClientMode;
};
type MessageSendParams = {
    to: string;
    content: string;
    /** Active agent id for per-agent outbound media root scoping. */
    agentId?: string;
    /** Originating session key used for requester-scoped outbound media policy. */
    requesterSessionKey?: string;
    /** Originating account id used for requester-scoped outbound media policy. */
    requesterAccountId?: string;
    /** Originating sender id used for sender-scoped outbound media policy. */
    requesterSenderId?: string;
    /** Originating sender display name for name-keyed sender policy matching. */
    requesterSenderName?: string;
    /** Originating sender username for username-keyed sender policy matching. */
    requesterSenderUsername?: string;
    /** Originating sender E.164 phone number for e164-keyed sender policy matching. */
    requesterSenderE164?: string;
    channel?: string;
    mediaUrl?: string;
    mediaUrls?: string[];
    gifPlayback?: boolean;
    forceDocument?: boolean;
    accountId?: string;
    replyToId?: string;
    threadId?: string | number;
    dryRun?: boolean;
    bestEffort?: boolean;
    deps?: OutboundSendDeps;
    cfg?: EnclawedConfig;
    gateway?: MessageGatewayOptions;
    idempotencyKey?: string;
    mirror?: OutboundMirror;
    abortSignal?: AbortSignal;
    silent?: boolean;
};
export type MessageSendResult = {
    channel: string;
    to: string;
    via: "direct" | "gateway";
    mediaUrl: string | null;
    mediaUrls?: string[];
    result?: OutboundDeliveryResult | {
        messageId: string;
    };
    dryRun?: boolean;
};
type MessagePollParams = {
    to: string;
    question: string;
    options: string[];
    maxSelections?: number;
    durationSeconds?: number;
    durationHours?: number;
    channel?: string;
    accountId?: string;
    threadId?: string;
    silent?: boolean;
    isAnonymous?: boolean;
    dryRun?: boolean;
    cfg?: EnclawedConfig;
    gateway?: MessageGatewayOptions;
    idempotencyKey?: string;
};
export type MessagePollResult = {
    channel: string;
    to: string;
    question: string;
    options: string[];
    maxSelections: number;
    durationSeconds: number | null;
    durationHours: number | null;
    via: "gateway";
    result?: {
        messageId: string;
        toJid?: string;
        channelId?: string;
        conversationId?: string;
        pollId?: string;
    };
    dryRun?: boolean;
};
/**
 * The adapter calls `sendMessage` would make on a direct-delivery channel,
 * without making them (`planOutboundDeliveryCalls`): the same channel,
 * target resolution and payload normalization. Null on a channel that
 * delivers through the gateway's send method (its calls are made there).
 */
export declare function planSendMessageDelivery(params: Pick<MessageSendParams, "to" | "content" | "channel" | "mediaUrl" | "mediaUrls" | "gifPlayback" | "forceDocument" | "accountId" | "replyToId" | "threadId" | "silent"> & {
    cfg: EnclawedConfig;
}): Promise<PlannedOutboundDelivery | null>;
export declare function sendMessage(params: MessageSendParams): Promise<MessageSendResult>;
/**
 * The `sendPoll` call the gateway's poll method would make for `sendPoll`
 * (same target resolution and poll normalization), without making it, or
 * null when the channel has no core poll path or the gateway would refuse
 * the request.
 */
export declare function planSendPoll(params: Omit<MessagePollParams, "dryRun" | "gateway" | "idempotencyKey"> & {
    cfg: EnclawedConfig;
}): Promise<{
    outbound: ChannelOutboundAdapter;
    poll: ChannelOutboundObservedPoll;
} | null>;
export declare function sendPoll(params: MessagePollParams): Promise<MessagePollResult>;
export {};
