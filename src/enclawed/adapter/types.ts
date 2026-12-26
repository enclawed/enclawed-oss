// enclawed adapter kit: the normalized contract between a host agent CLI
// and Enclawed.
//
// The rule the kit exists for: every security decision lives in Enclawed. An
// adapter only maps its host's specifics onto these types: how the host's
// hook delivers a call (hook wiring), how the host's settings are written,
// how a person is asked (approval UI), and how the host process is started.
// It never decides whether a call may run.
//
//   host hook input ──adapter──▶ PreActionEvent ──engine──▶ Decision ──adapter──▶ host hook output
//   host tool result ──adapter──▶ PostActionEvent ──engine──▶ CleanOutcome ──adapter──▶ host rewrite
//
// Everything here is data: no host names in the logic, no I/O.

import type { PlanRefusalCode, RelayRefusalCode } from "../containment/index.js";
import type { FsTargetResult, FsWriteOp } from "../fs-reversibility.js";
import type { CapabilityToken } from "../skill-capabilities.js";
import type { PythonRunMatch } from "./python-inline-shape.js";
import type { SkillRun } from "./skill-types.js";

// ─── Agent events ───────────────────────────────────────────────────────

/**
 * What a call does, as the adapter maps the host's tool onto it. The adapter
 * owns this table (a host's tool names are host specifics); the engine
 * decides per kind. A tool the adapter does not know is "unknown", which the
 * engine treats as irreversible.
 */
export type ActionKind =
  /** Reads local files or lists them (no change anywhere). */
  | "read"
  /** Retrieves a URL the agent chose: data can leave in the request. */
  | "fetch"
  /** A search run by the host's own provider, not at a host the agent picks. */
  | "search"
  /** Bookkeeping inside the host session (todo lists, plan mode, questions). */
  | "session"
  /** Starts a subagent whose own calls come through the same hook. */
  | "agent"
  /** Creates, edits or deletes files. */
  | "fs-write"
  /** Runs a shell command. */
  | "shell"
  /** Calls a tool of an MCP server. */
  | "mcp"
  /** Loads a skill (packaged instructions and scripts). */
  | "skill"
  | "unknown";

export type ShellDialect = "posix" | "powershell";

/**
 * Who can answer an "ask" for this call: "person" when the host (or the
 * adapter's own prompt) reaches a person, "no-person" when it cannot (a
 * headless run, a bypass mode). The engine turns an ask into a deny when no
 * person can answer.
 */
export type ApprovalRoute = "person" | "no-person";

/** Who made the call: the host session and, for a subagent, its id. */
export type ActorRef = Readonly<{
  sessionId: string | null;
  subagentId: string | null;
}>;

/** A file the call names, as the agent gave it (the engine resolves it). */
export type ActionPath = Readonly<{
  /** The path string from the call (relative, absolute or starting with ~). */
  path: string;
  /** For a read: whether the tool also reaches below this path (a recursive search). */
  recursive?: boolean;
  /** For a read: the tool lists names that match (a glob tool) and reads no content. */
  listOnly?: boolean;
}>;

export type WriteTarget = ActionPath & Readonly<{ op: FsWriteOp }>;

export type SessionStartEvent = Readonly<{
  type: "session-start";
  actor: ActorRef;
  /** The host's own word for why it started (new, resume, ...), for the audit only. */
  source?: string | null;
  /** Facts about the launch the adapter wants on the record (policy source, admitted servers, ...). */
  details?: Readonly<Record<string, unknown>>;
}>;

export type SessionEndEvent = Readonly<{
  type: "session-end";
  actor: ActorRef;
  reason?: string | null;
}>;

