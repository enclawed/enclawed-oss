/** Where the guards live in the view (read-only, on the view's own tmpfs). */
export declare const CODE_GUARD_DIR = "/.enclawed/code";
export declare const NODE_GUARD_PATH = "/.enclawed/code/node-guard.cjs";
export declare const PY_GUARD_PATH = "/.enclawed/code/py-guard.py";
/** Python's bytecode cache prefix in the view: an empty read-only directory. */
export declare const PY_CACHE_PREFIX = "/.enclawed/code/pyc";
export type CodePin = Readonly<{
    path: string;
    sha256: string;
    exec: boolean;
    /** A shell script: the contained shell runs this content (base64, its SHA-256 is `sha256`) in its place. */
    shell?: true;
    contentBase64?: string;
}>;
/** Where the contained shell's copies of the scripts Enclawed read live in the view. */
export declare const SHELL_COPY_DIR = "/.enclawed/code/sh";
/** Shells the shell guard wraps, by the basename of the real program. */
export declare function guardedShell(realBase: string): boolean;
/** awk is GNU awk here: started with --sandbox (no system(), no redirection, no getline from files). */
export declare function guardedAwk(realBase: string): boolean;
/**
 * The wrappers' configuration in the view (read by the name guard in its
 * wrapper mode, ./name-guard.c): the wrapped programs, the -c texts and script
 * copies a shell may run, the places a run can write, python's and node's
 * guard options.
 */
export declare const WRAPPERS_CONF_PATH = "/.enclawed/code/wrappers.conf";
/** The options node always starts with in a contained run: the guard first. */
export declare const NODE_GUARD_OPTIONS = "--require=/.enclawed/code/node-guard.cjs --disallow-code-generation-from-strings";
/** Interpreters the guards cover, by the basename of the real program. */
export declare function guardedInterpreter(realBase: string): "node" | "python" | null;
/** Programs that load code from files and have no guard: not started with code pins. */
export declare const UNGUARDED_INTERPRETERS: RegExp;
/** The node guard: preloaded first into every node process of the run. */
export declare function nodeGuardSource(pins: readonly CodePin[], toolchain: readonly string[], execPaths?: readonly Readonly<{
    view: string;
    host: string;
}>[]): string;
/** The python guard: the script the wrapper starts; it installs the audit hook, then runs the run's code. */
export declare function pythonGuardSource(pins: readonly CodePin[], toolchain: readonly string[], stdinPins?: readonly string[], venv?: Readonly<{
    site: string;
    systemSite: boolean;
}> | null): string;
