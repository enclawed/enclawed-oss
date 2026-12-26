import type { CodePin } from "./code-guard.js";
import { type Containment, type OpenContainmentOptions } from "./host.js";
import { type ContainmentDeclaration, type ContainmentDestination, type ContainmentPlan, type ContainmentRoot, type ContainmentSecret, type PlanContext } from "./plan.js";
import type { RequestShapeProfileId } from "./request-shape.js";
export type McpContainmentRecord = Readonly<{
    /** Folders the server may use (a filesystem server's allowed directories, a git server's repositories). */
    roots: readonly ContainmentRoot[];
    /** The server's pinned package tree (M2 store), mounted read-only and executable. */
    packageRoot?: string | null;
    /** Programs the server may start besides its own command (a git server: "git"). Default: none. */
    programs?: readonly string[];
    /** Working directory; default: the package root, else the first root. */
    cwd?: string | null;
    /** Non-secret variables of the definition's environment that the server receives. */
    env?: readonly string[];
    /** Variables of the definition's environment that are secrets: the server gets a handle. */
    secrets?: readonly ContainmentSecret[];
    destinations?: readonly ContainmentDestination[];
    execConfigWritable?: readonly string[];
}>;
export type McpServerDefinitionInput = Readonly<{
    name: string;
    command: string;
    args: readonly string[];
    env?: Readonly<Record<string, string>>;
    /**
     * The definition's working directory (`uv run --directory`, a server that
     * starts in its project). It must lie inside a declared root or the
     * package root; otherwise the plan refuses (containment-cwd-outside-roots).
     * Default: the record's cwd, else the package root, else the first root.
     */
    cwd?: string | null;
}>;
export type ContainOutcome = Readonly<{
    ok: true;
    containment: Containment;
    plan: ContainmentPlan;
}> | Readonly<{
    ok: false;
    code: string;
    message: string;
}>;
/** The declaration for an admitted MCP server. Values of secret variables are returned separately. */
export declare function mcpContainmentDeclaration(def: McpServerDefinitionInput, rec: McpContainmentRecord): {
    declaration: ContainmentDeclaration;
    secretValues: Map<string, string>;
    missing: string[];
};
/** Start an admitted MCP server contained, or refuse (`mcp-server-not-contained` family). */
export declare function containMcpServer(def: McpServerDefinitionInput, rec: McpContainmentRecord | null | undefined, opts: Omit<OpenContainmentOptions, "secretValues">, ctx?: PlanContext): Promise<ContainOutcome>;
export type ProjectScriptInput = Readonly<{
    label: string;
    projectDir: string;
    command: string;
    args: readonly string[];
    cwd?: string;
    /** Programs beyond the node toolchain (node, sh, env, npm). */
    programs?: readonly string[];
    /** Hosts the project policy declares (e.g. the package registry for an install). */
    destinations?: readonly ContainmentDestination[];
    env?: Readonly<Record<string, string>>;
    kind?: "project-script" | "package-install";
    /**
     * A run that writes nothing (a process listing contained only for its own
     * pid namespace): the project is mounted read-only, so nothing is
     * snapshotted first; only the run's private /tmp and home are writable.
     */
    readOnlyProject?: boolean;
    /** The project's secret files shown empty and read-only (ContainmentDeclaration.masks). */
    masks?: readonly string[];
    /** A read-only run: the directories its masks were found below, found again at launch (ContainedCode.maskRoots). */
    maskRoots?: readonly string[];
    /** Directories outside the project shown read-only (a read-only run that walks them). */
    extraReadRoots?: readonly string[];
    /**
     * The session's private scratch directories holding a script the run
     * executes: read-write (as a build's scratch: history is irrelevant there),
     * noexec; the script runs only as the code pin Enclawed read.
     */
    scratchScriptRoots?: readonly string[];
    /** New directories outside the project the run creates (ContainedCode.newWriteRoots): read-write, noexec. */
    newWriteRoots?: readonly string[];
    /** kind "package-install": virtual environments outside the project it installs into (read-write, each wholly an install output). */
    installRoots?: readonly string[];
    /** The code Enclawed read before offering containment: nothing else loads (./code-guard.ts). */
    codePins?: readonly CodePin[];
    /** The run traces its own children (ContainmentDeclaration.traceOwnChildren). */
    traceOwnChildren?: boolean;
    /** Directories inside the project shown read-only (ContainmentDeclaration.readOnlyDirs). */
    readOnlyDirs?: readonly string[];
    /** Regular files inside the project shown read-only (ContainmentDeclaration.readOnlyFiles). */
    readOnlyFiles?: readonly string[];
    /** SHA-256 of the programs Enclawed read from a here-document on a runner's standard input. */
    stdinPins?: readonly string[];
    /** The only text a contained shell may run with -c (ContainmentDeclaration.shellTexts). */
    shellTexts?: readonly string[];
    /** What a contained shell may read from a writable place (ContainmentDeclaration.readPins). */
    readPins?: readonly Readonly<{
        path: string;
        sha256: string;
    }>[];
    /** git's history read-only in the view (ContainmentDeclaration.gitHistoryReadOnly). */
    gitHistoryReadOnly?: boolean;
    /** Files whose mode the line changes (ContainmentDeclaration.modeChanges). */
    modeChanges?: readonly string[];
    /** Files there before the run that the line deletes (ContainmentDeclaration.deletes). */
    deletes?: readonly string[];
    /** The project virtual environment its Python runs as (ContainmentDeclaration.pythonVenv). */
    pythonVenv?: Readonly<{
        dir: string;
        site: string;
        systemSite: boolean;
        /** Its interpreters that are copies of the home interpreter (--copies): started as it, guarded. */
        copies?: readonly string[];
    }>;
    /**
     * A contained build (./build-mode.ts): the toolchain's programs and system
     * trees read-only, no destination, the offline environment, and the
     * secret files listed masked (ContainmentDeclaration.build).
     */
    build?: Readonly<{
        masks: readonly string[];
        /**
         * The person granted GPU use for this project (never from the agent's
         * environment or files): the host's GPU device nodes and driver
         * directories are shown (./build-mode.ts hostGpu).
         */
        gpu?: boolean;
        /** Without the grant, on a host with a GPU: what a failed build says (the grant to ask for). */
        noGpuNotice?: string;
        /** The build's declared output directories (real paths). */
        outputs?: readonly string[];
        /**
         * The session's scratch directories the build runs in or writes to (real
         * paths, validated by the engine as this user's own private directories):
         * read-write, executable (it runs what it builds there), at the same path.
         */
        scratchRoots?: readonly string[];
        /** Its new virtual environments are trusted as it leaves them (ContainmentDeclaration build.trustNewVenvs). */
        trustNewVenvs?: boolean;
    }>;
}>;
/**
 * What project scripts and installs run besides the node toolchain: npm,
 * yarn, pnpm and make hand every script to `sh -c`, and scripts call the
 * standard POSIX tools. Each is resolved to its real binary with its
 * interpreter and shared libraries (the program allowlist of ./plan.ts);
 * a tool this host does not have is left out. The security of a contained
 * script comes from its view, the name guard, the network relay and the
 * absence of credentials, not from the absence of a shell.
 */
