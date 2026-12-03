import http2 from "node:http2";
import type { ResolvedDestination } from "./plan.js";
import { type InFlightCall, type RelayCore } from "./relay-types.js";
export type Allowed = (dest: ResolvedDestination, protocol: "http/1.1" | "h2", where: {
    method: string;
    path: string;
}, status: number | undefined, call: InFlightCall | null) => void;
/** Length-prefixed gRPC messages from a byte stream. */
export declare function createGrpcParser(max?: number): {
    push(chunk: Buffer): {
        messages: Array<{
            compressed: boolean;
            payload: Buffer;
        }>;
        error: string | null;
    };
    /** Bytes of an unfinished message at the end of the stream. */
    pending: () => number;
};
export declare function grpcFrame(compressed: boolean, payload: Buffer): Buffer;
export declare function createH2Relay(core: RelayCore, allowed: Allowed): {
    handleH2: (dest: ResolvedDestination, stream: http2.ServerHttp2Stream, hdrs: http2.IncomingHttpHeaders, rawHeaders: string[]) => Promise<void>;
    close(): void;
};
