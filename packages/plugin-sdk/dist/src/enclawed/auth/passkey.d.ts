import { type OpenDeps } from "./browser-open.js";
import { type LoopbackCeremonyRequest, type LoopbackCeremonyResult } from "./loopback-ceremony.js";
/** Runs one ceremony and returns the browser's answer with the page's exact origin. */
export type PasskeyCeremony = (req: LoopbackCeremonyRequest, say: (line: string) => void) => Promise<LoopbackCeremonyResult>;
/** The ceremony cannot run on this computer (no browser can reach the page). */
export declare class PasskeyUnavailableError extends Error {
    readonly code = "passkey-unavailable";
    constructor(message: string);
}
export declare function loopbackPasskeyCeremony(opts?: {
    timeoutMs: number;
    deps?: OpenDeps;
}): PasskeyCeremony;
