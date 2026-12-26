// enclawed adapter kit: the engine's options, the decision helpers and the
// resolved call context, shared by the rule modules (./path-rules.ts,
// ./engine.ts). Not an adapter-facing surface beyond the exported types.

import path from "node:path";
import type { FsHistoryOutcome, PrepareFsHistoryParams } from "../fs-reversibility.js";
import type { HardwareGateDecision } from "../hardware-tool-gate.js";
import type { Policy } from "../policy.js";
import type { ApprovalLedger } from "./approval.js";
import type { CallCommitter } from "./call-commitment.js";
import type { ScriptContainer } from "./contained-launch.js";
import type { ShellClassifier } from "./contracts.js";
import type { TaintStore } from "./exec-taint.js";
import type { FileIntegrityLedger } from "./file-integrity.js";
import { nodeFsProbe, type FsProbe, type ProtectedSet } from "./fs-probe.js";
import type { BoundCredential } from "./host-env.js";
import type { HostProgramPin } from "./host-program-pins.js";
import type { HostPromptGuard } from "./host-prompt.js";
import type { HostReadOnlyCommand } from "./host-readonly-forms.js";
import type { McpSession } from "./mcp.js";
import type { ModuleGraphPin } from "./module-graph-pin.js";
import type { PersonPrompt } from "./person-prompt.js";
import type { PythonRunMatch } from "./python-inline-shape.js";
import type { ConflictGrants, HoldStore } from "./repo-config-hold.js";
import {
  isExecConfigPath,
  isExecConfigDir,
  allow,
  deny,
  upperFirst,
  irreversible,
  personOnly,
  type ExecConfigOption,
} from "./rule-decisions.js";
import { withSecretVerdicts, type SecretScanCache } from "./secret-scan-cache.js";
import type { ShellDefinitions } from "./shell-definitions.js";
import type { SkillSet } from "./skill-types.js";
import type { ActorRef, AuditSink, CleanerMode, PreActionEvent } from "./types.js";
import type { VenvTrustStore } from "./venv-trust.js";
import type { WorkflowProfile } from "./workflow.js";

// ─── Inputs the engine decides with ─────────────────────────────────────

export type { ShellClassifier, ShellVerdict } from "./contracts.js";

export const conservativeShellClassifier: ShellClassifier = {
  classify: () => ({ readOnly: false, code: "not-classified" }),
};

export type { SkillSet } from "./skill-types.js";

export type HistoryAccess = Readonly<{
  store: NonNullable<PrepareFsHistoryParams["store"]>;
  /** Default: the framework's prepareFsWriteHistory. */
  prepare?: (p: PrepareFsHistoryParams) => Promise<FsHistoryOutcome>;
}>;