/** One tool call before it runs. */
export type PreActionEvent = Readonly<{
  type: "pre-action";
  actor: ActorRef;
  /** The host's stable id for this call, when it has one (binding, audit). */
  callId: string | null;
  /** The host's tool name, as the host shows it. */
  tool: string;
  /**
   * The ids an Enclawed policy list may use for this tool: the host name
   * lowercased, plus the gateway's canonical id when there is one ("exec",
   * "write", "edit", "web_fetch", ...). Allowlists and pre-approvals match on
   * any of them.
   */
  policyIds: readonly string[];
  kind: ActionKind;
  /** The host's tool input, unchanged (digested for binding and audit). */
  params: Readonly<Record<string, unknown>>;
  /** Absolute working directory the call runs in. */
  cwd: string;
  /** fs-write: every file the call changes. */
  writes?: readonly WriteTarget[];
  /** read: every file or directory the call reads. */
  reads?: readonly ActionPath[];
  /**
   * read: the input keys the host passes to its search program as data
   * (after `--` or `-e`), never as an option. Every other string argument of a
   * read tool that is shaped like an option is refused (argument injection).
   */
  literalParams?: readonly string[];
  /** shell: the command line. */
  command?: Readonly<{ text: string; dialect: ShellDialect }>;
  /** fetch: the URL. */
  url?: string;
  /** mcp: the server and tool, in the host's normalized spelling. */
  mcp?: Readonly<{ server: string; tool: string }>;
  /** skill: the skill's name. */
  skill?: string;
  approvalRoute: ApprovalRoute;
  /** The host's own mode word (for the audit and the refusal text only). */
  hostMode?: string | null;
  /**
   * The turn the call belongs to: the id of the person's prompt that opened
   * it, as the adapter recorded it at the host's prompt-submit hook. Only a
   * prompt of the same turn (EngineOptions.personPrompt) answers the call.
   */
  turnId?: string | null;
}>;

/** One tool result before the model reads it. */
export type PostActionEvent = Readonly<{
  type: "post-action";
  actor: ActorRef;
  callId: string | null;
  tool: string;
  kind: ActionKind;
  params: Readonly<Record<string, unknown>>;
  /** The tool's result, in the host's own shape (the cleaner keeps the shape). */
  result: unknown;
  /**
   * Whether this result reaches the model as text the cleaner should read:
   * the adapter says so per tool (file reads, fetches, searches, shell output
   * and MCP results do; bookkeeping tools do not).
   */
  modelReads: boolean;
  /** The call failed (the result is the error). */
  failed?: boolean;
  /** The host's own mode word when it ran the call (./host-prompt.ts). */
  hostMode?: string | null;
}>;

/** An MCP server's tool definitions as the session sees them (a tools/list answer). */
export type McpDefinitionsEvent = Readonly<{
  type: "mcp-definitions";
  server: string;
  tools: readonly unknown[];
}>;

/** The adapter asks a person to approve a call the engine decided "ask". */
/** What an approval acts on (./approval-effect.ts). */
export type ApprovalTarget = Readonly<{
  kind: "path" | "host" | "program" | "tool";
  /** The target as shown (a path, a host, a program, a tool name). */
  name: string;
}>;

/** The effect of a call put to a person, in plain words (./approval-effect.ts). */
export type ApprovalEffect = Readonly<{
  /** One line: what the call does, whether it can be taken back, and to what. */
  summary: string;
  /** true: it cannot be taken back; false: it can; null: not known. */
  irreversible: boolean | null;
  /** What it acts on (the confirmation word is taken from it). */
  target: ApprovalTarget | null;
}>;

export type ApprovalRequest = Readonly<{
  type: "approval-request";
  id: string;
  callId: string | null;
  tool: string;
  /** Enclawed's reason, already safe to show (untrusted values quoted). */
  reason: string;
  /** The call's effect, to show first on the prompt. */
  effect: ApprovalEffect;
  /** The decision's reason codes (an adapter's never-remember rules key on these, not on text). */
  codes?: readonly ReasonCode[];
  /** The prompt's instruction line: what to type (the effect's word, then the code). */
  confirm: string;
  /**
   * What the person must type to approve (separators and case ignored): the
   * word taken from the effect's target, then a random code. Shown only on the prompt.
   */
  code: string;
  /** Digest of the call the approval is for (tool + every input key). */
  bindingDigest: string;
  issuedAt: number;
  expiresAt: number;
  /** What an "always" approval of it is keyed by (Decision.rememberKey), when the decision keyed it. */
  rememberKey?: Decision["rememberKey"];
  /** The inline-Python shape an "always" approval may remember (Decision.inlineShape). */
  inlineShape?: Decision["inlineShape"];
  /** The credential stores the call reaches, as its reason names them (Decision.reachedStores). */
  reachedStores?: Decision["reachedStores"];
}>;