export declare const PROJECT_SCRIPT_PROGRAMS: string[];
/** The project-script tools this host has (each name or path that resolves). */
export declare function projectScriptPrograms(): string[];
/** The declaration for a project script or package install: project read-write, toolchain read-only. */
export declare function projectScriptDeclaration(input: ProjectScriptInput): ContainmentDeclaration;
/**
 * The package registries an install may reach, by package manager. The
 * containment's own table: an install reaches its registry and nothing
 * else unless the operator declares a mirror.
 */
export declare const PACKAGE_REGISTRIES: Readonly<Record<string, readonly string[]>>;
/** The request shape of each package manager's registry (./request-shape.ts). */
export declare const PACKAGE_REGISTRY_PROFILES: Readonly<Record<string, RequestShapeProfileId>>;
/**
 * The destinations an install reaches: each registry (the tool's public one,
 * or the operator's mirrors) as an inspected background destination WITH the
 * registry's request shape, so only package metadata and artifact fetches
 * reach it. A mirror is a host ("npm.mirror.example"), or a URL whose path is
 * where the registry protocol is served
 * ("https://artifacts.example/artifactory/api/npm/npm-remote"): the path
 * becomes the shape's prefix and nothing outside it is reachable. A Python
 * index URL as pip and uv name it (".../simple/", what pythonIndexUrls
 * returns for a runner) is served from the part before /simple; PyPI's own
 * index adds its files host.
 */
