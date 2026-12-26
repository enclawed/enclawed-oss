import type { McpContainmentRecord } from "../containment/mcp.js";
import { canonicalJson, describeMcpToolDrift, mcpToolDefinitionDigest, type McpToolDrift } from "../mcp-tool-pins.js";
import type { McpArgumentRole, McpArgumentRoles, McpServerDefinition } from "./contracts.js";
import type { McpProgramImage } from "./mcp-effects.js";
import { type McpCodePin } from "./mcp-package-pins.js";
import type { McpRemoteRecord } from "./remote-launch.js";
export { canonicalJson, mcpToolDefinitionDigest };
/** A host's form of a server or tool name inside its tool prefix. The default: [^a-zA-Z0-9_-] -> "_". */
export type McpNameNormalizer = (name: string) => string;
export declare const defaultMcpNormalizer: McpNameNormalizer;
export type { McpServerDefinition } from "./contracts.js";
/** The digest of a definition: transport, command, arguments, environment, URL and headers. */
export declare function mcpDefinitionDigest(def: McpServerDefinition): string;
/** A server definition the host would start, with what the launcher measured about it. */
export type McpCandidate = Readonly<{
    name: string;
    /** Where it was defined (user, project, a config flag, ...), for the message. */
    scope: string;
    source: string;
    definitionDigest: string;
    /** SHA-256 of the executable a stdio definition runs, as resolved by the launcher; null when none. */
    executableSha256: string | null;
    /** The definition itself: whether it resolves its code at launch is decided from it. */
    definition: McpServerDefinition;
    /** The code the launcher measured: a package runner's package (./mcp-package-pins.ts), or local code (./code-pins.ts measureLocalCode). */
    code?: McpCodePin | null;
    /** The server's working directory and PATH, to find the local code it runs (default: this process's). */
    cwd?: string;
    pathVar?: string;
}>;
/** A verified admission record: what was pinned for a server. */
export type McpAdmissionRecord = Readonly<{
    name: string;
    identity: Readonly<{
        /** "stdio", or the remote transport ("streamable-http" / "sse"; "http" in older records). */
        type?: string | null;
        definitionDigest: string;
        executableSha256?: string | null;
        serverInfo?: Readonly<{
            name: string | null;
            version: string | null;
        }> | null;
    }>;
    /** tool name -> pinned definition digest. */
    tools: Readonly<Record<string, string>>;
    /** The server's code, pinned by content (package runners). */
    code?: McpCodePin | null;
    /** Declared argument roles per tool (./mcp-roles.ts), signed with the record. */
    args?: McpArgumentRoles | null;
    /** What the server may use inside its containment (folders, programs, package tree, env, secrets, destinations), signed with the record. */
    containment?: McpContainmentRecord | null;
    /** A remote server (type http / sse): its URL, transport and the authorization origins it may name, signed with the record. */
    remote?: McpRemoteRecord | null;
    signerKeyId?: string | null;
}>;
/**
 * Where verified admission records come from. The kit's implementation is
 * signedMcpPinStore (./trust.ts). A record that does not verify must not be
 * returned (report it in `broken`).
 */
