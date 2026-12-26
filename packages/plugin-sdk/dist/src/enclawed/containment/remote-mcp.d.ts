export type RemoteRefusalCode = "remote-url-invalid" | "remote-scheme-refused" | "oauth-endpoint-not-https" | "oauth-endpoint-cross-site" | "oauth-metadata-invalid" | "oauth-pkce-unsupported" | "oauth-required" | "sse-endpoint-cross-origin" | "redirect-refused" | "remote-http-error" | "remote-protocol-error" | "remote-response-too-large";
export declare class RemoteMcpError extends Error {
    readonly code: RemoteRefusalCode;
    name: string;
    constructor(code: RemoteRefusalCode, message: string);
}
/** The registrable domain (eTLD+1) of a DNS name; null for a public suffix itself. */
export declare function registrableDomain(hostname: string): string | null;
/** Same site: the same IP address, or the same (non-null) registrable domain. */
export declare function sameSite(a: string, b: string): boolean;
/** The admitted server URL: https (http only on the loopback), no credentials. */
export declare function checkServerUrl(raw: string): URL;
/**
 * The OAuth origin rule for one endpoint taken from metadata. `extraOrigins`:
 * https origins the admission record names (an authorization server on
 * another site, declared by the operator).
 */
export declare function checkOAuthEndpoint(server: URL, field: string, raw: unknown, extraOrigins?: readonly string[]): URL;
export type AuthorizationEndpoints = Readonly<{
    issuer: string;
    authorizationEndpoint: string;
    tokenEndpoint: string;
    registrationEndpoint: string | null;
}>;
/** Validate authorization-server metadata (RFC 8414) against the admitted server. */
export declare function validateAuthorizationMetadata(server: URL, meta: unknown, expectedIssuer: string | null, extraOrigins?: readonly string[]): AuthorizationEndpoints;
export type RemoteConnect = (host: string, port: number) => {
    host: string;
    port: number;
    ca?: string | Buffer;
};
export type RemoteMcpOptions = Readonly<{
    /** The server URL the admission record names. */
    url: string;
    /** Authorization-server origins (https) on another site, named in the admission record. */
    authorizationOrigins?: readonly string[];
    /** "streamable-http" (default) or the older "sse" transport. */
    transport?: "streamable-http" | "sse";
    /** Where to connect for a host (tests: a local stand-in) and the trust to use. */
    connect?: RemoteConnect;
    timeoutMs?: number;
    clientInfo?: Readonly<{
        name: string;
        version: string;
    }>;
    /**
     * Extra headers (the session's own authorization, a tenant header), asked
     * for on every request to the admitted server and only there: the POSTs
     * and the SSE stream, never the metadata, token or registration endpoints,
     * and never after a redirect (redirects are not followed).
     */
    requestHeaders?: () => Readonly<Record<string, string>>;
}>;
/** The caller's headers, validated; anything else throws remote-protocol-error. */
export declare function validRequestHeaders(h: unknown): Record<string, string>;
export declare function createRemoteMcpClient(opts: RemoteMcpOptions): {
    server: string;
    /** Open the session (initialize + initialized). */
    initialize(): Promise<unknown>;
    request: (method: string, params: unknown) => Promise<unknown>;
    listTools: () => Promise<unknown>;
    callTool: (name: string, args: unknown) => Promise<unknown>;
    discoverAuthorization: () => Promise<Readonly<{
        issuer: string;
        authorizationEndpoint: string;
        tokenEndpoint: string;
        registrationEndpoint: string | null;
    }>>;
    /**
     * The URL to show the user for authorization (never opened or run here),
     * with PKCE S256. Keep `verifier` for exchangeCode.
     */
    authorizationUrl(endpoints: AuthorizationEndpoints, p: {
        clientId: string;
        redirectUri: string;
        scope?: string;
    }): {
        url: string;
        verifier: string;
        state: string;
    };
    /** Exchange an authorization code at the (checked) token endpoint; keeps the access token for this server. */
    exchangeCode(endpoints: AuthorizationEndpoints, p: {
        clientId: string;
        redirectUri: string;
        code: string;
        verifier: string;
    }): Promise<void>;
    close(): void;
};
export type RemoteMcpClient = ReturnType<typeof createRemoteMcpClient>;
