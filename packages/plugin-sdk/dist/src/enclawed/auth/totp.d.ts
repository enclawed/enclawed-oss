export declare const TOTP_STEP_SECONDS = 30;
export declare const TOTP_DIGITS = 6;
/** Steps either side of now that are accepted (clock drift between the phone and this computer). */
export declare const TOTP_WINDOW = 1;
export type TotpFactor = {
    /** Short local id (8 hex), used by `enclawed auth remove <id>`. */
    id: string;
    label: string;
    /** base32, no padding. */
    secret: string;
    enrolledAt: number;
    /** The last time step accepted (each code works once), or null. */
    lastStep: number | null;
    lastUsedAt: number | null;
};
/** What may be shown or recorded about a factor: never its secret. */
export type TotpFactorView = Omit<TotpFactor, "secret">;
export declare function base32Encode(bytes: Uint8Array): string;
export declare function base32Decode(text: string): Uint8Array;
/** The code for one time step (RFC 4226 HOTP with the step as the counter). */
export declare function totpAt(secret: Uint8Array, step: number): string;
export declare const stepOf: (nowMs: number) => number;
/** A new secret (160 bits, base32). */
export declare function newTotpSecret(): string;
/** What an authenticator app scans: otpauth://totp/Enclawed:<account>?secret=…&issuer=Enclawed */
export declare function otpauthUri(o: {
    secret: string;
    account: string;
}): string;
/** The secret in groups of four, easier to type into an app by hand. */
export declare const groupedSecret: (secret: string) => string;
/**
 * The step a code is valid for, within TOTP_WINDOW of now and after
 * `lastStep`, or null. Every candidate is compared in constant time.
 */
export declare function matchTotp(secret: string, code: string, nowMs: number, lastStep: number | null): number | null;
export declare function totpFile(dir: string): string;
/** The enrolled TOTP factors ([] when none). A file that is not ours, or not private, is refused. */
export declare function readTotpFactors(dir: string): TotpFactor[];
export declare function writeTotpFactors(dir: string, factors: TotpFactor[]): void;
export declare const totpView: ({ secret: _s, ...rest }: TotpFactor) => TotpFactorView;
/**
 * Whether this process runs in an SSH session (where a browser on this
 * computer is not the person's): SSH_CONNECTION, SSH_CLIENT or SSH_TTY.
 */
export declare function inSshSession(env?: NodeJS.ProcessEnv): boolean;
/** A QR code of `data` for the terminal (half-height blocks), or null when it cannot be drawn. */
export declare function terminalQr(data: string): Promise<string | null>;
