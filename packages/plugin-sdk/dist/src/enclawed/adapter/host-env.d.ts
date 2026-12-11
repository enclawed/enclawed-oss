import type { HardwareRootMode } from "../hardware-root/root-mode.js";
import { type EnvClassExtra } from "./env-trust.js";
import { type Flavor } from "./session.js";
/** A credential the host needs, and the hosts it may be sent to. */
export type CredentialHandle = Readonly<{
    name: string;
    destinations: readonly string[];
}>;
/** A handle with its value, for the engine (kept in memory only, never recorded). */
export type BoundCredential = Readonly<{
    name: string;
    value: string;
    destinations: readonly string[];
}>;
/** A credential value shorter than this is not matched in text (too many false matches). */
export declare const MIN_HANDLE_VALUE = 12;
export type HostEnvironment = Readonly<{
    env: Record<string, string>;
    /** Names the shell set that the host does not get (no values). */
    dropped: readonly string[];
    /** Declared names refused because they hold credentials without a handle. */
    refused: readonly string[];
    credentials: readonly BoundCredential[];
    loaderRemoved: readonly string[];
}>;
/**
 * The host's environment. `declared`: the names the host needs, exactly;
 * `declaredPrefixes`: name prefixes it needs (LC_). Throws on a malformed
 * handle (no destinations, or a destination that is not a hostname).
 */
export declare function hostEnvironment(shell: Readonly<Record<string, string | undefined>>, o: {
    declared: readonly string[];
    declaredPrefixes?: readonly string[];
    credentials?: readonly CredentialHandle[];
    extra?: EnvClassExtra;
    hardwareRoot: HardwareRootMode;
    flavor?: Flavor | null;
    forensicWebhook?: string | null;
    loaderGranted?: readonly string[];
}): HostEnvironment;
/** Is `host` one of a handle's destinations (or below one)? */
export declare function destinationAllowed(handle: BoundCredential, host: string | null): boolean;
/** The handles whose value a text carries (values shorter than MIN_HANDLE_VALUE are not matched). */
export declare function handlesIn(text: string, handles: readonly BoundCredential[]): BoundCredential[];
/** The handles a command names by variable ($NAME, ${NAME}, $env:NAME, %NAME%) or carries by value. */
export declare function commandNamesHandle(command: string, handles: readonly BoundCredential[]): BoundCredential | null;
export declare const HANDLE_PLACEHOLDER = "[credential removed by Enclawed]";
/** Remove every handle's value from a string. */
export declare function redactHandles(text: string, handles: readonly BoundCredential[]): {
    text: string;
    removed: number;
};
