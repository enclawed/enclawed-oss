import type { BoundCredential } from "./host-env.js";
export type RemoteCredentials = Readonly<{
    /** The admitted server's origin: these headers go nowhere else. */
    origin: string;
    /** The headers for the next request to the server (the requestHeaders seam). */
    headers(): Readonly<Record<string, string>>;
    /** Refresh an expired or refused access token; false when it cannot be. */
    refresh(force?: boolean): Promise<boolean>;
    /** Secret values, for removal from results (bound to the server's host). */
    handles(): readonly BoundCredential[];
}>;