/** What the person typed, and the call it is presented for. */
export type ApprovalAnswer = Readonly<{
  type: "approval-answer";
  requestId: string;
  typed: string | null;
  callId: string | null;
  tool: string;
  params: Readonly<Record<string, unknown>>;
}>;

export type AgentEvent =
  | SessionStartEvent
  | SessionEndEvent
  | PreActionEvent
  | PostActionEvent
  | McpDefinitionsEvent
  | ApprovalRequest
  | ApprovalAnswer;

// ─── Decision outcomes ──────────────────────────────────────────────────

export type Outcome = "allow" | "ask" | "deny";

/**
 * Why. Closed codes; three families carry a suffix: the shell classifier's
 * own code, the history basis, and the host mode that had no person.
 */
export type ReasonCode =
  | "hardware-dirty"
  | "hardware-unavailable"
  | "hardware-required-missing"
  | "device-commit-failed"
  | "file-changed-outside-agent"
  | "file-changed-outside-agent-exec"
  | "git-commit-accepts-changes"
  | "mcp-server-not-admitted"
  | "mcp-tool-not-pinned"
  | "mcp-tool-revoked"
  | "mcp-connector-not-allowed"
  | "repo-config-held"
  | "repo-config-conflict-resolution"
  | "skill-not-verified"
  | "tool-not-allowlisted"
  | "secret-path"
  | "link-leaves-project"
  | "too-long-to-review"
  | "git-environment"
  | "search-excludes-secrets"
  | "git-checkout-held"
  | "zsh-construct"
  | "contained-execution-unsandboxed-macos"
  | "shell-definition"
  | "process-view-path"
  | "path-dotdot-after-link"
  | "path-pattern-dotdot"
  | "process-cmdline"
  | "arguments-too-large"
  | "protected-path"
  | "enclawed-owned-path"
  | "project-contains-home"
  | "fetch-file-url"
  | "fetch-scheme-not-http"
  | "hardlinked-path"
  | "symlinked-path"
  | "exec-config-path"
  | "protection-undecided"
  | "untracked-overwrite"
  | "git-untracked"
  | "git-ignored"
  | "git-state-unknown"
  | "no-history"
  | "no-write-target"
  | "read"
  | "read-only-retrieval"
  | "person-named-url"
  | "temp-new-file"
  | "host-not-allowlisted"
  | "egress-host-not-allowlisted"
  | "session-internal"
  | "subagent"
  | "read-only-command"
  | "settings-env-overrides"
  | "git-config-runs-programs"
  | "mcp-tool"
  | "unknown-tool"
  | "pre-approved"
  | "malformed-event"
  | "engine-error"
  | "audit-unavailable"
  | "approved-by-person"
  | "not-approved"
  | "credential-path"
  | "environment-dump"
  | "secret-in-arguments"
  | "credential-handle"
  | "credential-destination"
  | "mcp-server-not-contained"
  | "containment-unavailable"
  | "containment-setup-failed"
  | "shell-definition-shadow"
  | PlanRefusalCode
  | RelayRefusalCode
  | "download-and-execute"
  | "nested-agent"
  | "privilege-escalation"
  | "scratch-file-operations"
  | "package-install"
  | "project-script"
  | "mcp-argument-role"
  | "mcp-argument-unchecked"
  | "read-argument-injection"
  | "host-self-approval"
  | "host-prompt-answerable"
  | "approval-not-from-person"
  | "contained-execution"
  | "contained-build"
  // A read-only line that runs on the host with none of the shell's aliases or functions (Decision.hostRun).
  | "shell-definitions-free"
  // An allowed write made a new hidden file or directory in the project (for review).
  | "hidden-file-created"
  // Rule B: a write without a person that makes a hidden name, or a new file of no ordinary type.
  | "write-invariant"
  // A write that changes, replaces or deletes a secret file (a key, an environment file, credentials).
  | "secret-file-change"
  | "mcp-contained-read-only"
  | "mcp-verified-effect-free"
  | "in-place-edit"
  | "git-fetch-configured-remote"
  | "git-clone-new-directory"
  | "git-add-host"
  | "git-local-write-host"
  | "git-commit-host"
  // An asked line whose asking parts the person's own latest prompt asks for (./person-prompt.ts).
  | "person-requested-verbatim"
  | "person-requested-operation"
  | "redirect-write"
  | "shell-syntax-error"
  | "skill-conformant"
  | "skill-nonconformant"
  | "executed-under-skill"
  | "skill-changed"
  | `shell:${string}`
  | `history:${string}`
  | `no-person:${string}`
  | `fs:${string}`
  | `workflow:${string}`;

