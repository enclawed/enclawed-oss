type Json = null | boolean | number | string | Json[] | Map<string, Json>;
/** Strict JSON: one value, objects as Maps, null on any duplicate key or syntax error. */
export declare function parseStrictJson(text: string): Json | undefined;
/**
 * Whether writing `after` over `before` (null: no file yet) changes only what
 * starts nothing. False when either is not one strict JSON object.
 */
export declare function inertPackageJsonChange(before: string | null, after: string | null): boolean;
export {};
