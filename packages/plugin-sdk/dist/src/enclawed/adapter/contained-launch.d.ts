import { type ChildProcess } from "node:child_process";
import { type Containment, type ContainmentDestination, type ContainmentEvent, type McpContainmentRecord } from "../containment/index.js";
import type { SkillRun } from "./skill-types.js";
import type { ContainedBuild, ContainedCode, LaunchContainment } from "./types.js";
export type ContainRefusalCode = "mcp-server-not-contained" | "containment-unavailable" | "containment-setup-failed" | (string & {});
export type McpLaunch = Readonly<{
    ok: true;
    containment: Containment;
}> | Readonly<{
    ok: false;
    code: ContainRefusalCode;
    message: string;
}>;
/** Start an admitted MCP server contained, or refuse. `record`: the verified record's containment part. */
export declare function launchMcpServer(def: Readonly<{
    name: string;
    command: string;
    args: readonly string[];
    env?: Readonly<Record<string, string>>;
    /**
     * The definition's working directory, absolute (a server that starts in
     * its project: `python -m`, `uv run --directory`). The containment
     * refuses one outside the record's roots and package root
     * (containment-cwd-outside-roots).
     */
    cwd?: string | null;
}>, record: McpContainmentRecord | null | undefined, o: {
    stateDir: string;
    onEvent?: (e: ContainmentEvent) => void;
}): Promise<McpLaunch>;
/**
 * Run one tools/call to a contained server: the call is in flight (the relay
 * admits requests on its behalf, with the routing values its arguments
 * supply) only while `run` runs. The containment serializes calls per
 * server (runCall): two calls in flight at once could not be told apart, so
 * the relay would refuse their requests (call-ambiguous).
 */
export declare function bracketMcpCall<T>(containment: Pick<Containment, "runCall">, call: Readonly<{
    callId: string;
    tool: string;
    arguments: unknown;
}>, run: () => Promise<T>): Promise<T>;
export type ScriptContainmentRequest = Readonly<{
    kind: "project-script" | "package-install" | "skill";
    /** What runs, for the record ("npm test", "pip install"). */
    label: string;
    command: string;
    dialect: "posix" | "powershell";
    cwd: string;
    projectDir: string;
    /** The install's package manager (npm, pip, ...), to reach its registry. */
    tool?: string | null;
    /** kind "package-install": virtual environments outside the project it installs into (read-write roots). */
    installRoots?: readonly string[];
    /** kind "skill": the conforming call the engine decided (./skill-conformance.ts). */
    skill?: SkillRun;
    /**
     * kind "project-script" offered containment because Enclawed read what it
     * runs: the code it read. The containment loads no other code from the
     * project or a writable place (code pins); one that cannot enforce them
     * does not start.
     */
    code?: ContainedCode;
    /**
     * kind "project-script" decided a contained build (contained-build): the
     * build form of the containment (../containment/build-mode.ts), with no
     * destination at all and the project's secret files masked.
     */
    build?: ContainedBuild;
}>;
export type ScriptContainment = Readonly<{
    ok: true;
    command: string;
}> | Readonly<{
    ok: false;
    code: ContainRefusalCode;
    message: string;
}>;
/** Turns an agent's command into one that runs contained (the launcher implements it with scriptContainer). */
export type ScriptContainer = (req: ScriptContainmentRequest) => Promise<ScriptContainment>;
/**
 * The programs a command line names (each simple command's program; shell builtins are the
 * shell's). A here-document's body is not a list of commands unless a shell reads it
 * (./shell-segments.ts); the substitutions of an unquoted one are.
 */
export declare function programsOf(command: string): string[];
/**
 * A private copy of a verified skill to run a call from, under Enclawed's
 * state directory (which the agent cannot write). The copy's content digest
 * is computed after the copy and must equal the admitted one: whatever the
 * skill's directory holds by now, what runs is exactly what was admitted
 * (no window between the check and the run). Null with a reason otherwise.
 */
export declare function snapshotSkill(run: Pick<SkillRun, "dir" | "contentDigest" | "name">, stateDir: string): {
    ok: true;
    dir: string;
    remove: () => void;
} | {
    ok: false;
    reason: string;
};
/**
 * The launcher's ScriptContainer: each request opens a containment (kept
 * open until close(), so its relay serves the command) and answers with the
 * command line that runs inside it.
 */
export declare function scriptContainer(o: {
    stateDir: string;
    onEvent?: (e: ContainmentEvent) => void;
    /** Hosts the project policy declares for project scripts (never for installs: they reach only their registry). */
    destinations?: readonly ContainmentDestination[];
    /**
     * Whether the person granted GPU use to contained builds of `projectDir`:
     * the launcher answers from its own audited grants (second factor), never
     * from the agent's environment or project files. Only contained builds
     * consult it; absent: no GPU.
     */
    buildGpu?: (projectDir: string) => boolean;
    /** What a failed contained build says on a host with a GPU when the project has no GPU grant (how to grant it). */
    noGpuNotice?: string;
}): {
    contain: ScriptContainer;
    approveRepoConfigWrite(path: string): boolean;
    close(): Promise<void>;
};
/**
 * The kit's LaunchContainment (the seam launchContained uses) for project
 * scripts and installs the launcher itself starts. An MCP server is never
 * launched through it: it needs its signed containment record
 * (launchMcpServer).
 */
export declare function enclawedLaunchContainment(o: {
    stateDir: string;
    onEvent?: (e: ContainmentEvent) => void;
    stdio?: "inherit" | "pipe" | "ignore";
}): LaunchContainment & {
    children: ChildProcess[];
};
/** The containment and relay codes an adapter's audit log records (closed set; anything else is "containment.event"). */
export declare const CONTAINMENT_AUDIT_CODES: ReadonlySet<string>;
/**
 * A containment event as an audit record: what the adapter appends to its
 * log for every onEvent (the relay's allowed and refused requests, a host-side
 * change frozen with its quarantine and restore, originals restored or not,
 * a refused install). Only known fields are kept; values are as emitted.
 */
export declare function containmentAuditOf(e: ContainmentEvent): Readonly<{
    type: string;
    payload: Record<string, unknown>;
}>;
