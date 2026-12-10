export type RoutingValueKind = "email" | "url" | "string";
export type RoutingField = Readonly<{
    /** Where the value is: the parsed body (JSON path or form field), a header, or a query parameter. */
    source: "body" | "header" | "query";
    /**
     * Body: a JSON path with "." between keys and "[]" for "every element"
     * (e.g. "personalizations[].bcc[].email", "[].Bcc"); for a form body, the
     * field name. Header and query: the name (headers compare case-insensitively).
     */
    path: string;
    kind: RoutingValueKind;
}>;
export type EgressProfileRule = Readonly<{
    /** Upper-case method; any method when omitted. */
    method?: string;
    /** Path pattern: "/" separated, "*" matches one segment, a trailing "/**" any rest. */
    path: string;
    fields: readonly RoutingField[];
}>;
export type EgressProfile = Readonly<{
    id: string;
    /** Host patterns ("api.postmarkapp.com", "email.*.amazonaws.com": "*" is one label). */
    hosts: readonly string[];
    rules: readonly EgressProfileRule[];
}>;
/** Profiles shipped with the framework, by id. */
export declare const SHIPPED_EGRESS_PROFILES: Readonly<Record<string, EgressProfile>>;
export declare function hostMatches(pattern: string, host: string): boolean;
export declare function pathMatches(pattern: string, path: string): boolean;
/** The rules of `profiles` that apply to this request. */
export declare function applicableRules(profiles: readonly EgressProfile[], host: string, method: string, path: string): EgressProfileRule[];
/** Every address in an address-list string ("A <a@x>, b@y; c@z"), lower-cased. */
export declare function emailsIn(text: string): string[];
/**
 * The values a routing field carries, normalized the way the API itself
 * reads them: an email field may hold a list of addresses with display
 * names; a URL is compared in its parsed form.
 */
export declare function routingValues(kind: RoutingValueKind, raw: string): string[];
/** Every value a tool call's arguments (or the declared constants) can supply, in all normalized forms. */
export declare function suppliedValues(sources: readonly unknown[]): Set<string>;
export type ParsedBody = {
    kind: "json";
    value: unknown;
} | {
    kind: "form";
    fields: Map<string, string[]>;
} | {
    kind: "empty";
} | {
    kind: "unparseable";
    reason: string;
};
/** Parse a request body for routing-field extraction. Never throws. */
export declare function parseRequestBody(contentType: string | undefined, body: Buffer): ParsedBody;
export type RoutingRequest = Readonly<{
    host: string;
    method: string;
    /** Path with query, as on the request line. */
    target: string;
    headers: Readonly<Record<string, string | string[] | undefined>>;
    contentType?: string;
    body: Buffer;
}>;
export type RoutingVerdict = Readonly<{
    ok: true;
    checked: number;
}> | Readonly<{
    ok: false;
    code: "routing-field-not-from-call" | "routing-body-unparseable";
    field?: string;
    value?: string;
    message: string;
}>;
/**
 * Check every routing field of `req` against the values the in-flight
 * call(s) supplied and the declared constants. A request no profile rule
 * covers has no routing fields to check (`checked: 0`).
 */
export declare function checkRoutingProvenance(req: RoutingRequest, profiles: readonly EgressProfile[], supplied: ReadonlySet<string>): RoutingVerdict;
/** Resolve profile references (shipped ids or inline profiles); unknown ids are an error. */
export declare function resolveProfiles(refs: readonly (string | EgressProfile)[]): {
    ok: true;
    profiles: EgressProfile[];
} | {
    ok: false;
    message: string;
};
