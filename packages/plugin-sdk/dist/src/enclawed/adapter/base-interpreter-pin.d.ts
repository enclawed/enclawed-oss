export type BaseInterpreterPin = Readonly<{
    /** The interpreter binary's real path. */
    interpreter: string;
    sha256: string;
    /** The binary's identity when hashed. */
    identity: string;
    /** The standard library directory (<prefix>/lib/pythonX.Y), real path. */
    stdlib: string;
    /** SHA-256 over every stdlib entry's path, kind, mode and content hash. */
    stdlibDigest: string;
    /** SHA-256 over every stdlib entry's path and identity when digested. */
    stdlibIdentity: string;
}>;
/** The base interpreter and its version a virtual environment's pyvenv.cfg names, or null. */
export declare function venvBaseInterpreter(venvDir: string): {
    interpreter: string;
    version: readonly [number, number];
} | null;
/** Pin `interpreter` (a real path) and its standard library as they are now. */
export declare function buildBaseInterpreterPin(interpreter: string, version: readonly [number, number]): BaseInterpreterPin;
/** Why the interpreter or its standard library no longer hold what `pin` recorded, or null. */
export declare function baseInterpreterPinMismatch(pin: BaseInterpreterPin): string | null;
/** A pin as stored in the trust record file (a string value), and back. */
export declare function encodeBasePin(pin: BaseInterpreterPin): string;
export declare function decodeBasePin(text: string | null): BaseInterpreterPin | null;
/** The trust record key a base interpreter's pin is kept under. */
export declare const basePinKey: (interpreter: string) => string;
/** Admit `program` (a real path) whose pin was just verified. */
export declare function admitPinnedInterpreter(program: string): void;
/** Was `program` admitted by its pin and is it still the file it was then? */
export declare function isAdmittedInterpreter(program: string): boolean;
/** Forget every admitted interpreter: each decision checks the pins it relies on again. */
export declare function clearAdmittedInterpreters(): void;
