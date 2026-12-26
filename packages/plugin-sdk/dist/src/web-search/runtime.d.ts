import type { EnclawedConfig } from "../config/types.enclawed.js";
import type { PluginWebSearchProviderEntry, WebSearchProviderToolDefinition } from "../plugins/web-provider-types.js";
import type { RuntimeWebSearchMetadata } from "../secrets/runtime-web-tools.types.js";
import type { ResolveWebSearchDefinitionParams, RunWebSearchParams, RunWebSearchResult, RuntimeWebSearchConfig as WebSearchConfig } from "./runtime-types.js";
export type { ListWebSearchProvidersParams, ResolveWebSearchDefinitionParams, RunWebSearchParams, RunWebSearchResult, RuntimeWebSearchConfig, RuntimeWebSearchProviderEntry, RuntimeWebSearchToolDefinition, } from "./runtime-types.js";
declare function resolveSearchConfig(cfg?: EnclawedConfig): WebSearchConfig;
export declare function resolveWebSearchEnabled(params: {
    search?: WebSearchConfig;
    sandboxed?: boolean;
}): boolean;
export declare function isWebSearchProviderConfigured(params: {
    provider: Pick<PluginWebSearchProviderEntry, "credentialPath" | "id" | "envVars" | "getConfiguredCredentialValue" | "getCredentialValue" | "requiresCredential">;
    config?: EnclawedConfig;
}): boolean;
export declare function listWebSearchProviders(params?: {
    config?: EnclawedConfig;
}): PluginWebSearchProviderEntry[];
export declare function listConfiguredWebSearchProviders(params?: {
    config?: EnclawedConfig;
}): PluginWebSearchProviderEntry[];
export declare function resolveWebSearchProviderId(params: {
    search?: WebSearchConfig;
    config?: EnclawedConfig;
    providers?: PluginWebSearchProviderEntry[];
}): string;
export declare function resolveWebSearchDefinition(options?: ResolveWebSearchDefinitionParams): {
    provider: PluginWebSearchProviderEntry;
    definition: WebSearchProviderToolDefinition;
} | null;
declare function resolveWebSearchCandidates(options?: ResolveWebSearchDefinitionParams): PluginWebSearchProviderEntry[];
declare function hasExplicitWebSearchSelection(params: {
    search?: WebSearchConfig;
    runtimeWebSearch?: RuntimeWebSearchMetadata;
    providerId?: string;
    providers?: PluginWebSearchProviderEntry[];
}): boolean;
export declare function runWebSearch(params: RunWebSearchParams): Promise<RunWebSearchResult>;
/** Key of a provider tool definition's own declared observation (see `observeWebSearch`). */
export declare const WEB_SEARCH_OBSERVATION: unique symbol;
type DeclaredRequest = {
    type: "http";
    method: string;
    url: string;
    body?: string;
    read?: boolean;
    client?: string;
};
/**
 * The observation of a web_search call, for the egress action batcher: the
 * request the selected provider sends, as that provider declares it on its
 * tool definition (`WEB_SEARCH_OBSERVATION`: a function from the call's
 * arguments to the request, or null when the call sends nothing). When
 * providers may fall back to one another, the call may send every available
 * provider's request in order, so all of them are part of the observation.
 * Returns `{ type: "none" }` when the call sends no request at all (every
 * provider answers locally or fails before sending), and null when any
 * provider that could be used declares nothing: such a call has no
 * observation and the batcher does not key it.
 */
export declare function observeWebSearch(params: RunWebSearchParams): Promise<(DeclaredRequest & {
    also?: Array<{
        method: string;
        url: string;
        body?: string;
    }>;
}) | {
    type: "none";
} | null>;
export declare const __testing: {
    resolveSearchConfig: typeof resolveSearchConfig;
    resolveSearchProvider: typeof resolveWebSearchProviderId;
    resolveWebSearchProviderId: typeof resolveWebSearchProviderId;
    resolveWebSearchCandidates: typeof resolveWebSearchCandidates;
    hasExplicitWebSearchSelection: typeof hasExplicitWebSearchSelection;
};
