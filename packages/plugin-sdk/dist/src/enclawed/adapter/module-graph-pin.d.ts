type Identity = Readonly<{
    ino: string;
    size: string;
    mtimeNs: string;
    ctimeNs: string;
}>;
type FilePin = Readonly<{
    sha256: string;
    mode: number;
} & Identity>;
export type ModuleGraphPin = Readonly<{
    kind: "module-graph";
    /** The entry points (real paths): the programs this pin verifies. */
    entries: readonly string[];
    files: Readonly<Record<string, FilePin>>;
    /** Directory (real path) -> its sorted entry names, or null when it did not exist. */
    dirs: Readonly<Record<string, readonly string[] | null>>;
    /** Whole subtrees a computed specifier may load from: root -> relative path -> entry. */
    trees: Readonly<Record<string, Readonly<Record<string, TreeEntry>>>>;
    /** Paths that must still not exist (a computed load would pick them first). */
    absent: readonly string[];
    /** The program refuses every module outside the pin at run time (ModuleGraphPinOptions.runtimeGuard). */
    runtimeGuard: boolean;
    /** Pinned files with a computed specifier (allowed only with runtimeGuard). */
    computedIn: readonly string[];
    /** Every regular file of each entry's own package (absent in pins made before 2.0.7). */
    packageFiles?: Readonly<Record<string, FilePin>>;
    /** Every symbolic link of each entry's own package -> its target. */
    links?: Readonly<Record<string, string>>;
    node?: Readonly<{
        path: string;
        sha256: string;
    } & Identity> | null;
}>;
type TreeEntry = Readonly<({
    kind: "file";
    mode: number;
    sha256: string;
} & Identity) | {
    kind: "link";
    target: string;
} | {
    kind: "dir";
    names: readonly string[];
}>;
export type ModuleGraphPinOptions = Readonly<{
    /** The node binary the entries run with (a real path), pinned when it is not a system program. */
    node?: Readonly<{
        path: string;
        sha256: string;
    } & Identity> | null;
    /** Subtrees a computed specifier may load from, pinned whole. */
    extraRoots?: readonly string[];
    /**
     * The adapter's account of a file of its own that loads a module by a
     * computed name: the files it loads (graph entries from then on) and the
     * paths whose existence would change what it loads (they must stay absent).
     * Keyed by the file's path; the file itself is pinned with the rest, so the
     * account holds while its bytes do.
     */
    computed?: Readonly<Record<string, Readonly<{
        loads: readonly string[];
        absent?: readonly string[];
    }>>>;
    /**
     * The program refuses, at run time, every module outside this pin (its
     * entry installs a load guard first: node:module registerHooks over
     * resolve and load, for import and require alike, reading this pin). Then a
     * computed specifier the builder cannot follow is allowed: it can load only
     * a pinned file or nothing. Without it, such a specifier fails the build.
     */
    runtimeGuard?: boolean;
    /** More files the program loads (for instance a traced load set), pinned with the graph. */
    files?: readonly string[];
    /**
     * With runtimeGuard only: false leaves out what is reachable only through
     * import("literal") (code loaded only when it runs); the guard refuses such
     * a module at run time unless `files` lists it, so the program fails
     * closed rather than load an unpinned file. Default true.
     */
    followLazy?: boolean;
}>;
/**
 * Build the pin of everything the entry points can load. Throws when a file
 * outside every extra root has a computed specifier the adapter did not
 * account for (computed) and the program has no runtime guard.
 */
export declare function buildModuleGraphPin(entries: readonly string[], o?: ModuleGraphPinOptions): ModuleGraphPin;
/** Why what the program can load is no longer what `pin` recorded, or null. */
export declare function moduleGraphPinMismatch(pin: ModuleGraphPin): string | null;
/** Is `p` a module-graph pin (not a whole-tree one)? */
export declare function isModuleGraphPin(p: object): p is ModuleGraphPin;
/** Is the file (a real path) one the pin lets the program load? */
export declare function moduleGraphPinAllows(pin: ModuleGraphPin, file: string): boolean;
/**
 * The runtime guard a pinned program's entry installs before it loads
 * anything else (ModuleGraphPinOptions.runtimeGuard): node:module
 * registerHooks over resolve and load, for import and require alike. A module
 * that is not node's own and not a file the pin allows (by its real path) is
 * refused; so is any non-file URL (data:, http:). A native addon
 * (process.dlopen) or WebAssembly bytes not in the pin are refused too.
 * Throws when this node has no registerHooks (the program must not run
 * unguarded).
 *
 * The entry must load the rest of the program only after this returns (a
 * dynamic import): a static import is resolved before the entry's own code
 * runs.
 */
export declare function installModuleLoadGuard(pin: ModuleGraphPin): Promise<void>;
export {};
