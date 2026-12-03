/** Provider key formats: a fixed prefix and a minimum length of key alphabet after it. */
export declare const PROVIDER_TOKENS: readonly Readonly<{
    id: string;
    re: RegExp;
}>[];
/** Every provider key format in a text. */
export declare function providerTokenFindings(text: string): {
    id: string;
    match: string;
}[];
/** Start a decision's content-scan budget (decidePreAction); returns the end function. */
export declare function beginSecretScanBudget(bytes?: number, safetyMs?: number): () => void;
/**
 * Whether a verdict says the content was not read whole (the decision's byte budget, or the
 * machine too busy): not a secret found, never to be remembered either way.
 */
export declare function incompleteSecretVerdict(v: string | null): boolean;
/**
 * Run `fn` with the decision's byte budget lifted (its wall-clock safety net kept): the walk for
 * the files a contained run must not see reads each file whole once, its verdict remembered by
 * the file's identity across decisions.
 */
export declare function withoutSecretByteBudget<T>(fn: () => T): T;
/** Is `v` a stand-in for a secret rather than one (STAND_IN)? */
export declare function standIn(v: string): boolean;
/**
 * Whether a file's first bytes are binary (a program, a library, an archive, a dataset), as
 * binaryWindow reads a window: the walk for a contained run's hidden files hides such a file
 * unread when a busy machine could not finish it (a build reads sources, which are text).
 */
export declare function binaryFileHead(file: string): boolean;
/** Is the text, as a file named `name`, a secret? Returns what kind, or null. */
export declare function secretInText(text: string, name: string, dlp: (text: string) => readonly {
    id: string;
}[], 
/** Decoded content (base64 decoded once) is classified by this same function, not decoded again. */
decoded?: boolean, 
/**
 * The text is a binary window's printable runs: there a line is a fragment of
 * machine code or data (\`thToken=K3t>\`), so only quoted, embedded assignments
 * count, not the line-based ones.
 */
binary?: boolean): string | null;
/**
 * The secret a regular file holds, read whole, or null (not a regular file,
 * empty, larger than the bound, unreadable). `dlp`: the framework's
 * credential formats (credentials.ts credentialFindings).
 */
export declare function secretContentOf(file: string, dlp: (text: string) => readonly {
    id: string;
}[]): string | null;
export declare const SECRET_ASSIGNMENT_PLACEHOLDER = "[secret value removed by Enclawed]";
/**
 * Every credential-shaped assignment's value in a text replaced, whatever
 * file or program printed it (`aws_secret_access_key = ...` read through a
 * link, a token in a config dump): content, not path, decides.
 */
export declare function redactSecretAssignments(text: string): {
    text: string;
    removed: number;
};
/** The secret-named key a text (a file named `name`) assigns a real value to, or null. */
export declare function secretAssignmentIn(text: string, name?: string): string | null;
/** A credential-valued assignment embedded in a line (JSON, a notebook cell), or null. */
export declare function embeddedSecretAssignmentIn(text: string): string | null;
