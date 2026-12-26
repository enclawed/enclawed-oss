import { type CodePin } from "./code-guard.js";
import { type RequestShapeDeclaration, type ResolvedShape } from "./request-shape.js";
import { type EgressProfile } from "./routing.js";
export type ContainmentKind = "mcp-server" | "project-script" | "package-install";
export type ContainmentRoot = Readonly<{
    path: string;
    access: "ro" | "rw";
    /** May files under this root be executed? Default: false for MCP servers, true for project roots of scripts/installs. */
    exec?: boolean;
}>;
export type ContainmentDestination = Readonly<{
    host: string;
    port: number;
    /**
     * inspect: TLS terminated with the container CA, every request checked.
     * http: plain HTTP, every request checked.
     * opaque: bytes passed through unread (host and port allowlist only); the
     * record says the payload is not inspected.
     */
    mode: "inspect" | "http" | "opaque";
    /** Requests with no tool call in flight are refused unless this is set. */
    background?: boolean;
    /** Egress profiles (shipped ids or inline) that name this API's routing fields. */
    profiles?: readonly (string | EgressProfile)[];
    /** Routing values the operator declared (the configured sender, a fixed audit copy). */
    constants?: readonly string[];
    /**
     * The one request grammar this destination takes (./request-shape.ts): a
     * built-in profile id ("npm-registry", "pypi") or { profile, pathPrefix,
     * pins, requirePins }. None: any request that passes the relay's other
     * checks. Not for opaque destinations (their requests are not read).
     */
    shape?: RequestShapeDeclaration;
}>;
export type ContainmentSecret = Readonly<{
    /** Environment variable that receives the handle. */
    variable: string;
    /** Id of the secret in the host's credential store (the value never enters the container). */
    id: string;
    /** "host:port" destinations where the handle is replaced by the value. */
    destinations: readonly string[];
}>;
export type ContainmentDeclaration = Readonly<{
    /**
     * kind "package-install": read-write roots that are virtual environments
     * outside the project the install installs into. Each is wholly the
     * install's output (its install guard lets every top-level entry be
     * written); after the install it is re-trusted by what the install wrote.
     */
    installVenvRoots?: readonly string[];
    /**
     * Read-write roots the run creates (they did not exist before it: made
     * empty just before it). Nothing in them is anyone's yet, so the name
     * guard's rules for files that configure what runs later do not apply
     * inside them; they stay noexec, and nothing from them is trusted later
     * but by content (a virtual environment by its fingerprint).
     */
    newRoots?: readonly string[];
    kind: ContainmentKind;
    /** Server name or script label, for messages and audit. */
    label: string;
    command: string;
    args: readonly string[];
    cwd: string;
    roots: readonly ContainmentRoot[];
    /** Programs that may be executed: absolute paths, or names looked up in the system directories. */
    programs: readonly string[];
    env?: Readonly<Record<string, string>>;
    secrets?: readonly ContainmentSecret[];
    destinations?: readonly ContainmentDestination[];
    /** Execution-configuration paths inside read-write roots the operator declared writable. */
    execConfigWritable?: readonly string[];
    /**
     * Code pins (./code-guard.ts): the only code this run may load or execute
     * from a writable place, by real path and SHA-256 (what Enclawed read
     * before offering containment). Given: every writable mount is noexec,
     * anonymous executable memory is refused, node and python start under
     * their guards, and an interpreter without a guard is refused.
     */
    codePins?: readonly CodePin[];
    /**
     * The run traces its own children (a debugger or system-call tracer the
     * line names): ptrace stays allowed in its seccomp filter, only where the
     * kernel's Yama ptrace_scope is 1 (descendants only); refused elsewhere.
     */
    traceOwnChildren?: boolean;
    /**
     * Directories inside a read-write root shown read-only (real paths, no
     * link on the way): the run cannot change what is in them.
     */
    readOnlyDirs?: readonly string[];
    /**
     * Regular files inside a read-write root shown read-only (real paths, no
     * link on the way): the run cannot change, replace or remove them. Each one
     * that is not such a file refuses the run (it was not snapshotted).
     */
    readOnlyFiles?: readonly string[];
    /**
     * Accepted for compatibility and no longer needed: every read-write root's
     * .git directory is bound read-only in every contained run (its objects,
     * index, refs and config are written only on the host).
     */
    gitHistoryReadOnly?: boolean;
    /**
     * With code pins: SHA-256 (hex) of the programs the python guard may run
     * from standard input (`python3 -`), the here-documents Enclawed read.
     */
    stdinCodePins?: readonly string[];
    /**
     * With code pins: the only text a shell of the run may run with -c (the line
     * itself and the -c text Enclawed read in it). Absent: none.
     */
    shellTexts?: readonly string[];
    /**
     * With code pins: the files (real path, SHA-256) a real shell of the run may
     * read from a writable place; the supervisor hands over any other such file
     * not at all (./name-guard.c read pins).
     */
    readPins?: readonly Readonly<{
        path: string;
        sha256: string;
    }>[];
    /**
     * Files (real paths) that existed before the run whose mode the line
     * changes: the name guard lets their mode change (never to set-ID, sticky,
     * group or other write); every other existing file keeps its mode.
     */
    modeChanges?: readonly string[];
    /**
     * Files (real paths) that existed before the run that the line deletes, as
     * the engine decided them (each kept before the run): where the name guard
     * judges removal by provenance, the only ones there before the run that
     * the run may remove (regular files, by path and inode at the start).
     */
    deletes?: readonly string[];
    /**
     * With code pins: the project virtual environment (real paths) the run's
     * Python runs as. The environment is read-only in the view (its
     * site-packages also executable, for its extension modules), and its
     * site-packages are the guard's toolchain and on its path in place of the
     * system's (as that environment's python has them).
     */
    pythonVenv?: Readonly<{
        dir: string;
        site: string;
        systemSite: boolean;
        /** Its interpreters that are copies of the home interpreter (--copies): started as it, guarded. */
        copies?: readonly string[];
    }>;
    /**
     * A contained build (./build-mode.ts): code nobody read runs (build
     * scripts, compilers, what they generate), so no code pin; the name guard
     * also refuses every write inside a .git directory, package.json and .pth
     * files, and exempts no dependency tree; `masks` (regular files inside a
     * read-write root: the project's secret files) are shown empty and
     * read-only. Only for a project script with no destination.
     */
    /**
     * Regular files inside a root (the project's secret files) shown empty and
     * read-only in the view, for a run that is not a build (a read-only
     * contained run that walks the project: grep -r, a process listing).
     */
    masks?: readonly string[];
    /**
     * The directories the masks were computed over (the project, and a read-only
     * run's extra roots): at launch, right before the masks are mounted, the
     * secret files there are found again, and a secret file the decision did not
     * mask (one renamed, copied or linked since) stops the run.
     */
    maskRoots?: readonly string[];
    build?: Readonly<{
        masks: readonly string[];
        /** The build's declared output directories (real paths): rule B's output directories. */
        outputs?: readonly string[];
        /** Program directories of the vendor toolchain roots (/usr/local/cuda/bin), appended to PATH. */
        path?: readonly string[];
        /**
         * GPU use the person granted for this project (./build-mode.ts): these
         * device nodes (GPU_DEVICE only) and driver directories (GPU_DRIVER_DIRS
         * only, read-only) are shown. Never without `build`.
         */
        gpu?: Readonly<{
            devices: readonly string[];
            dirs: readonly string[];
        }>;
        /** Printed to the run's standard error when it ends with a failure. */
        failureNotice?: string;
        /**
         * The line was only the system python's own `python -m venv NEW` (no code
         * of the project could load in it, Enclawed checked): each new root that
         * the run alone made into a virtual environment is trusted as it leaves it,
         * as a decided install's environment is (../adapter/venv-trust.ts).
         */
        trustNewVenvs?: boolean;
    }>;
}>;
export type MountOp = Readonly<{
    op: "dir";
    path: string;
}> | Readonly<{
    op: "symlink";
    path: string;
    target: string;
}> | Readonly<{
    op: "bind";
    src: string;
    path: string;
    file: boolean;
    ro: boolean;
    exec: boolean;
}> | Readonly<{
    op: "tmpfs";
    path: string;
    exec: boolean;
}> | Readonly<{
    op: "file";
    path: string;
    /** The file's text (UTF-8), or its bytes in base64 when `base64`. */
    content: string;
    mode?: 0o644 | 0o755;
    base64?: true;
}> | Readonly<{
    op: "mask";
    path: string;
    file: boolean;
}> | Readonly<{
    op: "device";
    path: string;
    src: string;
}>;
export type ResolvedDestination = Readonly<{
    host: string;
    port: number;
    mode: ContainmentDestination["mode"];
    background: boolean;
    profiles: readonly EgressProfile[];
    constants: readonly string[];
    /** The destination's request shape (the generic profile when none was declared); null only for opaque. */
    shape: ResolvedShape | null;
}>;
/** Find the secret files below `roots` again at launch; any not in `masks` stops the run (./contain-init.ts). */
export type MaskCheck = Readonly<{
    roots: readonly string[];
    home: string | null;
    masks: readonly string[];
}>;
export type ContainmentPlan = Readonly<{
    /** The secret masks, checked again right before they are mounted. */
    maskCheck?: MaskCheck;
    kind: ContainmentKind;
    label: string;
    command: string;
    args: readonly string[];
    cwd: string;
    ops: readonly MountOp[];
    env: Readonly<Record<string, string>>;
    strictExec: boolean;
    /** ptrace kept for the run's own descendants (ContainmentDeclaration.traceOwnChildren). */
    traceOwnChildren?: boolean;
    uid: number;
    gid: number;
    destinations: readonly ResolvedDestination[];
    secrets: readonly ContainmentSecret[];
    /** Placeholders to create on the host before start (removed after when unchanged). */
    placeholders: readonly Placeholder[];
    /** Read-only paths inside read-write roots (for audit and tests). */
    execConfigReadOnly: readonly string[];
    /** Everything the host watches while the process runs: protected paths and the directories above them. */
    protect: readonly ProtectedPath[];
    /** Directories bound onto themselves (no rename or removal inside). */
    anchored: readonly string[];
    /** Package installs: the cage of each read-write root. */
    installGuards: readonly InstallGuard[];
    /** The name guard binary the command starts under (null: planned without one; not startable). */
    nameGuard: string | null;
    /** Real paths of the read-write roots, and the exec-config paths the operator declared writable. */
    rwRoots: readonly string[];
    execConfigWritable: readonly string[];
    programs: readonly string[];
    /** Guarded programs: each one's path in the view and its execute-only copy on the host (./name-guard.c). */
    realPrograms: readonly Readonly<{
        view: string;
        host: string;
    }>[];
    /** What a real shell of the run may read from a writable place (ContainmentDeclaration.readPins). */
    readPins: readonly Readonly<{
        path: string;
        sha256: string;
    }>[];
    /**
     * An admitted MCP server whose admission names git: it writes its
     * repository's git directory (objects, index, refs; its config saves checked
     * afterwards). Every other contained run: every .git read-only.
     */
    gitWritable: boolean;
    /** Files whose mode the line may change (ContainmentDeclaration.modeChanges), inside a read-write root. */
    modeChanges: readonly string[];
    /** Files there before the run the line may delete (ContainmentDeclaration.deletes), inside a read-write root. */
    deletes: readonly string[];
    /** Code pins the line runs directly (bound executable): the name guard refuses every write to them. */
    execPins: readonly string[];
    /** A contained build's output directories inside a read-write root (rule B). */
    outputDirs: readonly string[];
    /** Read-write roots the run creates (ContainmentDeclaration.newRoots). */
    newRoots: readonly string[];
    /** Of those, the ones whose new virtual environment is trusted as the run leaves it (build.trustNewVenvs). */
    trustedNewRoots: readonly string[];
    /** A contained build (ContainmentDeclaration.build): the name guard's build names apply. */
    build: boolean;
    /** A contained build's notice for a failed run (ContainmentDeclaration.build.failureNotice). */
    failureNotice: string | null;
}>;
export type PlanRefusalCode = "containment-declaration-invalid" | "containment-root-missing" | "containment-root-too-broad" | "containment-root-is-credential-store" | "containment-program-missing" | "containment-program-writable" | "containment-command-not-allowed" | "containment-cwd-outside-roots" | "containment-env-inline-secret" | "containment-env-reserved" | "containment-tree-too-large" | "containment-libraries-unresolved" | "containment-real-copy-failed";
export type PlanResult = Readonly<{
    ok: true;
    plan: ContainmentPlan;
}> | Readonly<{
    ok: false;
    code: PlanRefusalCode;
    message: string;
}>;
/** Directories programs are looked up in by name (never the caller's PATH). */
export declare const PROGRAM_DIRS: string[];
/**
 * Read-only data a runtime loads besides its libraries (Debian's node
 * loads externalized builtins from /usr/share/nodejs; git its templates
 * and helpers). Mounted only when the runtime is an allowed program.
 */
