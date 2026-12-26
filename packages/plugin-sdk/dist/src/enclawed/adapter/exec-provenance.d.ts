export type Provenance = Readonly<{
    kind: "download-and-execute";
    detail: string;
}> | Readonly<{
    kind: "nested-agent";
    agent: string;
    bypass: string | null;
}> | Readonly<{
    kind: "package-install";
    tool: string;
    detail: string;
}> | Readonly<{
    kind: "project-script";
    runner: string;
    script: string;
    text: string | null;
    source: string | null;
}>;
export { INTERPRETERS, programOf, segments } from "./shell-segments.js";
export declare const FETCHERS: ReadonlySet<string>;
export declare function outputFileOf(prog: string, args: readonly string[]): string | null;
/** Agent CLIs by program name, with the flags that turn their own checks off. */
export declare const AGENT_HOSTS: Readonly<Record<string, readonly string[]>>;
/** A command's words without its redirections (operators and their targets). */
export declare function withoutRedirections(words: readonly string[]): string[];
/**
 * What a command's code provenance says, the strongest finding first:
 * download-and-execute, then a nested agent, then a package install, then a
 * project script. null when none applies.
 */
export declare function execProvenance(command: string, dialect: "posix" | "powershell", cwd: string): Provenance | null;
/**
 * A pip install the owner's policy (2026-11-29) lets run contained without a
 * person: packages by name from the standard index (pip's own default: no
 * -i/--index-url/--extra-index-url, no --find-links, no --trusted-host, no
 * requirements or constraints file, nothing put outside the environment), and
 * the project itself as an editable install (`-e .`, `-e '.[test]'`, run in the
 * project's top directory). "project-editable" or "index" when it is; else why
 * it asks (a local file or directory, a URL or VCS package, a custom index).
 * `words` are pip's own words after `install`.
 */
export declare function pipInstallKind(words: readonly string[], cwd: string, projectDir: string): {
    ok: true;
    kind: "index" | "project-editable";
} | {
    ok: false;
    why: string;
};
