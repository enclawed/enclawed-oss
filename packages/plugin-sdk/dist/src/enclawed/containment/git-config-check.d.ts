export type ConfigEntry = Readonly<{
    key: string;
    value: string | null;
}>;
/** Entries of a config file, read by git itself without following includes. */
export declare function readConfigEntries(top: string, file: string): ConfigEntry[];
/** A remote URL that git reaches without a helper program of the URL's choosing. */
export declare function plainUrl(v: string): boolean;
/** Why `e` lets git run or load something, or null for a plain setting. */
export declare function executionCapable(e: ConfigEntry): string | null;
/** Entries of `after` not in `before` (a multiset difference) that are execution-capable. */
export declare function introducedExecution(before: readonly ConfigEntry[], after: readonly ConfigEntry[]): Array<{
    entry: ConfigEntry;
    why: string;
}>;
