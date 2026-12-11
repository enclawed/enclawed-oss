type Alias = Readonly<{
    real: string;
    alias: string;
}>;
/**
 * The project's symbolic links whose own path is protected (`isProtected`),
 * each with its real target. `complete` false: the project held more entries
 * than are walked (callers treat a path they cannot place as protected).
 */
export declare function protectedAliasesOf(root: string, isProtected: (abs: string) => boolean): {
    aliases: Alias[];
    complete: boolean;
};
/**
 * The protected name `real` (a real path) is reached as through one of the
 * project's protected links (`conf/settings.json` as `.claude/settings.json`),
 * or null.
 */
export declare function protectedAliasOf(root: string, real: string, isProtected: (abs: string) => boolean): string | null;
export {};
