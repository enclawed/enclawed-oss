export declare const PASSKEY_RP_ID = "localhost";
export type LoopbackCeremonyRequest = {
    kind: "create";
    challenge: Uint8Array;
    userId: Uint8Array;
    userName: string;
    excludeCredentialIds: readonly Uint8Array[];
    /** What the person is approving, shown on the page. */
    title: string;
} | {
    kind: "get";
    challenge: Uint8Array;
    allowCredentialIds: readonly Uint8Array[];
    title: string;
};
export type LoopbackCeremonyResult = {
    kind: "create" | "get";
    /** The exact origin of the page that ran the ceremony (http://localhost:<port>). */
    origin: string;
    credentialId: Uint8Array;
    clientDataJSON: Uint8Array;
    attestationObject?: Uint8Array;
    authenticatorData?: Uint8Array;
    signature?: Uint8Array;
};
export type CeremonyErrorCode = "timeout" | "cancelled" | "bad-result" | "closed";
export declare class CeremonyError extends Error {
    readonly code: CeremonyErrorCode;
    constructor(code: CeremonyErrorCode, message: string);
}
export type LoopbackServer = {
    /** The page to open: http://localhost:<port>/<token>. */
    url: string;
    origin: string;
    port: number;
    result: Promise<LoopbackCeremonyResult>;
    close(): void;
};
/** Exactly http://localhost:<port> with a port in 1..65535 (no path, no default-port forms). */
export declare function isLoopbackOrigin(origin: string): boolean;
/** Parse the page's POST body into a ceremony result for `kind`. */
export declare function parseCeremonyPost(body: string, kind: "create" | "get", origin: string): LoopbackCeremonyResult;
/** The ceremony page. Options travel as JSON in a data block; the script runs under a CSP nonce. */
export declare function ceremonyPage(req: LoopbackCeremonyRequest, nonce: string, timeoutMs: number): string;
export type RequestFacts = {
    remoteAddress: string | undefined;
    method: string | undefined;
    url: string | undefined;
    host: string | undefined;
    origin: string | undefined;
    secFetchSite: string | undefined;
    contentType: string | undefined;
};
export type RequestDecision = {
    action: "drop";
} | {
    action: "deny";
    status: 403 | 404;
} | {
    action: "page";
} | {
    action: "accept-post";
};
/**
 * What the one-time server does with a request, given its state: a
 * non-loopback peer is dropped; a foreign Host, a cross-site fetch, a
 * second page load, a POST before the page or after the answer, a POST
 * with another Origin or another content type are refused.
 */
export declare function decideRequest(r: RequestFacts, state: {
    path: string;
    host: string;
    origin: string;
    served: boolean;
    posted: boolean;
}): RequestDecision;
/**
 * Start the one-time page for one ceremony. Resolves once listening; the
 * ceremony's answer (or its failure) arrives on `result`.
 */
export declare function startLoopbackCeremony(req: LoopbackCeremonyRequest, opts: {
    timeoutMs: number;
}): Promise<LoopbackServer>;
