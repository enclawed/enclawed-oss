import type { ShellClassifier } from "./contracts.js";
import { type FsProbe } from "./fs-probe.js";
import type { ActionKind, PreActionEvent } from "./types.js";
/** The tool classes a profile may name, and the action kinds in each. */
export declare const TOOL_CLASSES: Readonly<Record<string, readonly ActionKind[]>>;
/** The shell commands the read-only classifier accepts. */
export declare const READ_ONLY = "@read-only";
export type WorkflowDefinition = Readonly<{
    description?: string;
    tools?: readonly string[];
    paths?: Readonly<{
        read?: readonly string[];
        write?: readonly string[];
    }>;
    commands?: readonly string[];
    mcpTools?: readonly string[];
    skills?: readonly string[];
}>;
export type WorkflowProfile = Readonly<{
    name: string;
    description: string;
    tools: readonly string[];
    paths: Readonly<{
        read: readonly string[];
        write: readonly string[];
    }>;
    commands: readonly string[];
    mcpTools: readonly string[];
    skills: readonly string[];
    origin?: "built-in" | "policy";
}>;
/** The built-in profiles. A policy profile with the same name replaces one. */
export declare const BUILTIN_WORKFLOWS: Readonly<Record<string, WorkflowDefinition>>;
/** Validate one profile definition; returns a normalized copy. Throws on anything unknown. */
export declare function parseProfile(name: string, def: unknown, where0?: string): WorkflowProfile;
/** Every profile available: built-in, then the policy's (which replace by name). */
export declare function allProfiles(workflowsBlock: Readonly<Record<string, unknown>> | null | undefined): Record<string, WorkflowProfile>;
export type WorkflowOptions = Readonly<{
    workflows: Readonly<Record<string, unknown>>;
    /** Absolute project directory -> profile name. */
    projectWorkflows: Readonly<Record<string, string>>;
}>;
/** Parse an operator's `workflows` and `projectWorkflows` blocks; throws on error. */
export declare function parseWorkflowOptions(block: unknown): WorkflowOptions;
/** The canonical digest of a resolved profile (for the audit record). Its origin is not part of it. */
export declare function profileDigest(profile: WorkflowProfile | null): string;
/** The project binding that covers `projectDir` (the nearest bound ancestor), or null. */
export declare function boundWorkflow(bindings: Readonly<Record<string, string>> | null | undefined, projectDir: string, realpathNearest: (p: string) => string): {
    dir: string;
    name: string;
} | null;
export type WorkflowSelection = Readonly<{
    ok: true;
    profile: WorkflowProfile | null;
    source: "flag" | "project-binding" | null;
    boundTo?: string;
}> | Readonly<{
    ok: false;
    message: string;
}>;
/** Which profile a launch runs under. A project bound to a profile cannot run under another. */
export declare function selectWorkflow(o: {
    requested: string | null | undefined;
    options: WorkflowOptions | null | undefined;
    projectDir: string;
    realpathNearest: (p: string) => string;
}): WorkflowSelection;
/** A path glob as an anchored RegExp over absolute paths ("**" crosses "/", "*" does not). */
export declare function pathGlobRegExp(glob: string): RegExp;
/** Does any glob cover the absolute (real) path `p`? A directory glob "x/**" also covers "x". */
export declare function pathAllowed(globs: readonly string[], p: string, ctx: {
    projectDir: string;
    home: string | null;
}): boolean;
/** Split one simple command into words (single and double quotes; no expansions). Null when it is not simple. */
export declare function simpleWords(command: unknown): string[] | null;
/** Does the simple command `cmdWords` match the pattern ("make *": make with any further arguments)? */
export declare function commandMatches(pattern: string, cmdWords: readonly string[]): boolean;
export type WorkflowVerdict = null | Readonly<{
    code: `workflow:${string}`;
    reason: string;
}>;
/**
 * The profile's verdict on one call: null when the profile admits it (the
 * other rules then still apply), else { code, reason } to deny.
 */
export declare function workflowVerdict(profile: WorkflowProfile | null | undefined, event: PreActionEvent, ctx: {
    cwd: string;
    projectDir: string;
    home: string | null;
    fs: Pick<FsProbe, "realpathNearest">;
    shell?: ShellClassifier;
}): WorkflowVerdict;
/** A profile as one line per field, for a launcher's `workflow show` and doctor output. */
export declare function describeProfile(p: WorkflowProfile): string;
