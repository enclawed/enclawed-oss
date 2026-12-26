/** The niceness of everything the agent causes (inherited by every descendant). */
export declare const AGENT_NICE = 5;
/**
 * Lower this process (and so everything it starts from now on) to at least AGENT_NICE, and its
 * I/O to best-effort priority 7 where ionice exists. Never raises; errors are ignored.
 */
export declare function lowerForAgentWork(): void;
/**
 * Raise this process (the hardware root's owner) to DEVICE_OWNER_NICE when the system grants
 * it; otherwise leave it as it is. Returns the niceness in effect.
 */
export declare function raiseForDeviceWork(): number;