/** Every reason Enclawed writes starts with this, so a person can tell its prompts and refusals apart. */
export const REASON_PREFIX = "Enclawed: ";

export type Decision = Readonly<{
  outcome: Outcome;
  /** Plain words for the person and the agent, starting with REASON_PREFIX. */
  reason: string;
  codes: readonly ReasonCode[];
  /** Enclawed's capability for the call, when it has one. */
  capability: CapabilityToken | null;
  /** true: history kept or irrelevant; false: cannot be taken back; null: not decided on reversibility. */
  reversible: boolean | null;
  /** The command line a contained run runs, when it is not the event's own (the person's aliases expanded). */
  containCommand?: string;
  /** What makes it a person's decision, in plain words ("creates a new Python environment in ~/venvs/x"); shown to the person, never a code. */
  consequence?: string;
  /**
   * What a remembered ("always") approval of this asked call may be keyed by, when the
   * engine decided it is one a person may approve for good beyond its exact words: a
   * history-preserving git push (no force, no deletion, no rewrite: a fast-forward or a
   * new branch) to one remote URL. Absent: the adapter's own exact-match rules apply.
   */
  rememberKey?: Readonly<{ kind: "git-push"; url: string }>;
  /**
   * Inline Python (python -c, a here-document) of a trusted environment asked
   * only because the reading could not verify it (nothing of it reaches the
   * network, credentials or the home): an "always" approval may remember this
   * shape instead of the words. The adapter saves `match` as the rule (with
   * its audit record and second factor), shows `scope` at the prompt as what
   * the rule would match, and passes its active rules back as
   * EngineOptions.pythonInlineShapes; such code then runs contained.
   */
  inlineShape?: Readonly<{ match: PythonRunMatch; scope: string }>;
  /**
   * A call asked or refused because it reaches a credential store: the stores
   * (absolute paths, sorted) its reason names, so an adapter's warning names
   * the same ones without working them out again.
   */
  reachedStores?: readonly string[];
  /**
   * A tool not on the person's allowedTools, asked instead of refused (a person
   * can be asked, and no administrator policy forbids it): the person may
   * approve this call once, or add the tool to their allowedTools (a policy
   * change the adapter makes with the second factor). Either way the call is
   * then decided by the tool's own rules: this decision already holds them.
   */
  toolOffer?: Readonly<{
    v: 1;
    tool: string;
    /** The ids an allowedTools entry may name for this tool (any one admits it). */
    policyIds: readonly string[];
    choices: readonly ("once" | "allow-tool")[];
  }>;
  /**
   * shell: the simple command of the line that made it not read-only (its
   * words, quoted from the agent's command), when the line parsed: what an
   * application shows as "asking because of".
   */
  segment?: string;
  /** fs-write: what the history did per target (snapshot kept, git-clean, scratch, or why not). */
  targets?: readonly FsTargetResult[];
  /**
   * shell: a project script, a package install, or a call made under a
   * verified skill (./skill-conformance.ts), which runs only inside a
   * containment (./contained-launch.ts).
   */
  contain?: Readonly<{
    kind: "project-script" | "package-install" | "skill";
    label: string;
    tool: string | null;
    /**
     * kind "package-install": virtual environments outside the project the
     * install installs into, read-write roots of its containment (real paths).
     */
    installRoots?: readonly string[];
    /** kind "skill": what runs, with the skill's admitted capabilities. */
    skill?: SkillRun;
    /**
     * A run offered containment because Enclawed read what it runs
     * (contained-execution): the code it read, by real path and SHA-256. The
     * containment enforces it: inside, no other file from the project or a
     * writable place is loaded or executed as code (../containment
     * code pins), so the run does not depend on the reading being complete.
     */
    code?: ContainedCode;
    /**
     * A contained build (contained-build): build tools whose scripts Enclawed
     * does not read run in the containment's build form
     * (../containment/build-mode.ts): no network, no code pins, the
     * project's secret files masked.
     */
    build?: ContainedBuild;
  }>;
  /**
   * shell: the line as it must run on the host with none of the shell's aliases
   * or functions (the engine's definitionsFreeHostRun); preAction makes it the rewrite.
   */
  hostRun?: string;
  /**
   * shell, run by the host: every file its redirections write was new when
   * decided. The line runs with the shell's noclobber on (`set -C`), so a `>`
   * creates its file exclusively: a file, link or FIFO that appears there before
   * it runs is never overwritten (the redirection fails instead).
   */
  exclusiveCreate?: true;
  /** The call as it must run (the contained command line); the adapter replaces the host's input with `params`. */
  rewrite?: Readonly<{ command: string; params: Readonly<Record<string, unknown>> }>;
}>;