export declare function registryDestinations(tool: string, o?: Readonly<{
    registries?: readonly string[];
    pins?: Readonly<Record<string, string>>;
    requirePins?: boolean;
}>): ContainmentDestination[] | {
    error: string;
};
export type PackageInstallInput = Readonly<{
    label: string;
    /** The package manager (npm, pnpm, yarn, bun, pip, pip3, uv, poetry). */
    tool: string;
    projectDir: string;
    command: string;
    args: readonly string[];
    cwd?: string;
    /** Programs beyond the toolchain (pip needs python3). */
    programs?: readonly string[];
    env?: Readonly<Record<string, string>>;
    /** Registry mirrors the operator declared, instead of the tool's public registry (hosts, or URLs with the registry's path prefix). */
    registries?: readonly string[];
    /** Artifact pins (path below the registry prefix -> npm SRI or "sha256:<hex>"), verified by the relay. */
    pins?: Readonly<Record<string, string>>;
    /** Refuse an artifact that has no pin. */
    requirePins?: boolean;
    /** Virtual environments outside the project the install installs into: read-write roots, each wholly an install output. */
    installRoots?: readonly string[];
}>;
/**
 * The declaration for a package install (M5): lifecycle scripts run, the
 * project is read-only except the install's outputs, lockfiles and manifest
 * (./plan.ts, ./install-guard.ts), and the network reaches only the
 * registry (inspected, through the relay; no call is in flight during an
 * install, so the registry is a background destination), and only with the
 * registry protocol's requests (registryDestinations: package metadata and
 * artifact fetches; pinned artifacts verified before the install sees them).
 */
export declare function packageInstallDeclaration(input: PackageInstallInput): ContainmentDeclaration | {
    error: string;
};
/** Run a package install caged (M5), or refuse. */
export declare function containPackageInstall(input: PackageInstallInput, opts: Omit<OpenContainmentOptions, "secretValues">, ctx?: PlanContext): Promise<ContainOutcome>;
/** Run a project script (npm test, make, ...) or package install contained, or refuse. */
export declare function containProjectScript(input: ProjectScriptInput, opts: Omit<OpenContainmentOptions, "secretValues">, ctx?: PlanContext): Promise<ContainOutcome>;
export type SkillRunInput = Readonly<{
    /** "skill <name>", for messages and audit. */
    label: string;
    /** The private, digest-checked copy of the skill the file runs from. */
    skillDir: string;
    projectDir: string;
    cwd: string;
    /** The script's interpreter (a program name looked up in the system directories). */
    interpreter: string;
    /** The script, absolute, inside skillDir. */
    file: string;
    args: readonly string[];
    /** The skill's admitted capabilities. */
    caps: readonly string[];
    /** Its declared net.egress targets as destinations (with their request shapes). */
    destinations: readonly ContainmentDestination[];
}>;
/**
 * The containment of a call made under a verified skill: exactly the
 * skill's admitted capabilities. The skill's copy read-only; the project
 * read-only with fs.read, read-write with fs.write.rev / fs.write.irrev
 * (the files that configure what runs later stay read-only), absent
 * otherwise; programs: the interpreter (and, for a shell script, the
 * shell's utilities), the project-script toolchain only with spawn.proc;
 * the network only with net.egress, only to the declared targets, through
 * the relay with each target's request shape. No credential, no inherited
 * environment.
 */
export declare function skillRunDeclaration(input: SkillRunInput): ContainmentDeclaration;
/** Run one call of a verified skill contained with its admitted capabilities, or refuse. */
export declare function containSkillRun(input: SkillRunInput, opts: Omit<OpenContainmentOptions, "secretValues">, ctx?: PlanContext): Promise<ContainOutcome>;
