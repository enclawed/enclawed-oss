import net from "node:net";
import { type ResolvedDestination } from "./plan.js";
import { type RelayCore } from "./relay-types.js";
export type ClientHelloVerdict = Readonly<{
    state: "need-more";
}> | Readonly<{
    state: "not-tls";
}> | Readonly<{
    state: "hello";
    serverName: string | null;
    ech: boolean;
    length: number;
}> | Readonly<{
    state: "malformed";
    why: string;
}>;
/** Read a TLS ClientHello from the start of `buf` (possibly spread over several records). */
export declare function readClientHello(buf: Buffer): ClientHelloVerdict;
export declare function serveOpaque(core: RelayCore, sock: net.Socket, dest: ResolvedDestination): void;