/** A contained build: its tools, and the project's secret files its view shows empty. */
export type ContainedBuild = Readonly<{
  tools: readonly string[];
  /** Real paths of the project's files that hold a secret (masked in the view). */
  masks: readonly string[];
  /** Files that existed before the run whose mode the line changes (ContainedCode.modeChanges). */
  modeChanges?: readonly string[];
  /** The build's declared output directories (real paths): rule B lets any file name be made there. */
  outputs?: readonly string[];
  /** The session's scratch directories the build runs in or writes to (real paths): read-write in its view. */
  scratchRoots?: readonly string[];
  /** Project directories the line does not name, read-only in the view (ContainedCode.readOnlyDirs). */
  readOnlyDirs?: readonly string[];
  /** Project files the line does not name, read-only in the view (ContainedCode.readOnlyFiles). */
  readOnlyFiles?: readonly string[];
  /** The virtual environment a python of the build runs as (ContainedCode.pythonVenv). */
  pythonVenv?: PythonVenv;
  /** Data the line names outside the project, read-only (ContainedCode.extraReadRoots). */
  extraReadRoots?: readonly string[];
  /** ptrace kept for the run's own descendants (ContainedCode.traceOwnChildren). */
  traceOwnChildren?: true;
  /**
   * Directories outside the project that did not exist and that the build
   * creates (python -m venv NEW): made empty just before the run, read-write,
   * noexec (ContainedCode.newWriteRoots).
   */
  newWriteRoots?: readonly string[];
  /**
   * The line is only the system python's own `python -m venv NEW` (nothing of
   * the project can load in it): the environments it makes there are trusted
   * as it leaves them.
   */
  trustNewVenvs?: true;
}>;

