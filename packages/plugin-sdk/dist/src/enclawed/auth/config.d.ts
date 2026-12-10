import type { AllowedAuthenticator } from "./webauthn.js";
export type AuthConfig = {
    unlockMinutes: number;
    maxUnlockMinutes: number;
    allowedAuthenticators: AllowedAuthenticator[];
};
export declare class AuthConfigError extends Error {
    constructor(message: string);
}
export declare function defaultAuthConfig(): AuthConfig;
/** Parse the `enclawed.auth` block (undefined = defaults). Throws AuthConfigError. */
export declare function parseAuthConfig(block: unknown): AuthConfig;
/** Read `enclawed.auth` from the resolved enclawed config file. A missing file means defaults. */
export declare function loadAuthConfig(env?: NodeJS.ProcessEnv): AuthConfig;