export declare const RUNTIME_DATA: Readonly<Record<string, ReadonlyArray<{
    path: string;
    exec: boolean;
}>>>;
/** Directory names (any depth inside a read-write root) that configure what runs later. */
export declare const EXEC_CONFIG_DIRS: string[];
/** [parent, child] pairs. */
export declare const EXEC_CONFIG_PAIRS: ReadonlyArray<readonly [string, string]>;
/**
 * File names that configure what runs later. Each one, when missing at the
 * top of a read-write root, is made to exist as a read-only placeholder
 * whose content means "nothing configured" to its reader (PLACEHOLDER_FILE_CONTENT).
 *
 * Deliberately absent here (no placeholder is made for them): version pins
 * (.nvmrc, .node-version, .python-version, .ruby-version, rust-toolchain):
 * a placeholder would select no toolchain at all. They are still refused by
 * name (EXEC_CONFIG_NAMES: a version manager's proxy starts what they
 * name); .gitmodules (a submodule's `update = !command` is honored only
 * from .git/config, which is protected); and project
 * manifests (package.json, pyproject.toml, Makefile), which are the
 * project's content rather than configuration a tool picks up unasked.
 */
export declare const EXEC_CONFIG_FILES: string[];
/** Placeholder content that each file's reader takes as "nothing configured" (default: empty). */
export declare const PLACEHOLDER_FILE_CONTENT: Readonly<Record<string, string>>;
/** A path the launcher makes exist (read-only inside) for the run, and removes afterwards if unchanged. */
export type Placeholder = Readonly<{
    path: string;
    kind: "dir";
} | {
    path: string;
    kind: "file";
    content: string;
}>;
/** A path the containment keeps read-only inside, watched on the host while the process runs. */
export type ProtectedPath = Readonly<{
    path: string;
    /** "original": existed when planned; "placeholder": made for the run. */
    origin: "original" | "placeholder";
    file: boolean;
}>;
export declare const INSTALL_OUTPUTS: string[];
/** Build metadata pip writes beside the project (`<name>.egg-info`). */
export declare const isInstallMetadata: (name: string) => boolean;
/** Lockfiles a package install writes. */
export declare const INSTALL_LOCKFILES: string[];
/** Manifests an install may update; only their dependency fields may change (checked after the run). */
export declare const INSTALL_MANIFESTS: string[];
/** The install cage of one read-write root (carried out by ./contain-init.ts). */
export type InstallGuard = Readonly<{
    root: string;
    /** Top-level names the install may create or change. */
    writable: readonly string[];
    /** Top-level entries that existed at plan time. */
    existing: readonly string[];
    manifests: readonly string[];
    /** Top-level names of this run's placeholders (removed by the launcher afterwards). */
    ours: readonly string[];
}>;
/**
 * Made to exist (as empty read-only directories) at the top of every
 * read-write root when missing, so they cannot be created from inside.
 * The host sees an empty directory while the process runs; it is removed
 * afterwards if it is still empty.
 */