/** The code a contained run may load from the project: what Enclawed read. */
export type ContainedCode = Readonly<{
  /** The run writes nothing: the project is mounted read-only and nothing was snapshotted (a process listing). */
  readOnlyProject?: true;
  /** The project's secret files, shown empty and read-only in the run's view. */
  masks?: readonly string[];
  /**
   * A read-only run: the directories its masks were found below (what it
   * walks), found again at launch. Absent: the project and the extra roots.
   */
  maskRoots?: readonly string[];
  /** Directories outside the project mounted read-only for this read-only run. */
  extraReadRoots?: readonly string[];
  /**
   * The session's own scratch directories (validScratchRoots: this user's,
   * private) holding a script the run executes: mounted read-write (as a
   * contained build's scratch; history is irrelevant there) and noexec, the
   * project read-write as usual; the script runs only as one of the code
   * pins (the content Enclawed read). Checked again at launch.
   */
  scratchScriptRoots?: readonly string[];
  /**
   * The line runs a debugger or system-call tracer on a program it starts
   * (gdb --args, strace, ltrace): ptrace is kept for the run's own
   * descendants, only where the kernel's Yama ptrace_scope is 1.
   */
  traceOwnChildren?: true;
  /**
   * Directories of the project (real paths) the line does not name, mounted
   * read-only: the project held more files git does not keep than one
   * snapshot takes, and the run cannot change these, so they were not
   * snapshotted. Checked again at launch (inside the project, no link).
   */
  readOnlyDirs?: readonly string[];
  /**
   * Regular files of the project (real paths) the line does not name, mounted
   * read-only: each is larger than Enclawed's history keeps, and the run cannot
   * change it, so it was not snapshotted. Checked again at launch (inside the
   * project, a regular file, no link).
   */
  readOnlyFiles?: readonly string[];
  /**
   * Directories outside the project that did not exist and that the run
   * creates (a new virtual environment): made empty just before the run and
   * mounted read-write, noexec. Nothing was there, so nothing needs history.
   */
  newWriteRoots?: readonly string[];
  /**
   * Data a contained shell itself reads from the project or another writable
   * place (its `<` inputs): with the files below, the only bytes it reads there.
   */
  reads?: readonly Readonly<{ path: string; sha256: string }>[];
  files: readonly Readonly<{
    path: string;
    sha256: string;
    exec: boolean;
    /** A shell script: the contained shell runs `contentBase64` (what Enclawed read) in its place. */
    shell?: true;
    contentBase64?: string;
  }>[];
  /**
   * SHA-256 (hex) of each program a runner of the line reads from a
   * here-document on its standard input (`python3 - <<'EOF'`): the guard runs
   * standard-input code only with one of these digests.
   */
  stdin?: readonly string[];
  /**
   * Text a shell of the line runs with -c (`sh -c TEXT`, a package script's
   * line), besides the line itself: the contained shell runs no other -c text.
   */
  shellText?: readonly string[];
  /**
   * Files that existed before the run whose mode the line changes (chmod),
   * by real path: each one this session created (its prior state is no file,
   * so no mode needs keeping). The containment changes no other existing
   * file's mode.
   */
  modeChanges?: readonly string[];
  /**
   * Files (real paths) that existed before the run and that the line deletes,
   * each one Enclawed found to be kept (this session made it, git tracks it,
   * or the line keeps its content) with its snapshot taken first: the only
   * files there before the run that the run may remove.
   */
  deletes?: readonly string[];
  /**
   * The project's virtual environment a Python runner of the line runs as
   * (real paths): the interpreter is the toolchain's own (its pyvenv.cfg home),
   * the environment is read-only in the run, and its site-packages are on the
   * guard's path and trusted as toolchain code (installs into it are decided).
   */
  pythonVenv?: PythonVenv;
}>;

export type PythonVenv = Readonly<{
  dir: string;
  site: string;
  /** pyvenv.cfg include-system-site-packages. */
  systemSite: boolean;
  /**
   * The environment's interpreters that are copies of its home interpreter
   * (python -m venv --copies), by real path: the containment starts each as
   * the home interpreter, guarded, never the copy's own bytes.
   */
  copies?: readonly string[];
}>;

/** What the cleaner did to one result. */
export type CleanerAudit = Readonly<{
  mode: CleanerMode;
  removed: number;
  kinds: readonly string[];
  hiddenHtml?: readonly string[];
  withheld?: number;
  applied: boolean;
}>;

export type CleanerMode = "on" | "off" | "audit";

export type CleanOutcome = Readonly<{
  /** true when `output` replaces the result. */
  changed: boolean;
  /** The replacement, in the result's own shape (only string values differ). */
  output?: unknown;
  /**
   * Enclawed's note to the model, to be delivered OUT OF BAND (the host's
   * hook context channel), never inside the tool output.
   */
  note?: string;
  audit: CleanerAudit | null;
}>;

/** An audit record the engine wants appended (the framework's AuditLogger shape). */
export type AuditInput = Readonly<{
  type: string;
  actor: string;
  level: string | null;
  payload: unknown;
}>;

/** Where the engine writes its records. The framework's AuditLogger satisfies it. */
export type AuditSink = Readonly<{
  append(input: AuditInput): Promise<unknown>;
}>;