export type EngineOptions = Readonly<{
  /**
   * The command a person runs to restore a kept snapshot, as this host names it (shown in
   * reasons as "undo with: ..."); default "enclawed history restore".
   */
  historyRestoreCommand?: string;
  /** The adapter's host id (host data): prefixes audit record types and agent ids. */
  host: string;
  policy: Policy;
  projectDir: string;
  home?: string | null;
  history: HistoryAccess;
  /** Default: the framework's checkHardwareRootForToolCall (cached state, never the device). */
  hardware?: (tool: string, actor: string) => HardwareGateDecision | Promise<HardwareGateDecision>;
  /** Enclawed's own state, policy, audit log, history and code. */
  protected?: ProtectedSet | null;
  /** Files no read and no command of the agent may reach (session secrets, the host's login, signer keys). */
  secretPaths?: readonly string[];
  /**
   * Enclawed's own state (the state directory, the audit log, the venv-trust
   * store, approval rules, kept file-integrity copies, taint logs): no read,
   * search or command of the agent reaches them, as secretPaths. The history
   * store's directory is always among them (taken from `history.store`), so a
   * host cannot leave out where kept copies of secrets live.
   */
  stateRoots?: readonly string[];
  /** Operator-declared paths whose untracked files the agent may overwrite without a person. */
  overwritablePaths?: readonly string[];
  /** Extra file names / directory segments that configure what runs later on this host. */
  execConfig?: ExecConfigOption;
  /** A settings file sets a variable that changes what shell commands run (env-trust changesShellCommands), described; or null. */
  shellEnvRisk?: string | null;
  /**
   * The variables the repository's own settings set that change what
   * commands run (env-trust changesShellCommands), even when the host pins
   * them for this session. While any is set, a command that runs code is
   * not offered containment unless it sets or clears each itself.
   */
  repositoryEnv?: readonly string[] | null;
  /**
   * The URLs the person named in this session's task (./person-urls.ts
   * personUrlsOf over the person's own text: the host's prompt argument or
   * its user-prompt event, never a file, a tool result or model output).
   * A plain GET of exactly one of them (WebFetch, or curl with only quiet,
   * fail, follow and timeout options into read-only commands) needs no person.
   */
  personUrls?: readonly string[] | null;
  /**
   * The complete environment the agent's shell commands run with. The
   * adapter passes it only when it knows that environment exactly: a host
   * whose shell also takes what the login shell's startup files export (a
   * shell snapshot) runs with variables the hook process never sees, and
   * then the adapter passes null. With it, an environment print filtered to
   * lines that hold no credential needs no person (./env-filter.ts), and
   * $NAME, gh and inline-code rules may read it. Absent: they all ask.
   */
  environment?: Readonly<Record<string, string>> | null;
  /**
   * The host application's own CLI forms that only read
   * (./host-readonly-forms.ts). Each entry is either
   *
   * - an exact argument vector (for example `["mytool", "status"]`): a
   *   simple command whose words equal it, word for word, is read-only; no
   *   prefix or pattern matching (`mytool status --fix` is not `mytool
   *   status`); or
   * - a form spec, version 1 (HostReadOnlyForm): `{ v: 1, words, options?,
   *   flags? }`, the fixed words then named options each with a typed value
   *   (`{ type: "project-path" }`, `{ type: "positive-integer" }`,
   *   `{ type: "enum", values }`) and valueless flags, each at most once,
   *   nothing else. A spec of an unknown version, or malformed, matches
   *   nothing.
   *
   * A word whose value the line does not know (a variable, `$(...)`, a glob)
   * never matches. The program word must still resolve along the session's
   * PATH to a file the agent cannot write (the program-path check every
   * allowlisted program passes), and path words are checked as reads. The
   * adapter lists only forms its own code proves read-only.
   */
  hostReadOnlyCommands?: readonly HostReadOnlyCommand[] | null;
  /**
   * The person's own latest prompt (./person-prompt.ts, version 1: { v: 1,
   * text, at, turnId }), as the host's prompt-submit hook received it and the
   * adapter kept it in the session's protected state: never tool output, a
   * file or model text. A line the engine would ask about is allowed when each
   * part that needs a person is a command the prompt wrote out, or an
   * operation it names by the closed keyword list, and the call's turnId
   * (PreActionEvent.turnId) is the prompt's. Absent: nothing changes.
   */
  personPrompt?: PersonPrompt | null;
  /**
   * What an administrator (or the flavor's base policy) fixes about tools, which
   * the person cannot widen: `allowedTools` (when set, a tool outside it is
   * refused even when a person could be asked) and `deniedTools` (always
   * refused). Absent: a tool outside the person's allowedTools is asked of a
   * person, when one can be asked (Decision.toolOffer).
   */
  /**
   * The shapes of inline Python the person approved "always"
   * (./python-inline-shape.ts, offered as Decision.inlineShape): inline code
   * of a trusted environment's interpreter, given the same way (-c or a
   * here-document), in the same project, writing by redirection into the same
   * directories, that the reading refuses runs as a contained build instead of
   * asking. Code reaching the network, credentials or the home is still asked.
   * Absent: none.
   */
  pythonInlineShapes?: readonly PythonRunMatch[] | null;
  adminTools?: Readonly<{
    allowedTools?: ReadonlySet<string> | null;
    deniedTools?: ReadonlySet<string> | null;
  }> | null;
  /**
   * The adapter's own installed programs, pinned by content
   * (./host-program-pins.ts buildHostProgramPin: a manifest of the installed
   * package tree and of the node binary it runs with, made by the adapter at
   * a decided install or update and kept in its own state). A PATH program
   * that is not a system program (not root-owned along its whole path) is
   * verified only when it lies in one of these trees and the tree, and the
   * node PATH finds, still match the manifest. A module-graph pin
   * (./module-graph-pin.ts buildModuleGraphPin) covers only what the
   * program's entry points can load, and verifies only those entries.
   */
  hostProgramPins?: readonly (HostProgramPin | ModuleGraphPin)[] | null;
  /**
   * The session's own temporary directory: one the adapter created for this
   * session (mkdtemp, 0700, this user's), that nothing outside the session
   * reads. A host write that creates a file there (or a directory) needs no
   * person. Elsewhere in the machine's temporary directories it does: host
   * tools keep code there that they later run unchecked (tool caches).
   * Absent: no temporary location is scratch but the policy's scratch paths.
   */
  privateTmp?: string | null;
  /**
   * The agent CLI's own per-user temporary folders, declared by the adapter
   * as host scratch (an agent CLI's per-user folder in /tmp, which it gives the
   * agent for scratch files). The adapter passes each only after checking it
   * is a directory of this user, mode 0700, writable by no one else, as its
   * real path; the engine checks the same again and ignores one that is not.
   * A new file (or directory) there needs no person, as in privateTmp; a
   * file that exists there is decided as any (history, untracked overwrite),
   * and exec-config and protected paths are never scratch. The engine never
   * infers such a folder from its name.
   */
  hostScratchRoots?: readonly string[] | null;
  /**
   * The aliases and functions defined in the shell the agent's commands run
   * in (./shell-definitions.ts): what the host's shell sources before the
   * command (a snapshot of the person's login shell, startup files). The
   * functions `environment` exports (BASH_FUNC_NAME%%) are added by the kit.
   * A command word that is an alias or a function is never decided as the
   * program of its name. Absent, null or "unknown" (the adapter cannot
   * establish them): no command word is, so no shell command is read-only
   * and nothing is offered containment; pass NO_SHELL_DEFINITIONS for a
   * shell known to define nothing.
   */
  shellDefinitions?: ShellDefinitions | "unknown" | null;
  /**
   * The shell the host runs the agent's command line in, when the adapter
   * knows it is bash and that nothing it runs first sets a trap or an
   * environment of its own (only aliases, functions and shell options are
   * defined first, as a login-shell snapshot does). A contained command line
   * (./shell-definitions.ts CONTAINED_LAUNCH_PREFIX) then reaches its
   * containment whatever the shell defines, so containment is offered even
   * when shellDefinitions is "unknown". Absent or null: the contained line is
   * decided against shellDefinitions as any line is.
   */
  hostShell?: "bash" | null;
  /**
   * The language the host's shell reads the agent's lines in: "bash", "zsh",
   * or null (not known: the stricter reading of both). Unless it is "bash", a
   * line with a construct zsh reads differently from the reader's grammar
   * asks (./zsh-divergence.ts).
   */
  shellDialect?: "bash" | "zsh" | null;
  /** Tests: the platform the engine decides for (default process.platform). */
  platform?: NodeJS.Platform;
  /**
   * The PATH the host's shell runs the agent's command line with, when the
   * adapter knows it (with hostShell): a line that is read-only but for the
   * shell's unknown definitions runs on the host with exactly this PATH and
   * none of them (the engine's definitionsFreeLine).
   */
  hostPath?: string | null;
  /** Internal (set by the engine for a definitions-free run): the PATH programs are resolved along. */
  pinnedPath?: string | null;
  /** Default: strictShellClassifier (./shell-readonly.ts). */
  shell?: ShellClassifier;
  mcp?: McpSession | null;
  skills?: SkillSet | null;
  /** The session's workflow profile (./workflow.ts): anything it does not list is denied. */
  workflow?: WorkflowProfile | null;
  fs?: FsProbe;
  audit?: AuditSink | null;
  cleanerMode?: CleanerMode;
  /** Remembers what was decided per call, to tell whether what ran is what was checked. Default: in memory. */
  decided?: DecidedStore;
  approvals?: ApprovalLedger;
  /** The credential handles the host was started with (./host-env.ts): bound to their destinations. */
  credentials?: readonly BoundCredential[];
  /** Network-origin files of this session (./exec-taint.ts). The engine keeps one in memory when none is given. */
  taint?: TaintStore;
  /** The session's repository-configuration hold (./repo-config-hold.ts): while held, every call is denied. */
  repoConfigHold?: HoldStore | null;
  /**
   * No launcher prompt (the host's own prompt only): the write that resolves
   * a held conflict is asked there, with a grant in this file-backed ledger
   * (./repo-config-hold.ts askConflictResolution / completeConflictResolution).
   */
  conflictGrants?: ConflictGrants | null;
  /**
   * No prompt of Enclawed's own: an "ask" goes to the host's prompt, which
   * may approve a pending call by itself (./host-prompt.ts). Asked there only
   * when the host cannot, or when the write can be put back; checked on the
   * host's post-tool event.
   */
  hostPrompt?: HostPromptGuard | null;
  /** Runs project scripts and package installs contained (./contained-launch.ts scriptContainer); without one they are refused. */
  containScripts?: ScriptContainer | null;
  /**
   * Why this session has no containment, when the adapter knows (the framework's
   * containmentSupport().reason, as its launcher found it): said in the refusal of
   * a line that may run only contained. Absent: the refusal names no cause.
   */
  containmentUnavailableReason?: string | null;
  /**
   * With a hardware root held: has the device holder sign a commitment to each
   * decision (./call-commitment.ts) before it is recorded and answered. A call
   * that cannot be committed is denied.
   */
  commit?: CallCommitter | null;
  /** The project's record of files at the last audited state (./file-integrity.ts): a changed file's use is denied or asked. */
  fileIntegrity?: FileIntegrityLedger | null;
  /**
   * The virtual environments a contained run may trust as toolchain code, by
   * fingerprint (./venv-trust.ts fileVenvTrustStore, a file of Enclawed's own
   * state, never in the project; the same file the script container records
   * decided installs in). None: no environment is trusted, its runs ask.
   */
  venvTrust?: VenvTrustStore | null;
  /**
   * What the secret walks found, by content identity, kept across decisions
   * (./secret-scan-cache.ts fileSecretScanCache, a file of Enclawed's own
   * state, never in the project). None: kept only for this process.
   */
  secretScanCache?: SecretScanCache | null;
}>;

