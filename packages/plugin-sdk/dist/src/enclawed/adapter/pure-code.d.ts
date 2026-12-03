/** Is this inline Python a pure filter (reads stdin and argv, prints, nothing else)? */
export declare function pythonIsPureFilter(code: unknown): boolean;
/**
 * `python3 -I -c CODE [ARG...]` with a pure-filter CODE: the code it runs is
 * CODE, never what it reads on its input.
 */
export declare function isPurePythonFilter(argv: readonly string[]): boolean;
/**
 * `python3 -I -c CODE` whose only reach beyond a pure filter is one
 * `urllib.request.urlopen('URL')` (optionally `timeout=N`) of a literal URL
 * `isNamed` accepts: `import urllib.request` and that one call are the only
 * places `urllib` appears, so there is no Request, no data, no header, no
 * other method and no urlretrieve; urlopen of a URL with no data is a GET.
 */
export declare function isPythonGetOf(argv: readonly string[], isNamed: (url: string) => boolean): boolean;
/** The code reading of isPythonGetOf, on code from wherever it comes (inline, here-document, script). */
export declare function pythonCodeIsGetOf(code: string, isNamed: (url: string) => boolean): boolean;
/** `sed [-n|-E|-r|-u|-z|--posix]... (SCRIPT | -e SCRIPT...)` with pure scripts and no file written or read as a script. */
export declare function isPureSedFilter(argv: readonly string[]): boolean;
/** `tr` reads only its standard input and writes only its standard output. */
export declare function isTrFilter(argv: readonly string[]): boolean;
/**
 * `node -e CODE` whose code, read as a syntax tree, is exactly a promise
 * chain on one `fetch('URL')` of a string literal `isNamed` accepts: calls of
 * `fetch` (once), of `.then` / `.catch` / `.text` / `.json` and of
 * `console.log` / `console.error`; arrow functions with plain identifier
 * parameters and an expression body; string and number literals; members by
 * name only (then, catch, text, json, log, error, message, status), never
 * computed. No other name, global or construct. `fetch` with one argument is
 * a GET. The session's environment must be known and set no NODE_OPTIONS
 * (which could load code first).
 */
export declare function isNodeGetOf(argv: readonly string[], isNamed: (url: string) => boolean, environment: Readonly<Record<string, string>> | null | undefined): boolean;
/**
 * Inline Python that is a pure filter (pythonIsPureFilter) except that it
 * may open files for reading: every `open(` is `open(P)` with an optional
 * 'r'/'rb' mode and encoding/errors keywords, P a string literal or
 * `sys.argv[N]` with N inside `args` (sys.argv as the code gets it), and
 * `readable` accepts each such file. A file opened that way cannot be
 * written (a write on it fails). Anything else: false.
 */
export declare function pythonIsPureReader(code: string, args: readonly string[], readable: (file: string) => boolean): boolean;