/** A Decision plus the record that was written for it (or that failed). */
export type HandledDecision = Decision &
  Readonly<{
    /** What the host should be told; differs from outcome only after an approval or an audit failure. */
    answer: Outcome;
    answerReason: string;
    audited: boolean;
  }>;

// ─── Host capabilities (portability requirements R1–R4) ─────────────────

export type Documented<T extends string> = T | "not-documented";

/**
 * What the host CLI provides, as the codenclawed paper's portability section
 * lists it. R1 is necessary (without it there is no reference monitor); R2 is
 * needed only for the cleaner; R3 and R4 make the monitor reliable against a
 * hostile repository and hostile processes in the session.
 */
export type HostCapabilities = Readonly<{
  host: string;
  /** R1: a blocking pre-tool hook. */
  preToolHook: Readonly<{
    /** It can deny a call before it runs. */
    canDeny: boolean;
    /** It sees built-in, shell, file and MCP calls. */
    coversAllTools: boolean;
    coversSubagents: Documented<"yes" | "implied" | "no">;
    /** What a crashed or timed-out hook does: block, block when configured, or let the call run. */
    onFailure: Documented<"blocks" | "blocks-when-configured" | "continues">;
    /** An external program (preferred) or a plugin inside the host process. */
    delivery: "external-program" | "in-process-plugin";
  }>;
  /** R2: replacing a tool's output before the model reads it. */
  outputRewrite: Documented<"full" | "partial" | "append-only" | "none">;
  /** R3: adding hooks for one session above what a repository can supply. */
  settingsInjection: Readonly<{
    channel: Documented<"flag" | "environment" | "none">;
    ranksAboveRepository: Documented<"yes" | "no">;
    /** The launcher can see (and refuse) hooks and command settings a project adds. */
    projectHooksVisible: Documented<"yes" | "no">;
  }>;
  /** R4: an on-disk transcript of every call with a stable call id. */
  transcript: Readonly<{
    onDisk: Documented<"yes" | "no">;
    stableCallIds: Documented<"yes" | "no">;
    formatStable: Documented<"yes" | "no">;
  }>;
}>;

export type PortabilityRequirement = "R1" | "R2" | "R3" | "R4";

export type PortabilityAssessment = Readonly<{
  /** false: the host cannot be wrapped (no blocking pre-tool hook). */
  supported: boolean;
  met: readonly PortabilityRequirement[];
  /** Plain sentences: what is missing and what the adapter must do about it. */
  gaps: readonly string[];
  /** The input cleaner can rewrite results (R2 full). */
  cleanerApplies: boolean;
}>;

// ─── Containment of what a session launches (MCP servers, project scripts) ──

/** What is launched outside the host's own tool loop. */
export type ContainedLaunch = Readonly<{
  kind: "mcp-server" | "project-script" | "package-install";
  /** The program and arguments exactly as they would run. */
  argv: readonly string[];
  cwd: string;
  env: Readonly<Record<string, string>>;
  /** Filesystem roots the launch may see, each read-only or read-write. */
  roots: readonly Readonly<{ path: string; mode: "ro" | "rw" }>[];
  /** Hosts it may reach (through the containment's relay); empty: no network. */
  egress: readonly string[];
  /** Why it runs (the server's name, the script's name), for the record. */
  label: string;
  /** package-install: the package manager (npm, pnpm, yarn, bun, pip, pip3, uv, poetry); required. */
  tool?: string;
}>;

/** A launch that runs contained, or why it cannot. */
export type ContainmentOutcome =
  | Readonly<{ ok: true; pid: number; stop(): Promise<void> }>
  | Readonly<{ ok: false; code: string; reason: string }>;

/**
 * SEAM: the containment that every MCP server and project script a session
 * launches goes through (src/enclawed/containment provides it). An adapter
 * never spawns them itself. With no containment available, a launch is
 * refused (launchContained).
 */
export interface LaunchContainment {
  /** Whether this machine can contain launches (namespaces, a sandbox backend). */
  available(): Readonly<{ ok: boolean; reason: string | null }>;
  launch(spec: ContainedLaunch): Promise<ContainmentOutcome>;
}