export declare const PLACEHOLDER_DIRS: string[];
/** The user's credential stores, relative to HOME; masked when inside a root. */
export declare const CREDENTIAL_PATHS: string[];
/** Credential-format DLP findings (structured formats only: no prose patterns). */
export declare const CREDENTIAL_DLP_IDS: Set<string>;
export declare function credentialFindings(text: string): string[];
export declare const SANDBOX_HOME = "/sandbox/home";
/** Where the name guard (./name-guard.c) is inside every view. */
export declare const NAME_GUARD_VIEW_PATH = "/.enclawed/name-guard";
export declare const CA_BUNDLE_PATHS: string[];
export declare const DNS_SERVER = "198.18.0.1";
export type PlanContext = Readonly<{
    /** The user's home directory (credential masks). */
    home: string;
    /** Uid/gid the process runs as inside the container. */
    uid: number;
    gid: number;
    /** Library resolver: shared libraries an ELF program loads (default: ldd). */
    libraries?: (realPath: string) => string[] | null;
    /** The name guard binary (./name-guard.ts): bound read-only into the view to start the command. */
    nameGuard?: string | null;
}>;
/** The system's multiarch shared-library directories (root-owned, writable by no one else). */
export declare function systemLibraryDirs(): string[];
/** Shared libraries of an ELF file, via the system's ldd (null: could not resolve). */
export declare function lddLibraries(realPath: string): string[] | null;
export declare function lookupProgram(name: string): string | null;
/**
 * Top-level names of `root` that git ignores (generated output: dist, build,
 * coverage, *.egg-info), when `root` is a git work tree. Read with git's own
 * matcher, with every configurable program off (no fsmonitor, no hooks).
 */
export declare function ignoredTopLevel(root: string): Set<string>;
/** Execution-configuration paths that exist inside `root` (bounded walk; node_modules skipped). */
export declare function findExecConfig(root: string): {
    paths: string[];
    truncated: boolean;
};
/** The kernel's Yama ptrace_scope (0..3), or null when it has no Yama. */
export declare function yamaPtraceScope(): number | null;
/** Decide the containment for a declaration. Reads the filesystem; starts nothing. */
export declare function planContainment(decl: ContainmentDeclaration, ctx: PlanContext): PlanResult;
/** The node toolchain a project script or package install needs: node, sh, env, npm's tree. */
export declare function nodeToolchain(): {
    programs: string[];
    roots: ContainmentRoot[];
};
