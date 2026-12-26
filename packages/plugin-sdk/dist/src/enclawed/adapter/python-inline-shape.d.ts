/** One approved shape of inline Python (Decision.inlineShape, EngineOptions.pythonInlineShapes). */
export type PythonInlineMatch = Readonly<{
    kind: "python-inline";
    tool: "Bash";
    /** The environment's interpreter, as the containment starts it (real path). */
    interpreter: string;
    /** The trusted virtual environment it runs as (real path). */
    venv: string;
    /** -c: the code is an argument; stdin: a here-document on standard input. */
    code: "-c" | "stdin";
    /** The project it runs in (real path). */
    projectDir: string;
    /** Directories the line writes into by redirection (real paths, sorted). */
    writeDirs: readonly string[];
}>;
/**
 * One approved project script by its content: a later run of that interpreter
 * on that script, with exactly the bytes of the script and every project
 * module it imports (`digest`), with any data arguments, in this project,
 * writing by redirection into these directories, runs contained. An edit to
 * any of those files changes the digest: asked again.
 */
export type PythonScriptMatch = Readonly<{
    kind: "python-script";
    tool: "Bash";
    interpreter: string;
    venv: string;
    /** The script (real path). */
    script: string;
    /** pythonFilesDigest of the script and the project modules it imports. */
    digest: string;
    projectDir: string;
    writeDirs: readonly string[];
}>;
export type PythonRunMatch = PythonInlineMatch | PythonScriptMatch;
/** SHA-256 (hex) over the files read for a run, by real path and content digest, sorted. */
export declare function pythonFilesDigest(files: readonly (readonly [string, string])[]): string;
/** Is `m` a well-formed inline-Python shape or approved script? */
export declare function validPythonInlineMatch(m: unknown): m is PythonRunMatch;
/** Whether two shapes are the same rule (every field equal). */
export declare function samePythonInlineMatch(a: PythonRunMatch, b: PythonRunMatch): boolean;
/** The rule's scope as the person reads it at the prompt and in the listing. */
export declare function describePythonInlineMatch(m: PythonRunMatch): string;
