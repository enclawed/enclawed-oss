import type { AgentToolResult } from "@mariozechner/pi-agent-core";
import type { ChannelId, ChannelMessageActionName, ChannelMessageActionObservationContext, ChannelThreadingToolContext } from "../../channels/plugins/types.public.js";
import type { EnclawedConfig } from "../../config/types.enclawed.js";
import { type GatewayClientMode, type GatewayClientName } from "../../utils/message-channel.js";
import type { OutboundSendDeps } from "./deliver.js";
import type { MessagePollResult, MessageSendResult } from "./message.js";
export type MessageActionRunnerGateway = {
    url?: string;
    token?: string;
    timeoutMs?: number;
    clientName: GatewayClientName;
    clientDisplayName?: string;
    mode: GatewayClientMode;
};
export type RunMessageActionParams = {
    cfg: EnclawedConfig;
    action: ChannelMessageActionName;
    params: Record<string, unknown>;
    defaultAccountId?: string;
    requesterAccountId?: string | null;
    requesterSenderId?: string | null;
    requesterSenderName?: string | null;
    requesterSenderUsername?: string | null;
    requesterSenderE164?: string | null;
    senderIsOwner?: boolean;
    sessionId?: string;
    toolContext?: ChannelThreadingToolContext;
    gateway?: MessageActionRunnerGateway;
    deps?: OutboundSendDeps;
    sessionKey?: string;
    agentId?: string;
    sandboxRoot?: string;
    dryRun?: boolean;
    abortSignal?: AbortSignal;
};
export type MessageActionRunResult = {
    kind: "send";
    channel: ChannelId;
    action: "send";
    to: string;
    handledBy: "plugin" | "core";
    payload: unknown;
    toolResult?: AgentToolResult<unknown>;
    sendResult?: MessageSendResult;
    dryRun: boolean;
} | {
    kind: "broadcast";
    channel: ChannelId;
    action: "broadcast";
    handledBy: "core" | "dry-run";
    payload: {
        results: Array<{
            channel: ChannelId;
            to: string;
            ok: boolean;
            error?: string;
            result?: MessageSendResult;
        }>;
    };
    dryRun: boolean;
} | {
    kind: "poll";
    channel: ChannelId;
    action: "poll";
    to: string;
    handledBy: "plugin" | "core";
    payload: unknown;
    toolResult?: AgentToolResult<unknown>;
    pollResult?: MessagePollResult;
    dryRun: boolean;
} | {
    kind: "action";
    channel: ChannelId;
    action: Exclude<ChannelMessageActionName, "send" | "poll">;
    handledBy: "plugin" | "dry-run";
    payload: unknown;
    toolResult?: AgentToolResult<unknown>;
    dryRun: boolean;
};
export declare function getToolResult(result: MessageActionRunResult): AgentToolResult<unknown> | undefined;
/** The shared poll model the core poll path sends (no channel poll handler). */
declare function buildCorePoll(params: Record<string, unknown>, to: string, resolvedThreadId: string | undefined): {
    to: string;
    question: string;
    options: string[];
    maxSelections: number;
    durationHours: number | undefined;
    threadId: string | undefined;
};
export declare function runMessageAction(input: RunMessageActionParams): Promise<MessageActionRunResult>;
/** Where a message action's arguments are handed to a channel, and what is handed over. */
export type MessageActionHandoff = 
/** The call sends nothing (dry run). */
{
    kind: "none";
}
/** Several sends with per-target outcomes (`broadcast`); not described here. */
 | {
    kind: "broadcast";
}
/** The channel plugin's `handleAction` receives `ctx` (locally or on the gateway). */
 | {
    kind: "plugin";
    channel: ChannelId;
    ctx: ChannelMessageActionObservationContext;
}
/** The core send path (`sendMessage`) with these arguments. */
 | {
    kind: "core-send";
    channel: ChannelId;
    cfg: EnclawedConfig;
    send: {
        to: string;
        content: string;
        mediaUrl?: string;
        mediaUrls?: string[];
        gifPlayback: boolean;
        forceDocument: boolean;
        accountId?: string;
        replyToId?: string;
        threadId?: string;
        silent?: boolean;
    };
}
/** The core poll path (`sendPoll`) with these arguments. */
 | {
    kind: "core-poll";
    channel: ChannelId;
    cfg: EnclawedConfig;
    poll: ReturnType<typeof buildCorePoll> & {
        accountId?: string;
        silent?: boolean;
    };
};
/**
 * What `runMessageAction` would hand to a channel for `input`, resolved by
 * the same code and without sending anything: the egress observation of a
 * message tool call is built from it (`message-action-observation.ts`).
 * Throws where the run would throw before sending.
 */
export declare function resolveMessageActionHandoff(input: RunMessageActionParams): Promise<MessageActionHandoff>;
export {};
