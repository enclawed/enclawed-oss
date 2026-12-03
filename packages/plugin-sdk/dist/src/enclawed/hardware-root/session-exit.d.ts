export type SessionClosers = Readonly<{
    /** Close, awaiting the device's acknowledgement. */
    closeAsync: () => Promise<void>;
    /** Close without waiting (idempotent; after closeAsync it does nothing). */
    closeSync: () => void;
}>;
/** Install the exit and signal hooks once per process. */
export declare function installSessionExit(c: SessionClosers, deadlineMs?: number): void;
