/** Entries that mark a directory as a build system's own tree (CMake, Ninja, Meson, Cargo). */
export declare const BUILD_TREE_MARKERS: readonly string[];
/** The innermost directory at or above `dir`, inside `projectDir`, that holds a build-tree marker, or null. */
export declare function markedDirOf(projectDir: string, dir: string): string | null;
/**
 * The build tree `abs` (a file) is the output of, or null: the innermost
 * marked directory above it, holding no file git tracks (`tracked(dir)`:
 * whether git tracks anything at or below `dir`), and the file one the build
 * generates (by its directory, name or kind).
 */
export declare function buildOutputTree(projectDir: string, abs: string, tracked: (dir: string) => boolean): string | null;
/** Whether `abs` (below `tree`) is a file the build generates: by its directory, name or kind. */
export declare function isBuildProduct(tree: string, abs: string): boolean;
/** Whether git tracks any file at or below `dir` (fail closed: true when git cannot say). */
export declare function gitTracksBelow(dir: string): boolean;
