import http from "node:http";
import type net from "node:net";
import type { ResolvedDestination } from "./plan.js";
import { type RelayCore } from "./relay-types.js";
/** One frame, as sent by a client (masked) or by this relay to a client (unmasked). */
export declare function encodeFrame(opcode: number, payload: Buffer, mask: boolean): Buffer;
export type WsMessage = Readonly<{
    opcode: number;
    payload: Buffer;
}>;
/**
 * Incremental parser of client frames. Yields complete messages (data
 * messages reassembled from fragments, control frames as they come) or a
 * protocol error. Fail closed: unmasked frames, reserved bits (no
 * extension is negotiated), reserved opcodes, bad control frames and
 * oversize messages are errors.
 */
export declare function createClientFrameParser(max?: number): {
    push(chunk: Buffer): {
        messages: WsMessage[];
        error: string | null;
    };
};
export declare function serveWebSocket(core: RelayCore, dest: ResolvedDestination, req: http.IncomingMessage, client: net.Socket, head: Buffer): void;