export interface DecidedStore {
  remember(callId: string, digest: string): void | Promise<void>;
  recall(callId: string): string | null | Promise<string | null>;
}

export function memoryDecidedStore(): DecidedStore {
  const m = new Map<string, string>();
  return {
    remember: (id, d) => {
      m.set(id, d);
      if (m.size > 4096) {
        m.delete(m.keys().next().value as string);
      }
    },
    recall: (id) => m.get(id) ?? null,
  };
}

// The decision helpers and the exec-config path rules live in ./rule-decisions.ts.
export {
  isExecConfigPath,
  isExecConfigTarget,
  isExecConfigDir,
  isBuildFilePath,
  allow,
  deny,
  upperFirst,
  irreversible,
  personOnly,
  type ExecConfigOption,
} from "./rule-decisions.js";

export function hostOf(url: unknown): string | null {
  try {
    return new URL(String(url)).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** The agent id kept in history entries and audit records: host, session and subagent. */
export function historyAgentId(host: string, actor: ActorRef): string {
  if (!actor.sessionId) {
    return actor.subagentId ? `${host}:${actor.subagentId}` : host;
  }
  return actor.subagentId
    ? `${host}:${actor.sessionId}/${actor.subagentId}`
    : `${host}:${actor.sessionId}`;
}

export function actorOf(host: string, actor: ActorRef): string {
  if (actor.subagentId) {
    return `${host}:${actor.subagentId}`;
  }
  return actor.sessionId ? `${host}:${actor.sessionId}` : host;
}

// ─── Resolved context ───────────────────────────────────────────────────

export type Ctx = Readonly<{
  event: PreActionEvent;
  opts: EngineOptions;
  fs: FsProbe;
  home: string | null;
  cwd: string;
  /**
   * The shell decision's second pass: its questions (a credential read, an
   * environment print, another agent CLI) do not end it, so a refusal later
   * in the line's checks is found (decideShell takes the more restrictive).
   */
  askless?: boolean;
}>;

export function contextOf(event: PreActionEvent, opts: EngineOptions): Ctx {
  return {
    event,
    opts,
    fs: withSecretVerdicts(opts.fs ?? nodeFsProbe(), opts.secretScanCache ?? null),
    home: opts.home ?? null,
    cwd: path.isAbsolute(event.cwd) ? event.cwd : opts.projectDir,
  };
}