export type AdmissionRecordSource = Readonly<{
    load(): {
        records: readonly McpAdmissionRecord[];
        broken: readonly {
            name: string;
            reason: string;
        }[];
    };
}>;
export type McpAdmissionOptions = Readonly<{
    /** The host's built-in tool names (compared case-insensitively): an MCP tool named like one shadows it. */
    builtinToolNames: readonly string[];
    normalize?: McpNameNormalizer;
    /** The host's tool-name prefix for a server's tools, from its normalized name (default: mcp__<server>__). */
    prefixOf?: (normalizedServer: string) => string;
    /** Prefixes no admitted server may take (host data: for example the prefix of the host's account connectors). */
    reservedPrefixes?: readonly string[];
}>;
export type McpAdmitted = Readonly<{
    name: string;
    scope: string;
    record: McpAdmissionRecord;
    normalized: string;
    /**
     * The stdio server's program as it started (./mcp-effects.ts
     * loadMcpProgram, captured by the launcher when it starts the server):
     * each call is then decided by the effects the server's code verifiably
     * has for that call. Absent: calls keep the record-based rule.
     */
    program?: McpProgramImage | null;
}>;
export type McpAdmission = Readonly<{
    ok: true;
    admitted: readonly McpAdmitted[];
    skipped: readonly {
        name: string;
        scope: string;
        why: string;
    }[];
}> | Readonly<{
    ok: false;
    message: string;
}>;
/** Decide which candidate servers may start in this session. Pure. */
export declare function admitMcpServers(candidates: readonly McpCandidate[], records: readonly McpAdmissionRecord[], opts: McpAdmissionOptions, broken?: readonly {
    name: string;
    reason: string;
}[]): McpAdmission;
/** Inspect one tool definition: hidden characters, hidden HTML, notice imitations, instructions to the model. Empty when clean. */
export declare function inspectMcpToolDefinition(server: string, tool: unknown): string[];
/** Problems that keep a probed tool set from being pinned: no name, duplicates, shadowing, flagged definitions. */
export declare function mcpToolSetProblems(server: string, tools: readonly unknown[], builtinToolNames: readonly string[], normalize?: McpNameNormalizer): string[];
/** What keeps a verified admission record from starting its server now (a record made before containment or remote admission). */
export type McpRecordProblem = Readonly<{
    name: string;
    code: "mcp-server-not-contained" | "mcp-remote-not-admitted";
    why: string;
}>;
/**
 * Records that verify but can no longer start their server: a local (stdio)
 * server with no signed containment part never starts
 * (mcp-server-not-contained), and a remote one with no signed remote part
 * never connects (mcp-remote-not-admitted). Each must be pinned again. Used
 * by an adapter's migration check; admission and launch refuse them anyway.
 */
export declare function mcpRecordProblems(records: readonly McpAdmissionRecord[]): McpRecordProblem[];
/** Why a server's reported serverInfo is not its pinned one, or null (see McpSession.identityProblem). */
export declare function mcpServerInfoProblem(record: Pick<McpAdmissionRecord, "identity">, info: unknown): string | null;
export type McpCallVerdict = null | Readonly<{
    code: "mcp-server-not-admitted" | "mcp-tool-not-pinned" | "mcp-tool-revoked" | "mcp-connector-not-allowed";
    reason: string;
}>;
/**
 * The session's MCP state: the admitted servers and the tools revoked by
 * drift. Each admitted server is the framework's McpToolPinSet, built from
 * the digests its admission record pinned (McpToolPinSet.fromDigests): a
 * drifted tool stays revoked for the rest of the admission, even if it
 * changes back. Throws when a record's pins are malformed (the session must
 * not start).
 */
export declare class McpSession {
    private readonly servers;
    private readonly connectors;
    private readonly isConnector;
    /**
     * `connectors`: the host's account connectors (no server to pin, reached
     * through the host's own account) that the operator's policy lists, by
     * normalized server and tool name ("*" for every tool of that connector).
     * Any other connector tool is refused (mcp-connector-not-allowed).
     */
    constructor(admitted: readonly McpAdmitted[], o?: Readonly<{
        connectors?: readonly Readonly<{
            server: string;
            tools: readonly string[];
        }>[];
        connectorServer?: (normalized: string) => boolean;
    }>);
    /** The admitted server for a normalized name, if any. */
    server(normalized: string): McpAdmitted | null;
    /** The argument roles the record declared for a tool (both names normalized), or null. */
    roles(server: string, tool: string, normalize?: McpNameNormalizer): Readonly<Record<string, McpArgumentRole>> | null;
    /**
     * A tools/list answer from `server` (normalized name). Returns the drifts
     * that are new; every drifted tool is revoked for the rest of the session.
     * An unknown server's listing revokes nothing (it was never admitted).
     */
    observe(server: string, tools: readonly unknown[]): McpToolDrift[];
    /**
     * The server's `initialize` answer (its serverInfo) against its admission
     * record: a server that reports another name or version than the one
     * pinned is not the server that was admitted. Null when it matches (or the
     * server was never admitted: verdict refuses its calls).
     */
    identityProblem(server: string, info: unknown): string | null;
    /** Revoke every tool of a server (a listing that failed or could not be checked). */
    revokeAll(server: string): McpToolDrift[];
    /** May `tool` of `server` (both normalized, as the host spells them) run? null when it may. */
    verdict(server: string, tool: string, normalize?: McpNameNormalizer): McpCallVerdict;
}
export { describeMcpToolDrift };
export type { McpToolDrift };
