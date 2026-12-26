import { type GitProgram } from "./git-programs.js";
export type McpEffect = Readonly<{
    kind: "read";
    path: string | null;
}> | Readonly<{
    kind: "write";
    path: string | null;
}> | Readonly<{
    kind: "delete";
    path: string | null;
}> | Readonly<{
    kind: "spawn";
    program: string | null;
    /** Its arguments when every one is known (an argument array), else null. */
    argv?: readonly string[] | null;
    /** The directory it runs in, when known; null when computed or inherited. */
    cwd?: string | null;
    /** The environment it is given, when every name and value is known; null otherwise (inherited or computed). */
    env?: Readonly<Record<string, string>> | null;
}> | Readonly<{
    kind: "net";
    dest: string | null;
}>;
export type McpCallEffects = Readonly<{
    ok: true;
    effects: readonly McpEffect[];
}> | Readonly<{
    ok: false;
    why: string;
}>;
/** A stdio server's program as it starts: its code and the files its arguments name. */
export type McpProgramImage = Readonly<{
    entry: string;
    cwd: string;
    /** process.argv.slice(2) of the server, absolute when they name files. */
    argv: readonly string[];
    /** Regular files the arguments name, with their content at start. */
    files: ReadonlyMap<string, string>;
    ast: unknown;
}>;
/**
 * Capture the program a stdio definition runs: `node <script.mjs|.js> args...`
 * (no interpreter option). Anything else is not analyzable (null + why).
 */
export declare function loadMcpProgram(def: Readonly<{
    command?: string | null;
    args?: readonly unknown[];
}>, o: Readonly<{
    cwd: string;
}>): {
    image: McpProgramImage;
} | {
    why: string;
};
/** The effects one tools/call request can have, by the server's code. */
export declare function mcpCallEffects(image: McpProgramImage, tool: string, args: Readonly<Record<string, unknown>>): McpCallEffects;
export declare function mcpEffectVerdict(image: McpProgramImage, tool: string, args: Readonly<Record<string, unknown>>, o: Readonly<{
    projectDir: string;
    home: string | null;
    /** The programs the repository at a directory can make git start (FsProbe.gitPrograms). */
    gitPrograms?: ((cwd: string, env?: Readonly<Record<string, string | undefined>> | null) => readonly GitProgram[] | null) | null;
}>): Readonly<{
    effectFree: true;
    reads: readonly string[];
}> | Readonly<{
    effectFree: false;
    why: string;
}>;
