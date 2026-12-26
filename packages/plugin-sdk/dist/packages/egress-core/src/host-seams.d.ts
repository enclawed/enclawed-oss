export type CoverTrafficMessage = {
    to: string;
    content: string;
    channel?: string;
    /**
     * A padding action from the action batcher instead of a channel message:
     * a side-effect-free HTTP request whose response is discarded. Only safe
     * methods are ever emitted.
     */
    action?: {
        type: "http";
        method: string;
        url: string;
    };
};
/** Host-provided model completion: (fixed system prompt, user text) -> text. */
export type LlmCompleter = (system: string, user: string) => Promise<string>;
/**
 * Host injects an outbound emitter so the cover-traffic extension can send
 * dummy messages. Without it, cover traffic runs in schedule-only mode.
 */
export declare function setOutboundEmitter(emitter: (msg: CoverTrafficMessage) => Promise<void>): void;
/** Whether a host outbound emitter is available for cover traffic. */
export declare function hasOutboundEmitter(): boolean;
/** Emit one cover-traffic message; returns false if no emitter is installed. */
export declare function emitOutbound(msg: CoverTrafficMessage): Promise<boolean>;
/**
 * Host injects a model-completion function so the LLM-scrambler extension can
 * rephrase outbound text. The extension supplies its own fixed system prompt;
 * the host only supplies the model transport. Without an injected completer
 * the LLM scrambler is inert (pass-through).
 */
export declare function setLlmCompleter(completer: LlmCompleter): void;
/** Whether a host LLM completer is available for the LLM scrambler. */
export declare function hasLlmCompleter(): boolean;
/**
 * Run a model completion through the host-injected completer. Returns null if
 * no completer is installed. Errors from the completer (including its
 * timeout) propagate to the caller; the LLM-scrambler stage catches them and,
 * in enforce mode, blocks the payload instead of passing it unscrambled.
 */
export declare function llmComplete(system: string, user: string): Promise<string | null>;
/** Test-only: clear injected seams. */
export declare function resetEgressHostSeams(): void;
