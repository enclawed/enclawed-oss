import { type SpawnSyncOptions, type SpawnSyncReturns } from "node:child_process";
export type Fido2DeviceInfo = {
    path: string;
    description: string;
    options: Map<string, boolean>;
    aaguid: string | null;
    algorithms: string[];
    versions: string[];
};
export type UvMode = "pin" | "builtin";
export type MadeCredential = {
    clientDataHash: Uint8Array;
    rpId: string;
    fmt: string;
    /** Raw authenticator data (libfido2 prints it CBOR-wrapped; unwrapped here). */
    authDataCbor: Uint8Array;
    credentialId: Uint8Array;
    sig: Uint8Array;
    x5c: Uint8Array[];
};
export type GotAssertion = {
    clientDataHash: Uint8Array;
    rpId: string;
    authDataCbor: Uint8Array;
    sig: Uint8Array;
};
export type TransportErrorCode = "tools-missing" | "no-device" | "platform-authenticator" | "no-user-verification" | "unsupported-algorithm" | "ceremony-failed" | "bad-output";
export declare class TransportError extends Error {
    readonly code: TransportErrorCode;
    constructor(code: TransportErrorCode, message: string);
}
/** The authenticator link the gate uses; libfido2 in production, injectable for tests. */
export interface Fido2Transport {
    listDevices(): Fido2DeviceInfo[];
    makeCredential(p: {
        device: Fido2DeviceInfo;
        clientDataHash: Uint8Array;
        rpId: string;
        userName: string;
        userId: Uint8Array;
        alg: "es256" | "eddsa";
    }): MadeCredential;
    /** Silent probe (UP and UV off): is this credential on this device? No touch, no PIN. */
    hasCredential(p: {
        device: Fido2DeviceInfo;
        rpId: string;
        credentialId: Uint8Array;
    }): boolean;
    getAssertion(p: {
        device: Fido2DeviceInfo;
        clientDataHash: Uint8Array;
        rpId: string;
        credentialId: Uint8Array;
    }): GotAssertion;
}
type Runner = (cmd: string, args: string[], opts: SpawnSyncOptions) => SpawnSyncReturns<string>;
export declare function findTool(name: string, env?: NodeJS.ProcessEnv): string | null;
export declare const INSTALL_HINT = "install libfido2's tools: Debian/Ubuntu `sudo apt install fido2-tools`, Fedora `sudo dnf install fido2-tools`, macOS `brew install libfido2`, Windows: Yubico's libfido2 release (https://developers.yubico.com/libfido2/Releases/)";
/** Parse `fido2-token -L`: "<path>: vendor=..., product=... (<description>)". */
export declare function parseDeviceList(stdout: string): Array<{
    path: string;
    description: string;
}>;
/** Parse `fido2-token -I <dev>` (CTAP authenticatorGetInfo, as libfido2 prints it). */
export declare function parseDeviceInfo(stdout: string): Omit<Fido2DeviceInfo, "path" | "description">;
/** Why a device is refused before any ceremony, or null when it may be used. */
export declare function deviceRefusal(dev: Fido2DeviceInfo): {
    code: TransportErrorCode;
    message: string;
} | null;
export declare function uvModeFor(dev: Fido2DeviceInfo): UvMode;
export declare function createLibfido2Transport(opts?: {
    env?: NodeJS.ProcessEnv;
    run?: Runner;
    timeoutMs?: number;
}): Fido2Transport;
export {};
