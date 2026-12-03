export type ExecutableKind = "exec-bit" | "shebang" | "binary" | "script-type" | "build-file" | "tool-config" | "package-entry" | "agent-instructions";
/** A file a test runner or tool loads on its own (TOOL_CONFIG_*). */
export declare function isToolConfigPath(p: string): boolean;
/**
 * The entry modules a package.json names (main, module, browser, bin, and
 * every string target of exports): what `require('./')`, `import` of the
 * package or its command runs. Absolute paths; empty when it names none.
 */
export declare function packageEntries(pkgDir: string, pkgJson: string): string[];
/** Whether `abs` is an entry module of the package.json in its directory or one above it (up to `stop`). */
export declare function isPackageEntry(abs: string, stop?: string | null): boolean;
/** Whether the first bytes are `#!` or an executable format's magic number. */
export declare function runnableHead(head: Buffer | null): "shebang" | "binary" | null;
/** What makes `p` executable content, from its name, its mode and its first bytes; null when nothing does. */
export declare function executableKind(p: string, mode: number | null, head: Buffer | null): ExecutableKind | null;
/** By name, or as a package's entry module (read from its package.json); no content read. */
export declare function executableKindOfPath(abs: string, stop?: string | null): ExecutableKind | null;
/** The executable kind of an existing regular file (lstat and its first bytes); null for anything else. */
export declare function executableKindOfFile(realPath: string): ExecutableKind | null;
