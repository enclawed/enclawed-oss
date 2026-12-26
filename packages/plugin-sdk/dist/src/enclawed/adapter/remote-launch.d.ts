import { type EgressRunner } from "@enclawed/egress-core";
import { type RemoteMcpClient, type RemoteMcpOptions } from "../containment/index.js";
import type { McpServerDefinition } from "./contracts.js";
import type { RemoteCredentials } from "./remote-credentials.js";
/** The remote part of a signed admission record. */
export type McpRemoteRecord = Readonly<{
    url: string;
    transport: "streamable-http" | "sse";
    /** https origins on another site the server's OAuth metadata may name. */
    authorizationOrigins?: readonly string[];
    /** OAuth: the client id the service issued (no dynamic registration), and the scope to ask for. */
    oauth?: Readonly<{
        clientId?: string;
        scope?: string;
    }>;
}>;
export type RemoteRefusal = Readonly<{
    ok: false;
    code: string;
    message: string;
}>;
export type RemoteMcpConnection = Readonly<{
    ok: true;
    client: RemoteMcpClient;
    /** tools/call with the body through the egress pipeline first. */
    callTool(call: Readonly<{
        callId: string;
        tool: string;
        arguments: unknown;
    }>): Promise<unknown>;
}> | RemoteRefusal;
/** Is `v` a well-formed remote part of an admission record? */
export declare function isRemoteRecord(v: unknown): v is McpRemoteRecord;
/** The transport a host definition asks for ("http" and "streamable-http" are the same; "sse" is the older one). */
export declare function remoteTransportOf(def: McpServerDefinition): "streamable-http" | "sse" | null;
/** Thrown by callTool when Enclawed's egress pipeline refuses the call body. */
export declare class RemoteCallRefused extends Error {
    readonly code: "egress-pipeline-cancelled" | "egress-pipeline-error";
    name: string;
    constructor(code: "egress-pipeline-cancelled" | "egress-pipeline-error", message: string);
}
/**
 * Connect an admitted remote MCP server through Enclawed's transport, or
 * refuse. `record` is the verified record's remote part.
 */
export declare function connectRemoteMcpServer(def: McpServerDefinition & Readonly<{
    name: string;
}>, record: McpRemoteRecord | null | undefined, o?: Readonly<{
    egressRunner?: EgressRunner | null;
    connect?: RemoteMcpOptions["connect"];
    timeoutMs?: number;
    /** The definition's headers and the stored OAuth token (./remote-auth.ts remoteCredentials). */
    credentials?: RemoteCredentials | null;
}>): RemoteMcpConnection;
/** What a probe of a remote server read: its identity and every tool it lists. */
export type RemoteProbe = Readonly<{
    serverInfo: Readonly<{
        name: string | null;
        version: string | null;
    }>;
    protocolVersion: string | null;
    tools: readonly unknown[];
}>;
/**
 * Read a remote server's identity and tools once, through Enclawed's remote
 * transport with the remote part the operator is about to sign (its URL,
 * transport and authorization origins): what an adapter pins. Throws a
 * RemoteMcpError (closed code) or an Error with the refusal.
 */
export declare function probeRemoteMcpServer(def: McpServerDefinition & Readonly<{
    name: string;
}>, record: McpRemoteRecord, o?: Readonly<{
    connect?: RemoteMcpOptions["connect"];
    timeoutMs?: number;
    credentials?: RemoteCredentials | null;
}>): Promise<RemoteProbe>;
