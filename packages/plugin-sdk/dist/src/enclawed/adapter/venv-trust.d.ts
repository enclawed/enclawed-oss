import { type BaseInterpreterPin } from "./base-interpreter-pin.js";
/** The recorded fingerprints of trusted virtual environments (by the environment's real path). */
export interface VenvTrustStore {
    trusted(dir: string): string | null;
    trust(dir: string, fingerprint: string): void;
    /** The content pin of a base interpreter that is not a system program (./base-interpreter-pin.ts), or null. */
    basePin?(interpreter: string): BaseInterpreterPin | null;
    trustBase?(pin: BaseInterpreterPin): void;
    /**
     * What a call found to trust if a person approves it (environments and
     * their fingerprints then, base interpreters and their pins then), kept
     * until the call's completion says whether the person approved it: the
     * decision and the completion may run in different processes.
     */
    notePending?(callId: string, data: string): void;
    takePending?(callId: string): string | null;
}
export declare function memoryVenvTrustStore(): VenvTrustStore;
/** The store's file in Enclawed's state directory (the script container's and the engine's). */
export declare function venvTrustFile(stateDir: string): string;
/** A store in a file of Enclawed's own state (never in a project). */
export declare function fileVenvTrustStore(file: string): VenvTrustStore;
/** Record a fingerprint in the store file (atomically). */
export declare function recordVenvTrust(file: string, dir: string, fingerprint: string): void;
/** Forget an environment's trust (a contained run changed its packages anyway). */
export declare function revokeVenvTrust(file: string, dir: string): void;
/**
 * The fingerprint of a virtual environment `dir`: its pyvenv.cfg and every
 * entry below its lib* (site-packages, its .pth files and dist-info entry
 * points included), bin, Scripts and include directories, less bytecode
 * cache directories (__pycache__); every entry by its identity, size and
 * modification and change times. null: it could not
 * be read whole.
 */
export declare function venvFingerprint(dir: string): string | null;
