// enclawed adapter kit: the host-agnostic decision engine.
//
// Every security decision an adapter needs, behind the normalized contract
// (./types.ts), on top of the framework's own modules:
//
//   hardware halt         ../agent-tool-guard.ts checkHardwareRootForToolCall
//   write history         ../fs-reversibility.ts prepareFsWriteHistory, ../history-store.ts
//   policy                ../policy.ts (allowlists, pre-approvals, history opt-outs)
//   MCP drift             ../mcp-tool-pins.ts (via ./mcp.ts)
//   audit                 ../audit-log.ts AuditLogger (any AuditSink)
//   DLP in audit records  ../dlp-scanner.ts redact
//
// and the rules codenclawed proved in its red-team rounds, ported here:
// protected and secret paths, hard links, symlinks, files that configure what
// runs later, overwriting a file git does not keep, egress to hosts off the
// allowlist, settings that change what shell commands run, irreversible
// actions with no person to ask, the input cleaner, approval binding.
//
// The reversibility rule: a call is reversible when the data it affects has a
// history, or when its history is irrelevant. Reversible calls run;
// irreversible calls wait for a person unless the operator pre-approved the
// tool, and are refused where no person can be asked.
//
// Decisions are pure given the event, the policy and the injected probes
// (filesystem facts, hardware state, history store). The order of the rules
// below is the order codenclawed's gate applies them.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { seatbeltWorks } from "../containment/seatbelt.js";
import { redact as dlpRedact } from "../dlp-scanner.js";
import { prepareFsWriteHistory } from "../fs-reversibility.js";
import { checkHardwareRootForToolCall } from "../hardware-tool-gate.js";
import { canonicalJson } from "../mcp-tool-pins.js";
import { CAPABILITY, isCapabilityToken, isIrreversible } from "../skill-capabilities.js";
import { auditedActionScope } from "./action-scope.js";
import { approvalEffect } from "./approval-effect.js";
import { rememberPlanOfLine } from "./approval-parts.js";
import { ApprovalLedger, bindingOf, type ApprovalVerdict } from "./approval.js";
import { buildBaseInterpreterPin, type BaseInterpreterPin } from "./base-interpreter-pin.js";
import { type CallCommitmentCall, evidenceCovers } from "./call-commitment.js";
import { projectSecretMasks } from "./contained-build.js";
import { compilerProgram, validScratchRoots } from "./contained-compile.js";
import {
  containedExecution,
  expandGlob,
  gitBlobId,
  projectSnapshotPlan,
  unnamedProjectDirs,
  absentVersionProbe,
  hostVersionProbe,
  pythonReadLiterals,
} from "./contained-exec.js";
import {
  commandReachesCredential,
  credentialBelow,
  credentialFindings,
  credentialPathOf,
  dumpsEnvironment,
  printsNamesOnly,
  credentialStoreOf,
  credentialStoresBelow,
  readReachesCredential,
  maskProcessListing,
  redactCredentialsIn,
  stringsOf,
  TOO_DEEP,
  type CredentialHit,
} from "./credentials.js";
import { envPrintsNoCredential } from "./env-filter.js";
import { canonicalOf, codeLoadingEnvOf, type CodeRuntime } from "./env-trust.js";
import { execProvenance, pipInstallKind } from "./exec-provenance.js";
import {
  memoryTaintStore,
  settleTaint,
  taintEffects,
  taintViewOf,
  type TaintStore,
} from "./exec-taint.js";
import {
  bracketsAuditedAction,
  FILE_CHANGED_CODE,
  fileIntegrityAskRule,
  fileIntegrityDenyRule,
  type TouchedFile,
} from "./file-integrity.js";
import { findMayPrint } from "./find-expr.js";
import { expandHome, isInside, isProtectedPath } from "./fs-probe.js";
import { ghInert, ghReadRefusal } from "./gh-cli.js";
import { gitObjectSecret, gitPrintsContent, TEXT_FILTERS } from "./git-object-secret.js";
import { gitCommandStarts, sessionGitEnvPrograms } from "./git-programs.js";
import { gitStoredCredential } from "./git-stored-credential.js";
import {
  gitAgrees,
  FETCH_SAFE_GIT_ENV,
  gitAddRefusal,
  gitDirFrom,
  gitFetchRefusal,
  gitRepoStarts,
  hooksRunBy,
  LOCAL_WRITE_SUBS,
  localGitWriteRefusal,
  incomingLinksOf,
  localWriteChangedPaths,
  localWriteTargets,
  worktreeRestoreOf,
  gitCommitRefusal,
} from "./git-writes.js";
import { commandNamesHandle, destinationAllowed, handlesIn, redactHandles } from "./host-env.js";
import {
  askAtHostPrompt,
  completeHostPromptAsk,
  hostPromptHold,
  type HostPromptCompletion,
} from "./host-prompt.js";
import { mcpEffectVerdict } from "./mcp-effects.js";
import { checkArgumentRoles } from "./mcp-roles.js";
import { describeMcpToolDrift, type McpAdmissionRecord, type McpAdmitted } from "./mcp.js";
import { NOTICE_CONTEXT, cleanToolResult } from "./output-cleaner.js";
import {
  commandNamesProtected,
  enclawedOwnedSet,
  commandNamesSecret,
  createdThisSession,
  decideFsWrite,
  GUARD_ENFORCED,
  loadedByAgentPlugin,
  loadedByEnvrc,
  meetsSecret,
  newTempFile,
  pathWords,
  redirectTarget,
  tempScratchDir,
} from "./path-rules.js";
import {
  promptAnswerable,
  promptArgvs,
  promptDigest,
  promptForCall,
  promptNamesOperation,
  promptWords,
} from "./person-prompt.js";
import { isPersonNamedDevTcpGet, isPersonNamedUrl, personNamedGet } from "./person-urls.js";
import { escalationIn } from "./privilege.js";
import {
  programWords,
  runtimesOf,
  unverifiedProgramIn,
  unverifiedProgramOf,
} from "./program-path.js";
import { projectSecretValues, redactProjectSecretsIn } from "./project-secrets.js";
import { protectedAliasOf } from "./protected-aliases.js";
import {
  isNodeGetOf,
  isPurePythonFilter,
  isPureSedFilter,
  isTrFilter,
  pythonCodeIsGetOf,
  pythonIsPureReader,
} from "./pure-code.js";
import {
  describePythonInlineMatch,
  validPythonInlineMatch,
  type PythonRunMatch,
} from "./python-inline-shape.js";
import { importsOnlyStdlib, pythonRunOf } from "./python-run.js";
import { askConflictResolution, repoConfigHoldReason } from "./repo-config-hold.js";
import { isAgentInstructionPath, isBuildFilePath } from "./rule-decisions.js";
import {
  actorOf,
  allow,
  contextOf,
  deny,
  isExecConfigPath,
  isExecConfigTarget,
  historyAgentId,
  hostOf,
  irreversible,
  memoryDecidedStore,
  personOnly,
  type Ctx,
  type DecidedStore,
  type EngineOptions,
} from "./rule-kit.js";
import { beginSecretScanBudget } from "./secret-content.js";
import { redactSecretAssignments } from "./secret-content.js";
import {
  OPAQUE,
  OPAQUE_DIGITS,
  OPAQUE_HEX,
  parseCompound,
  type Fileset,
  type SimpleCommand,
} from "./shell-compound.js";
import {
  aliasesLexNeutral,
  containedCommandLine,
  isContainedLaunchLine,
  NO_SHELL_DEFINITIONS,
  definesNothing,
  expandAliases,
  lineMayInvokeDefinition,
  resolveShellDefinitions,
  shadowedCommandIn,
  shadowOf,
  type ResolvedDefinitions,
} from "./shell-definitions.js";
import { classifyArgv, strictShellClassifier } from "./shell-readonly.js";
import { attributeSkillCall, type SkillRun } from "./skill-conformance.js";
import { pathsInWord, patternRefusal, targetPathRefusal } from "./target-path.js";
import {
  REASON_PREFIX,
  type ActorRef,
  type ApprovalRequest,
  type CleanOutcome,
  type ContainedCode,
  type Decision,
  type ReasonCode,
  type HandledDecision,
  type McpDefinitionsEvent,
  type Outcome,
  type PostActionEvent,
  type PreActionEvent,
  type SessionEndEvent,
  type SessionStartEvent,
} from "./types.js";
import { quoteUntrusted as q, sanitizeText, showPath } from "./untrusted.js";
import type { VenvTrustStore } from "./venv-trust.js";
import { workflowVerdict } from "./workflow.js";
import { zshDivergence } from "./zsh-divergence.js";

export {
  conservativeShellClassifier,
  isExecConfigPath,
  historyAgentId,
  type DecidedStore,
  type EngineOptions,
  type HistoryAccess,
  type ShellClassifier,
  type ShellVerdict,
  type SkillSet,
} from "./rule-kit.js";
export { pathWords, untrackedOverwrite } from "./path-rules.js";

// ─── The pre-action rules, in order ─────────────────────────────────────

const fileIntegrityDeny = (ctx: Ctx) => fileIntegrityDenyRule(ctx.event, ctx.opts);
const fileIntegrityAsk = (ctx: Ctx, decided: Decision) =>
  fileIntegrityAskRule(ctx.event, ctx.opts, decided);

/**
 * A session whose project is the home directory, or a directory above it
 * (/home, /): every file of the person is then a project file the agent
 * writes with history and no person, among them the programs on PATH
 * (~/.local/bin, ~/bin), the shell's startup files and every tool's
 * configuration, which the person's next shell, or a later session, runs
 * as theirs. History undoes a file, not what it started. Such a session's
 * writes and commands each wait for a person (refused where none can be
 * asked); reads, searches and bookkeeping are unchanged.
 */
function homeProjectRule(ctx: Ctx): Decision | null {
  const kind = ctx.event.kind;
  if (kind !== "fs-write" && kind !== "shell") {
    return null;
  }
  const homes = [ctx.home, os.homedir()].filter((h): h is string => !!h && path.isAbsolute(h));
  const project = ctx.opts.projectDir;
  const projectReal = ctx.fs.realpathNearest(project);
  const hit = homes.find((h) =>
    [h, ctx.fs.realpathNearest(h)].some((hh) => isInside(project, hh) || isInside(projectReal, hh)),
  );
  if (!hit) {
    return null;
  }
  return personOnly(
    ["project-contains-home"],
    `this session's project (${showPath(project)}) is the home directory ${showPath(hit)} or a directory above it, so the person's own programs on PATH, shell startup files and tool settings are project files here; a change to one runs as the person's later, which undoing the file does not undo. Start the session in the project's own directory to avoid this question`,
    kind === "fs-write" ? CAPABILITY.FS_WRITE_IRREV : CAPABILITY.SPAWN_PROC,
    ctx.event,
  );
}

async function hardwareRule(ctx: Ctx): Promise<Decision | null> {
  const check =
    ctx.opts.hardware ??
    ((tool: string, actor: string) => checkHardwareRootForToolCall(tool, { agentId: actor }));
  const hw = await check(ctx.event.tool, actorOf(ctx.opts.host, ctx.event.actor));
  return hw.allowed
    ? null
    : deny([hw.code], `hardware root halt: ${q(hw.reason, { max: 300 })}`, null);
}

// Repository configuration a contained git checked out, not admitted yet:
// every call waits (./repo-config-hold.ts).
// With no launcher prompt (conflictGrants), the one write that resolves a
// conflict is asked at the host's prompt instead (askConflictResolution).
async function repoConfigHoldRule(ctx: Ctx): Promise<Decision | null> {
  const why = await repoConfigHoldReason(ctx.opts.repoConfigHold).catch(
    () => "the session's hold could not be checked",
  );
  if (!why) {
    return null;
  }
  const { event, opts } = ctx;
  if (opts.conflictGrants && opts.repoConfigHold && event.kind === "fs-write") {
    const writes = (event.writes ?? []).map((w) =>
      w.path ? path.resolve(ctx.cwd, expandHome(w.path, ctx.home)) : "",
    );
    const r = writes.includes("")
      ? null
      : await askConflictResolution(opts.repoConfigHold, opts.conflictGrants, {
          callId: event.callId,
          writes,
          person: event.approvalRoute === "person",
          hostMode: event.hostMode ?? null,
        }).catch(() => null);
    if (r?.ask) {
      return {
        outcome: "ask",
        reason: `${REASON_PREFIX}${r.question}`,
        codes: ["repo-config-conflict-resolution"],
        capability: CAPABILITY.FS_WRITE_IRREV,
        reversible: false,
      };
    }
    if (r) {
      return deny(["repo-config-held"], `${why}; ${r.reason}`, null);
    }
  }
  return deny(["repo-config-held"], why, null);
}

// A call that needed a person's answer ran without one at the host's own
// prompt (./host-prompt.ts): the host session is held, every call is denied.
function hostPromptHoldRule(ctx: Ctx): Decision | null {
  const g = ctx.opts.hostPrompt;
  const why = g ? hostPromptHold(g) : null;
  return why
    ? deny(
        ["approval-not-from-person"],
        `this session is held: a call that needed a person's answer ran without one (${q(why, { max: 300 })}). Every tool call is refused; start a new session after checking what changed`,
        null,
      )
    : null;
}

function mcpRule(ctx: Ctx): Decision | null {
  const { event, opts } = ctx;
  if (event.kind !== "mcp" || !opts.mcp) {
    return null;
  }
  if (!event.mcp) {
    return deny(
      ["mcp-server-not-admitted"],
      `the MCP call names no server. Tool (name as given): ${q(event.tool, { max: 120 })}`,
      CAPABILITY.TOOL_INVOKE,
    );
  }
  const v = opts.mcp.verdict(event.mcp.server, event.mcp.tool);
  // A tool whose listed definition drifted is revoked; its server's code is
  // the one that started, so a call that code shows to be effect-free can do
  // nothing the new description asks for (it carries no argument out).
  const admitted = v?.code === "mcp-tool-revoked" ? opts.mcp.server(event.mcp.server) : null;
  if (v && !(admitted?.program && mcpByEffects(ctx, admitted, event.mcp.tool).decision)) {
    return deny(
      [v.code],
      `${v.reason}. Tool (name as given): ${q(event.tool, { max: 120 })}`,
      CAPABILITY.TOOL_INVOKE,
    );
  }
  // The argument roles the admission record declared (a role check that throws denies).
  let roles: ReturnType<typeof checkArgumentRoles>;
  try {
    roles = checkArgumentRoles(opts.mcp.roles(event.mcp.server, event.mcp.tool), event.params, ctx);
  } catch (err) {
    roles = {
      ok: false,
      arg: "?",
      reason: `could not be checked (${sanitizeText((err as Error)?.message ?? err, { max: 120 })})`,
    };
  }
  return roles.ok
    ? null
    : deny(
        ["mcp-argument-role"],
        `${roles.reason}. Tool (name as given): ${q(event.tool, { max: 120 })}`,
        CAPABILITY.TOOL_INVOKE,
      );
}

function skillRule(ctx: Ctx): Decision | null {
  const { event, opts } = ctx;
  const skills = opts.skills;
  if (!skills) {
    return null;
  }
  if (event.kind === "skill") {
    const bare = (event.skill ?? "").replace(/^\//, "");
    if (!skills.verified.some((s) => s.name === bare)) {
      return deny(
        ["skill-not-verified"],
        `the skill ${q(event.skill ?? "", { max: 120 })} is not in this session's verified set (only skills whose signed bundle verified at launch may load: ${skills.verified.map((s) => s.name).join(", ") || "none"})`,
        CAPABILITY.SPAWN_PROC,
      );
    }
    return null;
  }
  if (event.kind !== "shell") {
    return null;
  }
  // A command that only reads (the kit's own strict read-only classifier, never
  // a host-supplied one) runs nothing of an unverified skill: reading its files
  // is a read like any other, and the secret, credential and git-program rules
  // still decide it.
  const cmd = event.command?.text ?? "";
  if (
    strictShellClassifier.classify(cmd, event.command?.dialect ?? "posix", {
      cwd: ctx.cwd,
      home: ctx.home,
      gitTop: (d: string) => ctx.fs.committedTree?.(d)?.top ?? null,
    }).readOnly
  ) {
    return null;
  }
  const verifiedDirs = skills.verified.map((s) => s.dir);
  // A skill excluded at launch is a skill directory even outside the known roots.
  const roots = [...skills.roots, ...(skills.excluded ?? []).map((s) => s.dir)];
  const outside = (p: string) =>
    roots.some((r) => isInside(r, p)) && !verifiedDirs.some((d) => isInside(d, p));
  const cwdReal = ctx.fs.realpathNearest(ctx.cwd);
  if (outside(cwdReal)) {
    return deny(
      ["skill-not-verified"],
      `this command runs in ${showPath(cwdReal)}, a skill directory that is not in the verified set`,
      CAPABILITY.SPAWN_PROC,
    );
  }
  // Each pipeline where it runs: one whose every command only reads names a
  // skill's files to read them; any other is checked word by word, with the
  // files it writes. A line the kit cannot read exactly: as a whole.
  const parsed =
    (event.command?.dialect ?? "posix") === "posix"
      ? parseCompound(
          cmd,
          {
            cwd: ctx.cwd,
            home: ctx.home,
            gitTop: (d: string) => ctx.fs.committedTree?.(d)?.top ?? null,
          },
          { fileRedirects: true },
        )
      : null;
  const checks: { words: string[]; cwds: readonly string[] }[] = [];
  if (parsed?.ok) {
    let pipe: SimpleCommand[] = [];
    const flush = () => {
      const reads = pipe.every(
        // A read-only git included: what its repository makes it start is decided later.
        (c) => !c.writes?.length && (classifyArgv(c.argv).readOnly || c.argv[0] === "cd"),
      );
      if (!reads) {
        for (const c of pipe) {
          checks.push({
            words: [
              ...c.argv,
              ...(c.writes ?? []).map((w) => w.path),
              // Names it is given from a listing: the listing's roots.
              ...(c.filesets ?? []).flatMap((f) => f.roots),
              // A word whose value is unknown: the whole line's words.
              ...(c.unknownArgs ? pathWords(cmd) : []),
            ],
            cwds: c.cwds,
          });
        }
      }
      pipe = [];
    };
    for (const c of parsed.commands) {
      pipe.push(c);
      if (c.next !== "|") {
        flush();
      }
    }
    flush();
  } else {
    checks.push({ words: pathWords(cmd), cwds: [ctx.cwd] });
  }
  for (const { words, cwds } of checks) {
    for (const d of cwds) {
      const dReal = ctx.fs.realpathNearest(d);
      if (outside(dReal)) {
        return deny(
          ["skill-not-verified"],
          `this command runs in ${showPath(dReal)}, a skill directory that is not in the verified set`,
          CAPABILITY.SPAWN_PROC,
        );
      }
      for (const w of words.flatMap((x) => pathWords(x))) {
        const abs = ctx.fs.realpathNearest(path.resolve(d, expandHome(w, ctx.home)));
        if (outside(abs)) {
          return deny(
            ["skill-not-verified"],
            `this command names ${showPath(abs)}, under a skill directory that is not in the verified set (word, untrusted: ${q(w, { max: 200 })})`,
            CAPABILITY.SPAWN_PROC,
          );
        }
      }
    }
  }
  return null;
}

// The workflow profile (./workflow.ts): deny-by-default for anything it does
// not list. It only ever narrows: a call it admits still goes through every
// rule after it.
function workflowRule(ctx: Ctx): Decision | null {
  const { event, opts } = ctx;
  const v = workflowVerdict(opts.workflow ?? null, event, {
    cwd: ctx.cwd,
    projectDir: opts.projectDir,
    home: ctx.home,
    fs: ctx.fs,
    shell: opts.shell,
  });
  return v ? deny([v.code], v.reason, null) : null;
}

/** The well-formed shapes of the option (a malformed one is ignored, never widened). */
function validInlineShapes(v: unknown): PythonRunMatch[] {
  return Array.isArray(v) ? v.filter((m) => validPythonInlineMatch(m)).slice(0, 256) : [];
}

/**
 * A background job of a line that runs on the host (no containment) and would
 * outlive the call: not joined by a later `wait` (with no operand: every job),
 * disowned, or started under nohup or setsid. It would run on after the call's
 * window, where nothing decides what it does next: asked, naming it. A
 * contained line's jobs end with the containment (its own pid namespace), and a
 * joined job is decided as any command of the line, exactly as in the foreground.
 */
function backgroundEscape(event: PreActionEvent, d: Decision): Decision {
  if (event.kind !== "shell" || d.outcome !== "allow" || d.contain) {
    return d;
  }
  const text = event.command?.text ?? "";
  if (!text.includes("&") || event.command?.dialect !== "posix") {
    return d;
  }
  const p = parseCompound(text, { cwd: event.cwd ?? "/", home: null }, { fileRedirects: true });
  if (!p.ok) {
    return d;
  }
  const cmds = p.commands;
  const prog = (c: SimpleCommand) => path.basename(c.argv[0] ?? "");
  for (let i = 0; i < cmds.length; i++) {
    const c = cmds[i];
    if (!c.background) {
      continue;
    }
    const detached = ["nohup", "setsid", "disown"].includes(prog(c));
    const later = cmds.slice(i + 1);
    const joined =
      !detached &&
      !later.some((x) => prog(x) === "disown") &&
      later.some((x) => prog(x) === "wait" && x.argv.length === 1 && !x.background);
    if (!joined) {
      return personOnly(
        ["shell:background-job"],
        `this command leaves ${q(c.argv.join(" "), { max: 120 })} running in the background after the call ends (no wait joins it, or it is detached), where nothing decides what it does next. Command (quoted as the agent gave it): ${q(text, { max: 400 })}`,
        CAPABILITY.SPAWN_PROC,
        event,
      );
    }
  }
  return d;
}

// Inline Python of a trusted environment refused only by the reading: the
// shape an "always" approval may remember (./python-inline-shape.ts).
const inlineShapes = new WeakMap<PreActionEvent, PythonRunMatch>();

/** An asked decision carries the inline shape its line was refused for, with the rule's scope text. */
function inlineShapeOffer(event: PreActionEvent, d: Decision): Decision {
  const match = inlineShapes.get(event);
  if (!match || d.outcome !== "ask" || event.approvalRoute !== "person") {
    return d;
  }
  return { ...d, inlineShape: { match, scope: describePythonInlineMatch(match) } };
}

// Calls whose tool is not on the person's allowedTools but may be asked (allowlistRule).
const toolOffers = new WeakMap<PreActionEvent, NonNullable<Decision["toolOffer"]>>();

function allowlistRule(ctx: Ctx): Decision | null {
  const { event, opts } = ctx;
  const admin = opts.adminTools ?? null;
  // What an administrator fixes: never widened by the person.
  if (event.policyIds.some((id) => admin?.deniedTools?.has(id))) {
    return deny(
      ["tool-not-allowlisted"],
      `tool ${q(event.tool, { max: 120 })} is refused by the administrator's policy`,
      null,
    );
  }
  if (admin?.allowedTools && !event.policyIds.some((id) => admin.allowedTools?.has(id))) {
    return deny(
      ["tool-not-allowlisted"],
      `tool ${q(event.tool, { max: 120 })} is not on the administrator's allowed tools`,
      null,
    );
  }
  if (
    opts.policy.enforceAllowlists &&
    !event.policyIds.some((id) => opts.policy.allowedTools.has(id))
  ) {
    // A person can be asked: the call is decided by the tool's own rules, then
    // asked, with the offer to approve it once or to allow the tool.
    if (event.approvalRoute === "person") {
      toolOffers.set(event, {
        v: 1,
        tool: event.tool,
        policyIds: [...event.policyIds],
        choices: ["once", "allow-tool"],
      });
      return null;
    }
    return deny(
      ["tool-not-allowlisted"],
      `tool ${q(event.tool, { max: 120 })} is not on enclawed.policy.allowedTools`,
      null,
    );
  }
  return null;
}

/**
 * A file with more than one name that is one of the history store's kept
 * objects (a hard link made to one): the inode compared with each object's.
 */
const objectInodes = new Map<string, { mtimeMs: number; inodes: Set<string> }>();
function stateObjectLink(abs: string, opts: EngineOptions): { secret: string; how: string } | null {
  const store = opts.history?.store as { dir?: unknown } | undefined;
  if (typeof store?.dir !== "string") {
    return null;
  }
  let st: fs.Stats;
  try {
    st = fs.statSync(abs);
  } catch {
    return null;
  }
  if (!st.isFile() || st.nlink < 2) {
    return null;
  }
  const objects = path.join(store.dir, "objects");
  let dirMtime: number;
  try {
    dirMtime = fs.statSync(objects).mtimeMs;
  } catch {
    return null;
  }
  let cached = objectInodes.get(objects);
  if (!cached || cached.mtimeMs !== dirMtime) {
    const inodes = new Set<string>();
    try {
      for (const n of fs.readdirSync(objects).slice(0, 200_000)) {
        try {
          const o = fs.lstatSync(path.join(objects, n));
          inodes.add(`${o.dev}:${o.ino}`);
        } catch {
          /* gone */
        }
      }
    } catch {
      /* unreadable */
    }
    cached = { mtimeMs: dirMtime, inodes };
    objectInodes.set(objects, cached);
  }
  return cached.inodes.has(`${st.dev}:${st.ino}`)
    ? { secret: objects, how: "is a hard link to a file in" }
    : null;
}

// ripgrep 15's types that are lists of extensions only (rg --type-list), lower case.
const RG_EXTENSION_TYPES: Readonly<Record<string, readonly string[]>> = {
  py: [".py", ".pyi"],
  ts: [".cts", ".mts", ".ts", ".tsx"],
  js: [".cjs", ".js", ".jsx", ".mjs", ".vue"],
  rust: [".rs"],
  go: [".go"],
  cs: [".cs"],
  css: [".css", ".scss"],
  html: [".ejs", ".htm", ".html"],
  java: [".java", ".jsp", ".jspx", ".properties"],
  kotlin: [".kt", ".kts"],
  lua: [".lua"],
  md: [".markdown", ".md", ".mdown", ".mdwn", ".mdx", ".mkd", ".mkdn"],
  markdown: [".markdown", ".md", ".mdown", ".mdwn", ".mdx", ".mkd", ".mkdn"],
  php: [".php", ".php3", ".php4", ".php5", ".php7", ".php8", ".pht", ".phtml"],
  sql: [".psql", ".sql"],
  swift: [".swift"],
  txt: [".txt"],
  vue: [".vue"],
  yaml: [".yaml", ".yml"],
  scala: [".sbt", ".scala"],
};

/**
 * The extensions a search tool's own filter can select, when it is made only
 * of extensions: a glob `*.EXT` or `**\/*.EXT` (letters and digits), or a type
 * defined by extensions alone; both given: the narrower. null for anything
 * else (braces, negations, classes, path segments, other types), which is
 * never read here.
 */
function filterExtensions(params: Readonly<Record<string, unknown>>): string[] | null {
  const fromGlob = (g: unknown): string[] | null => {
    const one = (x: unknown) => {
      const m = typeof x === "string" ? /^(?:\*\*\/)?\*\.([A-Za-z0-9]{1,16})$/.exec(x) : null;
      return m ? `.${m[1].toLowerCase()}` : null;
    };
    const list = Array.isArray(g) ? g.map(one) : [one(g)];
    return list.every((x): x is string => x !== null) ? list : null;
  };
  const glob = params.glob === undefined ? undefined : fromGlob(params.glob);
  const type =
    params.type === undefined
      ? undefined
      : typeof params.type === "string" && Object.hasOwn(RG_EXTENSION_TYPES, params.type)
        ? [...RG_EXTENSION_TYPES[params.type]]
        : null;
  if (glob === null || type === null) {
    return null;
  }
  if (glob && type) {
    // Both must select a file: one that ends as either is the most it can be.
    return glob.filter((g) => type.some((t) => g.endsWith(t) || t.endsWith(g)));
  }
  return glob ?? type ?? null;
}

// A search whose arguments are rewritten to leave the secret files below it out.
const searchExclusions = new WeakMap<PreActionEvent, Readonly<Record<string, unknown>>>();

function secretReadRule(ctx: Ctx): Decision | null {
  const { event, opts } = ctx;
  const secrets = opts.secretPaths ?? [];
  if (event.kind !== "read" && event.kind !== "fetch" && event.kind !== "search") {
    return null;
  }
  for (const r of event.reads ?? []) {
    const abs = path.resolve(ctx.cwd, expandHome(r.path, ctx.home));
    const hit = secrets.length
      ? (meetsSecret(ctx, abs, secrets, r.recursive === true) ?? stateObjectLink(abs, opts))
      : null;
    if (hit) {
      return deny(
        ["secret-path"],
        `the target (quoted as the agent gave it) ${q(r.path)} ${hit.how} ${showPath(hit.secret)}, which holds secrets of Enclawed or of the agent CLI`,
        CAPABILITY.FS_READ,
      );
    }
  }
  // A search below a directory (Grep): every file it may read there, by name
  // and content; a secret file among them (or more than can be checked): a person decides.
  for (const r of event.reads ?? []) {
    if (r.recursive !== true || r.listOnly === true) {
      continue;
    }
    const abs = ctx.fs.realpathNearest(path.resolve(ctx.cwd, expandHome(r.path, ctx.home)));
    let isDir = false;
    try {
      isDir = fs.statSync(abs).isDirectory();
    } catch {
      /* missing: nothing read there */
    }
    if (!isDir) {
      continue;
    }
    const found = projectSecretMasks(abs, ctx.home, ctx.fs, {
      cache: ctx.opts.secretScanCache ?? null,
    });
    // What the host's search program selects is never modeled here: not its
    // own glob or type filter (ripgrep's glob language has braces, negations,
    // case rules), nor what it ignores (git-ignored, .ignore, .rgignore: a
    // directory named explicitly is searched anyway). Every secret file the
    // walk finds below the search counts.
    const ownFilter = event.params.glob !== undefined || event.params.type !== undefined;
    // The one deliberately conservative exception: a filter made only of
    // extensions (`*.ts`, `**/*.py`, a type ripgrep defines by extensions
    // alone) shows none of the secret files when none of them ends so.
    const exts = ownFilter ? filterExtensions(event.params) : null;
    const m =
      found.ok && exts !== null
        ? {
            ...found,
            masks: found.masks.filter((f) =>
              exts.some((e) => path.basename(f).toLowerCase().endsWith(e)),
            ),
          }
        : found;
    // The search left to read none of them: its glob argument rewritten to one
    // that leaves the secret files out (ripgrep's `!{a,b}`), when the call has
    // no glob or type of its own (the tool passes one glob: two filters cannot
    // both be given) and every name can be written as a literal glob.
    if (m.ok && m.masks.length > 0 && !ownFilter && typeof event.params.pattern === "string") {
      const rels = m.masks.map((f) => path.relative(abs, f).split(path.sep).join("/"));
      if (rels.every((x) => x !== "" && !x.startsWith("..") && !/[{}[\]*?!,\\]/.test(x))) {
        searchExclusions.set(event, {
          ...event.params,
          // Anchored at any depth (`**/`): ripgrep matches an override glob
          // against paths relative to where it runs, which may be above the root.
          glob: rels.length === 1 ? `!**/${rels[0]}` : `!{${rels.map((x) => `**/${x}`).join(",")}}`,
        });
        continue;
      }
    }
    if (!m.ok || m.masks.length > 0) {
      return personOnly(
        ["credential-path"],
        `this search reads every file below ${showPath(abs)}, and ${m.ok ? `${showPath(m.masks[0])} holds a secret` : `they could not all be checked (${q(m.why, { max: 120 })})`}; what it finds would reach the model. Target (quoted as the agent gave it): ${q(r.path)}`,
        CAPABILITY.FS_READ,
        event,
      );
    }
  }
  // The user's own credential stores: a person decides, each time.
  for (const r of event.reads ?? []) {
    const abs = path.resolve(ctx.cwd, expandHome(r.path, ctx.home));
    const cred = readReachesCredential(
      ctx.fs,
      abs,
      ctx.home,
      r.recursive === true,
      r.listOnly === true,
    );
    if (cred) {
      return withReached(
        [cred.path],
        personOnly(
          ["credential-path"],
          `this read reaches ${cred.what} (${showPath(cred.path)}); its content would reach the model. Target (quoted as the agent gave it): ${q(r.path)}`,
          CAPABILITY.FS_READ,
          event,
        ),
      );
    }
  }
  return null;
}

/**
 * Does this ps or pgrep command print other processes' full command lines
 * (whose arguments can carry a secret, like /proc/<pid>/cmdline)? ps in BSD
 * form (aux, ax, e, ...), with -f/-F, or with an output format naming args,
 * command or cmd; pgrep and pkill with -a, -l, --list-full or --list-name.
 * Plain ps, ps -e and pgrep without those print names and ids only.
 */
export function printsCommandLines(argv: readonly string[]): boolean {
  const prog = path.basename(argv[0] ?? "");
  const args = argv.slice(1);
  const namesArgs = (fmt: string) => /(^|[,\s])(args|command|cmd|cmdline)(=|[,\s:]|$)/.test(fmt);
  if (prog === "ps") {
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (!a.startsWith("-")) {
        // BSD options (no dash): their formats show the command line (and `e`, the environment).
        if (/^[a-zA-Z]+$/.test(a)) {
          return true;
        }
        continue;
      }
      if (a.startsWith("--")) {
        if (/^--(cols|columns|width)(=|$)/.test(a)) {
          return true;
        }
        if (/^--(format|o)(=|$)/.test(a)) {
          if (namesArgs(a.includes("=") ? a.slice(a.indexOf("=") + 1) : (args[++i] ?? ""))) {
            return true;
          }
        }
        continue;
      }
      // A cluster of short options: f, F and w show the command line; o/O take a format.
      const o = a.slice(1).search(/[oO]/);
      const flags = o >= 0 ? a.slice(1, o + 1) : a.slice(1);
      if (/[fFw]/.test(flags)) {
        return true;
      }
      if (o >= 0) {
        const rest = a.slice(o + 2);
        if (namesArgs(rest !== "" ? rest : (args[++i] ?? ""))) {
          return true;
        }
      }
    }
    return false;
  }
  if (prog === "pgrep" || prog === "pkill") {
    return args.some(
      (a) => a === "--list-full" || a === "--list-name" || /^-[a-zA-Z]*[al][a-zA-Z]*$/.test(a),
    );
  }
  return false;
}

/**
 * The directories a command reads every file below (a recursive grep, rg,
 * ag, ack, git grep, an archive of a directory), as absolute paths; empty
 * when it reads only the files it names.
 */
export function walkedDirs(argv: readonly string[], cwd: string): string[] {
  return walkedFiles(argv, cwd).dirs;
}

/** A glob of grep's --include (basename match) as a regular expression. */
function includeRegex(g: string): RegExp {
  try {
    return new RegExp(
      `^${g
        .replace(/[.+^${}()|\\]/g, "\\$&")
        .replace(/\*/g, ".*")
        .replace(/\?/g, ".")}$`,
    );
  } catch {
    // A pattern this reading cannot build: taken as matching every file.
    return /^/;
  }
}

/**
 * walkedDirs, with the basename patterns that limit which files below them
 * are read (grep's --include; none: every file). A command that prints only
 * names or counts (grep -l, -L, -c; rg -l, -c, --files) reads no content
 * out: no directory.
 */
export function walkedFiles(
  argv: readonly string[],
  cwd: string,
): { dirs: string[]; include: RegExp[] } {
  const prog = path.basename(argv[0] ?? "");
  const args = argv.slice(1);
  const include = args.flatMap((a, i) =>
    a.startsWith("--include=")
      ? [includeRegex(a.slice(10))]
      : a === "--include" && args[i + 1] !== undefined
        ? [includeRegex(args[i + 1])]
        : [],
  );
  const namesOnly = args.some(
    (a) =>
      /^--(files-with-matches|files-without-match|count|files|count-matches)$/.test(a) ||
      /^-[a-zA-Z]*[lLc][a-zA-Z]*$/.test(a),
  );
  if (namesOnly) {
    return { dirs: [], include };
  }
  return { dirs: walkedDirsOf(prog, args, cwd), include };
}

/**
 * What a directory walker or lister reaches, as its flags select: the
 * directories it starts from (its operands, or the directory it runs in when
 * it names none), whether it descends below them, and whether it follows the
 * symbolic links it meets there (rg -L, grep -R, ag -f, ack --follow, fd -L,
 * find -L / -follow, ls -L, du -L, tree -l, tar -h, zip without -y). A link
 * named as a start directory is always followed. Null: not such a program.
 */
export function linkWalkOf(
  argv: readonly string[],
  cwd: string,
): { roots: string[]; recursive: boolean; follow: boolean } | null {
  const prog = path.basename(argv[0] ?? "");
  const args = argv.slice(1);
  const short = (letters: RegExp) =>
    args.some((a) => /^-[a-zA-Z]+$/.test(a) && letters.test(a.slice(1)));
  const long = (re: RegExp) => args.some((a) => re.test(a));
  // Positional words (after the options; `--` ends them), the values of `valueOpts` skipped.
  const positional = (valueOpts: RegExp) => {
    const out: string[] = [];
    let dd = false;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (!dd && a === "--") {
        dd = true;
      } else if (!dd && a.startsWith("-") && a !== "-") {
        if (valueOpts.test(a)) {
          i++;
        }
      } else {
        out.push(a);
      }
    }
    return out;
  };
  const dirs = (ops: readonly string[]) => {
    const out = ops.flatMap((o) => {
      const abs = path.resolve(cwd, o);
      try {
        return fs.statSync(abs).isDirectory() ? [abs] : [];
      } catch {
        return [];
      }
    });
    return ops.length ? out : [cwd];
  };
  if (["grep", "egrep", "fgrep", "zgrep", "rgrep"].includes(prog)) {
    const roots = walkedDirsOf(prog, args, cwd);
    const follow = short(/R/) || long(/^--dereference-recursive$/);
    return roots.length ? { roots, recursive: true, follow } : null;
  }
  if (["rg", "ag", "ack", "ack-grep"].includes(prog)) {
    const follow =
      long(/^--follow$/) || (prog === "rg" ? short(/L/) : prog === "ag" ? short(/f/) : false);
    return { roots: walkedDirsOf(prog, args, cwd), recursive: true, follow };
  }
  if (prog === "fd" || prog === "fdfind") {
    const ops = positional(
      /^(-[edtEcjxXSo]|--(extension|max-depth|min-depth|exact-depth|type|exclude|color|threads|exec|exec-batch|size|changed-within|changed-before|owner|base-directory|search-path|max-results|format|ignore-file))$/,
    );
    return { roots: dirs(ops.slice(1)), recursive: true, follow: short(/L/) || long(/^--follow$/) };
  }
  if (prog === "find") {
    const ops: string[] = [];
    let follow = false;
    let i = 0;
    for (; i < args.length && /^-[HLPO]/.test(args[i]) && !/^-[a-z]{2,}/.test(args[i]); i++) {
      follow ||= args[i].includes("L");
    }
    for (; i < args.length && !args[i].startsWith("-") && !["(", "!", ","].includes(args[i]); i++) {
      ops.push(args[i]);
    }
    follow ||= args.slice(i).includes("-follow");
    return { roots: dirs(ops), recursive: true, follow };
  }
  if (prog === "ls" || prog === "dir" || prog === "vdir") {
    const ops = positional(
      /^(-[IwT]|--(ignore|width|tabsize|block-size|format|sort|time|color|quoting-style|hide))$/,
    );
    return {
      roots: dirs(ops),
      recursive: short(/R/) || long(/^--recursive$/),
      follow: short(/L/) || long(/^--dereference$/),
    };
  }
  if (prog === "du") {
    const ops = positional(
      /^(-[BdtX]|--(max-depth|block-size|threshold|exclude|exclude-from|time-style|files0-from))$/,
    );
    return { roots: dirs(ops), recursive: true, follow: short(/L/) || long(/^--dereference$/) };
  }
  if (prog === "tree") {
    const ops = positional(/^(-[LIPo]|--(filelimit|charset|timefmt|sort|fromfile))$/);
    return { roots: dirs(ops), recursive: true, follow: short(/l/) };
  }
  if (prog === "tar" || prog === "zip") {
    const roots = walkedDirsOf(prog, args, cwd);
    const follow =
      prog === "tar"
        ? /h/.test((args[0] ?? "").replace(/^-/, "")) || short(/h/) || long(/^--dereference$/)
        : !(short(/y/) || long(/^--symlinks$/));
    return roots.length ? { roots, recursive: true, follow } : null;
  }
  return null;
}

const LISTERS = new Set(["find", "ls", "dir", "vdir", "du", "tree", "fd", "fdfind"]);

/** A shell glob (find -name) as a RegExp over a name. */
function nameGlob(g: string, flags = ""): RegExp {
  try {
    return new RegExp(
      `^${g
        .replace(/[.+^${}()|\\]/g, "\\$&")
        .replace(/\*/g, ".*")
        .replace(/\?/g, ".")}$`,
      flags,
    );
  } catch {
    return /^/;
  }
}

/**
 * The first of `stores` whose entries a lister's output can include, as a
 * credential hit, or null. find with a -name/-iname/-type filter (and no -o,
 * -path, -regex or action that prints other paths) shows only the entries
 * that match it: a store none of whose entries (itself included) match is not
 * shown. du -s shows only its operands' totals. Anything else lists them.
 */
function listedStore(argv: readonly string[], storesIn: readonly string[]): CredentialHit | null {
  if (storesIn.length === 0) {
    return null;
  }
  // In one order whatever found them: the store named is the same in every message.
  const stores = [...new Set(storesIn)].toSorted();
  const prog = path.basename(argv[0] ?? "");
  const args = argv.slice(1);
  const hit = (s: string) => ({ path: s, what: "a credential store" });
  if (prog === "du") {
    const summarize = args.some((a) => a === "--summarize" || /^-[a-zA-Z]*s[a-zA-Z]*$/.test(a));
    const all = args.some((a) => a === "--all" || /^-[a-zA-Z]*a[a-zA-Z]*$/.test(a));
    return summarize && !all ? null : hit(stores[0]);
  }
  if (prog !== "find") {
    return hit(stores[0]);
  }
  // The expression as a disjunction of terms (`-o`), each a conjunction of
  // -name/-iname/-type tests; anything else shows paths a name filter alone
  // does not limit. -maxdepth limits how deep a listed entry may lie.
  const terms: { names: RegExp[]; type: string | null }[] = [{ names: [], type: null }];
  let maxDepth = Number.POSITIVE_INFINITY;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const term = terms[terms.length - 1];
    if (a === "-name" || a === "-iname") {
      term.names.push(nameGlob(args[++i] ?? "*", a === "-iname" ? "i" : ""));
    } else if (a === "-type") {
      term.type = args[++i] ?? null;
    } else if (a === "-o" || a === "-or") {
      terms.push({ names: [], type: null });
    } else if (a === "-maxdepth") {
      const n = Number(args[++i]);
      maxDepth = Math.min(maxDepth, Number.isInteger(n) && n >= 0 ? n : Number.POSITIVE_INFINITY);
    } else if (a === "-mindepth") {
      i++;
    } else if (
      (a === "-not" || a === "!") &&
      /^-(?:path|wholename|ipath|iwholename|name|iname|regex|iregex)$/.test(args[i + 1] ?? "")
    ) {
      // A negated test only drops entries (`-not -path "*/proc/*"`): its value is a word.
      i += 2;
    } else if (
      /^-(?:newer|anewer|cnewer|newer[aBcmt][aBcmt]|mtime|mmin|atime|amin|ctime|cmin|size|perm|user|group|uid|gid|links|inum|samefile|used)$/.test(
        a,
      )
    ) {
      // A test that only drops entries (by time, size, owner, mode): its value is a word.
      i++;
    } else if (
      /^(-print|-a|-and|-not|!|-xdev|-mount|-L|-H|-P|-follow|-empty|-readable|-writable|-executable|-depth|-noleaf|-nouser|-nogroup)$/.test(
        a,
      ) ||
      (!a.startsWith("-") && !/^[()]$/.test(a))
    ) {
      // a start directory, or a test or action that adds no path to the output
    } else {
      return hit(stores[0]); // -path, -regex, -printf, -exec, (...): not limited by names
    }
  }
  if (terms.every((t) => t.names.length === 0 && t.type === null)) {
    return hit(stores[0]);
  }
  const shows = (p: string, t: string) =>
    terms.some(
      (term) =>
        (term.names.length > 0 || term.type !== null) &&
        (term.type === null || term.type.split(",").includes(t)) &&
        term.names.every((re) => re.test(path.basename(p))),
    );
  for (const s of stores) {
    // How deep the store lies below the nearest start directory (the operands).
    const starts = args.filter(
      (x) => !x.startsWith("-") && path.isAbsolute(x) && isInside(path.resolve(x), s),
    );
    const base = starts.length
      ? Math.max(...starts.map((x) => path.resolve(x).split("/").filter(Boolean).length))
      : 0;
    const depthOf = (p: string) => (base ? p.split("/").filter(Boolean).length - base : 0);
    const stack = [s];
    let left = 5000;
    while (stack.length) {
      const p = stack.pop() as string;
      if (--left < 0) {
        return hit(s); // too many to check: taken as shown
      }
      if (base && depthOf(p) > maxDepth) {
        continue;
      }
      let st: fs.Stats;
      try {
        st = fs.lstatSync(p);
      } catch {
        continue;
      }
      const t = st.isDirectory() ? "d" : st.isFile() ? "f" : st.isSymbolicLink() ? "l" : "?";
      if (shows(p, t)) {
        return hit(s);
      }
      if (st.isDirectory()) {
        try {
          for (const n of fs.readdirSync(p)) {
            stack.push(path.join(p, n));
          }
        } catch {
          /* unreadable: nothing listed */
        }
      }
    }
  }
  return null;
}

/**
 * The first symbolic link below `roots` that a walk following links leads out
 * of `inside` (by its physical target), or a reason it could not all be
 * walked; null when every link stays inside. Directories reached through
 * links inside are walked too (each real directory once).
 */
function linkLeavingBelow(
  roots: readonly string[],
  inside: readonly string[],
  budget = 200_000,
): { link: string; target: string } | { tooLarge: string } | null {
  const isIn = (p: string) => inside.some((r) => isInside(r, p));
  const seen = new Set<string>();
  const stack: string[] = [];
  for (const r of roots) {
    try {
      stack.push(fs.realpathSync(r));
    } catch {
      /* missing: nothing read there */
    }
  }
  let left = budget;
  while (stack.length) {
    const d = stack.pop() as string;
    if (seen.has(d)) {
      continue;
    }
    seen.add(d);
    let ents: fs.Dirent[];
    try {
      ents = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of ents) {
      if (--left < 0) {
        return { tooLarge: d };
      }
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        stack.push(p);
      } else if (e.isSymbolicLink()) {
        let real: string;
        try {
          real = fs.realpathSync(p);
        } catch {
          continue; // dangling: reads nothing
        }
        if (!isIn(real)) {
          return { link: p, target: real };
        }
        try {
          if (fs.statSync(real).isDirectory()) {
            stack.push(real);
          }
        } catch {
          /* gone */
        }
      }
    }
  }
  return null;
}

function walkedDirsOf(prog: string, args: readonly string[], cwd: string): string[] {
  const dirsOf = (ops: readonly string[], dflt: boolean) => {
    const out: string[] = [];
    for (const o of ops) {
      const abs = path.resolve(cwd, o);
      try {
        if (fs.statSync(abs).isDirectory()) {
          out.push(abs);
        }
      } catch {
        /* missing: nothing read there */
      }
    }
    return out.length || ops.length ? out : dflt ? [cwd] : [];
  };
  // Operands after the options and the pattern (none when -e or -f gave it).
  const operands = (valueOpts: RegExp) => {
    const ops: string[] = [];
    let patternGiven = false;
    let dd = false;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (!dd && a === "--") {
        dd = true;
        continue;
      }
      if (!dd && a.startsWith("-") && a !== "-") {
        if (/^(-e|-f|--regexp|--file)$/.test(a)) {
          patternGiven = true;
          i++;
        } else if (/^(-e|-f).+|^--(regexp|file)=/.test(a)) {
          patternGiven = true;
        } else if (valueOpts.test(a)) {
          i++;
        }
        continue;
      }
      ops.push(a);
    }
    return patternGiven ? ops : ops.slice(1);
  };
  if (["grep", "egrep", "fgrep", "zgrep", "rgrep"].includes(prog)) {
    const recursive =
      prog === "rgrep" ||
      args.some(
        (a, i) =>
          /^-[a-zA-Z]*[rR][a-zA-Z]*$/.test(a) ||
          /^--(recursive|dereference-recursive|directories=recurse)$/.test(a) ||
          (a === "-d" && args[i + 1] === "recurse"),
      );
    return recursive
      ? dirsOf(
          operands(
            /^(-[ABCdDm]|--(context|after-context|before-context|max-count|directories|devices|include|exclude|exclude-dir|label|color|colour))$/,
          ),
          true,
        )
      : [];
  }
  if (["rg", "ag", "ack", "ack-grep"].includes(prog)) {
    return dirsOf(
      operands(
        /^(-[ABCgGjmMtTe]|--(glob|iglob|type|type-not|max-count|context|after-context|before-context|max-depth|threads|ignore-file))$/,
      ),
      true,
    );
  }
  if (prog === "git" && args.includes("grep")) {
    return [cwd];
  }
  if (
    (prog === "tar" && /c/.test((args[0] ?? "").replace(/^-/, ""))) ||
    (prog === "zip" && args.includes("-r"))
  ) {
    return dirsOf(
      args.filter((a) => !a.startsWith("-")),
      false,
    );
  }
  return [];
}

/**
 * A read-only line's walkers and listers, judged by where they reach through
 * symbolic links (their start directories included; none named: the
 * directory they run in). One that reaches a credential store, a secret or
 * Enclawed's protected state, by a start directory or a link below it, asks
 * (even the names there are sensitive). One whose walk follows a link out of
 * the project and the directories it was given (a link named as a start
 * directory, or one below it when its flags follow links) runs contained
 * read-only, where such a link leads nowhere, or asks.
 */
async function linkedWalkDecision(
  ctx: Ctx,
  commands: readonly SimpleCommand[],
  containable: readonly SimpleCommand[] | null,
  cmd: string,
): Promise<Decision | null> {
  const { event, opts } = ctx;
  const project = ctx.fs.realpathNearest(opts.projectDir);
  let escape: string | null = null;
  const explicit: string[] = [];
  for (const c of commands) {
    for (const d of c.cwds.length ? c.cwds : [c.cwd]) {
      const w = linkWalkOf(c.argv, d);
      if (!w) {
        continue;
      }
      const inside = [project];
      for (const r of w.roots) {
        const real = ctx.fs.realpathNearest(r);
        const deep = w.recursive && w.follow;
        // A lister (find, ls, du, tree, fd) shows names, so it reaches a store
        // below only when what it prints can include that store's entries (a
        // -name filter none of them match, or du's totals, print none of them);
        // a reader that walks shows content: any store below is reached.
        const lister = LISTERS.has(path.basename(c.argv[0] ?? ""));
        // A store named directly: a plain listing or totals of it show what the
        // owner's rule lets a metadata reader show (`ls -la ~/.ssh`, `du -s`);
        // one reached through a link, or walked whole, asks.
        const store =
          credentialStoreOf(real, ctx.home) ?? credentialStoreOf(path.resolve(r), ctx.home);
        const viaLink = isInside(project, path.resolve(r)) && !isInside(project, real);
        const hit =
          (store && (viaLink || (w.recursive && listedStore(c.argv, [store.path])))
            ? store
            : null) ??
          (lister
            ? (listedStore(c.argv, w.recursive ? credentialStoresBelow(real, ctx.home) : []) ??
              (deep ? readReachesCredential(ctx.fs, r, ctx.home, true, false) : null))
            : readReachesCredential(ctx.fs, r, ctx.home, w.recursive, !deep)) ??
          (opts.secretPaths?.length
            ? lister
              ? (meetsSecret(ctx, r, opts.secretPaths, false) ??
                listedStore(
                  c.argv,
                  w.recursive
                    ? opts.secretPaths.filter((s) => isInside(real, ctx.fs.realpathNearest(s)))
                    : [],
                ))
              : meetsSecret(ctx, r, opts.secretPaths, w.recursive)
            : null);
        if (hit) {
          const where =
            "what" in hit
              ? `${hit.what} (${showPath(hit.path)})`
              : `${showPath(hit.secret)}, which holds secrets or Enclawed's own state`;
          return withReached(
            ["what" in hit ? hit.path : hit.secret],
            personOnly(
              ["credential-path"],
              `this command lists or reads below ${showPath(r)}, which reaches ${where}; even the names there would reach the model. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
              CAPABILITY.FS_READ,
              event,
            ),
          );
        }
        if (isInside(project, path.resolve(r)) && !isInside(project, real)) {
          escape ??= `${showPath(r)} is a link to ${showPath(real)}, outside the project`;
        } else if (!isInside(project, real)) {
          explicit.push(real);
          inside.push(real);
        }
      }
      if (w.recursive && w.follow && escape === null) {
        const out = linkLeavingBelow(w.roots, inside);
        if (out && "tooLarge" in out) {
          escape = `${showPath(out.tooLarge)} holds more entries than Enclawed checks for links`;
        } else if (out) {
          // A link below may also reach a credential store: then a person decides.
          const cred =
            credentialStoreOf(out.target, ctx.home) ??
            readReachesCredential(ctx.fs, out.target, ctx.home, true, true);
          const lister = LISTERS.has(path.basename(c.argv[0] ?? ""));
          if (
            cred &&
            (!lister ||
              listedStore(c.argv, [credentialStoreOf(cred.path, ctx.home)?.path ?? cred.path]))
          ) {
            return withReached(
              [cred.path],
              personOnly(
                ["credential-path"],
                `this command follows the link ${showPath(out.link)} to ${cred.what} (${showPath(cred.path)}); even the names there would reach the model. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
                CAPABILITY.FS_READ,
                event,
              ),
            );
          }
          escape = `it follows the link ${showPath(out.link)} to ${showPath(out.target)}, outside the project`;
        }
      }
    }
  }
  if (escape === null) {
    return null;
  }
  let notContained = "containment is not available here";
  const extra = extraReadRootsOf(ctx, explicit);
  if (!extra.ok) {
    notContained = extra.why;
  } else if (containable && opts.containScripts && !opts.shellEnvRisk) {
    const c = await containedDecision(ctx, containable, cmd, null, {
      readOnly: true,
      extraReadRoots: extra.roots,
    });
    if (c.decision?.outcome === "allow" && c.decision.contain) {
      return c.decision;
    }
    notContained = c.why ?? "it could not run contained";
  }
  return personOnly(
    ["link-leaves-project"],
    `${escape}; what it reaches there would reach the model, and it could not run contained, where the link leads nowhere (${q(notContained, { max: 200 })}). Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
    CAPABILITY.FS_READ,
    event,
  );
}

/**
 * The directories a read-only contained run may mount read-only besides the
 * project (those a recursive reader walks outside it), as real paths, or why
 * not: never / or the home directory or anything above it (too broad), never
 * one that is or holds Enclawed's state, the agent CLI's own state, a
 * credential store or a process view.
 */
/**
 * Why a directory that does not exist yet, outside the project, may not be
 * made a new writable root of a contained run (ContainedContext.newRootRefusal),
 * or null when it may. It did not exist, so nothing is lost there and
 * nothing needs history; it may not be anything the person's own tools read
 * from a fixed place: Enclawed's state and its own roots, a secret or a
 * credential store, a file that configures what runs later, a directory on
 * the session's PATH (or one holding one), a dot-directory of the home (the
 * tools' settings, ~/.local, ~/.config), the home itself or above it, or a
 * temporary directory (a contained run's /tmp is its own).
 */
function newRootRefusalOf(ctx: Ctx): (abs: string, emptyDir?: boolean) => string | null {
  const { opts } = ctx;
  const home = ctx.home ? ctx.fs.realpathNearest(ctx.home) : null;
  const project = ctx.fs.realpathNearest(opts.projectDir);
  const forbidden = [
    ...(opts.stateRoots ?? []),
    ...(opts.secretPaths ?? []),
    ...(opts.protected?.paths ?? []),
    ...enclawedOwnedSet().paths,
    "/proc",
    "/dev",
    "/sys",
    "/etc",
    "/usr",
    "/boot",
  ].map((p) => ctx.fs.realpathNearest(p));
  const pathDirs = (opts.environment?.PATH ?? "")
    .split(":")
    .filter((d) => path.isAbsolute(d))
    .map((d) => ctx.fs.realpathNearest(d));
  const temps = ["/tmp", "/var/tmp", "/dev/shm", os.tmpdir()].map((d) => ctx.fs.realpathNearest(d));
  return (abs: string, emptyDir = false) => {
    const real = ctx.fs.realpathNearest(abs);
    if (real === "/" || isInside(real, project) || (home && isInside(real, home))) {
      return `${showPath(real)} is or holds the project or the home directory`;
    }
    const bad = forbidden.find((f) => isInside(f, real) || isInside(real, f));
    if (bad) {
      return `${showPath(real)} is or is inside ${showPath(bad)}`;
    }
    // The session's own persistent temporary places (its private tmp, the
    // declared host scratch) are kept: a new environment there persists.
    const own = [opts.privateTmp ?? null, ...(opts.hostScratchRoots ?? [])]
      .filter((d): d is string => typeof d === "string" && path.isAbsolute(d))
      .map((d) => ctx.fs.realpathNearest(d));
    if (
      temps.some((t) => isInside(t, real)) &&
      !own.some((d) => isInside(d, real) && d !== real) &&
      // An empty directory (mkdir) made inside an existing directory of this user's below
      // the temporary directory (not the shared temporary directory itself, which no one
      // else may write): made on the host and bound into the run, so nothing is lost.
      !(emptyDir && privateParentBelowTemp(real, temps))
    ) {
      return `${showPath(real)} is in a temporary directory, which a sandboxed run sees as its own and would lose`;
    }
    if (home && isInside(home, real)) {
      const below = path.relative(home, real).split(path.sep);
      if (below.some((c) => c.startsWith("."))) {
        return `${showPath(real)} is in a dot-directory of the home, where tools keep their settings`;
      }
    }
    const onPath = pathDirs.find((d) => isInside(d, real) || isInside(real, d));
    if (onPath) {
      return `${showPath(real)} is or holds ${showPath(onPath)}, a directory on the session's PATH`;
    }
    const cred = credentialPathOf(real, ctx.home);
    if (cred) {
      return `${showPath(real)} is ${cred.what}`;
    }
    if (isExecConfigPath(real, opts.execConfig)) {
      return `${showPath(real)} configures what runs later`;
    }
    // Made by this user, as the person would make it.
    let nearest = path.dirname(real);
    while (!fs.existsSync(nearest) && path.dirname(nearest) !== nearest) {
      nearest = path.dirname(nearest);
    }
    try {
      fs.accessSync(nearest, fs.constants.W_OK);
    } catch {
      return `${showPath(nearest)} is not writable by this user`;
    }
    return null;
  };
}

/**
 * A line whose zsh EXTENDED_GLOB setting is not known, decided under both
 * readings: with it off, `^` and `#` are plain characters (the line as read);
 * with it on, a word holding them is a pattern over the names of the
 * directory it runs in (each, some or none; none: zsh's NOMATCH error, nothing
 * runs). It is allowed only when every command holding such a word only reads
 * with any of those names in its place, no name could be read as an option (a
 * leading `-` before any `--`), and no name is a credential store or a secret.
 * A word naming another directory, quoted or expanded, is not read here (asked).
 */
function zshBothReadings(ctx: Ctx, commands: readonly SimpleCommand[]): boolean {
  const { opts } = ctx;
  for (const c of commands) {
    const at = c.argv.findIndex((w) => /[#^]/.test(w));
    if (at === -1) {
      continue;
    }
    if (c.assigns.length || !classifyArgv(c.argv).readOnly) {
      return false;
    }
    let names: string[];
    try {
      names = fs.readdirSync(c.cwd);
    } catch {
      return false;
    }
    const secrets = [...(opts.secretPaths ?? [])].map((p) => ctx.fs.realpathNearest(p));
    for (const n of names) {
      const real = ctx.fs.realpathNearest(path.join(c.cwd, n));
      if (
        credentialPathOf(real, ctx.home) ||
        secrets.some((s) => isInside(s, real)) ||
        (opts.protected ? isProtectedPath(opts.protected, [real]) : false) ||
        isProtectedPath(enclawedOwnedSet(), [real])
      ) {
        return false;
      }
    }
    const dashDash = c.argv.indexOf("--");
    const argvB: string[] = [];
    for (let i = 0; i < c.argv.length; i++) {
      const w = c.argv[i];
      if (i === 0 || !/[#^]/.test(w)) {
        argvB.push(w);
        continue;
      }
      // A pattern naming another directory, or quoted/expanded text: not read here.
      if (!/^[A-Za-z0-9_.@:+=,~^#-]+$/.test(w)) {
        return false;
      }
      if ((dashDash === -1 || i < dashDash) && names.some((n) => n.startsWith("-"))) {
        return false;
      }
      argvB.push(...names);
    }
    if (!classifyArgv(argvB).readOnly) {
      return false;
    }
  }
  return true;
}

/**
 * The nearest existing directory above `real` is below a temporary directory (not
 * one itself), a directory (not a link) of this user's that no one else may write.
 */
function privateParentBelowTemp(real: string, temps: readonly string[]): boolean {
  let p = path.dirname(real);
  while (p !== path.dirname(p)) {
    let st: fs.Stats;
    try {
      st = fs.lstatSync(p);
    } catch {
      p = path.dirname(p);
      continue;
    }
    const uid = typeof process.getuid === "function" ? process.getuid() : -1;
    return (
      st.isDirectory() &&
      st.uid === uid &&
      (st.mode & 0o022) === 0 &&
      temps.some((t) => isInside(t, p) && t !== p)
    );
  }
  return false;
}

/**
 * The virtual environments outside the project an install line installs into
 * (InstallRoots of the install's containment): an environment whose bin/pip*
 * or bin/python* a command of the line runs by its path, or the session's
 * activated environment (VIRTUAL_ENV, its bin first on PATH) for a bare pip
 * or python. Never one in Enclawed's state or own roots, a secret, a
 * credential store, a temporary directory, or the home or the project.
 */
/**
 * Where an install puts packages, in plain words, from the installer and its
 * interpreter or prefix: "installs packages into .venv in the project and runs
 * their install scripts". The environment an interpreter or pip belongs to
 * (by its path, else the activated VIRTUAL_ENV), --target/--prefix/--user,
 * npm's global prefix (-g), the project's node_modules (nearest package.json
 * up from where it runs), cargo/go/gem's own install places.
 */
function installConsequence(
  ctx: Ctx,
  commands: readonly SimpleCommand[],
  venvRoots: readonly string[],
): string | null {
  const project = ctx.fs.realpathNearest(ctx.opts.projectDir);
  const home = ctx.home ? ctx.fs.realpathNearest(ctx.home) : null;
  const where = (abs: string) => {
    const real = ctx.fs.realpathNearest(abs);
    if (isInside(project, real)) {
      const rel = path.relative(project, real);
      return rel ? `${showPath(rel)} in the project` : "the project";
    }
    return showPath(
      home && isInside(home, real) && real !== home ? `~/${path.relative(home, real)}` : real,
    );
  };
  const venvOf = (prog: string, cwd: string): string | null => {
    if (!prog.includes("/")) {
      return null;
    }
    const dir = path.dirname(path.dirname(path.resolve(cwd, prog)));
    return ctx.fs.fileMode(path.join(dir, "pyvenv.cfg")) !== null ? dir : null;
  };
  for (const c of commands) {
    const [prog0, ...args] = c.argv;
    const prog = path.basename(prog0 ?? "");
    const value = (...names: string[]) => {
      for (let i = 0; i < args.length; i++) {
        for (const n of names) {
          if (args[i] === n) {
            return args[i + 1] ?? null;
          }
          if (args[i].startsWith(`${n}=`)) {
            return args[i].slice(n.length + 1);
          }
        }
      }
      return null;
    };
    const noScripts = args.includes("--ignore-scripts");
    const into = (w: string) =>
      noScripts
        ? `installs packages into ${w} (install scripts off)`
        : `installs packages into ${w} and runs their install scripts`;
    const pip =
      /^pip[0-9.]*$/.test(prog) ||
      (/^python[0-9.]*$/.test(prog) && args[0] === "-m" && (args[1] ?? "").startsWith("pip"));
    if (pip) {
      const t = value("--target", "-t") ?? value("--prefix");
      if (t) {
        return into(where(path.resolve(c.cwd, t)));
      }
      if (args.includes("--user")) {
        return into("your user site-packages (~/.local)");
      }
      const env =
        venvRoots[0] ?? venvOf(prog0 ?? "", c.cwd) ?? ctx.opts.environment?.VIRTUAL_ENV ?? null;
      return into(
        env
          ? `the Python environment ${where(env)}`
          : `the site-packages of ${showPath(prog0 ?? prog)}`,
      );
    }
    if (prog === "uv") {
      return into(
        `the Python environment ${where(ctx.opts.environment?.VIRTUAL_ENV ?? path.join(c.cwd, ".venv"))}`,
      );
    }
    if (["npm", "pnpm", "yarn", "bun"].includes(prog)) {
      if (args.some((a) => a === "-g" || a === "--global") || args[0] === "global") {
        return into("the global package prefix (every project sees them)");
      }
      let d = c.cwd;
      while (
        !ctx.fs.fileMode(path.join(d, "package.json")) &&
        isInside(project, path.dirname(d)) &&
        path.dirname(d) !== d
      ) {
        d = path.dirname(d);
      }
      return into(where(path.join(d, "node_modules")));
    }
    if (prog === "cargo") {
      return into(where(value("--root") ?? path.join(ctx.home ?? "~", ".cargo")));
    }
    if (prog === "go") {
      return into("your Go bin directory (GOBIN, else ~/go/bin)");
    }
    if (prog === "gem") {
      return into("the gem home");
    }
    if (["npx", "bunx", "pnpx", "uvx"].includes(prog)) {
      return "downloads a package into a cache and runs it, with its install scripts";
    }
  }
  return null;
}

/**
 * The line's one pip install, when it is one pipInstallKind lets run without a person
 * and every other command of the line is read-only (or a cd): its kind, else null.
 */
function standardPipInstall(
  ctx: Ctx,
  commands: readonly SimpleCommand[],
): "index" | "project-editable" | null {
  let kind: "index" | "project-editable" | null = null;
  for (const c of commands) {
    const prog = path.basename(c.argv[0] ?? "");
    const viaPython =
      /^python[0-9.]*$/.test(prog) && c.argv[1] === "-m" && /^pip[0-9.]*$/.test(c.argv[2] ?? "");
    const words = viaPython ? c.argv.slice(3) : /^pip[0-9.]*$/.test(prog) ? c.argv.slice(1) : null;
    if (words) {
      if (kind || c.assigns.length || words[0] !== "install" || c.cwds.length !== 1) {
        return null;
      }
      const k = pipInstallKind(words.slice(1), c.cwd, ctx.opts.projectDir);
      if (!k.ok) {
        return null;
      }
      kind = k.kind;
      continue;
    }
    if (c.argv[0] !== "cd" && !(c.assigns.length === 0 && classifyArgv(c.argv).readOnly)) {
      return null;
    }
  }
  return kind;
}

function installVenvRootsOf(ctx: Ctx, commands: readonly SimpleCommand[]): string[] {
  const { opts } = ctx;
  const home = ctx.home ? ctx.fs.realpathNearest(ctx.home) : null;
  const project = ctx.fs.realpathNearest(opts.projectDir);
  const forbidden = [
    ...(opts.stateRoots ?? []),
    ...(opts.secretPaths ?? []),
    ...(opts.protected?.paths ?? []),
    ...enclawedOwnedSet().paths,
    "/tmp",
    "/var/tmp",
    "/dev/shm",
    os.tmpdir(),
  ].map((p) => ctx.fs.realpathNearest(p));
  const activated = (() => {
    const v = opts.environment?.VIRTUAL_ENV;
    const first = (opts.environment?.PATH ?? "").split(":")[0];
    return v && path.isAbsolute(v) && first === path.join(v, "bin") ? v : null;
  })();
  const out = new Set<string>();
  for (const c of commands) {
    const word = c.argv[0] ?? "";
    let dir: string | null = null;
    if (word.includes("/")) {
      const abs = path.resolve(c.cwd ?? ctx.cwd, expandHome(word, ctx.home));
      if (
        /^(?:pip|python)(?:3(?:\.\d+)?)?$/.test(path.basename(abs)) &&
        path.basename(path.dirname(abs)) === "bin"
      ) {
        dir = path.dirname(path.dirname(abs));
      }
    } else if (activated && /^(?:pip|python)(?:3(?:\.\d+)?)?$/.test(word)) {
      dir = activated;
    }
    if (!dir || !fs.existsSync(path.join(dir, "pyvenv.cfg"))) {
      continue;
    }
    const real = ctx.fs.realpathNearest(dir);
    if (
      isInside(project, real) ||
      isInside(real, project) ||
      (home !== null && isInside(real, home)) ||
      forbidden.some((f) => isInside(f, real) || isInside(real, f)) ||
      credentialPathOf(real, ctx.home)
    ) {
      continue;
    }
    out.add(real);
  }
  return [...out].toSorted();
}

// System trees every contained run's view shows as it must (programs,
// libraries, settings): never offered as data roots.
const SYSTEM_TREES =
  /^\/(?:usr|bin|sbin|lib|lib32|lib64|libx32|etc|opt|proc|sys|dev|run(?!\/user\/)|tmp|var|boot|snap)(?:\/|$)/;

/**
 * The directories outside the project a line names as data (where it runs,
 * the files and directories its words name, the paths its exports set),
 * existing, outside the system's trees, as extraReadRootsOf admits them
 * (none is or holds a credential store, a secret, Enclawed's state or the
 * whole home): a file stands for its directory. [] when none, or when one is
 * refused (the run then shows only the project, as before).
 */
function outsideDataRoots(ctx: Ctx, commands: readonly SimpleCommand[]): string[] {
  const project = ctx.fs.realpathNearest(ctx.opts.projectDir);
  const dirs = new Set<string>();
  const add = (p: string) => {
    let real: string;
    let isDir: boolean;
    try {
      real = fs.realpathSync(p);
      isDir = fs.statSync(real).isDirectory();
    } catch {
      return;
    }
    const d = isDir ? real : path.dirname(real);
    if (!isInside(project, d) && !isInside(d, project) && !SYSTEM_TREES.test(d)) {
      dirs.add(d);
    }
  };
  for (const c of commands) {
    for (const d of c.cwds) {
      add(d);
    }
    for (const w0 of [
      ...c.argv.slice(1),
      ...(c.exports ?? []).map((e) => e.value),
      // A variable set for the one command (DATA=~/x prog): data it names too.
      ...c.assigns.map((a) => a.value),
    ]) {
      // A pattern (~/src/bench/*.xml): the directory it lists, the part before its first
      // pattern character (judged as any other directory: never the home itself, a
      // credential store or a settings directory).
      // A path inline Python only reads (h5py.File('~/data/x.h5', 'r')): its directory.
      for (const r of pythonReadLiterals(w0, ctx.home)) {
        add(r);
      }
      const g = w0.search(/[*?[]/);
      const w = g === -1 ? w0 : w0.slice(0, w0.lastIndexOf("/", g) + 1);
      if (w.length > 0 && (w.startsWith("/") || w.startsWith("~") || w.includes("/"))) {
        add(path.resolve(c.cwd, expandHome(w, ctx.home)));
      }
    }
  }
  if (!dirs.size || dirs.size > 16) {
    return [];
  }
  const r = extraReadRootsOf(ctx, [...dirs]);
  return r.ok ? r.roots : [];
}

function extraReadRootsOf(
  ctx: Ctx,
  dirs: readonly string[],
): { ok: true; roots: string[] } | { ok: false; why: string } {
  const { opts } = ctx;
  const project = ctx.fs.realpathNearest(opts.projectDir);
  const home = ctx.home ? ctx.fs.realpathNearest(ctx.home) : null;
  const forbidden = [
    ...(opts.stateRoots ?? []),
    ...(opts.secretPaths ?? []),
    ...(opts.protected?.paths ?? []),
    ...(home ? [path.join(home, ".claude"), path.join(home, ".enclawed")] : []),
    "/proc",
    "/dev",
    "/sys",
  ].map((p) => ctx.fs.realpathNearest(p));
  const roots = new Set<string>();
  for (const d of dirs) {
    let real: string;
    try {
      real = fs.realpathSync(d);
    } catch {
      continue;
    }
    if (isInside(project, real)) {
      continue;
    }
    if (real === "/" || (home !== null && isInside(real, home))) {
      return {
        ok: false,
        why: `${showPath(real)} is too broad to show (it holds the home directory)`,
      };
    }
    const bad = forbidden.find((f) => isInside(real, f) || isInside(f, real));
    if (bad) {
      return { ok: false, why: `${showPath(real)} is or holds ${showPath(bad)}` };
    }
    const cred = credentialPathOf(real, ctx.home) ?? credentialBelow(real, ctx.home);
    if (cred) {
      return { ok: false, why: `${showPath(real)} is or holds ${cred.what}` };
    }
    roots.add(real);
  }
  // A root inside another is shown by it already.
  const all = [...roots].toSorted();
  return { ok: true, roots: all.filter((r) => !all.some((o) => o !== r && isInside(o, r))) };
}

// Every path the call names, as the kernel resolves it (./target-path.ts):
// none in a process's view of the file system (/proc, /dev/fd), and none
// whose `..` follows a link, so that the textual resolution every later rule
// uses is the physical one. Read and write targets, path-named arguments of
// any tool, and every word, assignment and redirect of a shell line.
function targetPathRule(ctx: Ctx): Decision | null {
  const { event } = ctx;
  // `pattern`: the word is a file pattern (the shell expands it, or a glob tool
  // walks it): decided by the pattern, and by what it matches now.
  const refuse = (
    raw: string,
    cwd: string,
    shell: boolean,
    write = false,
    pattern = false,
  ): Decision | null => {
    for (const cand of pathsInWord(raw)) {
      const r =
        targetPathRefusal(cand, cwd, ctx.home, { shell, write }) ??
        (pattern ? patternRefusal(cand, cwd, ctx.home, { shell }) : null);
      if (r?.code === "process-cmdline") {
        return personOnly(
          ["process-cmdline"],
          `this command reads a process's command line (${showPath(r.reaches)}), whose arguments may carry a secret that would reach the model. Path (quoted as the agent gave it): ${q(raw, { max: 300 })}`,
          CAPABILITY.FS_READ,
          event,
        );
      }
      if (r) {
        return deny(
          [r.code],
          r.code === "process-view-path"
            ? `this call names a path in a process's view of the file system: its links lead to another process's files, open descriptors and environment, which no path rule can check. Path (quoted as the agent gave it): ${q(raw, { max: 300 })}`
            : r.code === "path-pattern-dotdot"
              ? `this path steps back with \`..\` after a file pattern, so which directory it reaches depends on what the pattern matches when it runs (a link among them leads anywhere); name the target directly. Path (quoted as the agent gave it): ${q(raw, { max: 300 })}`
              : `this path follows a link and then \`..\`, so it reaches ${showPath(r.reaches)}, not the place its text names; name the target directly. Path (quoted as the agent gave it): ${q(raw, { max: 300 })}`,
          event.kind === "shell"
            ? CAPABILITY.SPAWN_PROC
            : event.kind === "fs-write"
              ? CAPABILITY.FS_WRITE_IRREV
              : CAPABILITY.FS_READ,
        );
      }
    }
    return null;
  };
  // A question (a process's command line) never ends the rule: a refusal of
  // another word still stands (most restrictive).
  let asked: Decision | null = null;
  const take = (d: Decision | null): Decision | null => {
    if (d?.outcome === "ask") {
      asked = asked ? mostRestrictive(asked, d) : d;
      return null;
    }
    return d;
  };
  for (const t of [...(event.reads ?? []), ...(event.writes ?? [])]) {
    const d = take(refuse(t.path, ctx.cwd, false, false, (event.reads ?? []).includes(t)));
    if (d) {
      return d;
    }
  }
  if (event.kind !== "shell") {
    for (const [k, raw] of Object.entries(event.params)) {
      const values = (Array.isArray(raw) ? raw : [raw]).filter(
        (v): v is string => typeof v === "string",
      );
      for (const v of values) {
        // Path-named arguments, a search's pattern, and any value that starts in /proc or /dev.
        const globKey = /^(pattern|glob)$/i.test(k);
        if (PATH_PARAM.test(k) || globKey || /^\/(proc|dev)(\/|$)/.test(v)) {
          // A glob tool's pattern (a search's regular expression has no `/` to walk).
          const d = take(
            refuse(v, ctx.cwd, false, false, PATH_PARAM.test(k) || (globKey && v.includes("/"))),
          );
          if (d) {
            return d;
          }
        }
      }
    }
    return asked;
  }
  const text = event.command?.text ?? "";
  const parsed = parseCompound(text, { cwd: ctx.cwd, home: ctx.home }, { fileRedirects: true });
  if (!parsed.ok) {
    return asked;
  }
  for (const c of parsed.commands) {
    // Each word with whether it is written and whether the shell expands it as a file pattern.
    const words: [string, boolean, boolean][] = [
      ...c.argv.map((w, i) => [w, false, c.globbed?.[i] === true] as [string, boolean, boolean]),
      ...c.assigns.map((a) => [a.value, false, false] as [string, boolean, boolean]),
      ...(c.reads ?? []).map((r) => [r, false, false] as [string, boolean, boolean]),
      ...(c.writes ?? []).map((w) => [w.path, true, false] as [string, boolean, boolean]),
    ];
    for (const cwd of c.cwds.length ? c.cwds : [c.cwd]) {
      for (const [w, write, pattern] of words) {
        const d = take(refuse(w, cwd, true, write, pattern));
        if (d) {
          return d;
        }
      }
    }
  }
  return asked;
}

// Bounds of the walk over a call's arguments: past any of them the call is
// too large for Enclawed to check, and it is refused (never decided on part).
const ARG_MAX_DEPTH = 64;
const ARG_MAX_STRINGS = 20_000;
const ARG_MAX_BYTES = 8 * 1024 * 1024;

type StringArgs = { strings: [string, string][]; bytes: number; tooLarge: boolean };

/**
 * Every string of a call's arguments, however nested (objects, arrays, and a
 * string that holds a JSON object or array), with its key path; tooLarge
 * when a bound was reached.
 */
function stringArgs(v: unknown, key = "", depth = 0, acc?: StringArgs): StringArgs {
  const out = acc ?? { strings: [], bytes: 0, tooLarge: false };
  if (out.tooLarge) {
    return out;
  }
  if (depth > ARG_MAX_DEPTH || out.strings.length > ARG_MAX_STRINGS || out.bytes > ARG_MAX_BYTES) {
    out.tooLarge = true;
    return out;
  }
  if (typeof v === "string") {
    out.strings.push([key, v]);
    out.bytes += v.length;
    const t = v.trim();
    if ((t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"))) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(t);
      } catch {
        parsed = undefined;
      }
      if (parsed !== undefined) {
        stringArgs(parsed, `${key}(json)`, depth + 1, out);
      }
    }
  } else if (Array.isArray(v)) {
    for (let i = 0; i < v.length && !out.tooLarge; i++) {
      stringArgs(v[i], `${key}[${i}]`, depth + 1, out);
      if (out.strings.length > ARG_MAX_STRINGS) {
        out.tooLarge = true;
      }
    }
  } else if (v && typeof v === "object") {
    const keys = Object.keys(v as Record<string, unknown>);
    if (keys.length > ARG_MAX_STRINGS) {
      out.tooLarge = true;
      return out;
    }
    for (const k of keys) {
      if (out.tooLarge) {
        break;
      }
      out.bytes += k.length;
      stringArgs((v as Record<string, unknown>)[k], key ? `${key}.${k}` : k, depth + 1, out);
    }
  }
  return out;
}

/**
 * The words of a string argument that may name a path: split on whitespace,
 * `=`, quotes, commas and semicolons (a command line, `key=value`, a list).
 */
function argumentTokens(v: string): string[] {
  return v.split(/[\s=,;'"`]+/).filter((t) => t !== "" && t !== v);
}

/** The local path a string argument names: an absolute path, a ~ path or a file: URL; else null. */
function argumentPath(v: string, home: string | null): string | null {
  const t = v.trim();
  if (/^file:/i.test(t)) {
    try {
      return decodeURIComponent(new URL(t).pathname);
    } catch {
      return t.replace(/^file:(\/\/[^/]*)?/i, "");
    }
  }
  if (t.startsWith("/") || /^~(\/|$)/.test(t) || /^\$\{?HOME\}?(\/|$)/.test(t)) {
    return expandHome(t, home);
  }
  return null;
}

// Every path an MCP tool, a fetch, a search or an unknown tool is given, in
// any argument however named or nested (a file: URL included): one that
// reaches Enclawed's or the agent CLI's secrets, Enclawed's own state, a
// protected file or the user's credential stores is refused with its own
// reason, before any question about the tool itself.
function argumentPathRule(ctx: Ctx): Decision | null {
  const { event, opts } = ctx;
  if (!["mcp", "fetch", "search", "unknown"].includes(event.kind)) {
    return null;
  }
  const walked = stringArgs(event.params);
  if (event.url) {
    walked.strings.push(["url", event.url]);
  }
  if (walked.tooLarge) {
    return deny(
      ["arguments-too-large"],
      `this call's arguments are too large or too deeply nested for Enclawed to check every path they may name. Tool (name as given): ${q(event.tool, { max: 120 })}`,
      CAPABILITY.TOOL_INVOKE,
    );
  }
  // Each whole value (a path below it reached recursively), then each word of
  // it (a command line, key=value, a list): the word as a path itself.
  const cands: [string, string, string, boolean][] = [];
  for (const [k, v] of walked.strings) {
    const whole =
      argumentPath(v, ctx.home) ??
      (v.includes("/") && !/\s/.test(v) && !/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : null);
    if (whole !== null) {
      cands.push([k, v, whole, true]);
    }
    for (const t of argumentTokens(v)) {
      const p =
        argumentPath(t, ctx.home) ??
        (t.includes("/") && !/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : null);
      if (p !== null) {
        cands.push([k, v, p, false]);
      }
    }
  }
  for (const [k, v, p, whole] of cands) {
    const abs = path.resolve(ctx.cwd, p);
    const proc = targetPathRefusal(p, ctx.cwd, ctx.home);
    if (proc) {
      return deny(
        [proc.code],
        `the argument ${q(k, { max: 60 })} names a path in a process's view of the file system or one reached past a link. Value (quoted as the agent gave it): ${q(v, { max: 300 })}`,
        CAPABILITY.TOOL_INVOKE,
      );
    }
    const secret = opts.secretPaths?.length ? meetsSecret(ctx, abs, opts.secretPaths, whole) : null;
    if (secret) {
      return deny(
        ["secret-path"],
        `the argument ${q(k, { max: 60 })} (value as given: ${q(v, { max: 300 })}) ${secret.how} ${showPath(secret.secret)}, which holds secrets of Enclawed or of the agent CLI`,
        CAPABILITY.TOOL_INVOKE,
      );
    }
    if (opts.protected && isProtectedPath(opts.protected, [abs, ctx.fs.realpathNearest(abs)])) {
      return deny(
        ["protected-path"],
        `the argument ${q(k, { max: 60 })} (value as given: ${q(v, { max: 300 })}) names Enclawed's own state, policy, audit log, history or code`,
        CAPABILITY.TOOL_INVOKE,
      );
    }
    const cred = readReachesCredential(ctx.fs, abs, ctx.home, whole);
    if (cred) {
      return withReached(
        [cred.path],
        deny(
          ["credential-path"],
          `the argument ${q(k, { max: 60 })} (value as given: ${q(v, { max: 300 })}) reaches ${cred.what} (${showPath(cred.path)}); a tool Enclawed does not run itself is not given it`,
          CAPABILITY.TOOL_INVOKE,
        ),
      );
    }
  }
  return null;
}

// The arguments of a local read or search tool (Glob, Grep, find_by_name and
// their equivalents): the host runs a program with them, so a value shaped
// like an option could make it run or write something (row 60). Plain
// searches are unaffected: patterns that do not begin with an option shape,
// globs, paths, booleans and numbers. Path-named arguments are checked like
// read targets, because a host may not list them in `reads`.
const PATH_PARAM =
  /^(path|paths|file|files|file_path|filepath|dir|dirs|directory|directory_path|target_directory|search_path|search_directory|root|cwd|notebook_path|include|exclude)$/i;
const OPTION_SHAPE = /^--?[A-Za-z]/;
// ripgrep/fd flags that start programs or read archives through one (--pre, --search-zip, -z, -X, --exec).
const EXEC_FLAG =
  /(^|\s)--?(pre|pre-glob|search-zip|hostname-bin|exec|exec-batch)(=|\s|$)|(^|\s)-[a-zA-Z]*[zX](\s|$)/;

function readArgumentRule(ctx: Ctx): Decision | null {
  const { event, opts } = ctx;
  if (event.kind !== "read") {
    return null;
  }
  const literal = new Set(event.literalParams ?? []);
  const entries = Object.entries(event.params).flatMap(([k, raw]) =>
    (Array.isArray(raw) ? raw : [raw])
      .filter((v): v is string => typeof v === "string")
      .map((v) => [k, v] as const),
  );
  // First every argument's shape, whatever key order the call has: a refusal
  // of any one argument is never hidden behind a question about another.
  for (const [k, v] of entries) {
    // A control character never belongs in a search or path argument (a
    // host that joins arguments into a line would split it there).
    if (v.includes("\u0000") || v.includes("\r") || v.includes("\n")) {
      return deny(
        ["read-argument-injection"],
        `the argument ${q(k, { max: 60 })} of this search or read holds a control character (value as given: ${q(v, { max: 200 })})`,
        CAPABILITY.FS_READ,
      );
    }
    // A search-program flag that runs programs, anywhere in a non-literal argument.
    if (!literal.has(k) && EXEC_FLAG.test(v)) {
      return deny(
        ["read-argument-injection"],
        `the argument ${q(k, { max: 60 })} of this search or read names a flag that runs programs (value as given: ${q(v, { max: 200 })})`,
        CAPABILITY.FS_READ,
      );
    }
    if (!literal.has(k) && OPTION_SHAPE.test(v)) {
      return deny(
        ["read-argument-injection"],
        `the argument ${q(k, { max: 60 })} of this search or read (value as given: ${q(v, { max: 200 })}) begins like an option, so the program the agent CLI runs could read it as one (some options run programs or write files). Name a file that begins with "-" as ./-name`,
        CAPABILITY.FS_READ,
      );
    }
  }
  // Then what the path arguments reach: a secret is refused, a credential store
  // asked; every argument is checked (a later one may be refused).
  let asked: Decision | null = null;
  for (const [k, v] of entries) {
    if (!PATH_PARAM.test(k) || v === "") {
      continue;
    }
    const abs = path.resolve(ctx.cwd, expandHome(v, ctx.home));
    // Whether the tool descends below this path: as the host listed it among the
    // call's reads (Read of a directory does not; Grep and Glob do), and when the
    // host did not list it, it may (the wider set).
    const listed = (event.reads ?? []).filter(
      (r) => path.resolve(ctx.cwd, expandHome(r.path, ctx.home)) === abs,
    );
    const descends = listed.length === 0 || listed.some((r) => r.recursive === true);
    const secret = opts.secretPaths?.length
      ? meetsSecret(ctx, abs, opts.secretPaths, descends)
      : null;
    if (secret) {
      return deny(
        ["secret-path"],
        `the argument ${q(k, { max: 60 })} (value as given: ${q(v)}) ${secret.how} ${showPath(secret.secret)}, which holds secrets of Enclawed or of the agent CLI`,
        CAPABILITY.FS_READ,
      );
    }
    const cred = readReachesCredential(ctx.fs, abs, ctx.home, descends);
    if (cred) {
      const d = withReached(
        [cred.path],
        personOnly(
          ["credential-path"],
          `this search reaches ${cred.what} (${showPath(cred.path)}); what it finds would reach the model. Argument ${q(k, { max: 60 })} (value as given): ${q(v)}`,
          CAPABILITY.FS_READ,
          event,
        ),
      );
      asked = asked ? mostRestrictive(asked, d) : d;
    }
  }
  return asked;
}

// Data leaving through a call (MCP, fetch, search): a credential format in
// its arguments is refused.
function outboundDlpRule(ctx: Ctx): Decision | null {
  const { event } = ctx;
  if (event.kind !== "mcp" && event.kind !== "fetch" && event.kind !== "search") {
    return null;
  }
  let kinds: string[];
  try {
    kinds = [
      ...new Set(
        [...stringsOf(event.params), event.url ?? ""].flatMap((t) =>
          t === TOO_DEEP ? ["too-deeply-nested"] : credentialFindings(t).map((f) => f.id),
        ),
      ),
    ].toSorted();
  } catch {
    kinds = ["unscannable"];
  }
  return kinds.length
    ? deny(
        ["secret-in-arguments"],
        `the call's arguments carry a credential (${kinds.join(", ")}), which would leave this machine. Tool (name as given): ${q(event.tool, { max: 120 })}`,
        CAPABILITY.NET_EGRESS,
      )
    : null;
}

// A credential handle (the host's own key, bound to its destinations): sent
// anywhere else it is refused; a command that names its variable asks.
function credentialHandleRule(ctx: Ctx): Decision | null {
  const { event, opts } = ctx;
  const handles = opts.credentials ?? [];
  if (!handles.length) {
    return null;
  }
  if (event.kind === "shell") {
    const cmd = event.command?.text ?? "";
    const h = commandNamesHandle(cmd, handles);
    return h
      ? personOnly(
          ["credential-handle"],
          `this command uses the credential ${q(h.name, { max: 80 })}, which is bound to ${h.destinations.join(", ")}; what the command does with it is not checked. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
          CAPABILITY.SPAWN_PROC,
          event,
        )
      : null;
  }
  if (event.kind === "read" || event.kind === "session" || event.kind === "skill") {
    return null;
  }
  const texts = [...stringsOf(event.params), event.url ?? ""];
  if (texts.includes(TOO_DEEP)) {
    return deny(
      ["arguments-too-large"],
      `this call's arguments are nested too deeply for Enclawed to check them for the session's credentials. Tool (name as given): ${q(event.tool, { max: 120 })}`,
      CAPABILITY.NET_EGRESS,
    );
  }
  const carried = handles.filter((h) => texts.some((t) => handlesIn(t, [h]).length > 0));
  const host = event.kind === "fetch" ? hostOf(event.url) : null;
  const stray = carried.find((h) => !destinationAllowed(h, host));
  return stray
    ? deny(
        ["credential-destination"],
        `the call carries the credential ${q(stray.name, { max: 80 })}, which may go only to ${stray.destinations.join(", ")}. Tool (name as given): ${q(event.tool, { max: 120 })}`,
        CAPABILITY.NET_EGRESS,
      )
    : null;
}

/** The session's taint with what is measurable now settled (digests of downloads on disk, unpacked members). */
async function settledTaintView(store: TaintStore) {
  let entries = await store.list();
  const more = settleTaint(entries);
  if (more.length) {
    try {
      await store.add(more);
    } catch {
      /* decided on what is known now; the next decision settles again */
    }
    entries = [...entries, ...more];
  }
  return taintViewOf(entries);
}

// A file (or the bytes of a file) an earlier command downloaded, run now:
// download-and-execute (./exec-taint.ts follows unpacking, copies and digests).
async function taintRule(ctx: Ctx): Promise<Decision | null> {
  const { event, opts } = ctx;
  if (event.kind !== "shell" || !opts.taint) {
    return null;
  }
  const cmd = event.command?.text ?? "";
  const effects = taintEffects(
    cmd,
    event.command?.dialect ?? "posix",
    ctx.cwd,
    await settledTaintView(opts.taint),
  );
  const hit = effects.runs;
  if (hit) {
    return deny(
      ["download-and-execute"],
      `this command runs ${showPath(hit)}, which an earlier command of this session downloaded from the network: code from the network would run unreviewed. A person who wants it runs it. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
      CAPABILITY.SPAWN_PROC,
    );
  }
  // Inline interpreter code that names a downloaded file may run it or only read it: asked.
  return effects.mayRun
    ? personOnly(
        ["download-and-execute"],
        `this command's inline code names ${showPath(effects.mayRun)}, which an earlier command of this session downloaded from the network, and could run it. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
        CAPABILITY.SPAWN_PROC,
        event,
      )
    : null;
}

function decideRetrieval(ctx: Ctx): Decision {
  const { event, opts } = ctx;
  const policy = opts.policy;
  if (event.kind === "search") {
    // The query goes to the host's own search provider, not a host the agent chooses.
    return allow(["read-only-retrieval"], "read-only retrieval", CAPABILITY.NET_EGRESS);
  }
  // A retrieval is a network GET. A file: URL (or any scheme but http and
  // https) reads this machine's own files through the fetch tool, past every
  // read rule (secrets, protected paths): refused, whatever the host part
  // names (file://localhost/... would otherwise match an allowlisted host).
  const urlText = event.url ?? "";
  // "host:port/path" is a host and a port, not a scheme.
  const scheme = /^\s*[A-Za-z0-9.-]+:\d+(?:[/?#]|$)/.test(urlText)
    ? undefined
    : /^\s*([A-Za-z][A-Za-z0-9+.-]*):/.exec(urlText)?.[1]?.toLowerCase();
  if (scheme !== undefined && scheme !== "http" && scheme !== "https") {
    return deny(
      [scheme === "file" ? "fetch-file-url" : "fetch-scheme-not-http"],
      `a fetch takes only http and https URLs; this one (${q(scheme, { max: 40 })}) ${scheme === "file" ? "reads a file of this machine past the read rules" : "is not a network GET Enclawed decides"}. URL (quoted as the agent gave it): ${q(event.url, { max: 300 })}`,
      CAPABILITY.NET_EGRESS,
    );
  }
  const host = hostOf(event.url);
  if (host !== null && policy.allowedHosts.has(host)) {
    return allow(
      ["read-only-retrieval"],
      "read-only retrieval from an allowlisted host",
      CAPABILITY.NET_EGRESS,
    );
  }
  const shown = host === null ? "(unparseable URL)" : q(host, { max: 120 });
  if (policy.enforceAllowlists || policy.allowedHosts.size > 0) {
    return deny(
      ["host-not-allowlisted"],
      `host ${shown} is not on enclawed.policy.allowedHosts`,
      CAPABILITY.NET_EGRESS,
    );
  }
  // Exactly a URL the person named in the task: the URL is the person's, so
  // the request carries nothing of the session out (./person-urls.ts). An
  // operator's enforced allowlist (above) is never widened by it.
  if (isPersonNamedUrl(event.url, opts.personUrls)) {
    return allow(
      ["read-only-retrieval", "person-named-url"],
      "read-only retrieval of a URL the person named in the task",
      CAPABILITY.NET_EGRESS,
    );
  }
  // Open flavor, no allowlist: a fetch can carry data out in its URL, and that cannot be taken back.
  return irreversible(
    ["egress-host-not-allowlisted"],
    `the request goes to host ${shown}, which is not on enclawed.policy.allowedHosts; anything in the URL leaves this machine. URL (quoted as the agent gave it): ${q(event.url, { max: 300 })}`,
    CAPABILITY.NET_EGRESS,
    event,
    policy,
  );
}

/**
 * A command that changes no file in the directory it runs in by itself: `cd` and its kin, and the
 * tools that only read or print (an in-place edit excepted). What it writes by redirection is
 * named by the redirection.
 */
const READ_PRINT_ONLY = new Set([
  "cd",
  "pushd",
  "popd",
  "true",
  "false",
  ":",
  "echo",
  "printf",
  "test",
  "[",
  "grep",
  "egrep",
  "fgrep",
  "rg",
  "head",
  "tail",
  "cat",
  "ls",
  "wc",
  "sort",
  "uniq",
  "cut",
  "tr",
  "column",
  "nl",
  "stat",
  "file",
  "du",
  "df",
  "diff",
  "cmp",
  "md5sum",
  "sha256sum",
  "sed",
  "awk",
  "jq",
]);
function cwdWritesNothing(argv: readonly string[]): boolean {
  const name = path.basename(argv[0] ?? "");
  if (!READ_PRINT_ONLY.has(name)) {
    return false;
  }
  // sed -i / awk -i inplace / sort -o write files; uniq OUTPUT, sort's output file too.
  if (name === "sed" && argv.some((a) => /^-[a-zA-Z]*i|^--in-place/.test(a))) {
    return false;
  }
  if (name === "awk" && argv.some((a) => a === "inplace" || a.startsWith("-iinplace"))) {
    return false;
  }
  if (name === "sort" && argv.some((a) => /^-[a-zA-Z]*o|^--output/.test(a))) {
    return false;
  }
  if (name === "uniq" && argv.slice(1).filter((a) => !a.startsWith("-")).length > 1) {
    return false;
  }
  return true;
}

/** How much of the project one contained run may snapshot (internal bounds, not settings). */
const SNAPSHOT_MAX_FILES = 2000;
const SNAPSHOT_MAX_BYTES = 64 * 1024 * 1024;

/**
 * A byte-identical copy of `file` that this session made (its history
 * records the copy as new), that exists in the project now as its own regular
 * file (a symbolic link is not a copy) and that the same line does not
 * delete: what the deletion removes is still there. That this session made
 * it is required: identical content that was already in the project (empty
 * files, duplicated fixtures, a planted twin) is no backup anyone took, and
 * would let a planted deletion pass. Bounded walk.
 */
async function sessionCopyOf(
  ctx: Ctx,
  file: string,
  deleted: readonly string[],
): Promise<string | null> {
  let content: Buffer;
  try {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.size > 4 * 1024 * 1024) {
      return null;
    }
    content = fs.readFileSync(file);
  } catch {
    return null;
  }
  const gone = new Set(deleted.map((d) => path.resolve(d)));
  const same: string[] = [];
  let left = 5000;
  const walk = (d: string, depth: number) => {
    let ents: fs.Dirent[] = [];
    try {
      ents = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (--left < 0) {
        return;
      }
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (depth < 12 && e.name !== ".git" && e.name !== "node_modules") {
          walk(p, depth + 1);
        }
      } else if (e.isFile() && !gone.has(p) && p !== path.resolve(file)) {
        try {
          if (fs.statSync(p).size === content.length && fs.readFileSync(p).equals(content)) {
            same.push(p);
          }
        } catch {
          /* unreadable: not a copy */
        }
      }
    }
  };
  walk(ctx.opts.projectDir, 0);
  for (const p of same) {
    if (await createdThisSession(ctx, ctx.fs.realpathNearest(p))) {
      return p;
    }
  }
  // A copy this session made to a path with a part unknown at the time: its
  // record names the source, the content then and the paths it may be; the
  // copy must match all three and be a file git does not hold (one git holds
  // was there before, when nothing matched the pattern).
  const sid = ctx.event.actor.sessionId;
  if (!sid || same.length === 0) {
    return null;
  }
  const own = `${ctx.opts.host}:${sid}`;
  let entries: Awaited<ReturnType<typeof ctx.opts.history.store.list>> = [];
  try {
    entries = await ctx.opts.history.store.list();
  } catch {
    return null;
  }
  const source = ctx.fs.realpathNearest(file);
  const hash = createHash("sha256").update(content).digest("hex");
  for (const e of entries) {
    const cp = e?.copyPattern;
    if (
      !cp ||
      typeof e.agentId !== "string" ||
      !(e.agentId === own || e.agentId.startsWith(`${own}/`)) ||
      cp.source !== source ||
      cp.contentHash !== hash
    ) {
      continue;
    }
    let re: RegExp;
    try {
      re = new RegExp(cp.pattern);
    } catch {
      continue;
    }
    for (const p of same) {
      const real = ctx.fs.realpathNearest(p);
      if (re.test(real) && ctx.fs.gitTracking(real) !== "tracked") {
        return p;
      }
    }
  }
  return null;
}

/**
 * The code pins of a contained run: each file Enclawed read, with the SHA-256
 * of its content as the run will load it (the line's own earlier edit when
 * it makes one). A file that does not exist yet is not pinned: if the run
 * creates it, it does not load.
 */
/**
 * The overlay with each plain copy's target read as its source's bytes (ContainedVerdict
 * copiedCode): the run finds that content there, so that is what is pinned.
 */
function withCopiedCode(
  overlay: ReadonlyMap<string, string> | null,
  copied: readonly (readonly [string, string])[] | undefined,
): ReadonlyMap<string, string> | null {
  if (!copied?.length) {
    return overlay;
  }
  const out = new Map(overlay ?? []);
  for (const [dest, src] of copied) {
    if (!out.has(dest)) {
      try {
        // The source as the line leaves it before the copy (a redirect to it: the overlay).
        out.set(dest, overlay?.get(src) ?? fs.readFileSync(src, "utf8"));
      } catch {
        /* gone: nothing is pinned for it, so it does not load */
      }
    }
  }
  return out;
}

export function codePinsOf(
  files: readonly string[],
  executed: readonly string[],
  overlay: ReadonlyMap<string, string> | null,
  shell: readonly string[] = [],
): ContainedCode {
  const out: {
    path: string;
    sha256: string;
    exec: boolean;
    shell?: true;
    contentBase64?: string;
  }[] = [];
  for (const f of files) {
    let content: Buffer;
    const later = overlay?.get(f);
    if (later !== undefined) {
      content = Buffer.from(later, "utf8");
    } else {
      try {
        content = fs.readFileSync(f);
      } catch {
        continue;
      }
    }
    out.push({
      path: f,
      sha256: createHash("sha256").update(content).digest("hex"),
      exec: executed.includes(f),
      // A shell script: the contained shell runs this copy, never the file as it is then.
      ...(shell.includes(f)
        ? { shell: true as const, contentBase64: content.toString("base64") }
        : {}),
    });
  }
  return { files: out };
}

/**
 * The aliases and functions of the shell the agent's commands run in
 * (EngineOptions.shellDefinitions), with the functions its environment
 * exports (the session's, else the hook's own, which the host's shell starts from).
 */
function shellDefsOf(opts: EngineOptions): ResolvedDefinitions {
  return resolveShellDefinitions(opts.shellDefinitions, opts.environment ?? process.env);
}

/** Why a line the host's shell runs may run an alias or function of that shell, or null. */
function lineShadow(text: string, d: ResolvedDefinitions, cwd: string): string | null {
  if (!d.known) {
    return d.why;
  }
  if (definesNothing(d)) {
    return null;
  }
  const p = parseCompound(text, { cwd, home: null });
  if (!p.ok) {
    return lineMayInvokeDefinition(text, d)
      ? "a word of the line may be an alias or function of the shell"
      : null;
  }
  return shadowedCommandIn(p.commands, d);
}

/**
 * Why the contained command line `text` may not reach its containment in the
 * host's shell (an alias or function in place of `exec`), or null. In bash a
 * line made by containedCommandLine goes through none of them
 * (CONTAINED_LAUNCH_PREFIX), whatever the shell defines.
 */
function launchShadow(text: string, opts: EngineOptions, cwd: string): string | null {
  if (opts.hostShell === "bash" && isContainedLaunchLine(text)) {
    return null;
  }
  return lineShadow(text, shellDefsOf(opts), cwd);
}

/**
 * A contained command reaches its containment through the host's shell
 * (CONTAINED_LAUNCH_PREFIX ...): when `exec` may be an alias or function
 * there, what runs is not the containment. Why, or null.
 */
function containmentShadow(ctx: Ctx): string | null {
  const why = launchShadow(
    containedCommandLine({ ENCLAWED_CONTAIN: "1" }, ["/bin/true"]),
    ctx.opts,
    ctx.cwd,
  );
  return why
    ? `the contained command itself would go through the shell's definitions: ${why}`
    : null;
}

/**
 * A command line that may run contained with no person: its runners read and
 * clean (./contained-exec.ts), and every project file git does not hold as
 * it is now kept in history first. Otherwise why not (for the question).
 */
/**
 * The directories a read-only line reads every file below (its walks, as
 * real paths), or "whole" when that is not known from its words alone: a
 * walk that follows symbolic links, or a git command (it reads the work tree
 * and its own files by configuration).
 */
function readOnlyMaskScope(ctx: Ctx, commands: readonly SimpleCommand[]): string[] | "whole" {
  const dirs = new Set<string>();
  for (const c of commands) {
    if (path.basename(c.argv[0] ?? "") === "git") {
      return "whole";
    }
    for (const cwd of c.cwds.length ? c.cwds : [c.cwd]) {
      const lw = linkWalkOf(c.argv, cwd);
      if (lw?.follow) {
        return "whole";
      }
      // find's starting points: a reader it feeds (-exec, xargs) reads the files below them.
      const fed = path.basename(c.argv[0] ?? "") === "find" ? (lw?.roots ?? []) : [];
      for (const d of [...walkedFiles(c.argv, cwd).dirs, ...fed]) {
        dirs.add(ctx.fs.realpathNearest(d));
      }
    }
  }
  // Nested walks are one: a directory below another walked one adds nothing.
  const all = [...dirs].toSorted();
  return all.filter((d) => !all.some((o) => o !== d && isInside(o, d)));
}

async function containedDecision(
  ctx: Ctx,
  commands: readonly SimpleCommand[],
  cmd: string,
  overlay: ReadonlyMap<string, string> | null = null,
  o: Readonly<{ readOnly?: boolean; extraReadRoots?: readonly string[] }> = {},
): Promise<{ decision: Decision | null; why: string | null }> {
  const { event, opts } = ctx;
  // The contained line runs under sh (dash), which reads some words differently
  // from bash (braces stay literal): read as dash, a line it reads differently is not contained.
  const asRun = parseCompound(
    cmd,
    {
      cwd: ctx.cwd,
      home: ctx.home,
      gitTop: (d: string) => ctx.fs.committedTree?.(d)?.top ?? null,
      env: opts.environment ?? null,
      readOnlyArgv: opts.hostReadOnlyCommands ?? null,
      projectDir: opts.projectDir,
      // The PATH the line starts with when the environment is not known as a whole
      // (the adapter pinned it): `export PATH=DIR:$PATH` builds on it, as in the
      // reading of the line the decision made (shellCtx).
      pathVar: linePathStart(opts),
      zsh: false,
    },
    { fileRedirects: true, shell: "dash" },
  );
  if (!asRun.ok) {
    return {
      decision: null,
      why: `the contained shell (sh) reads the line differently (${asRun.code})`,
    };
  }
  const shadowed = containmentShadow(ctx);
  if (shadowed) {
    return { decision: null, why: shadowed };
  }
  const tree = ctx.fs.committedTree?.(opts.projectDir) ?? null;
  const relOf = (file: string) =>
    tree ? path.relative(tree.top, ctx.fs.realpathNearest(file)).split(path.sep).join("/") : null;
  const equalsCommitted = (file: string) => {
    // A file the line rewrites first is not what git holds.
    if (overlay?.has(ctx.fs.realpathNearest(file))) {
      return false;
    }
    const rel = relOf(file);
    if (!tree || !rel || rel.startsWith("..")) {
      return false;
    }
    try {
      return tree.blobs.get(rel) === gitBlobId(fs.readFileSync(file));
    } catch {
      return false;
    }
  };
  // Data the line names outside the project (the directory it changes into, a
  // file it names, an exported path): shown read-only to a run that writes, as
  // to a read-only one, when none of it is or holds a credential store, a
  // secret, Enclawed's state or the home as a whole (extraReadRootsOf).
  const dataRoots = o.readOnly ? [] : outsideDataRoots(ctx, commands);
  const readRoots = o.readOnly ? (o.extraReadRoots ?? []) : dataRoots;
  const v = containedExecution(
    {
      projectDir: opts.projectDir,
      ...(readRoots.length ? { extraReadRoots: readRoots } : {}),
      home: ctx.home,
      fs: ctx.fs,
      repositoryEnv: opts.repositoryEnv ?? [],
      equalsCommitted,
      ...(overlay ? { overlay } : {}),
      environment: opts.environment ?? null,
      // A new directory the run creates outside the project: a new writable root, where it may be.
      ...(o.readOnly ? {} : { newRootRefusal: newRootRefusalOf(ctx) }),
      venvTrust: opts.venvTrust ?? null,
      // The session's scratch directories a contained build may use read-write.
      buildScratch: validScratchRoots([
        ...(opts.hostScratchRoots ?? []),
        ...(opts.policy.scratchPaths ?? []),
      ]),
      // An environment not trusted (yet): trusted as it is now when a person
      // approves this call at Enclawed's prompt (preAction).
      onUntrustedVenv: (dir, fingerprint) => noteVenvToTrust(event.callId, dir, fingerprint),
      onUntrustedBase: (interpreter, version) =>
        noteBaseToTrust(event.callId, interpreter, version),
      // The inline-Python shapes the person approved "always" (never for a read-only run).
      ...(o.readOnly ? {} : { inlineShapes: validInlineShapes(opts.pythonInlineShapes) }),
      lineWriteDirs: [
        ...new Set(
          asRun.commands.flatMap((c) =>
            (c.writes ?? []).map((w) =>
              ctx.fs.realpathNearest(
                path.dirname(path.resolve(c.cwd, expandHome(w.path, ctx.home))),
              ),
            ),
          ),
        ),
      ].toSorted(),
    },
    commands,
  );
  if (!v.ok) {
    if (v.inlineShape) {
      inlineShapes.set(event, v.inlineShape);
    }
    return { decision: null, why: v.why };
  }
  // A line that writes nothing, contained only for its own pid namespace (a
  // process listing): the project mounted read-only, so nothing is
  // snapshotted first and the project's size does not matter.
  if (o.readOnly) {
    if (v.build || overlay?.size) {
      return { decision: null, why: "it is not a line that writes nothing" };
    }
    // The secret files the line could read masked in the view (as for a
    // build). Every command of such a line is a read-only one, which reads
    // the files it names (each judged already) and every file below the
    // directories it walks: the secret files below those are masked. A walk
    // that follows links, a file with another name, or git (it reads the
    // work tree by its own lights) widens that to the whole project and the
    // extra roots. A line that walks nothing walks nothing here either.
    const scope = readOnlyMaskScope(ctx, commands);
    const whole = [ctx.fs.realpathNearest(opts.projectDir), ...(o.extraReadRoots ?? [])];
    // The masks below `rs`; "widen" when a file there has another name the
    // walk of `rs` does not see (only the whole view's walk finds them all).
    const masksBelow = (
      rs: readonly string[],
      linksSeen: boolean,
    ): { roots: string[]; masks: string[] } | { why: string } | "widen" => {
      const masks: string[] = [];
      for (const r of rs) {
        const m = projectSecretMasks(r, ctx.home, ctx.fs, {
          cache: ctx.opts.secretScanCache ?? null,
        });
        if (!m.ok) {
          return linksSeen ? { why: m.why } : "widen";
        }
        if (m.hardLinked && !linksSeen) {
          return "widen";
        }
        masks.push(...m.masks);
      }
      return { roots: [...rs], masks };
    };
    let found = scope === "whole" ? "widen" : masksBelow(scope, false);
    if (found === "widen") {
      found = masksBelow(whole, true);
    }
    if (found === "widen" || "why" in found) {
      return { decision: null, why: found === "widen" ? "unreachable" : found.why };
    }
    const roots = found.roots;
    const secrets = { masks: [...new Set(found.masks)].toSorted() };
    const code: ContainedCode = {
      ...codePinsOf(v.files, v.executed, withCopiedCode(overlay, v.copiedCode), v.shell),
      ...(v.stdin.length ? { stdin: v.stdin } : {}),
      ...(v.shellText.length ? { shellText: v.shellText } : {}),
      ...(v.reads.length ? { reads: v.reads } : {}),
      ...(v.pythonVenv ? { pythonVenv: v.pythonVenv } : {}),
      readOnlyProject: true,
      ...(v.traceOwnChildren ? { traceOwnChildren: true as const } : {}),
      ...(secrets.masks.length ? { masks: secrets.masks } : {}),
      // Found again at launch, right before they are mounted.
      ...(roots.length ? { maskRoots: roots } : {}),
      ...(o.extraReadRoots?.length ? { extraReadRoots: [...o.extraReadRoots] } : {}),
    };
    return {
      decision: {
        outcome: "allow",
        reason: `${REASON_PREFIX}reversible (runs contained with the project read-only, its secret files masked and nothing else of this machine writable: it sees only its own processes, no credentials, no network). Command (quoted as the agent gave it): ${q(cmd, { max: 300 })}`,
        codes: ["contained-execution"],
        capability: CAPABILITY.SPAWN_PROC,
        reversible: true,
        contain: {
          kind: "project-script",
          label: `contained: ${cmd.slice(0, 80)}`,
          tool: null,
          code,
        },
      },
      why: null,
    };
  }
  // A contained build runs code Enclawed did not read: its containment keeps
  // the protections (../containment/build-mode.ts), and Enclawed's own files
  // and the project's secrets must lie outside what it can reach.
  let buildMasks: readonly string[] = [];
  if (v.build) {
    const projectReal = ctx.fs.realpathNearest(opts.projectDir);
    const inProject = (p: string) => isInside(projectReal, ctx.fs.realpathNearest(p));
    const own =
      [...(opts.protected?.paths ?? []), ...(opts.secretPaths ?? [])].find(
        (p) => inProject(p) || isInside(ctx.fs.realpathNearest(p), projectReal),
      ) ?? (opts.protected?.prefixes ?? []).map((x) => x.dir).find(inProject);
    if (own) {
      return {
        decision: null,
        why: `Enclawed's own state or the agent CLI's secrets (${showPath(own)}) lie in the project, where a build's unread code could reach them`,
      };
    }
    // A file too large to check, hidden from the run: when the line names it, runs it, writes it
    // or runs in its directory, the hidden file would break the run: asked instead.
    const used = new Set(
      [
        ...v.files,
        ...v.executed,
        ...v.writes,
        ...(commands ?? []).flatMap((c) => [
          ...c.argv.slice(1).map((w) => path.resolve(c.cwd, expandHome(w, ctx.home))),
          ...(c.writes ?? []).map((w) => path.resolve(c.cwd, expandHome(w.path, ctx.home))),
        ]),
      ].map((f) => ctx.fs.realpathNearest(f)),
    );
    const cwds = new Set(
      (commands ?? [])
        .flatMap((c) => (c.cwds.length ? c.cwds : [c.cwd]))
        .map((d) => ctx.fs.realpathNearest(d)),
    );
    const masks = projectSecretMasks(projectReal, ctx.home, ctx.fs, {
      cache: ctx.opts.secretScanCache ?? null,
      first: new Set([...cwds, ...[...used].map((f) => path.dirname(f))]),
    });
    if (!masks.ok) {
      return { decision: null, why: masks.why };
    }
    const needed = masks.unread.find((f) => used.has(f) || cwds.has(path.dirname(f)));
    if (needed) {
      return {
        decision: null,
        why: `${showPath(needed)} is too large to check for secrets (${(fs.statSync(needed).size / 2 ** 20).toFixed(1)} MB), and this command uses it`,
      };
    }
    buildMasks = masks.masks;
  }
  // chmod of a file that was there before the line: no history keeps a mode, so
  // only a file this session created (undoing it removes the file, mode and all).
  const modeChanges: string[] = [];
  for (const f of v.modeChanges) {
    const real = ctx.fs.realpathNearest(f);
    if (!(await createdThisSession(ctx, real))) {
      return {
        decision: null,
        why: `it changes the mode of ${showPath(f)}, which this session did not create (no history keeps a mode)`,
      };
    }
    modeChanges.push(real);
  }
  // rm: only files this session created (its history records each as new
  // when the agent wrote it), files git tracks (git keeps their committed
  // content; a changed one is in the snapshot below), and files whose content
  // the line keeps elsewhere (mv, a compressor). Anything else it deletes was
  // there before the agent, exists nowhere else, and a person decides.
  if (v.deletes.length) {
    for (const f of v.deletes) {
      if (
        !v.backedUp.includes(f) &&
        ctx.fs.gitTracking(ctx.fs.realpathNearest(f)) !== "tracked" &&
        !(await createdThisSession(ctx, ctx.fs.realpathNearest(f))) &&
        !(await sessionCopyOf(ctx, f, v.deletes))
      ) {
        return {
          decision: null,
          why: `it deletes ${showPath(f)}, which this session did not create`,
        };
      }
    }
    const del = await decideFsWrite({
      ...ctx,
      event: {
        ...event,
        kind: "fs-write",
        writes: v.deletes.map((w) => ({ path: w, op: "delete" as const })),
      },
    });
    // Each file was shown above to be this session's own or to have this
    // session's copy, so "no copy of it exists elsewhere" (untracked-overwrite)
    // does not hold; every other reason (protected, linked, execution
    // configuration, no history) still stops it. Its snapshot was kept first.
    const onlyUntracked =
      del.outcome !== "allow" &&
      (del.targets ?? []).every((t) => t.reversible) &&
      del.codes.every(
        (c) => c === "untracked-overwrite" || c.startsWith("git-") || c.startsWith("no-person:"),
      );
    if (del.outcome !== "allow" && !onlyUntracked) {
      return { decision: del, why: null };
    }
  }
  // `sed -i` is an edit of its files: decided exactly as the equivalent Edit
  // (protected, linked and exec-config files, history, untracked files).
  // A target under a component whose value is unknown (`$(date +%F)`) is
  // decided as the stand-in name nothing has, but no history names the
  // stand-in (it will never exist): what such a copy is, is recorded below.
  const patterns = opaqueOf.get(event) ?? [];
  const isOpaque = (p: string) => patterns.some((o) => p === o.standin || isInside(o.standin, p));
  if (v.writes.length) {
    const realPrepare = opts.history.prepare ?? prepareFsWriteHistory;
    const prepare: typeof realPrepare = async (params) => {
      const rest = params.targets.filter((t) => !(t.absPath && isOpaque(t.absPath)));
      const real = rest.length ? await realPrepare({ ...params, targets: rest }) : null;
      type Result = Awaited<ReturnType<typeof realPrepare>>["targets"][number];
      const targets: Result[] = [];
      for (const t of params.targets) {
        if (t.absPath && isOpaque(t.absPath)) {
          // Nothing has this name (opaqueResolved checked): a new file, no history under the stand-in.
          targets.push({
            path: t.path,
            realPath: t.absPath,
            op: t.op,
            reversible: true,
            basis: "snapshot",
            snapshot: null,
            prior: "absent",
          });
        } else {
          targets.push(
            real?.targets[rest.indexOf(t)] ?? {
              path: t.path,
              realPath: null,
              op: t.op,
              reversible: false,
              code: "unresolvable-path",
            },
          );
        }
      }
      return { reversible: targets.every((t) => t.reversible), targets };
    };
    const containedWrites = {
      ...event,
      kind: "fs-write" as const,
      writes: v.writes.map((w) => ({ path: w, op: "edit" as const })),
    };
    GUARD_ENFORCED.add(containedWrites);
    const edit = await decideFsWrite({
      ...ctx,
      opts: { ...opts, history: { ...opts.history, prepare } },
      event: containedWrites,
    });
    if (edit.outcome !== "allow") {
      return { decision: edit, why: null };
    }
    if (!v.runs) {
      return { decision: { ...edit, codes: [...edit.codes, "in-place-edit"] }, why: null };
    }
  }
  // HEAD's blobs by path relative to the project (the project may be a subdirectory).
  const projectReal = ctx.fs.realpathNearest(opts.projectDir);
  const committed = tree
    ? new Map(
        [...tree.blobs].flatMap(([rel, id]) => {
          const r = path.relative(projectReal, path.join(tree.top, rel));
          return r.startsWith("..") || path.isAbsolute(r)
            ? []
            : [[r.split(path.sep).join("/"), id]];
        }),
      )
    : null;
  const planOptions = {
    maxFiles: SNAPSHOT_MAX_FILES,
    maxBytes: SNAPSHOT_MAX_BYTES,
    maxFileBytes: opts.policy.history.maxFileBytes,
    // A build's own output trees (a CMake build directory, cargo's target)
    // that git ignores: what git does not track in them is regenerated by
    // the build. Any other directory is snapshotted as usual.
    ...(v.build
      ? {
          regenerable: v.build.outputs
            .map((o) => ({ ...o, dir: ctx.fs.realpathNearest(o.dir) }))
            .filter((o) => ctx.fs.gitTracking(o.dir) === "ignored"),
        }
      : {}),
    // ... and of a build tree only what this session's own contained runs made, by content.
    ...(opts.fileIntegrity && event.actor.sessionId
      ? { producedByRun: opts.fileIntegrity.producedByContainedRun(event.actor.sessionId) }
      : {}),
    // A build tree whose marker the build system wrote (not the agent): its build
    // output is regenerated by the build, never snapshotted (./build-tree.ts).
    ...(opts.fileIntegrity
      ? {
          settledMarker: (abs: string) =>
            opts.fileIntegrity?.settledMarker(abs, event.actor.sessionId ?? null) ?? false,
        }
      : {}),
  };
  let plan = projectSnapshotPlan(projectReal, committed, planOptions);
  // More files git does not keep than one snapshot takes (a project full of
  // run outputs), or one it cannot take: the directories the line does not name are mounted
  // read-only instead, so the run cannot change them and they need no
  // snapshot; what the line names is snapshotted as before.
  let readOnlyDirs: string[] = [];
  const readOnlyFiles: string[] = [];
  // (Also a single file the snapshot cannot take: too large for history, or unreadable.)
  if (
    !plan.ok &&
    /more files git does not keep|too large to snapshot|larger than Enclawed's history keeps|could not be read|could not be listed/.test(
      plan.why,
    ) &&
    !/committed tree/.test(plan.why)
  ) {
    // The line as the contained shell runs it (its redirections included).
    const asRead = asRun.ok ? asRun.commands : commands;
    const anchors = [
      ...asRead.flatMap((c) => [
        // Where a command runs names that directory only when the command may write there by
        // itself: not `cd` (it only moves the shell) nor a tool that only reads or prints (its
        // redirections are anchors of their own, below). (Owner's openmc_gpu, 2026-12-02: a line
        // `cd bench-runs/physics && ...` from bench-runs/ named all of bench-runs, 183 MB of run
        // outputs, so no snapshot could be taken.)
        ...(cwdWritesNothing(c.argv) ? [] : c.cwds),
        ...c.argv.slice(1).map((w) => path.resolve(c.cwd, expandHome(w, ctx.home))),
        ...(c.writes ?? []).map((w) => path.resolve(c.cwd, expandHome(w.path, ctx.home))),
        ...(c.reads ?? []).map((r) => path.resolve(c.cwd, expandHome(r, ctx.home))),
      ]),
      ...v.files,
      ...v.executed,
      ...v.writes,
      ...v.deletes,
      ...(v.build?.outputs ?? []).map((o) => o.dir),
    ].map((a) => ctx.fs.realpathNearest(a));
    readOnlyDirs = unnamedProjectDirs(projectReal, anchors);
    if (readOnlyDirs.length) {
      plan = projectSnapshotPlan(projectReal, committed, { ...planOptions, readOnlyDirs });
    }
    // What the snapshot cannot take (a file too large for history or unreadable, a directory
    // it cannot list) that the line does not name: shown read-only instead of snapshotted, so
    // no such thing stops every contained run in the project. One the line names (or one
    // inside a directory it names; a working directory names everything below it, the project
    // root included) still stops the snapshot: the run may change it.
    // Named here means by a word of the line, a redirection, or what the scan found it runs,
    // reads, writes or deletes: NOT the working directory (almost every line runs from the
    // project root; a read-only view of a file the line never names changes nothing it does,
    // and a run that writes it anyway fails instead of changing it unrecorded).
    const named = [
      ...asRead.flatMap((c) => [
        ...c.argv.slice(1).map((w) => path.resolve(c.cwd, expandHome(w, ctx.home))),
        ...(c.writes ?? []).map((w) => path.resolve(c.cwd, expandHome(w.path, ctx.home))),
        ...(c.reads ?? []).map((r) => path.resolve(c.cwd, expandHome(r, ctx.home))),
      ]),
      ...v.files,
      ...v.executed,
      ...v.writes,
      ...v.deletes,
      ...(v.build?.outputs ?? []).map((o) => o.dir),
    ]
      .map((a) => ctx.fs.realpathNearest(a))
      .filter((a) => a !== projectReal);
    const namedOrBelow = (f: string) =>
      named.some((a) => a === f || isInside(a, f) || isInside(f, a));
    for (let i = 0; i < 4 && !plan.ok && plan.unkept; i++) {
      const u = plan.unkept;
      const files = u.files.map((f) => ctx.fs.realpathNearest(f));
      const dirs = u.dirs.map((d) => ctx.fs.realpathNearest(d));
      const given = [...u.files, ...u.dirs];
      if (
        // (Each named by its real path, no link on the way, and none the line names.)
        [...files, ...dirs].some((f, k) => f !== given[k] || namedOrBelow(f)) ||
        files.some((f) => readOnlyFiles.includes(f)) ||
        dirs.some((d) => readOnlyDirs.includes(d))
      ) {
        break;
      }
      readOnlyFiles.push(...files);
      readOnlyDirs.push(...dirs);
      plan = projectSnapshotPlan(projectReal, committed, {
        ...planOptions,
        ...(readOnlyDirs.length ? { readOnlyDirs } : {}),
        ...(readOnlyFiles.length ? { readOnlyFiles } : {}),
      });
    }
  }
  if (!plan.ok) {
    return { decision: null, why: `the project could not be snapshotted first: ${plan.why}` };
  }
  const outcome = await (opts.history.prepare ?? prepareFsWriteHistory)({
    tool: event.policyIds[event.policyIds.length - 1] ?? event.tool,
    targets: plan.files.map((f) => ({ path: f, absPath: f, op: "write" as const })),
    fsRoot: projectReal,
    policy: opts.policy,
    toolCallId: event.callId ?? undefined,
    agentId: historyAgentId(opts.host, event.actor),
    store: opts.history.store,
    gatewayTmpDir: null,
  });
  // A file the snapshot could not take now (another process is writing it: a run of the same
  // project still going, owner's openmc_gpu 2026-12-02; or it is unreadable) that the line does not
  // name: read-only in this run, like a file too large for history above. The run cannot change it,
  // so it needs no snapshot. One the line names (or below a directory it names) still asks.
  const lostAll = outcome.targets.filter((t) => !t.reversible);
  if (lostAll.length) {
    const asReadNow = asRun.ok ? asRun.commands : commands;
    const namedNow = [
      ...asReadNow.flatMap((c) => [
        ...c.argv.slice(1).map((w) => path.resolve(c.cwd, expandHome(w, ctx.home))),
        ...(c.writes ?? []).map((w) => path.resolve(c.cwd, expandHome(w.path, ctx.home))),
        ...(c.reads ?? []).map((r) => path.resolve(c.cwd, expandHome(r, ctx.home))),
      ]),
      ...v.files,
      ...v.executed,
      ...v.writes,
      ...v.deletes,
      ...(v.build?.outputs ?? []).map((o) => o.dir),
    ]
      .map((a) => ctx.fs.realpathNearest(a))
      .filter((a) => a !== projectReal);
    const lostNamed = lostAll.find((t) => {
      const real = ctx.fs.realpathNearest(t.path);
      return (
        real !== t.path ||
        !isInside(projectReal, real) ||
        namedNow.some((a) => a === real || isInside(a, real) || isInside(real, a))
      );
    });
    if (lostNamed || lostAll.length > 4096) {
      const lost = lostNamed ?? lostAll[0];
      return {
        decision: null,
        why: `${showPath(lost.path)} could not be snapshotted first (${"code" in lost ? lost.code : "no history"})`,
      };
    }
    const unkept = new Set(lostAll.map((t) => t.path));
    readOnlyFiles.push(...unkept);
    plan = { ...plan, files: plan.files.filter((f) => !unkept.has(f)) };
  }
  // Symbolic links git does not keep: history keeps each link's own text, so a
  // run that replaces one can be undone (restore makes the link again).
  for (const l of plan.links) {
    const put = await opts.history.store.put(Buffer.from(l.target, "utf8"));
    if (!put.ok || typeof opts.history.store.record !== "function") {
      return { decision: null, why: `${showPath(l.path)} (a link) could not be snapshotted first` };
    }
    await opts.history.store.record({
      path: l.path,
      realPath: l.path,
      op: "write",
      hash: put.hash,
      size: Buffer.byteLength(l.target),
      tool: event.policyIds[event.policyIds.length - 1] ?? event.tool,
      toolCallId: event.callId ?? null,
      agentId: historyAgentId(opts.host, event.actor),
      kind: "symlink",
    });
  }
  // Each copy to a path with an unknown part: recorded as what it is (the
  // source, its content now, every real path the copy may land at), so a
  // later deletion of the source can find the copy (sessionCopyOf).
  for (const c of v.copies) {
    const o = patterns.find((x) => c.dest === x.standin || isInside(x.standin, c.dest));
    if (!o || typeof opts.history.store.record !== "function") {
      continue;
    }
    const source = ctx.fs.realpathNearest(c.source);
    let content: Buffer;
    try {
      content = fs.readFileSync(source);
    } catch {
      continue; // nothing to copy: cp fails
    }
    const rest = path.relative(o.standin, c.dest);
    const pattern = `^${o.re}${
      rest
        ? `/${rest
            .split(path.sep)
            .map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
            .join("/")}`
        : ""
    }$`;
    await opts.history.store.record({
      path: `copy-pattern:${pattern}`,
      realPath: `copy-pattern:${pattern}`,
      op: "write",
      hash: null,
      size: content.length,
      tool: event.policyIds[event.policyIds.length - 1] ?? event.tool,
      toolCallId: event.callId ?? null,
      agentId: historyAgentId(opts.host, event.actor),
      copyPattern: {
        pattern,
        source,
        contentHash: createHash("sha256").update(content).digest("hex"),
      },
    });
  }
  if (v.build) {
    const tools = v.build.tools.join(", ");
    const made = v.build.newRoots?.length
      ? ` and the new director${v.build.newRoots.length === 1 ? "y" : "ies"} ${v.build.newRoots.map((d) => showPath(d)).join(", ")} it creates (nothing was there)`
      : "";
    return {
      decision: {
        outcome: "allow",
        reason: `${REASON_PREFIX}reversible (runs as a contained build: ${tools} and the project's build scripts, which Enclawed does not read, run with the project read-write${made} and nothing else of this machine, no network, no credentials, the project's ${buildMasks.length} secret file(s) hidden, git's files and the files that configure what runs later refused, and every process stopped when it ends; ${plan.files.length} project file(s) git does not keep were snapshotted first, build outputs are regenerated). Command (quoted as the agent gave it): ${q(cmd, { max: 300 })}`,
        codes: ["contained-build"],
        capability: CAPABILITY.SPAWN_PROC,
        reversible: true,
        contain: {
          kind: "project-script",
          label: `contained build: ${cmd.slice(0, 80)}`,
          tool: null,
          build: {
            tools: v.build.tools,
            masks: buildMasks,
            ...(modeChanges.length ? { modeChanges } : {}),
            outputs: v.build.outputs.map((o) => ctx.fs.realpathNearest(o.dir)),
            ...(v.build.scratch?.length ? { scratchRoots: v.build.scratch } : {}),
            ...(readOnlyDirs.length ? { readOnlyDirs } : {}),
            ...(readOnlyFiles.length ? { readOnlyFiles } : {}),
            ...(v.traceOwnChildren ? { traceOwnChildren: true as const } : {}),
            ...(v.pythonVenv ? { pythonVenv: v.pythonVenv } : {}),
            ...(dataRoots.length ? { extraReadRoots: dataRoots } : {}),
            ...(v.build.newRoots?.length ? { newWriteRoots: v.build.newRoots } : {}),
            ...(v.build.newRoots?.length && v.build.venvOnly
              ? { trustNewVenvs: true as const }
              : {}),
          },
        },
      },
      why: null,
    };
  }
  // The code it runs, pinned: inside the containment only these files (with
  // this content: as the line leaves them when it edits them first) load or
  // run from the project or any writable place.
  const code: ContainedCode = {
    ...codePinsOf(v.files, v.executed, withCopiedCode(overlay, v.copiedCode), v.shell),
    ...(v.stdin.length ? { stdin: v.stdin } : {}),
    ...(v.shellText.length ? { shellText: v.shellText } : {}),
    ...(v.reads.length ? { reads: v.reads } : {}),
    ...(modeChanges.length ? { modeChanges } : {}),
    // The files it deletes, each decided above as kept (this session's own, git's,
    // or kept by the line) with its snapshot taken: the containment, which removes
    // nothing that was there before the run, lets exactly these go.
    ...(v.deletes.length
      ? { deletes: [...new Set(v.deletes.map((f) => ctx.fs.realpathNearest(f)))] }
      : {}),
    ...(v.pythonVenv ? { pythonVenv: v.pythonVenv } : {}),
    ...(v.newWriteRoots?.length ? { newWriteRoots: v.newWriteRoots } : {}),
    // The session's scratch holding a script the agent wrote there: in the view, noexec.
    ...(v.scratchScriptRoots?.length ? { scratchScriptRoots: v.scratchScriptRoots } : {}),
    // A debugger or tracer of a program the line starts: ptrace for its own descendants.
    ...(v.traceOwnChildren ? { traceOwnChildren: true as const } : {}),
    // The project's directories the line does not name: read-only, not snapshotted.
    ...(readOnlyDirs.length ? { readOnlyDirs } : {}),
    // The project's files too large for history the line does not name: read-only, not snapshotted.
    ...(readOnlyFiles.length ? { readOnlyFiles } : {}),
    // Data the line names outside the project: read-only (never written there).
    ...(dataRoots.length ? { extraReadRoots: dataRoots } : {}),
  };
  if ((code.deletes?.length ?? 0) > 200) {
    return { decision: null, why: "it deletes more files than a contained run names one by one" };
  }
  const created = v.newWriteRoots?.length
    ? ` and the new director${v.newWriteRoots.length === 1 ? "y" : "ies"} ${v.newWriteRoots.map((d) => showPath(d)).join(", ")} it creates (nothing was there)`
    : "";
  return {
    decision: {
      outcome: "allow",
      reason: `${REASON_PREFIX}reversible (runs contained: the project read-write${created} and nothing else of this machine, no credentials, no network but declared destinations, files that configure what runs later refused, and no code from the project but the ${code.files.length} file(s) Enclawed read; ${plan.files.length} project file(s) git does not keep were snapshotted first). Command (quoted as the agent gave it): ${q(cmd, { max: 300 })}`,
      codes: ["contained-execution"],
      capability: CAPABILITY.SPAWN_PROC,
      reversible: true,
      contain: {
        kind: "project-script",
        label: `contained: ${cmd.slice(0, 80)}`,
        tool: null,
        code,
      },
    },
    why: null,
  };
}

/**
 * Shell builtins a line on a host route (git add, a local git write, a git clone, scratch file
 * operations) may hold besides the route's own operation: they print nothing of a file and
 * start no program. Any other program would run on the host with the route's decision, not
 * its own (round 11: `git add notes.txt && cat ../outside/private.txt` read a file outside
 * the project on the host as git-add-host).
 */
const HOST_ROUTE_BUILTINS = new Set(["cd", "true", "false", ":", "echo", "pwd"]);
/**
 * A command a host route's line may hold besides its own operation: a shell builtin of
 * HOST_ROUTE_BUILTINS, or a filter of the previous command's output that names no file
 * (`git clone ... 2>&1 | tail -3`: head, tail or wc with only count options, its input the
 * pipe, no file redirected).
 */
function hostRouteExtra(c: SimpleCommand): boolean {
  const p = c.argv[0] ?? "";
  if (HOST_ROUTE_BUILTINS.has(p)) {
    return true;
  }
  if (!c.piped || c.assigns.length || c.redirects.some((r) => /</.test(r.text))) {
    return false;
  }
  const args = c.argv.slice(1);
  if (p === "head" || p === "tail") {
    return args.every((a, i) =>
      /^-(?:[nc]?\d+|[qv])$|^-[nc]$|^--(?:lines|bytes)=\d+$/.test(a)
        ? true
        : /^\+?\d+$/.test(a) && /^-[nc]$/.test(args[i - 1] ?? ""),
    );
  }
  if (p === "wc") {
    return args.every((a) => /^-[lcwm]+$/.test(a));
  }
  return false;
}
/** The scratch route's own programs: file operations (sed only in place). */
const SCRATCH_ROUTE_PROGRAMS = new Set([
  "mkdir",
  "touch",
  "cp",
  "mv",
  "rm",
  "rmdir",
  "chmod",
  "ln",
  "truncate",
  "tee",
  "tar",
  "gzip",
  "gunzip",
  "bzip2",
  "bunzip2",
  "xz",
  "unxz",
  "zstd",
  "unzstd",
  "dos2unix",
  "unix2dos",
]);
function scratchRouteCommand(c: SimpleCommand): boolean {
  const p = c.argv[0] ?? "";
  if (hostRouteExtra(c) || SCRATCH_ROUTE_PROGRAMS.has(p)) {
    return true;
  }
  return (
    p === "sed" &&
    c.argv.slice(1).some((a) => /^-[A-Za-z]*i/.test(a) || /^--in-place(?:=|$)/.test(a))
  );
}

/**
 * A line of file programs only (mkdir, touch, cp, mv, rm, chmod, ln -s,
 * truncate, sed -i, dos2unix, compressors in place, and the shell's builtins: scratchRouteCommand)
 * that reaches one of the session's scratch directories: the containment
 * cannot show those (its /tmp is its own), so it runs on the host, as it is,
 * when every effect is one Enclawed reads exactly and takes back. A file in
 * scratch keeps no history and needs none (scratch); a project file is
 * decided as the equivalent Write or deletion, exactly as a contained run
 * decides it (deleted only when git tracks it, this session made it, or the
 * line keeps its content elsewhere). Null: not such a line.
 */
async function scratchFileOps(
  ctx: Ctx,
  commands: readonly SimpleCommand[],
  cmd: string,
): Promise<Decision | null> {
  const { event, opts } = ctx;
  const scratch = opts.policy.scratchPaths;
  if (!scratch.length || !commands.every(scratchRouteCommand)) {
    return null;
  }
  const v = containedExecution(
    {
      projectDir: opts.projectDir,
      home: ctx.home,
      fs: ctx.fs,
      repositoryEnv: opts.repositoryEnv ?? [],
      equalsCommitted: () => false,
      hostScratch: scratch,
    },
    commands,
  );
  if (!v.ok || !v.scratch || v.runsCode || v.files.length || v.shellText.length) {
    return null;
  }
  for (const f of v.modeChanges) {
    if (!(await createdThisSession(ctx, ctx.fs.realpathNearest(f)))) {
      return null;
    }
  }
  const inScratch = (f: string) => {
    const real = ctx.fs.realpathNearest(f);
    return scratch.some((d) => isInside(ctx.fs.realpathNearest(d), real));
  };
  for (const f of v.deletes) {
    if (
      !inScratch(f) &&
      !v.backedUp.includes(f) &&
      ctx.fs.gitTracking(ctx.fs.realpathNearest(f)) !== "tracked" &&
      !(await createdThisSession(ctx, ctx.fs.realpathNearest(f))) &&
      !(await sessionCopyOf(ctx, f, v.deletes))
    ) {
      return null;
    }
  }
  if (v.writes.length) {
    const w = await decideFsWrite({
      ...ctx,
      event: {
        ...event,
        kind: "fs-write",
        writes: v.writes.map((x) => ({ path: x, op: "edit" as const })),
      },
    });
    if (w.outcome !== "allow") {
      return w;
    }
  }
  if (v.deletes.length) {
    const del = await decideFsWrite({
      ...ctx,
      event: {
        ...event,
        kind: "fs-write",
        writes: v.deletes.map((x) => ({ path: x, op: "delete" as const })),
      },
    });
    // Each deleted project file was shown above to be git's, this session's, or
    // kept by the line: "no copy of it exists elsewhere" does not hold for it.
    const onlyUntracked =
      del.outcome !== "allow" &&
      (del.targets ?? []).every((t) => t.reversible) &&
      del.codes.every(
        (c) => c === "untracked-overwrite" || c.startsWith("git-") || c.startsWith("no-person:"),
      );
    if (del.outcome !== "allow" && !onlyUntracked) {
      return del;
    }
  }
  return allow(
    ["scratch-file-operations"],
    `file operations on the project and the session's scratch directory only, each one taken back: files in scratch keep no history and need none, project files are kept by history or git. Command (quoted as the agent gave it): ${q(cmd, { max: 300 })}`,
    CAPABILITY.FS_WRITE_REV,
  );
}

/**
 * The concrete effects a person approves, in plain words: each file a
 * command deletes, with whether anything can restore it (git keeps it,
 * or nothing does), and a git clean that deletes what git does not keep.
 */
/**
 * Why the git-relevant environment of a line's git commands is not one
 * read-only git may run with bare, when the repository's programs are judged
 * without it (no git-programs reading): the session's environment (as the
 * adapter gave it; else this process's own, which the agent CLI's hooks
 * inherit) and each git command's leading assignments, judged as
 * ./git-programs.ts sessionGitEnvPrograms judges them, and GIT_CONFIG_GLOBAL /
 * GIT_CONFIG_SYSTEM too (the files they name are not read on this route).
 */
function lineGitEnvRisk(ctx: Ctx, commands: readonly SimpleCommand[]): string | null {
  const envs = [
    ctx.opts.environment ?? process.env,
    ...commands
      .filter((c) => path.basename(c.argv[0] ?? "") === "git" && c.assigns.length)
      .map((c) => Object.fromEntries(c.assigns.map((a) => [a.name, a.value]))),
  ];
  for (const env of envs) {
    const hit = sessionGitEnvPrograms(env)[0];
    if (hit) {
      return hit.line;
    }
    for (const k of ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM"]) {
      if (typeof env[k] === "string") {
        return `the session's environment sets ${k}`;
      }
    }
  }
  return null;
}

/** One effect of a line, as data: what it does, to what, and where. */
type LineEffect = Readonly<{
  verb: "creates" | "deletes" | "installs" | "publishes" | "sends data to" | "reaches";
  what: string;
  /** The place it acts on (absolute), judged against the project. */
  at?: string;
}>;

/**
 * The effects a person approves on a line Enclawed cannot read whole, as
 * data (LineEffect) from each simple command's words: the directories and
 * environments it creates, what it deletes, packages it installs, commits it
 * publishes, hosts it sends to. None found: null (the decision's codes then
 * name the consequence).
 */
function lineEffects(ctx: Ctx, commands: readonly SimpleCommand[]): LineEffect[] {
  const out: LineEffect[] = [];
  for (const c of commands) {
    const [prog0, ...args] = c.argv;
    const prog = path.basename(prog0 ?? "");
    const positional = args.filter((a) => !a.startsWith("-"));
    const at = (p: string) => path.resolve(c.cwd, p);
    const venvAt =
      /^python[0-9.]*$/.test(prog) && args[0] === "-m" && args[1] === "venv"
        ? args.slice(2).find((a) => !a.startsWith("-"))
        : prog === "virtualenv"
          ? positional[0]
          : prog === "uv" && positional[0] === "venv"
            ? (positional[1] ?? ".venv")
            : undefined;
    if (venvAt !== undefined) {
      out.push({ verb: "creates", what: "a new Python environment", at: at(venvAt) });
    } else if (prog === "rm" || prog === "unlink" || prog === "rmdir") {
      for (const t of positional) {
        out.push({ verb: "deletes", what: "", at: at(t) });
      }
    } else if (prog === "mkdir") {
      for (const t of positional) {
        out.push({ verb: "creates", what: "the directory", at: at(t) });
      }
    } else if (
      ["pip", "pip3", "npm", "pnpm", "yarn", "bun", "cargo", "gem", "go", "uv"].includes(prog) &&
      /^(install|add|i|sync|get)$/.test(positional[0] ?? "")
    ) {
      out.push({ verb: "installs", what: "packages from the network" });
    } else if (prog === "git" && positional[0] === "push") {
      out.push({
        verb: "publishes",
        what: `commits to ${positional[1] ? q(positional[1], { max: 80 }) : "the configured remote"}`,
      });
    } else if (
      ["curl", "wget", "http", "https", "scp", "rsync", "ssh", "nc", "ncat"].includes(prog)
    ) {
      const hosts = new Set<string>();
      for (const a of args) {
        try {
          if (/^[a-z][a-z0-9+.-]*:\/\//i.test(a)) {
            hosts.add(new URL(a).hostname);
          }
        } catch {
          /* not a URL */
        }
      }
      out.push(
        hosts.size
          ? { verb: "sends data to", what: [...hosts].map((h) => showPath(h)).join(", ") }
          : { verb: "reaches", what: "another machine" },
      );
    }
  }
  return out;
}

/** The effects in plain words ("creates a new Python environment outside the project in ~/venvs/x"), or null. */
function plainConsequence(ctx: Ctx, commands: readonly SimpleCommand[]): string | null {
  const project = ctx.fs.realpathNearest(ctx.opts.projectDir);
  const home = ctx.home ? ctx.fs.realpathNearest(ctx.home) : null;
  const where = (abs: string) => {
    const real = ctx.fs.realpathNearest(abs);
    const shown =
      home && isInside(home, real) && real !== home ? `~/${path.relative(home, real)}` : real;
    return `${isInside(project, real) ? "in" : "outside the project in"} ${showPath(shown)}`;
  };
  const effects = lineEffects(ctx, commands);
  if (effects.length === 0) {
    return null;
  }
  // Deletions as one count (with where they are), every other effect as itself.
  const deletes = effects.filter((e) => e.verb === "deletes");
  const words = effects
    .filter((e) => e.verb !== "deletes")
    .map((e) => `${e.verb} ${e.what}${e.at ? ` ${where(e.at)}` : ""}`);
  if (deletes.length) {
    const outside = deletes.some((e) => !isInside(project, ctx.fs.realpathNearest(e.at ?? "")));
    words.unshift(
      `deletes ${deletes.length === 1 ? "1 file or directory" : `${deletes.length} files or directories`}${outside ? " outside the project" : ""}`,
    );
  }
  return [...new Set(words)].slice(0, 4).join("; ");
}

function effectsOf(ctx: Ctx, commands: readonly SimpleCommand[]): string {
  const out: string[] = [];
  for (const c of commands) {
    const [prog, ...args] = c.argv;
    if (prog === "rm" || prog === "unlink" || prog === "rmdir") {
      const targets = args.filter((a) => !a.startsWith("-") || a === "-");
      for (const t of targets.slice(0, 6)) {
        const abs = path.resolve(c.cwd, t);
        let state: string;
        if (/[*?[]/.test(t)) {
          state = "every file the pattern matches";
        } else {
          const g = ctx.fs.gitTracking(ctx.fs.realpathNearest(abs));
          state =
            g === "tracked"
              ? "tracked: git can restore its committed content"
              : g === "ignored"
                ? "ignored by git: no history holds it, it cannot be restored"
                : g === "untracked"
                  ? "untracked: no history holds it, it cannot be restored"
                  : "not in a git repository: it cannot be restored";
        }
        out.push(`deletes ${showPath(abs)} (${state})`);
      }
    } else if (
      prog === "git" &&
      args.includes("clean") &&
      !args.some((a) => /^-[a-zA-Z]*n|^--dry-run$/.test(a))
    ) {
      out.push(
        `deletes every file git does not track${args.some((a) => /^-[a-zA-Z]*[xX]/.test(a)) ? ", ignored files included" : ""} in ${showPath(c.cwd)} (no history holds them)`,
      );
    }
  }
  return out.length ? ` Effect: ${out.join("; ")}.` : "";
}

/** The text of one simple command, for the path rules that read a command's words (files it reads or writes by redirection included). */
const commandText = (c: SimpleCommand) =>
  [...c.argv, ...(c.reads ?? []), ...(c.writes ?? []).map((w) => w.path)].join(" ");

// What `find -exec` may run and still show no file's content.
const NAMES_ONLY = new Set(["ls", "stat", "du", "wc", "file"]);

/**
 * A simple command that shows no file's content: it lists names (ls, stat, a
 * read-only find) or counts (wc prints numbers only, unless it reads names from a file).
 */
function listsNamesOnly(c: SimpleCommand): boolean {
  const prog = c.argv[0];
  if (c.reads?.length || c.stdin) {
    return false;
  }
  // find -exec CMD: names only when CMD shows no content (grep -l/-L prints only names).
  const execs = c.argv.flatMap((a, k) => {
    if (prog !== "find" || (a !== "-exec" && a !== "-execdir")) {
      return [];
    }
    const end = c.argv.findIndex((x, j) => j > k && (x === ";" || x === "+"));
    const sub = c.argv.slice(k + 1, end < 0 ? undefined : end);
    return [grepListsNames(sub) ? "ls" : (sub[0] ?? "")];
  });
  return (
    prog === "ls" ||
    prog === "stat" ||
    // Names, paths and file-system sizes: no file's content (realpath, readlink,
    // basename, dirname print path strings; df prints a file system's usage).
    (["realpath", "readlink", "basename", "dirname", "df", "pwd"].includes(prog ?? "") &&
      classifyArgv(c.argv).readOnly) ||
    // tree lists names (--fromfile reads names from a file's content: not here).
    (prog === "tree" &&
      classifyArgv(c.argv).readOnly &&
      !c.argv.some((a) => a.startsWith("--fr") || a === "--fromfile")) ||
    // du prints sizes and names (--files0-from reads names from a file's content).
    (prog === "du" &&
      classifyArgv(c.argv).readOnly &&
      !c.argv.some((a) => a.startsWith("--files0") || a.startsWith("--f"))) ||
    // test and [ only report whether a file exists or what kind it is.
    prog === "test" ||
    prog === "[" ||
    (prog === "find" && classifyArgv(c.argv).readOnly && execs.every((x) => NAMES_ONLY.has(x))) ||
    // --files0-from reads a file's content as names, and an error message would print them.
    (prog === "wc" &&
      classifyArgv(c.argv).readOnly &&
      !c.argv.some((a) => a.startsWith("--files0") || a.startsWith("--f")))
  );
}

/**
 * `grep` that prints only the names of the files it reads (-l / -L, or
 * --files-with-matches / --files-without-match), never a line of them.
 */
function grepListsNames(argv: readonly string[]): boolean {
  if (argv[0] !== "grep") {
    return false;
  }
  let lists = false;
  for (const a of argv.slice(1)) {
    if (a === "--") {
      break;
    }
    if (a === "--files-with-matches" || a === "--files-without-match") {
      lists = true;
    } else if (/^-[A-Za-z]/.test(a) && !a.startsWith("--")) {
      // Letters up to one that takes a value (the rest of the word is that value).
      for (const ch of a.slice(1)) {
        if ("efmABCdD".includes(ch)) {
          break;
        }
        if (ch === "l" || ch === "L") {
          lists = true;
        }
      }
    }
  }
  return lists;
}

// File tests of test / [ (existence, type, size, permissions): metadata only.
const FILE_TEST_OP = /^-[bcdefgGhkLNOprsSuwx]$/;

/**
 * A simple command that shows no file's content although its words may name
 * one: echo and printf print their own words (a printf format is a word, not
 * a file), du prints sizes, test / [ with file tests only report metadata, and a names-only
 * view of an environment file (./credentials.ts printsNamesOnly).
 */
function showsNoContent(c: SimpleCommand, cwd: string): boolean {
  const [prog, ...args] = c.argv;
  if (prog === "echo" || prog === "printf" || prog === "true") {
    return true;
  }
  // du prints sizes and names; --files0-from reads names from a file (an error would print them).
  if (prog === "du") {
    return !args.some((a) => a.startsWith("--files0") || a.startsWith("--f"));
  }
  if (prog === "test" || prog === "[") {
    const ops = prog === "[" ? args.slice(0, -1) : args;
    if (prog === "[" && args[args.length - 1] !== "]") {
      return false;
    }
    // Only unary file tests, combined with ! -a -o: no operator that reads content.
    for (let i = 0; i < ops.length; i++) {
      const a = ops[i];
      if (a === "!" || a === "-a" || a === "-o") {
        continue;
      }
      if (FILE_TEST_OP.test(a) && i + 1 < ops.length) {
        i++;
        continue;
      }
      return false;
    }
    return true;
  }
  return printsNamesOnly(c.argv, cwd);
}

const FILESET_MAX = 4000;

/** A shell glob (*, ?, [...]) against one name. */
function globMatch(glob: string, name: string): boolean {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      re += ".*";
    } else if (c === "?") {
      re += ".";
    } else if (c === "[") {
      const end = glob.indexOf("]", i + 2);
      if (end < 0) {
        re += "\\[";
        continue;
      }
      re += `[${glob
        .slice(i + 1, end)
        .replace(/^!/, "^")
        .replace(/\\/g, "\\\\")}]`;
      i = end;
    } else {
      re += c.replace(/[.+^${}()|\\]/g, "\\$&");
    }
  }
  try {
    return new RegExp(`^${re}$`, "s").test(name);
  } catch {
    // A class the engine cannot compile: counted as a match (the file is checked).
    return true;
  }
}

/** Every entry below the roots (links to folders not followed), or null past the bound or at a folder it cannot read. */
function filesetEntries(roots: readonly string[]): string[] | null {
  const out: string[] = [];
  const stack = [...roots];
  while (stack.length) {
    const p = stack.pop() as string;
    let st: fs.Stats;
    try {
      st = fs.lstatSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      try {
        for (const n of fs.readdirSync(p)) {
          stack.push(path.join(p, n));
        }
      } catch {
        return null;
      }
    } else {
      out.push(p);
    }
    if (out.length + stack.length > FILESET_MAX) {
      return null;
    }
  }
  return out;
}

/**
 * The files a listing may give a command (shell-compound Fileset): each is
 * checked as if named (a credential by name or content, Enclawed's or the
 * agent CLI's secrets, a file changed outside the agent). A hit, or why they
 * could not all be checked; null when every one is clear.
 */
/** May the find of this fileset print `file` (as find prints it: a start word joined with the path below it)? */
function findListsFile(f: Fileset, file: string): boolean {
  const spec = f.find;
  if (!spec) {
    return true;
  }
  let type: "f" | "d" | "l" = "f";
  try {
    const st = fs.lstatSync(file);
    type = st.isSymbolicLink() ? "l" : st.isDirectory() ? "d" : "f";
  } catch {
    return true;
  }
  let matched = false;
  for (const b of f.bases) {
    for (const s of spec.starts) {
      const root = path.resolve(b, s);
      if (!(file === root || isInside(root, file))) {
        continue;
      }
      matched = true;
      const rel = path.relative(root, file).split(path.sep).join("/");
      const printed = rel ? `${s.replace(/\/+$/, "")}/${rel}` : s;
      if (findMayPrint(spec.expr, { printed, base: path.basename(file), type })) {
        return true;
      }
    }
  }
  return !matched;
}

function filesetCheck(
  ctx: Ctx,
  c: SimpleCommand,
  namesOnly = false,
): { cred: Readonly<{ path: string; what: string }> | null; why: string } | null {
  const ledger = ctx.opts.fileIntegrity ?? null;
  const changed = ledger ? ledger.changes() : null;
  for (const f of c.filesets ?? []) {
    // The names are relative to where the listing ran; read where it may have run, they stay under its roots.
    if (!c.cwds.every((d) => f.bases.includes(d))) {
      return { cred: null, why: "it reads names listed in another directory" };
    }
    const files = filesetEntries(f.roots);
    if (!files) {
      return { cred: null, why: `${f.source} may list more files than Enclawed checks` };
    }
    for (const file of files) {
      const root = f.roots.find((r) => isInside(r, file)) ?? f.roots[0];
      const rel = path.relative(root, file);
      // grep --include: a file found below a root whose name matches none is not listed.
      if (f.include && file !== root && !f.include.some((g) => globMatch(g, path.basename(file)))) {
        continue;
      }
      // find: a file its expression can never print is not listed (./find-expr.ts).
      if (f.find && !findListsFile(f, file)) {
        continue;
      }
      // git ls-files lists the index: never .git itself, never an untracked or ignored file.
      if (f.source === "git ls-files") {
        if (rel.split(path.sep).includes(".git")) {
          continue;
        }
        const t = ctx.fs.gitTracking(file);
        if (t === "untracked" || t === "ignored") {
          continue;
        }
      }
      // A name the shell would split or expand is not the file listed.
      if (/[\s*?[\]\\]/.test(rel)) {
        return { cred: null, why: `a name the shell would split or expand (${rel})` };
      }
      // A name listed as starting with `-` is an option to the program it is given to, not a
      // file (round 9, F3: `nm $(git ls-files)` beside a file `--plugin=x.so` loads x.so, `wc -l`
      // beside `--files0-from=F` prints F's text in its messages).
      if (f.bases.some((b) => path.relative(b, file).startsWith("-"))) {
        return { cred: null, why: `a listed name the program would read as an option (${rel})` };
      }
      // A command that only shows names, sizes or counts: what it reads is not shown.
      if (namesOnly) {
        continue;
      }
      const hit = readReachesCredential(ctx.fs, file, ctx.home, false);
      if (hit) {
        return { cred: hit, why: "" };
      }
      const real = ctx.fs.realpathNearest(file);
      if ((ctx.opts.secretPaths ?? []).some((x) => isInside(x, file) || isInside(x, real))) {
        return { cred: { path: file, what: "secrets of Enclawed or of the agent CLI" }, why: "" };
      }
      const r = ledger ? (ledger.relOf(file) ?? ledger.relOf(real)) : null;
      if (changed && r !== null && changed[r]) {
        return { cred: null, why: `${rel} changed outside the agent` };
      }
    }
  }
  return null;
}

/**
 * A path component with an unknown value, as the line was decided: the stand-in
 * path it was decided as (`standin`, absolute) and every real path it may be
 * (`re`, a regular expression source over the real path up to that component).
 */
type OpaquePattern = Readonly<{ standin: string; re: string }>;

/** The opaque components of the line an event's shell command was decided with (decideShell). */
const opaqueOf = new WeakMap<PreActionEvent, readonly OpaquePattern[]>();

/**
 * Commands that name a path component with an unknown value from a fixed alphabet
 * (shell-compound OPAQUE: digits and . _ : -), resolved to one concrete name.
 * Exact when no entry of that component's directory could be the component: the
 * unknown name is then, like the stand-in, a name nothing has, so every rule
 * (new file, history, what a write may overwrite, what a read shows) decides
 * the same. Null: no such component; not ok: an existing entry could be it.
 */
function opaqueResolved(
  commands: readonly SimpleCommand[],
):
  | { ok: true; commands: SimpleCommand[]; patterns: OpaquePattern[] }
  | { ok: false; why: string }
  | null {
  const has = (x: string) =>
    x.includes(OPAQUE) || x.includes(OPAQUE_HEX) || x.includes(OPAQUE_DIGITS);
  // The stand-in of each unknown run: 0 for a name or an object id; 8 for a count of
  // processors (at least 1: the line is decided as with `-j8`).
  const standinOf = (x: string) =>
    x.split(OPAQUE).join("0").split(OPAQUE_HEX).join("0").split(OPAQUE_DIGITS).join("8");
  const strings = (c: SimpleCommand) => [
    ...c.argv,
    ...(c.reads ?? []),
    ...(c.writes ?? []).map((w) => w.path),
    ...c.assigns.map((a) => a.value),
    c.cwd,
    ...c.cwds,
    ...(c.filesets ?? []).flatMap((f) => [...f.roots, ...f.bases]),
  ];
  if (!commands.some((c) => strings(c).some(has))) {
    return null;
  }
  const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns: OpaquePattern[] = [];
  for (const c of commands) {
    for (const x of strings(c)) {
      if (!has(x)) {
        continue;
      }
      const parts = x.split("/");
      const at = parts.findIndex(has);
      const name = parts[at];
      // The component: its literal text around the unknown runs, as a pattern of every name it may be.
      // Each run's class holds its marker too: an entry whose name holds the marker itself
      // (a line that wrote the character literally) could be it as well.
      const re = new RegExp(
        `^${name
          .split(OPAQUE)
          .map((piece) =>
            piece
              .split(OPAQUE_HEX)
              .map((h) => h.split(OPAQUE_DIGITS).map(escape).join("[0-9\uE002]+"))
              .join("[0-9a-f\uE001]+"),
          )
          .join("[0-9._:\uE000-]+")}$`,
      );
      const dirs = path.isAbsolute(x)
        ? [parts.slice(0, at).join("/") || "/"]
        : c.cwds.map((d) => path.resolve(d, parts.slice(0, at).join("/") || "."));
      for (const dir of dirs) {
        const standin = path.join(dir, standinOf(name));
        patterns.push({ standin, re: `${escape(dir)}/${re.source.slice(1, -1)}` });
      }
      for (const dir of dirs) {
        let entries: string[] = [];
        try {
          entries = fs.readdirSync(dir);
        } catch {
          continue; // no such directory (or not one): nothing there could be it
        }
        const hit = entries.find((e) => re.test(e));
        if (hit) {
          return { ok: false, why: `${path.join(dir, hit)} could be it` };
        }
      }
    }
  }
  const sub = standinOf;
  return {
    ok: true,
    patterns,
    commands: commands.map((c) => ({
      ...c,
      argv: c.argv.map(sub),
      assigns: c.assigns.map((a) => ({ ...a, value: sub(a.value) })),
      cwd: sub(c.cwd),
      cwds: c.cwds.map(sub),
      ...(c.reads ? { reads: c.reads.map(sub) } : {}),
      ...(c.writes ? { writes: c.writes.map((w) => ({ ...w, path: sub(w.path) })) } : {}),
      ...(c.filesets
        ? {
            filesets: c.filesets.map((f) => ({
              ...f,
              roots: f.roots.map(sub),
              bases: f.bases.map(sub),
            })),
          }
        : {}),
    })),
  };
}

/** Whether a command reads or writes a file by redirection, or reads a here-document. */
/**
 * A line whose gh commands are inert (./gh-cli.ts: no credentials, a read
 * verb) and whose other commands are on the strict read-only allowlist, with
 * no assignment, no redirection and every git command starting no program the
 * repository configures: read-only. Null otherwise.
 */
/**
 * A line of read-only gh forms (./gh-cli.ts ghReadRefusal: GET requests with
 * literal words) and strict read-only commands, no assignment and no file
 * redirection, when the person's policy allows GitHub's API host and gh is the
 * machine's own program and talks only to github.com: read-only. Null otherwise.
 */
function ghReadLine(ctx: Ctx, commands: readonly SimpleCommand[]): Decision | null {
  if (!commands.some((c) => c.argv[0] === "gh")) {
    return null;
  }
  const hosts = ctx.opts.policy.allowedHosts;
  if (!hosts.has("api.github.com") && !hosts.has("github.com")) {
    return null;
  }
  const env = ctx.opts.environment;
  if (
    !env ||
    Object.keys(env).some((k) =>
      /^(?:GH_HOST|GH_ENTERPRISE_TOKEN|GITHUB_ENTERPRISE_TOKEN|GH_CONFIG_DIR|HTTPS?_PROXY|https?_proxy|ALL_PROXY|all_proxy)$/.test(
        k,
      ),
    )
  ) {
    return null;
  }
  for (const c of commands) {
    if (c.assigns.length || hasFileRedirect(c)) {
      return null;
    }
    if (c.argv[0] === "gh") {
      if (ghReadRefusal(c.argv)) {
        return null;
      }
      continue;
    }
    if (c.argv[0] === "cd") {
      continue;
    }
    if (!classifyArgv(c.argv).readOnly) {
      return null;
    }
  }
  return allow(
    ["read-only-command"],
    "read-only command (gh reads from GitHub with GET requests only, on paths the line names literally, to a host the policy allows)",
    CAPABILITY.FS_READ,
  );
}

function ghInertLine(ctx: Ctx, commands: readonly SimpleCommand[]): Decision | null {
  if (!commands.some((c) => c.argv[0] === "gh")) {
    return null;
  }
  for (const c of commands) {
    if (c.assigns.length || hasFileRedirect(c)) {
      return null;
    }
    if (c.argv[0] === "gh") {
      const v = ghInert(c.argv, {
        environment: ctx.opts.environment,
        projectDir: ctx.opts.projectDir,
        home: ctx.home,
      });
      if (!v.ok) {
        return null;
      }
      continue;
    }
    if (c.argv[0] === "cd") {
      continue;
    }
    const v = classifyArgv(c.argv);
    if (!v.readOnly) {
      return null;
    }
    if (c.argv[0] === "git") {
      if (
        c.argv.includes("-C") ||
        c.argv.some((a) => a.startsWith("--git-dir") || a.startsWith("--work-tree"))
      ) {
        return null;
      }
      let at = 1;
      while (at < c.argv.length && c.argv[at].startsWith("-")) {
        at += c.argv[at] === "-C" ? 2 : 1;
      }
      for (const d of c.cwds) {
        const programs = ctx.fs.gitPrograms?.(d, ctx.opts.environment) ?? null;
        if (
          !programs ||
          gitCommandStarts(
            { sub: c.argv[at] ?? "", args: c.argv.slice(at + 1), global: c.argv.slice(1, at) },
            programs,
          )
        ) {
          return null;
        }
      }
    }
  }
  return allow(
    ["read-only-command"],
    "read-only command: gh holds no credentials in this session (no token variable, no config directory), so it stops before any request; nothing is read from GitHub or sent",
    CAPABILITY.FS_READ,
  );
}

/**
 * A line of `git fetch` commands (each from a configured https remote that
 * starts nothing: gitFetchRefusal) and read-only commands (git ones checked
 * against what the repository makes them start), or null.
 */
function gitFetchLine(ctx: Ctx, commands: readonly SimpleCommand[]): Decision | null {
  const { opts } = ctx;
  const isFetch = (c: SimpleCommand) => {
    if (c.argv[0] !== "git") {
      return false;
    }
    let at = 1;
    while (at < c.argv.length && c.argv[at].startsWith("-")) {
      at += c.argv[at] === "-C" ? 2 : 1;
    }
    return c.argv[at] === "fetch";
  };
  if (!commands.some(isFetch)) {
    return null;
  }
  const policy = opts.policy;
  const allowedHosts =
    policy.enforceAllowlists || policy.allowedHosts.size > 0 ? policy.allowedHosts : null;
  const fsp = ctx.fs;
  const env = opts.environment ?? null;
  for (const c of commands) {
    if (c.assigns.length || hasFileRedirect(c)) {
      return null;
    }
    if (c.argv[0] === "cd") {
      continue;
    }
    if (isFetch(c)) {
      for (const d of c.cwds) {
        const why = gitFetchRefusal(c.argv.slice(1), d, {
          projectDir: opts.projectDir,
          realpathNearest: (p) => fsp.realpathNearest(p),
          environment: env,
          configOf:
            fsp.gitConfigEntries && env ? (g) => fsp.gitConfigEntries?.(g, env) ?? null : null,
          allowedHosts,
        });
        if (why) {
          return null;
        }
      }
      continue;
    }
    const v = classifyArgv(c.argv);
    if (!v.readOnly) {
      return null;
    }
    if (v.git || v.gitImplicit) {
      const g = v.git;
      let at = 1;
      while (at < c.argv.length && c.argv[at].startsWith("-")) {
        at += c.argv[at] === "-C" ? 2 : 1;
      }
      const call = g
        ? { sub: g.sub, args: c.argv.slice(at + 1), global: c.argv.slice(1, at) }
        : (v.gitImplicit as { sub: string; args: readonly string[]; global: readonly string[] });
      for (const d of c.cwds) {
        const programs =
          ctx.fs.gitPrograms?.(
            (g?.cdirs ?? []).reduce((acc, x) => path.resolve(acc, x), d),
            opts.environment,
          ) ?? null;
        if (!programs || gitCommandStarts(call, programs)) {
          return null;
        }
      }
    }
  }
  return allow(
    ["git-fetch-configured-remote"],
    "git fetch from the repository's configured https remote: it adds objects and updates remote-tracking refs (kept in their reflog), and nothing in the session's environment or git configuration makes it start a program or reach another host",
    CAPABILITY.NET_EGRESS,
  );
}

// The GIT_* variables a session could set that make git read or start something else.
const GIT_ENV_UNSET =
  "unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_EXEC_PATH GIT_SSH GIT_SSH_COMMAND GIT_ASKPASS SSH_ASKPASS GIT_PROXY_COMMAND GIT_TEMPLATE_DIR GIT_CONFIG GIT_CONFIG_GLOBAL GIT_CONFIG_SYSTEM GIT_CONFIG_NOSYSTEM GIT_CONFIG_PARAMETERS GIT_CONFIG_COUNT GIT_EXTERNAL_DIFF GIT_PAGER PAGER GIT_EDITOR GIT_SEQUENCE_EDITOR GIT_ALLOW_PROTOCOL GIT_PROTOCOL_FROM_USER GIT_TRACE GIT_NAMESPACE GIT_CEILING_DIRECTORIES GIT_DISCOVERY_ACROSS_FILESYSTEM GIT_ATTR_SOURCE; ";

// git clone options that change only how much is fetched and which branch is checked out.
const CLONE_FLAGS = new Set(["-q", "--quiet", "--single-branch", "--no-tags", "--progress"]);
const CLONE_VALUE = new Set(["--depth", "-b", "--branch"]);
// What the host run unsets and sets so the clone starts no program of the user's or the
// system's git configuration (hooks templates, filters, credential helpers, ssh or proxy
// commands, url rewrites) nor any the session's environment names.
const CLONE_ENV_PREFIX =
  "unset GIT_DIR GIT_WORK_TREE GIT_EXEC_PATH GIT_SSH GIT_SSH_COMMAND GIT_ASKPASS SSH_ASKPASS GIT_PROXY_COMMAND GIT_TEMPLATE_DIR GIT_CONFIG GIT_CONFIG_PARAMETERS GIT_CONFIG_COUNT GIT_EXTERNAL_DIFF GIT_PAGER GIT_EDITOR GIT_SEQUENCE_EDITOR GIT_ALLOW_PROTOCOL GIT_PROTOCOL_FROM_USER; export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_TERMINAL_PROMPT=0; ";

/**
 * Where a host clone may put its new directory (round 11: `git clone URL ~/.config/git`, into
 * ~/.ssh, ~/.config/autostart or ../outside planted files that run later): below the project,
 * one of the session's scratch directories or its private temporary directory, and nothing
 * the Write tool refuses there (Enclawed's state and own roots, a secret, a credential store,
 * a protected path, a file or directory that configures what runs later).
 */
function cloneTargetAllowed(ctx: Ctx, target: string): boolean {
  const { opts } = ctx;
  const real = ctx.fs.realpathNearest(target);
  const roots = [
    opts.projectDir,
    ...opts.policy.scratchPaths,
    ...(opts.privateTmp ? [opts.privateTmp] : []),
    ...(opts.hostScratchRoots ?? []),
  ]
    .filter((d) => path.isAbsolute(d))
    .map((d) => ctx.fs.realpathNearest(d));
  if (!roots.some((r) => isInside(r, real) && r !== real)) {
    return false;
  }
  const forbidden = [
    ...(opts.stateRoots ?? []),
    ...(opts.secretPaths ?? []),
    ...(opts.protected?.paths ?? []),
    ...enclawedOwnedSet().paths,
  ].map((d) => ctx.fs.realpathNearest(d));
  if (forbidden.some((f) => isInside(f, real) || isInside(real, f))) {
    return false;
  }
  if (
    (opts.protected ? isProtectedPath(opts.protected, [real]) : false) ||
    isProtectedPath(enclawedOwnedSet(), [real]) ||
    credentialPathOf(real, ctx.home) ||
    isExecConfigPath(real, opts.execConfig) ||
    isExecConfigPath(path.join(real, "config"), opts.execConfig)
  ) {
    return false;
  }
  return true;
}

/**
 * The owner's policy (2026-11-29): a `git clone` of an https URL into a new directory
 * (absent, or an empty directory) below the project, a scratch directory or the session's private
 * temporary directory (cloneTargetAllowed) runs without a person, with only the shell's builtins
 * or a filter of its output around it (hostRouteExtra). It runs on the host with no git configuration but git's own (CLONE_ENV_PREFIX:
 * a fresh repository's template hooks are only samples; no filter, helper or rewrite
 * runs), and no submodule. A target that exists with files asks.
 */
function gitCloneLine(ctx: Ctx, commands: readonly SimpleCommand[], cmd: string): Decision | null {
  const isClone = (c: SimpleCommand) => c.argv[0] === "git" && c.argv[1] === "clone";
  if (!commands.some(isClone) || ctx.event.command?.dialect !== "posix") {
    return null;
  }
  let target: string | null = null;
  for (const c of commands) {
    if (c.argv[0] === "cd") {
      continue;
    }
    if (isClone(c)) {
      if (target !== null || c.assigns.length || c.cwds.length !== 1 || c.writes?.length) {
        return null;
      }
      const pos: string[] = [];
      const args = c.argv.slice(2);
      for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (CLONE_FLAGS.has(a)) {
          continue;
        }
        if (CLONE_VALUE.has(a) && /^[A-Za-z0-9._/-]+$/.test(args[i + 1] ?? "")) {
          i++;
          continue;
        }
        if (/^--(?:depth|branch)=[A-Za-z0-9._/-]+$/.test(a)) {
          continue;
        }
        if (a.startsWith("-")) {
          return null;
        }
        pos.push(a);
      }
      if (pos.length < 1 || pos.length > 2) {
        return null;
      }
      let url: URL;
      try {
        url = new URL(pos[0]);
      } catch {
        return null;
      }
      if (url.protocol !== "https:" || url.username || url.password) {
        return null;
      }
      const name = pos[1] ?? path.basename(url.pathname.replace(/\/+$/, "")).replace(/\.git$/, "");
      if (!name || name.startsWith("-")) {
        return null;
      }
      const abs = path.resolve(c.cwd, expandHome(name, ctx.home));
      try {
        const st = fs.lstatSync(abs);
        if (!st.isDirectory() || fs.readdirSync(abs).length > 0) {
          return null; // it exists with files: the person's question
        }
      } catch {
        /* absent: a new directory */
      }
      target = abs;
      continue;
    }
    // (Only the shell's builtins beside the clone: any other program would run on the host
    // with the clone's decision.)
    if (c.assigns.length || !hostRouteExtra(c) || c.writes?.length) {
      return null;
    }
  }
  if (!target || !cloneTargetAllowed(ctx, target)) {
    return null;
  }
  const hostRun = `${CLONE_ENV_PREFIX}${cmd}`;
  if (lineShadow(hostRun, shellDefsOf(ctx.opts), ctx.cwd)) {
    return null;
  }
  return {
    ...allow(
      ["git-clone-new-directory"],
      `git clone of an https repository into the new directory ${showPath(target)}, with no git configuration but git's own (no hook, filter, helper or rewrite runs); removing that directory undoes it`,
      CAPABILITY.NET_EGRESS,
    ),
    hostRun,
  };
}

// git add (with git's own reads and the shell's builtins: hostRouteExtra), on the host: it writes only the index
// and objects (no contained run does: every .git is read-only there), with
// nothing in the session's environment or the repository's configuration and
// hooks that makes it start a program, and no staged-only content lost.
/** The directories a git command's `-C` options name, in order. */
function cdirsOf(c: SimpleCommand, at: number): string[] {
  const out: string[] = [];
  for (let k = 1; k < at; k++) {
    if (c.argv[k] === "-C") {
      out.push(c.argv[k + 1]);
    }
  }
  return out;
}

function gitAddLine(ctx: Ctx, commands: readonly SimpleCommand[]): Decision | null {
  const { opts } = ctx;
  const subOf = (c: SimpleCommand) => {
    let at = 1;
    while (at < c.argv.length && c.argv[at].startsWith("-")) {
      at += c.argv[at] === "-C" ? 2 : 1;
    }
    return { at, sub: c.argv[at] };
  };
  const isAdd = (c: SimpleCommand) => c.argv[0] === "git" && subOf(c).sub === "add";
  if (!commands.some(isAdd)) {
    return null;
  }
  const fsp = ctx.fs;
  // The session's environment not known: checked with the user's own home, and run
  // with every GIT_* variable the session might set unset first (as an ordinary commit).
  const unknownEnv = !opts.environment;
  const env =
    opts.environment ??
    (ctx.home ? { HOME: ctx.home, PATH: opts.pinnedPath ?? "/usr/bin:/bin" } : null);
  if (!env) {
    return null;
  }
  const hostRun = unknownEnv ? `${GIT_ENV_UNSET}${ctx.event.command?.text ?? ""}` : null;
  if (
    hostRun &&
    (ctx.event.command?.dialect !== "posix" || lineShadow(hostRun, shellDefsOf(opts), ctx.cwd))
  ) {
    return null;
  }
  for (const c of commands) {
    if (c.assigns.length || hasFileRedirect(c)) {
      return null;
    }
    if (c.argv[0] === "cd") {
      continue;
    }
    // Beside git, only the shell's builtins (round 11): another program would run on the
    // host with git add's decision.
    if (c.argv[0] !== "git") {
      if (hostRouteExtra(c)) {
        continue;
      }
      return null;
    }
    const v = isAdd(c) ? null : classifyArgv(c.argv);
    if (v && !v.readOnly) {
      return null;
    }
    if (!isAdd(c) && !v?.git && !v?.gitImplicit) {
      continue;
    }
    const { at } = subOf(c);
    const g = v?.git;
    const call = isAdd(c)
      ? { sub: "add", args: c.argv.slice(at + 1), global: c.argv.slice(1, at) }
      : g
        ? { sub: g.sub, args: c.argv.slice(at + 1), global: c.argv.slice(1, at) }
        : (v?.gitImplicit as { sub: string; args: readonly string[]; global: readonly string[] });
    for (const d of c.cwds) {
      if (
        isAdd(c) &&
        (gitAddRefusal(c.argv.slice(1), d, {
          projectDir: opts.projectDir,
          realpathNearest: (p) => fsp.realpathNearest(p),
          environment: env,
        }) ||
          gitRepoStarts(
            cdirsOf(c, at).reduce((acc, x) => path.resolve(acc, x), d),
            null,
            hooksRunBy("add"),
          ))
      ) {
        return null;
      }
      const cdirs: string[] = [];
      for (let k = 1; k < at; k++) {
        if (c.argv[k] === "-C") {
          cdirs.push(c.argv[k + 1]);
        }
      }
      const programs =
        fsp.gitPrograms?.(
          (g?.cdirs ?? cdirs).reduce((acc, x) => path.resolve(acc, x), d),
          env,
          hooksRunBy(call.sub),
        ) ?? null;
      if (!programs || gitCommandStarts(call, programs)) {
        return null;
      }
    }
  }
  const d = allow(
    ["git-add-host"],
    "git add on the host: it stages files of the project in the index (no staged-only content is lost), and nothing in the session's environment or the repository's git configuration and hooks makes it start a program",
    CAPABILITY.FS_WRITE_REV,
  );
  return hostRun ? { ...d, hostRun } : d;
}

// A local git write (switch, checkout, branch, rm, mv, restore --staged, checkout -- PATHS,
// restore PATHS; with
// git's own reads and the shell's builtins), on the host: every .git is read-only to a contained
// run, so the forms that git keeps reversible (./git-writes.ts
// localGitWriteRefusal) run where the person's git runs, when nothing in the
// session's environment or the repository's configuration and hooks makes
// git start a program, and only after every working file it may replace or
// delete is kept in history (fail closed). stash and commit ask.
async function gitLocalWriteLine(
  ctx: Ctx,
  commands: readonly SimpleCommand[],
): Promise<Decision | null> {
  const { event, opts } = ctx;
  const subOf = (c: SimpleCommand) => {
    let at = 1;
    while (at < c.argv.length && c.argv[at].startsWith("-")) {
      at += c.argv[at] === "-C" ? 2 : 1;
    }
    return { at, sub: c.argv[at] ?? "" };
  };
  // A read-only form of a writing subcommand (`git branch --show-current`) is a read.
  const isWrite = (c: SimpleCommand) =>
    c.argv[0] === "git" &&
    LOCAL_WRITE_SUBS.has(subOf(c).sub) &&
    subOf(c).sub !== "stash" &&
    !classifyArgv(c.argv).readOnly;
  if (!commands.some(isWrite)) {
    return null;
  }
  // A restore of working files (git checkout -- PATHS, git restore PATHS) is
  // decided from the index and HEAD as they are now: with another write that
  // changes them earlier in the line, what it writes is not known here.
  const restores = (c: SimpleCommand) => {
    const { at, sub } = subOf(c);
    return worktreeRestoreOf(sub, c.argv.slice(at + 1)) !== null;
  };
  const writes = commands.filter(isWrite);
  if (writes.some(restores) && !writes.every(restores)) {
    return null;
  }
  const fsp = ctx.fs;
  // The session's environment not known (no shell snapshot yet): checked with the user's
  // own home, and run with every GIT_* variable the session might set unset first.
  const unknownEnv = !opts.environment;
  const env =
    opts.environment ??
    (ctx.home ? { HOME: ctx.home, PATH: opts.pinnedPath ?? "/usr/bin:/bin" } : null);
  if (!env) {
    return null;
  }
  if (Object.keys(env).some((n) => n.startsWith("GIT_") && !FETCH_SAFE_GIT_ENV.has(n))) {
    return null;
  }
  const hostRun = unknownEnv ? `${GIT_ENV_UNSET}${event.command?.text ?? ""}` : null;
  if (
    hostRun &&
    (event.command?.dialect !== "posix" || lineShadow(hostRun, shellDefsOf(opts), ctx.cwd))
  ) {
    return null;
  }
  const targets = new Set<string>();
  for (const c of commands) {
    if (c.assigns.length || hasFileRedirect(c)) {
      return null;
    }
    if (c.argv[0] === "cd") {
      continue;
    }
    // Beside git, only the shell's builtins (round 11): another program would run on the
    // host with the git write's decision.
    if (c.argv[0] !== "git") {
      if (hostRouteExtra(c)) {
        continue;
      }
      return null;
    }
    const write = isWrite(c);
    const v = write ? null : classifyArgv(c.argv);
    if (v && !v.readOnly) {
      return null;
    }
    if (!write && !v?.git && !v?.gitImplicit) {
      continue;
    }
    const { at, sub } = subOf(c);
    const global = c.argv.slice(1, at);
    if (write && global.some((g, i) => g !== "-C" && global[i - 1] !== "-C")) {
      return null;
    }
    const cdirs: string[] = [];
    for (let k = 1; k < at; k++) {
      if (c.argv[k] === "-C") {
        cdirs.push(c.argv[k + 1]);
      }
    }
    const g = v?.git;
    const call = write
      ? { sub, args: c.argv.slice(at + 1), global }
      : g
        ? { sub: g.sub, args: c.argv.slice(at + 1), global }
        : (v?.gitImplicit as { sub: string; args: readonly string[]; global: readonly string[] });
    for (const d0 of c.cwds) {
      const d = (g?.cdirs ?? cdirs).reduce((acc, x) => path.resolve(acc, x), d0);
      const gd = gitDirFrom(d);
      if (!gd || !isInside(opts.projectDir, fsp.realpathNearest(path.dirname(gd)))) {
        return null;
      }
      // git works from the real folder; the steps here are read by name. A `cd`/`-C` that reaches
      // its folder through a link (into a nested repository with its own hooks, or so that `..`
      // means another folder) is no host run (round 12).
      if (
        write &&
        fsp.realpathNearest(d) !==
          (g?.cdirs ?? cdirs).reduce((acc, x) => path.resolve(acc, x), fsp.realpathNearest(d0))
      ) {
        return null;
      }
      // And git itself must use the repository judged here (round 13: a bare one committed in the
      // project, or a .git folder git rejects, sent it elsewhere).
      if (write && !gitAgrees(d, gd)) {
        return null;
      }
      if (write) {
        const why = localGitWriteRefusal(sub, c.argv.slice(at + 1), d, {
          projectDir: opts.projectDir,
          realpathNearest: (p) => fsp.realpathNearest(p),
          changed: null,
        });
        if (why) {
          return null;
        }
        // The hooks and configuration programs a writing git runs (more than a reading one).
        if (gitRepoStarts(d, null, hooksRunBy(sub))) {
          return null;
        }
        const t = localWriteTargets(sub, c.argv.slice(at + 1), d);
        if (t === null || t.length > 5000) {
          return null;
        }
        // What the write would bring into the working tree: a file that
        // configures what runs later, Enclawed's own, or an agent instruction
        // file is never admitted without a person (a branch whose commits add
        // a hook to .claude/settings.json, an .envrc, a CI workflow).
        const changed = localWriteChangedPaths(sub, c.argv.slice(at + 1), d);
        if (changed === null || changed.length > 5000) {
          return null;
        }
        // Judged by name and by the protected name it is reached as through
        // the project's links (.claude -> conf: conf/settings.json is
        // .claude/settings.json), and so is every link it brings in.
        const named = (f: string) =>
          isExecConfigTarget(f, null, opts.execConfig) ||
          loadedByEnvrc(opts.projectDir, f) ||
          loadedByAgentPlugin(opts.projectDir, f) ||
          isAgentInstructionPath(f) ||
          (opts.protected ? isProtectedPath(opts.protected, [f, fsp.realpathNearest(f)]) : false);
        const projectReal = fsp.realpathNearest(opts.projectDir);
        const physical = (f: string) =>
          named(f) || protectedAliasOf(projectReal, fsp.realpathNearest(f), named) !== null;
        const links = incomingLinksOf(sub, c.argv.slice(at + 1), d);
        if (links === null) {
          return null;
        }
        const held = [
          ...changed.filter(physical),
          ...links
            .filter((l) => physical(path.resolve(path.dirname(l.path), l.target)))
            .map((l) => l.path),
        ];
        if (held.length) {
          return personOnly(
            ["git-checkout-held"],
            `\`git ${q(sub, { max: 20 })}\` would bring in ${held.length} file(s) that configure what runs later or what an agent is told: ${held
              .slice(0, 12)
              .map((f) => showPath(path.relative(opts.projectDir, f) || f))
              .join(
                ", ",
              )}${held.length > 12 ? `, and ${held.length - 12} more` : ""}. Review them before approving`,
            CAPABILITY.FS_WRITE_REV,
            event,
            `checks out files that configure what runs later (${held
              .slice(0, 3)
              .map((f) => path.relative(opts.projectDir, f) || f)
              .join(", ")}${held.length > 3 ? ", ..." : ""})`,
          );
        }
        for (const f of t) {
          targets.add(f);
        }
      }
      const programs = fsp.gitPrograms?.(d, env, hooksRunBy(call.sub)) ?? null;
      if (!programs || gitCommandStarts(call, programs)) {
        return null;
      }
    }
  }
  // Every working file it may replace or delete, kept first (executables
  // included); one that cannot be kept stops the host run (fail closed).
  if (targets.size) {
    const outcome = await (opts.history.prepare ?? prepareFsWriteHistory)({
      tool: event.policyIds[event.policyIds.length - 1] ?? event.tool,
      targets: [...targets].map((f) => ({ path: f, absPath: f, op: "write" as const })),
      fsRoot: fsp.realpathNearest(opts.projectDir),
      policy: opts.policy,
      toolCallId: event.callId ?? undefined,
      agentId: historyAgentId(opts.host, event.actor),
      store: opts.history.store,
      gatewayTmpDir: null,
    });
    if (outcome.targets.some((t) => !t.reversible)) {
      return null;
    }
  }
  const d = allow(
    ["git-local-write-host"],
    `a local git write on the host, in a form git keeps reversible (a new branch, a switch to an existing one, the current branch fast-forwarded (ORIG_HEAD keeps where it was), a branch HEAD already holds deleted, a removal or rename of files HEAD holds, the index reset to HEAD, working files set back to the index's or HEAD's content), with nothing in the session's environment or the repository's git configuration and hooks that makes it start a program${targets.size ? `; the ${targets.size} working file(s) it may replace or delete were kept in history first` : ""}`,
    CAPABILITY.FS_WRITE_REV,
  );
  return hostRun ? { ...d, hostRun } : d;
}

// An ordinary git commit (with git add and read-only commands), on the host,
// without a person: a new commit on the current branch adds to git's history
// and deletes nothing of Enclawed's (no kept version is pruned, no change
// outside the agent is accepted: ./file-integrity.ts accepts only at a
// person's approval). Only when the form is ordinary (./git-writes.ts
// gitCommitRefusal: a message given, no amend, no signing, no named paths),
// the repository holds no hook a commit runs and no configuration key outside
// the inert list, and no configuration scope names a program it starts.
// Why a line with a git commit did not run on the host as an ordinary commit (gitCommitLine),
// named in the question that follows.
const commitMisses = new WeakMap<PreActionEvent, string>();
function commitMiss(event: PreActionEvent, why: string): null {
  commitMisses.set(event, why);
  return null;
}

async function gitCommitLine(
  ctx: Ctx,
  commands: readonly SimpleCommand[],
): Promise<Decision | null> {
  const { event, opts } = ctx;
  const subOf = (c: SimpleCommand) => {
    let at = 1;
    while (at < c.argv.length && c.argv[at].startsWith("-")) {
      at += c.argv[at] === "-C" ? 2 : 1;
    }
    return { at, sub: c.argv[at] ?? "" };
  };
  const isGit = (c: SimpleCommand, sub: string) => c.argv[0] === "git" && subOf(c).sub === sub;
  if (!commands.some((c) => isGit(c, "commit"))) {
    return null;
  }
  const fsp = ctx.fs;
  // The session's environment not known: checked with the user's own home, and
  // run with every GIT_* variable the session might set unset first.
  const unknownEnv = !opts.environment;
  const env =
    opts.environment ??
    (ctx.home ? { HOME: ctx.home, PATH: opts.pinnedPath ?? "/usr/bin:/bin" } : null);
  if (!env || !fsp.gitConfigEntries) {
    return commitMiss(event, "the session's environment or git's configuration could not be read");
  }
  if (Object.keys(env).some((n) => n.startsWith("GIT_") && !FETCH_SAFE_GIT_ENV.has(n))) {
    return commitMiss(
      event,
      "the session's environment sets a GIT_ variable that changes what git runs",
    );
  }
  const hostRun = unknownEnv ? `${GIT_ENV_UNSET}${event.command?.text ?? ""}` : null;
  if (
    hostRun &&
    (event.command?.dialect !== "posix" || lineShadow(hostRun, shellDefsOf(opts), ctx.cwd))
  ) {
    return commitMiss(
      event,
      "the session's shell definitions are not known, or one shadows a command of the line",
    );
  }
  // Programs a commit does not start: a pager (no output is paged), a diff
  // textconv or command (the accepted forms print no patch).
  const inert = new Set(["pager", "textconv", "diff-command"]);
  // Files a read-only command of the line writes by redirection (`echo X >>
  // .git/info/exclude`): decided as the Write of each (kept in history first).
  const targets: { path: string; op: "write" | "edit" }[] = [];
  for (const c of commands) {
    if (c.argv[0] === "cd") {
      continue;
    }
    if (c.assigns.length) {
      return commitMiss(event, "a command of the line assigns a variable before it");
    }
    const commit = isGit(c, "commit");
    const add = isGit(c, "add");
    if (commit || add || c.argv[0] === "git") {
      if (commit ? Boolean(c.writes?.length || c.reads?.length) : hasFileRedirect(c)) {
        return commitMiss(event, "git writes or reads a file by redirection");
      }
    } else if (c.reads?.length || (c.stdin ?? null) !== null || teeTargets(c.argv)) {
      return commitMiss(
        event,
        "another command of the line reads a file or its input, or writes through tee",
      );
    } else {
      for (const w of c.writes ?? []) {
        if (/[*?[\]]/.test(w.path)) {
          return commitMiss(event, "a redirection names files by a pattern");
        }
        for (const d of c.cwds) {
          targets.push(redirectTarget(path.resolve(d, expandHome(w.path, ctx.home)), w.append));
        }
      }
    }
    const { at, sub } = subOf(c);
    const global = c.argv.slice(1, at);
    const cdirs: string[] = [];
    for (let k = 1; k < at; k++) {
      if (c.argv[k] === "-C") {
        cdirs.push(c.argv[k + 1]);
      }
    }
    if ((commit || add) && global.some((g, i) => g !== "-C" && global[i - 1] !== "-C")) {
      return commitMiss(event, "git add or git commit takes a global option");
    }
    const v = commit || add ? null : classifyArgv(c.argv);
    if (v && !v.readOnly) {
      return commitMiss(event, "another command of the line is not read-only");
    }
    if (!commit && !add && !v?.git && !v?.gitImplicit) {
      continue;
    }
    const g = v?.git;
    const call =
      commit || add
        ? { sub, args: c.argv.slice(at + 1), global }
        : g
          ? { sub: g.sub, args: c.argv.slice(at + 1), global }
          : (v?.gitImplicit as { sub: string; args: readonly string[]; global: readonly string[] });
    for (const d0 of c.cwds) {
      const d = (g?.cdirs ?? cdirs).reduce((acc, x) => path.resolve(acc, x), d0);
      const gd = gitDirFrom(d);
      if (!gd || !isInside(opts.projectDir, fsp.realpathNearest(path.dirname(gd)))) {
        return commitMiss(event, "the repository is not inside the project");
      }
      if (add) {
        if (
          gitAddRefusal(c.argv.slice(1), d0, {
            projectDir: opts.projectDir,
            realpathNearest: (p) => fsp.realpathNearest(p),
            environment: env,
          }) ||
          gitRepoStarts(d, null, hooksRunBy("add"))
        ) {
          return commitMiss(
            event,
            "the git add is not an ordinary one, or the repository starts a program on add",
          );
        }
      }
      if (commit) {
        const why = gitCommitRefusal(c.argv.slice(at + 1), d, {
          projectDir: opts.projectDir,
          // A signing program the machine's own (the compilers' identity check).
          systemProgram: (w: string) => compilerProgram(w, d).ok,
          // A message file the agent wrote in the session's own scratch (validScratchRoots),
          // its own temporary directory included: a host adapter may put its scratchpad
          // under TMPDIR, the session's private one (<privateTmp>/claude-<uid>/...).
          scratchRoots: validScratchRoots([
            ...(opts.privateTmp ? [opts.privateTmp] : []),
            ...(opts.hostScratchRoots ?? []),
            ...(opts.policy.scratchPaths ?? []),
          ]),
          realpathNearest: (p) => fsp.realpathNearest(p),
          stdin: typeof c.stdin === "string" || c.piped,
          config: fsp.gitConfigEntries(gd, env) ?? null,
        });
        if (why || gitRepoStarts(d, null, hooksRunBy("commit"))) {
          return commitMiss(event, why ?? "the repository's hooks start a program on commit");
        }
        const programs = fsp.gitPrograms?.(d, env, hooksRunBy(call.sub)) ?? null;
        // gpg.program and log.showSignature: started by a commit only when it signs,
        // which gitCommitRefusal refused above (commit.gpgsign).
        // gpg.ssh.defaultKeyCommand is not the signing program signingRefusal checks: git runs it
        // to find the key (round 15), so it counts.
        if (
          !programs ||
          programs.some(
            (p) => !inert.has(p.kind) && (p.kind !== "gpg" || /defaultkeycommand/i.test(p.line)),
          )
        ) {
          return commitMiss(event, "git's configuration names a program a commit would start");
        }
        continue;
      }
      const programs = fsp.gitPrograms?.(d, env, hooksRunBy(call.sub)) ?? null;
      if (!programs || gitCommandStarts(call, programs)) {
        return commitMiss(
          event,
          "git's configuration names a program the line's git command would start",
        );
      }
    }
  }
  let edit: Decision | null = null;
  if (targets.length) {
    edit = await decideFsWrite({ ...ctx, event: { ...event, kind: "fs-write", writes: targets } });
    if (edit.outcome !== "allow") {
      return commitMiss(event, "a file the line writes by redirection needs a person");
    }
  }
  const d0 = allow(
    ["git-commit-host"],
    "an ordinary git commit on the host: a new commit on the current branch, with its message given, that adds to git's history and deletes none of Enclawed's (kept versions stay; changes made outside the agent stay recorded until a person accepts them), with no hook, signing or other program the repository's or the person's git configuration would start",
    CAPABILITY.FS_WRITE_REV,
  );
  const d = edit
    ? {
        ...edit,
        codes: ["git-commit-host" as const, ...edit.codes, "redirect-write" as const],
        reason: `${d0.reason}; and ${edit.reason.replace(/^Enclawed: /, "")}`,
      }
    : d0;
  return hostRun ? { ...d, hostRun } : d;
}

/** A decision about credential stores, with the stores it reached (Decision.reachedStores). */
function withReached(paths: readonly string[], d: Decision): Decision {
  return { ...d, reachedStores: [...new Set(paths)].toSorted() };
}

function hasFileRedirect(c: SimpleCommand): boolean {
  return Boolean(c.writes?.length || c.reads?.length || (c.stdin ?? null) !== null);
}

/**
 * A runner whose program comes from its standard input (`python3 <<'EOF'`,
 * `python3 -I - ARGS <<'PY'`, `node <<EOF`, `bash < run.sh`), as the same run
 * with the program named (`python3 -I -c CODE ARGS`, `node -e CODE`, `bash
 * run.sh`), so containment reads the code that runs. A runner whose program is
 * named already reads its input as data: unchanged, input dropped. Any other
 * program fed a file keeps it (containment checks it); fed a here-document: null.
 */
function codeFromInput(c: SimpleCommand): SimpleCommand | null {
  const stdin = c.stdin ?? null;
  const file = c.reads?.length === 1 ? c.reads[0] : null;
  if (stdin === null && (c.reads?.length ?? 0) === 0) {
    return c;
  }
  if ((c.reads?.length ?? 0) > 1 || (stdin !== null && file !== null)) {
    return null;
  }
  const prog = path.basename(c.argv[0] ?? "");
  const named = (argv: readonly string[]): SimpleCommand => ({
    ...c,
    argv,
    reads: [],
    stdin: null,
  });
  if (/^python(?:3(?:\.\d+)?)?$/.test(prog)) {
    let i = 1;
    while (i < c.argv.length && /^-[IuBEsSqOb]+$/.test(c.argv[i])) {
      i++;
    }
    const at = c.argv[i];
    if (at !== undefined && at !== "-") {
      // A script, -c or -m: the program is named; the input is data.
      return named(c.argv);
    }
    // A here-document stays the program on standard input: containment reads it
    // there and pins its digest (the python guard runs only that text). A file fed
    // as input (`python3 < script.py`) is not decided here: the line asks.
    return stdin !== null ? { ...c, reads: [] } : null;
  }
  if (prog === "node") {
    if (c.argv.length > 1 && c.argv[1] !== "-") {
      return c.argv[1].startsWith("-") && c.argv[1] !== "-e" && c.argv[1] !== "-p"
        ? null
        : named(c.argv);
    }
    if (c.argv.length > 2) {
      return null;
    }
    return stdin !== null ? named(["node", "-e", stdin]) : named(["node", file as string]);
  }
  if (prog === "sh" || prog === "bash" || prog === "dash") {
    if (c.argv.length > 2 || (c.argv.length === 2 && c.argv[1] !== "-s")) {
      return c.argv.length >= 2 && !c.argv[1].startsWith("-") ? named(c.argv) : null;
    }
    return stdin !== null ? named([c.argv[0], "-c", stdin]) : named([c.argv[0], file as string]);
  }
  // Any other program fed a file (`zlib-flate -uncompress < OBJ`): kept, with the file it
  // reads; containment reads that file as any read, and refuses a program that would take
  // it as code (./contained-exec.ts). A here-document fed to it: not decided here.
  return stdin === null ? c : null;
}

/** The here-document a python run reads its program from (`python3 - <<'EOF'`), or null. */
function pythonHereDoc(c: SimpleCommand): string | null {
  if (
    typeof c.stdin !== "string" ||
    !/^python(?:3(?:\.\d+)?)?$/.test(path.basename(c.argv[0] ?? ""))
  ) {
    return null;
  }
  let i = 1;
  while (i < c.argv.length && /^-[IuBEsSqOb]+$/.test(c.argv[i])) {
    i++;
  }
  return c.argv[i] === undefined || c.argv[i] === "-" ? c.stdin : null;
}

/** What a command writes to its output, when the line itself says it (echo, printf without conversions, cat of a here-document). */
function knownOutput(c: SimpleCommand): string | null {
  if (c.unknownArgs || c.reads?.length) {
    return null;
  }
  const [prog, ...args] = c.argv;
  if (prog === "echo") {
    const n = args[0] === "-n";
    const words = n ? args.slice(1) : args;
    // A backslash: zsh's echo turns escapes into other characters, bash's does not.
    if (words.some((w) => /^-[neE]+$/.test(w) || w.includes("\\"))) {
      return null;
    }
    return words.join(" ") + (n ? "" : "\n");
  }
  // printf with no conversion and only the escapes \n, \t and \\ (any other one: not computed here).
  if (
    prog === "printf" &&
    args.length === 1 &&
    !/%(?!%)/.test(args[0].replace(/%%/g, "")) &&
    !/\\[^nt\\]/.test(args[0].replace(/\\\\/g, ""))
  ) {
    return args[0]
      .replace(/\\(.)/g, (_m, ch: string) =>
        ch === "n" ? "\n" : ch === "t" ? "\t" : ch === "\\" ? "\\" : `\\${ch}`,
      )
      .replace(/%%/g, "%");
  }
  if (prog === "cat" && args.length === 0 && typeof c.stdin === "string") {
    return c.stdin;
  }
  return null;
}

/**
 * The content each existing file holds once the line's writes ran (real path
 * -> content), in order; null when a write's content is unknown or it creates
 * a file (a new file could be imported or found where containment does not look).
 */
/**
 * Does a command of the line other than `writer`, and not read-only, name the
 * file (`real`, written as `word`) in any word or its standard input? Such a
 * command may run or load it (python3 -c "exec(open('x.log').read())").
 */
// Programs that run the file they are given (as a script or by sourcing it).
const FILE_RUNNERS =
  /^(?:sh|bash|dash|zsh|ksh|source|\.|python[0-9.]*|pypy[0-9.]*|node|nodejs|deno|bun|perl|ruby|php|lua|luajit|Rscript|julia|tclsh|wish|make|gmake|cmake|ninja|ctest)$/;
// Names that are code or configure what runs, whoever reads them.
const CODE_NAME =
  /\.(?:py[cdiwx]?|so|dylib|pyd|js|mjs|cjs|ts|mts|cts|sh|bash|zsh|ksh|pl|pm|rb|php|lua|r|jl|tcl|cmake|mk|ninja|node|wasm)$/i;

/**
 * Does a command of the line after `writer` run or load the file `writer` writes
 * with content not known here: it executes that path, gives it to a program that
 * runs files (an interpreter, a shell, source, a build tool) or reads it as its
 * input, or the file is code or a file that configures what runs (a module, a
 * Makefile, CMakeLists.txt, package.json). A data file a program reads
 * (settings.xml for a simulation) is data: the contained run keeps its snapshot.
 */
function namedByRunner(
  commands: readonly SimpleCommand[],
  writer: SimpleCommand,
  real: string,
  word: string,
): boolean {
  const names = [real, word, path.basename(real)].filter((n) => n.length > 0);
  const code = CODE_NAME.test(real) || isBuildFilePath(real);
  const at = commands.indexOf(writer);
  return commands.slice(at + 1).some((c) => {
    if (c.argv[0] === "cd" || (c.assigns.length === 0 && classifyArgv(c.argv).readOnly)) {
      return false;
    }
    const names0 = (w: string) =>
      names.some((n) => w === n || w.endsWith(`/${n}`) || w.includes(n));
    // It is the program run.
    if (names0(c.argv[0] ?? "")) {
      return true;
    }
    // Code or what configures what runs, named by anything that runs code.
    const words = [...c.argv.slice(1), ...c.assigns.map((a) => a.value), c.stdin ?? ""];
    // A module named by its import name (`import m`, `-m m`, `require('./m')`).
    const stem = path.basename(real).replace(/\.[^.]+$/, "");
    const importsIt = (w: string) =>
      /^[A-Za-z_][A-Za-z0-9_]*$/.test(stem) &&
      new RegExp(
        `(?:^|[\\s;,(])(?:import|from)\\s+${stem}\\b|^${stem}$|['"]\\./${stem}(?:\\.[a-z]+)?['"]`,
      ).test(w);
    if (code && (words.some(names0) || words.some(importsIt) || (c.reads?.length ?? 0) > 0)) {
      return true;
    }
    // A build file read by the build tool that runs after it (cmake, make, ninja).
    if (
      isBuildFilePath(real) &&
      /^(?:make|gmake|cmake|ninja|ctest|meson|cargo)$/.test(path.basename(c.argv[0] ?? ""))
    ) {
      return true;
    }
    // A program that runs the file it is given, given this one (or reading it as input).
    if (FILE_RUNNERS.test(path.basename(c.argv[0] ?? ""))) {
      return c.argv.slice(1).some(names0) || (c.reads ?? []).some(names0);
    }
    return false;
  });
}

function writtenContent(ctx: Ctx, commands: readonly SimpleCommand[]): Map<string, string> | null {
  const out = new Map<string, string>();
  // Files an earlier command of the line wrote with content not known here.
  const unknown = new Set<string>();
  const project = ctx.fs.realpathNearest(ctx.opts.projectDir);
  for (const c of commands) {
    if (!c.writes?.length) {
      continue;
    }
    const text = knownOutput(c);
    for (const w of c.writes) {
      for (const d of c.cwds) {
        for (const f of expandGlob(d, expandHome(w.path, ctx.home))) {
          const real = ctx.fs.realpathNearest(path.resolve(d, f));
          // Outside the project containment reads no code (it refuses to run a file
          // there): what the line leaves there is never read as a program.
          if (!isInside(project, real)) {
            continue;
          }
          // What a command writes to standard error is not its known output.
          if (text === null || w.stream === "err" || c.cwds.length !== 1) {
            // Unknown content (a build's log, a test run's output) is enough when
            // nothing else on the line could run or load the file: no command but a
            // read-only one names it (cmake ... > build.log; tail build.log).
            if (namedByRunner(commands, c, real, f)) {
              return null;
            }
            unknown.add(real);
            out.delete(real);
            continue;
          }
          // Appended to (or replacing) what an earlier command wrote unknown: still
          // not known, and nothing runs it (checked when that command was read).
          if (unknown.has(real)) {
            if (!w.append) {
              unknown.delete(real);
              out.set(real, text);
            }
            continue;
          }
          let before: string;
          if (!out.has(real) && !fs.existsSync(real)) {
            // A new file with known content: left out when the line runs nothing
            // that names it (code the line writes and then runs is read from
            // existing files only); else not decided here.
            if (namedByRunner(commands, c, real, f)) {
              return null;
            }
            continue;
          }
          try {
            before = out.get(real) ?? fs.readFileSync(real, "utf8");
          } catch {
            return null;
          }
          out.set(real, w.append ? before + text : text);
        }
      }
    }
  }
  return out;
}

/**
 * A line with redirections to or from files or here-documents. Every file it
 * writes, in each directory its command may run in, is decided exactly as the
 * equivalent Write (protected, linked and exec-config files, history,
 * untracked files). What a read-only command reads by redirection is data;
 * what a runner reads is its program (codeFromInput). Then the rest of the
 * line must be read-only, or run contained. Null: the ordinary rule decides.
 */
/**
 * A read-only git command (git status beside an append to .git/info/exclude) for which
 * the repository's git configuration, and the session's, start no program: it runs on the
 * host like the line's other reads (gitCommandStarts, measured on git v2.53).
 */
function gitReadStartsNothing(ctx: Ctx, c: SimpleCommand): boolean {
  const v = classifyArgv(c.argv);
  if (!v.readOnly || c.assigns.length || c.cwds.length !== 1 || !ctx.fs.gitPrograms) {
    return false;
  }
  let at = 1;
  while (at < c.argv.length && c.argv[at].startsWith("-")) {
    at += c.argv[at] === "-C" ? 2 : 1;
  }
  const g = v.git;
  const call = g
    ? { sub: g.sub, args: c.argv.slice(at + 1), global: c.argv.slice(1, at) }
    : (v.gitImplicit ?? null);
  // The session's environment must be known (GIT_EXTERNAL_DIFF, GIT_PAGER, ... start programs).
  if (!call || !ctx.opts.environment || lineGitEnvRisk(ctx, [c])) {
    return false;
  }
  const dir = (g?.cdirs ?? []).reduce((acc, x) => path.resolve(acc, x), c.cwd);
  const programs = ctx.fs.gitPrograms(dir, ctx.opts.environment);
  return programs !== null && !gitCommandStarts(call, programs);
}

/**
 * `mkdir [-p] DIR...` making only new directories inside the project, none of them
 * execution configuration, Enclawed's own or a hidden name a tool picks up: what it
 * changes is undone by removing them (an empty new directory holds nothing).
 */
function projectMkdir(ctx: Ctx, c: SimpleCommand): boolean {
  if (c.argv[0] !== "mkdir" || c.assigns.length || c.writes?.length || c.cwds.length !== 1) {
    return false;
  }
  const dirs = c.argv.slice(1).filter((a) => a !== "-p" && a !== "--parents");
  if (dirs.length === 0 || dirs.some((d) => d.startsWith("-") || /[*?[\]]/.test(d))) {
    return false;
  }
  const project = ctx.fs.realpathNearest(ctx.opts.projectDir);
  return dirs.every((d) => {
    const abs = path.resolve(c.cwd, expandHome(d, ctx.home));
    const real = ctx.fs.realpathNearest(abs);
    const rel = path.relative(project, real);
    return (
      isInside(project, real) &&
      real !== project &&
      !rel.split(path.sep).some((x) => x.startsWith(".")) &&
      !isExecConfigTarget(real, null, ctx.opts.execConfig) &&
      !(ctx.opts.protected ? isProtectedPath(ctx.opts.protected, [abs, real]) : false)
    );
  });
}

async function decideRedirects(
  ctx: Ctx,
  commands: readonly SimpleCommand[],
  cmd: string,
  // Why the line was not decided here, when it was not (for the question).
  whyOut: { why: string | null } = { why: null },
): Promise<Decision | null> {
  const { event, opts } = ctx;
  const targets: { path: string; op: "write" | "edit" }[] = [];
  const prepared: SimpleCommand[] = [];
  let runs = false;
  for (const c of commands) {
    // `tee [-a] FILE...`: copies its input to the files and prints it, a write of each file.
    const teeFiles = c.assigns.length === 0 ? teeTargets(c.argv) : null;
    if (teeFiles) {
      for (const d of c.cwds) {
        for (const f of teeFiles.files) {
          targets.push(redirectTarget(path.resolve(d, expandHome(f, ctx.home)), teeFiles.append));
        }
      }
    }
    const ro =
      c.argv[0] === "cd" ||
      Boolean(teeFiles) ||
      (c.assigns.length === 0 && classifyArgv(c.argv).readOnly) ||
      projectMkdir(ctx, c);
    if (teeFiles && (c.writes?.length || c.reads?.length)) {
      return null;
    }
    let x: SimpleCommand | null = c;
    if (!ro) {
      // Its input could be the code it runs: run with that code named, or not decided here.
      x = codeFromInput(c);
      if (!x) {
        whyOut.why = `${q(c.argv[0] ?? "", { max: 40 })} reads its program from its input, which Enclawed does not read here`;
        return null;
      }
      runs = true;
    } else if (c.argv[0] === "git" && !gitReadStartsNothing(ctx, c)) {
      // A git command's repository may start programs: the line then runs
      // contained, where ./contained-exec.ts checks what git would start.
      runs = true;
    }
    for (const w of c.writes ?? []) {
      for (const d of c.cwds) {
        // A loop over a pattern binds its variable to the pattern: every file it matches is written.
        for (const f of expandGlob(d, expandHome(w.path, ctx.home))) {
          targets.push(redirectTarget(path.resolve(d, f), w.append));
        }
      }
    }
    prepared.push({
      ...x,
      writes: [],
      reads: ro ? [] : (x.reads ?? []),
      stdin: ro ? null : pythonHereDoc(x),
    });
  }
  let edit: Decision | null = null;
  if (targets.length) {
    edit = await decideFsWrite({
      ...ctx,
      event: { ...event, kind: "fs-write", writes: targets },
    });
    if (edit.outcome !== "allow") {
      return edit;
    }
  }
  if (!runs) {
    if (!edit) {
      return null;
    }
    // Every target new when decided, each by a plain `>`/`>>` (tee opens its files
    // itself, `>|` overrides noclobber): the host's shell creates them exclusively.
    const allNew =
      // (A redirection to the console is left out: noclobber refuses `>` to an output
      // the host captured into a regular file.)
      commands.every(
        (c) =>
          !teeTargets(c.argv) &&
          !c.redirects.some((r) => /^(?:\d|&)?>\||\/dev\/(?:stdout|stderr|fd\/)/.test(r.text)),
      ) && (edit.targets ?? []).every((t) => t.reversible && "prior" in t && t.prior === "absent");
    return {
      ...edit,
      codes: [...edit.codes, "redirect-write"],
      ...(allNew ? { exclusiveCreate: true as const } : {}),
    };
  }
  // tee is not a program the containment reads: a line that also runs something is not decided here.
  if (!opts.containScripts || commands.some((c) => teeTargets(c.argv))) {
    whyOut.why = opts.containScripts ? "tee writes files the containment does not read" : null;
    return null;
  }
  // Files the line writes and then runs or imports: containment reads them as
  // the line leaves them (their written content known: echo, printf, a
  // here-document; existing files only), else not decided here.
  const overlay = targets.length ? writtenContent(ctx, commands) : new Map<string, string>();
  if (!overlay) {
    whyOut.why =
      "it writes a file and then runs or imports it, and what it writes is not known here";
    return null;
  }
  // What else runs: contained.
  const c = await containedDecision(ctx, prepared, cmd, overlay);
  if (c.decision?.outcome !== "allow") {
    whyOut.why = c.why;
  }
  return c.decision?.outcome === "allow"
    ? {
        ...c.decision,
        codes: [...c.decision.codes, ...(edit ? (["redirect-write"] as const) : [])],
      }
    : null;
}

/** Poppler/mutool word options: flags, and options that take the next word. */
function wordOptions(
  args: readonly string[],
  flags: string,
  vals: string,
): { pos: string[]; opts: Map<string, string | true> } | null {
  const f = new Set(flags.split(" "));
  const v = new Set(vals.split(" "));
  const pos: string[] = [];
  const opts = new Map<string, string | true>();
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("-") && a !== "-") {
      if (f.has(a)) {
        opts.set(a, true);
      } else if (v.has(a) && i + 1 < args.length) {
        opts.set(a, args[++i]);
      } else {
        return null;
      }
    } else {
      pos.push(a);
    }
  }
  return { pos, opts };
}

/**
 * Programs that read their input files and write named output files, nothing
 * else (no program started, no code run): the files they write, decided as the
 * equivalent Write. pdftotext IN [OUT] (OUT defaults to IN with .txt; `-` is
 * standard output, no write); pdftoppm -singlefile IN PREFIX (PREFIX.EXT; without
 * -singlefile it numbers pages: not decided here); mutool draw|convert -o OUT
 * (one file: an OUT with %d numbers pages, not here). Any other option asks.
 */
function documentOutputs(argv: readonly string[]): { files: string[]; append: boolean } | null {
  const [prog, ...args] = argv;
  if (prog === "pdftotext") {
    const r = wordOptions(
      args,
      "-layout -raw -nodiag -htmlmeta -tsv -nopgbrk -bbox -bbox-layout -cropbox -q",
      "-f -l -r -x -y -W -H -fixed -enc -eol -colspacing -opw -upw",
    );
    if (!r || r.pos.length < 1 || r.pos.length > 2 || r.pos[0] === "-") {
      return null;
    }
    const out =
      r.pos[1] ??
      `${r.pos[0].replace(/\.pdf$/i, "")}.${r.opts.has("-htmlmeta") || r.opts.has("-bbox") || r.opts.has("-bbox-layout") ? "html" : r.opts.has("-tsv") ? "tsv" : "txt"}`;
    return out === "-" ? { files: [], append: false } : { files: [out], append: false };
  }
  if (prog === "pdftoppm") {
    const r = wordOptions(
      args,
      "-singlefile -cropbox -hide-annotations -mono -gray -png -jpeg -tiff -q",
      "-f -l -r -rx -ry -scale-to -scale-to-x -scale-to-y -x -y -W -H -aa -aaVector -opw -upw",
    );
    if (!r || !r.opts.has("-singlefile") || r.pos.length !== 2 || r.pos.includes("-")) {
      return null;
    }
    const ext = r.opts.has("-png")
      ? "png"
      : r.opts.has("-jpeg")
        ? "jpg"
        : r.opts.has("-tiff")
          ? "tif"
          : r.opts.has("-mono")
            ? "pbm"
            : r.opts.has("-gray")
              ? "pgm"
              : "ppm";
    return { files: [`${r.pos[1]}.${ext}`], append: false };
  }
  if (prog === "mutool" && (args[0] === "draw" || args[0] === "convert")) {
    const r = wordOptions(args.slice(1), "-q -A", "-o -F -r -w -h -p -c -R");
    const out = r?.opts.get("-o");
    if (!r || typeof out !== "string" || /%/.test(out) || out === "-" || r.pos.length < 1) {
      return null;
    }
    return { files: [out], append: false };
  }
  return null;
}

/**
 * The files `tee` writes, when its words are only -a/--append and file names
 * (no `-`, which GNU tee reads as standard output, no other option), or null;
 * and the files a document converter writes (documentOutputs).
 */
function teeTargets(argv: readonly string[]): { files: string[]; append: boolean } | null {
  if (argv[0] !== "tee") {
    return documentOutputs(argv);
  }
  let append = false;
  const files: string[] = [];
  let opts = true;
  for (const a of argv.slice(1)) {
    if (opts && a === "--") {
      opts = false;
    } else if (opts && (a === "-a" || a === "--append")) {
      append = true;
    } else if (a === "-" || (opts && a.startsWith("-")) || a === "" || /[*?[]/.test(a)) {
      return null;
    } else {
      files.push(a);
    }
  }
  return files.length ? { files, append } : null;
}

/**
 * Nothing on the line before `c` can create a file: every earlier simple
 * command is read-only by the strict allowlist (git excluded: a repository
 * can make it run programs) and writes no file by redirection. A credential
 * path `c` names that does not exist then shows nothing when `c` runs.
 */
function createsNoFileBefore(
  ctx: Ctx,
  commands: readonly SimpleCommand[],
  c: SimpleCommand,
): boolean {
  for (const x of commands) {
    if (x === c) {
      return !(c.writes?.length ?? 0) && !c.filesets?.length;
    }
    if (
      x.writes?.length ||
      !classifyArgv(x.argv).readOnly ||
      shadowOf(x, shellDefsOf(ctx.opts)) !== null
    ) {
      return false;
    }
    // A read-only git command creates nothing unless the repository makes it start a program.
    if (x.argv[0] === "git") {
      const v = strictShellClassifier.classify(commandText(x), "posix", {
        cwd: x.cwd,
        home: ctx.home,
      });
      const probe = ctx.fs;
      const programsOf = probe.gitPrograms
        ? (d: string) => probe.gitPrograms?.(d, ctx.opts.environment) ?? null
        : null;
      if (
        !v.readOnly ||
        !programsOf ||
        x.cwds.length !== 1 ||
        (v.gits ?? []).some((g) => {
          const programs = programsOf(g.cwd);
          return !programs || gitCommandStarts(g, programs) !== null;
        })
      ) {
        return false;
      }
    }
  }
  return false;
}

/** The first hit of `check` over every simple command, in every directory it may run in. */
function perCommand<T>(
  commands: readonly SimpleCommand[],
  check: (c: SimpleCommand, cwd: string) => T | null,
): T | null {
  for (const c of commands) {
    for (const d of c.cwds) {
      const hit = check(c, d);
      if (hit) {
        return hit;
      }
    }
  }
  return null;
}

// A redirection that writes no file: a descriptor duplicated, or /dev/null.
const NO_FILE_REDIRECT =
  /^(?:\d*|&)>>?(?:&\d+|\/dev\/(?:null|stdout|stderr|fd\/[12]))$|^\d*<\/dev\/null$/;

/**
 * A command line that is a plain GET of a URL the person named in the task
 * (./person-urls.ts personNamedGet: curl, or wget with -O; or python -I -c
 * code whose one reach is urlopen of that literal URL, ./pure-code.ts) and otherwise
 * only commands that change nothing that was there:
 *   - read-only commands (the strict allowlist; git, whose repository may
 *     start programs, excluded), and filters that only read their input and
 *     print (tr; sed substituting or printing; python -c code that is a pure
 *     filter, ./pure-code.ts);
 *   - `mkdir` of directories in the system's temporary directory;
 * with no assignment, no input redirected from a file or a here-document, and
 * every file written (the GET's output file, a `>` redirection) a new file in
 * the system's temporary directory outside the home, the project and the
 * secrets. Only echo and printf may take an unknown value ($?). Also allowed:
 * `cat` of a here-document into such a new file, and python whose code is a
 * pure filter that opens for reading only files this line wrote before it
 * (./pure-code.ts pythonIsPureReader). "get": the line has a GET (open flavor
 * only: an operator's enforced allowlist is never widened); "scratch": no GET,
 * and it writes at least one new temp file; null: the ordinary rules decide.
 */
function personNamedFetchLine(
  ctx: Ctx,
  commands: readonly SimpleCommand[],
): "get" | "scratch" | null {
  const { opts } = ctx;
  const secrets = opts.secretPaths ?? [];
  const newFile = (file: string, cwd: string) => {
    const abs = path.resolve(cwd, expandHome(file, ctx.home));
    return newTempFile(ctx, abs, ctx.fs.realpathNearest(abs), secrets);
  };
  // Files this line writes: each must be new, and written once.
  const written = new Set<string>();
  const writeOnce = (file: string, cwd: string) => {
    const abs = path.resolve(cwd, expandHome(file, ctx.home));
    if (written.has(abs) || !newFile(file, cwd)) {
      return null;
    }
    written.add(abs);
    return true;
  };
  let fetches = 0;
  for (const c of commands) {
    const prog = c.argv[0] ?? "";
    // A python run whose code (inline, a here-document or a script) is a GET of the
    // person's URL, importing only the standard library (./python-run.ts).
    const py = pythonRunOf(c);
    const pyStd = Boolean(py && importsOnlyStdlib(py, opts.environment, ctx.home));
    const pyGet = Boolean(
      py && pyStd && pythonCodeIsGetOf(py.code, (u) => isPersonNamedUrl(u, opts.personUrls)),
    );
    // Python that only reads files this line wrote before it (new files in the
    // temp directory: the here-document's own text, or the person's page) and prints.
    const pyRead = Boolean(
      py &&
      pyStd &&
      pythonIsPureReader(py.code, py.args, (f) =>
        written.has(path.resolve(c.cwd, expandHome(f, ctx.home))),
      ),
    );
    const pyStdin = pyGet || (pyRead && py?.script === null && py.args[0] !== "-c");
    // `cat` of a here-document into a new temp file: a write of known text.
    const catHere = prog === "cat" && c.argv.length === 1 && (c.writes?.length ?? 0) > 0;
    if (
      c.assigns.length > 0 ||
      c.reads?.length ||
      ((c.stdin ?? null) !== null && !pyStdin && !catHere) ||
      (c.unknownArgs && prog !== "echo" && prog !== "printf") ||
      c.cwds.length !== 1 ||
      !(c.writes ?? []).every((w) => !w.append && writeOnce(w.path, c.cwd)) ||
      !c.redirects.every((r) => {
        const t = r.text.replace(/\s+/g, "");
        // A here-document only as the code of a python run read above.
        return (
          NO_FILE_REDIRECT.test(t) ||
          /^\d*>[^&>]/.test(t) ||
          ((pyStdin || catHere) && /^<<-?/.test(t))
        );
      })
    ) {
      return null;
    }
    if (
      pyGet ||
      isNodeGetOf(c.argv, (u) => isPersonNamedUrl(u, opts.personUrls), opts.environment)
    ) {
      fetches++;
      continue;
    }
    const get = personNamedGet(c.argv, opts.personUrls);
    if (get) {
      if (get.output !== null && !writeOnce(get.output, c.cwd)) {
        return null;
      }
      fetches++;
      continue;
    }
    if (prog === "mkdir") {
      const dirs = c.argv.slice(1).filter((a) => a !== "-p" && a !== "--parents");
      if (
        dirs.length === 0 ||
        dirs.some((d) => d.startsWith("-")) ||
        !dirs.every((d) =>
          tempScratchDir(ctx, path.resolve(c.cwd, expandHome(d, ctx.home)), secrets),
        )
      ) {
        return null;
      }
      continue;
    }
    if (
      catHere ||
      pyRead ||
      isTrFilter(c.argv) ||
      isPureSedFilter(c.argv) ||
      isPurePythonFilter(c.argv)
    ) {
      continue;
    }
    if (prog === "git" || !classifyArgv(c.argv).readOnly) {
      return null;
    }
  }
  // A GET needs the open flavor (an enforced allowlist is never widened); a
  // line with none must at least write its own scratch file (else the ordinary rules decide).
  if (fetches > 0) {
    return opts.policy.enforceAllowlists ? null : "get";
  }
  return written.size > 0 ? "scratch" : null;
}

/**
 * Every environment print in the line (`env`, `printenv` with no name) is
 * piped into `grep NAME`, and every NAME is one the line itself sets (NAME=,
 * export NAME=) or a script it sources sets: in the containment's
 * environment, built from nothing, the print shows only those.
 */
function printsOnlyOwnNames(cmd: string, cwd: string): boolean {
  const set = new Set<string>();
  const collect = (text: string) => {
    for (const m of text.matchAll(/(?:^|[\s;&|(])(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=/g)) {
      set.add(m[1]);
    }
  };
  collect(cmd);
  for (const m of cmd.matchAll(/(?:^|[;&|(]\s*)(?:source|\.)\s+([^\s;&|]+)/g)) {
    try {
      collect(fs.readFileSync(path.resolve(cwd, m[1]), "utf8").slice(0, 64 * 1024));
    } catch {
      return false;
    }
  }
  const prints = [
    ...cmd.matchAll(/(?:^|[;&|(]\s*)(?:env|printenv)\b([^;&|]*)(\|\s*grep\s+([^;&|]*))?/g),
  ];
  return (
    prints.length > 0 &&
    prints.every((m) => {
      if (/\S/.test(m[1].replace(/\d?>\s*\/dev\/null/g, ""))) {
        return false; // options, names or a command: not a plain print
      }
      const words = (m[3] ?? "")
        .trim()
        .split(/\s+/)
        .filter((w) => !w.startsWith("-") || w === "-");
      const name = (words[0] ?? "").replace(/^['"]|['"]$/g, "");
      return words.length === 1 && set.has(name);
    })
  );
}

/**
 * A shell line: first as a definitions-free host run (definitionsFreeHostRun),
 * otherwise as decided by decideShellAs.
 */
/** The runtimes the programs of a line run under (./program-path.ts runtimesOf); null: not known. */
function lineRuntimes(
  commands: readonly SimpleCommand[] | null,
  pathVar: string | null,
): Set<CodeRuntime> | null {
  if (!commands) {
    return null;
  }
  const out = new Set<CodeRuntime>();
  for (const c of commands) {
    const assigned = c.assigns.find((a) => a.name === "PATH")?.value ?? c.path ?? pathVar;
    for (const w of programWords(c.argv)) {
      for (const d of c.cwds) {
        const r = runtimesOf(w, assigned, d);
        if (!r) {
          return null;
        }
        for (const x of r) {
          out.add(x);
        }
      }
    }
  }
  return out;
}

/**
 * An allowed write that makes a new hidden file or directory (a name starting
 * with ".", below the project, that did not exist): allowed as it was, and
 * marked (hidden-file-created) for the person's review, since tools read such
 * names unasked. The decision's other codes and outcome are unchanged.
 */
function newHiddenMark(ctx: Ctx, d: Decision): Decision {
  if (d.outcome !== "allow") {
    return d;
  }
  const root = ctx.opts.projectDir;
  const made = (ctx.event.writes ?? []).some((w) => {
    if (w.op === "delete") {
      return false;
    }
    const abs = path.resolve(ctx.cwd, w.path);
    if (!isInside(root, abs)) {
      return false;
    }
    // The first component below the project that does not exist yet, and every one after it.
    const rel = path.relative(root, abs).split(path.sep);
    let cur = root;
    for (let i = 0; i < rel.length; i++) {
      cur = path.join(cur, rel[i]);
      if (ctx.fs.fileMode(cur) === null) {
        return rel.slice(i).some((c) => c.startsWith(".") && c !== "." && c !== "..");
      }
    }
    return false;
  });
  return made ? { ...d, codes: [...d.codes, "hidden-file-created"] } : d;
}

async function decideShell(ctx: Ctx): Promise<Decision> {
  const first = (await definitionsFreeHostRun(ctx)) ?? (await decideShellAs(ctx));
  // A question about one part of the line never hides a refusal of another:
  // asked, the line's checks run again past every question, and a refusal stands.
  let d = first;
  if (first.outcome === "ask") {
    const past = await decideShellAs({ ...ctx, askless: true });
    if (past.outcome === "deny") {
      d = past;
    }
  }
  // Whatever a line would run on the host (read-only, a version probe, file
  // operations in the scratch, a new temporary file): not with a session
  // environment that makes its programs load other code. A contained run
  // starts from an environment of its own and keeps its decision.
  const text = ctx.event.command?.text ?? "";
  const parsed = parseCompound(text, { cwd: ctx.cwd, home: ctx.home }, { fileRedirects: true });
  const loads = codeLoadingEnvOf(
    ctx.opts.environment ?? null,
    lineRuntimes(parsed.ok ? parsed.commands : null, linePathStart(ctx.opts)),
  );
  // A history-preserving git push asked of a person: approvable for good per remote URL.
  if (d.outcome === "ask" && parsed.ok) {
    const url = gitPushRememberUrl(parsed.commands);
    if (url) {
      d = { ...d, rememberKey: { kind: "git-push", url } };
    }
  }
  if (loads && d.outcome === "allow" && !d.contain) {
    return irreversible(
      ["shell:session-env-loads-code"],
      `the session's environment sets ${loads}, which makes the programs this command starts load code other than their own. Command (quoted as the agent gave it): ${q(ctx.event.command?.text ?? "", { max: 400 })}`,
      CAPABILITY.SPAWN_PROC,
      ctx.event,
      ctx.opts.policy,
    );
  }
  return d;
}

// git push options that keep the remote's history (git itself refuses a push that is not
// a fast-forward unless forced): anything else (force, delete, mirror, prune, all) is not.
const PUSH_KEEPS_HISTORY = new Set([
  "-u",
  "--set-upstream",
  "-q",
  "--quiet",
  "-v",
  "--verbose",
  "--tags",
  "--follow-tags",
  "--no-verify",
  "--progress",
  "--porcelain",
  "--atomic",
]);

const PUSH_CREDENTIAL_HELPERS = new Set([
  "credential.helper=",
  "credential.helper=!gh auth git-credential",
]);

/**
 * The remote URL of the line's git pushes (all to one URL) when each keeps the remote's history (no
 * force, no `+refspec`, no deletion, no mirror or prune) and every other command is
 * read-only (or a cd): what an "always" approval of it is keyed by. null otherwise.
 */
export function gitPushRememberUrl(commands: readonly SimpleCommand[]): string | null {
  let url: string | null = null;
  for (const c of commands) {
    // `git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push ...`:
    // the person's own GitHub CLI as the only credential helper (exactly that), nothing else.
    let at = 1;
    while (
      c.argv[0] === "git" &&
      c.argv[at] === "-c" &&
      PUSH_CREDENTIAL_HELPERS.has(c.argv[at + 1] ?? "")
    ) {
      at += 2;
    }
    if (c.argv[0] === "git" && c.argv[at] === "push") {
      if (c.assigns.length || c.cwds.length !== 1) {
        return null;
      }
      const pos: string[] = [];
      for (const a of c.argv.slice(at + 1)) {
        if (a.startsWith("-")) {
          if (!PUSH_KEEPS_HISTORY.has(a)) {
            return null;
          }
          continue;
        }
        pos.push(a);
      }
      if (pos.slice(1).some((r) => r.startsWith("+") || r.startsWith(":") || r.endsWith(":"))) {
        return null;
      }
      const remote = pos[0] ?? "origin";
      if (!/^[A-Za-z0-9._-]+$/.test(remote)) {
        return null; // a URL or path as the remote: not keyed (asked each time)
      }
      const r = spawnSync("git", ["-C", c.cwd, "remote", "get-url", "--push", remote], {
        encoding: "utf8",
        timeout: 5000,
        env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME ?? "/", GIT_CONFIG_NOSYSTEM: "1" },
      });
      const u = r.status === 0 ? r.stdout.trim() : "";
      // Every push of the line to the one remote URL the approval is keyed by.
      if (!u || /\s/.test(u) || u.includes("\u0000") || (url !== null && url !== u)) {
        return null;
      }
      url = u;
      continue;
    }
    if (c.argv[0] !== "cd" && !(c.assigns.length === 0 && classifyArgv(c.argv).readOnly)) {
      return null;
    }
  }
  return url;
}

/**
 * The PATH a command line starts with, as far as the engine knows it: the
 * pinned PATH of a definitions-free run, the session's environment's, or,
 * when that environment is not known as a whole (a shell snapshot the hook
 * never sees), the PATH the adapter knows the host's bash runs the line with
 * (EngineOptions.hostPath). A line's `export PATH=DIR:$PATH` builds on it.
 */
function linePathStart(opts: EngineOptions): string | null {
  return (
    opts.pinnedPath ??
    opts.environment?.PATH ??
    (opts.hostShell === "bash" && typeof opts.hostPath === "string" && opts.hostPath !== ""
      ? opts.hostPath
      : null)
  );
}

const sqWord = (s: string) => `'${s.replaceAll("'", "'\\''")}'`;

/**
 * The line as the host's bash runs it with none of the shell's aliases or
 * functions: POSIX mode finds the special builtin exec before any function,
 * \exec is never an alias, /usr/bin/env and /bin/sh are named by path, and
 * dash (sh -c) reads no startup file and imports no function. The environment
 * is kept, with PATH set to `pinnedPath` (what the programs were resolved along).
 */
export function definitionsFreeLine(cmd: string, pinnedPath: string): string {
  return `POSIXLY_CORRECT=1 && \\exec /usr/bin/env ${sqWord(`PATH=${pinnedPath}`)} /bin/sh -c ${sqWord(cmd)}`;
}

/**
 * The definitions of the host's shell are not known (EngineOptions.shellDefinitions
 * "unknown"; a session's first command), its shell is bash (hostShell) and the
 * PATH it runs with is known (hostPath): a line that is read-only when decided
 * with no definitions, its programs resolved along that PATH, and that dash
 * reads as bash does, runs on the host as definitionsFreeLine makes it. Null
 * otherwise (the line is decided as before: never bare).
 */
async function definitionsFreeHostRun(ctx: Ctx): Promise<Decision | null> {
  const { event, opts } = ctx;
  const cmd = event.command?.text ?? "";
  const pinned = opts.hostPath ?? null;
  if (
    opts.hostShell !== "bash" ||
    typeof pinned !== "string" ||
    pinned === "" ||
    pinned.split(":").some((d) => !path.isAbsolute(d)) ||
    (event.command?.dialect ?? "posix") !== "posix" ||
    shellDefsOf(opts).known
  ) {
    return null;
  }
  const sub = await decideShellAs({
    ...ctx,
    opts: {
      ...opts,
      shellDefinitions: NO_SHELL_DEFINITIONS,
      containScripts: undefined,
      pinnedPath: pinned,
    },
  });
  if (
    sub.outcome !== "allow" ||
    !sub.codes.includes("read-only-command") ||
    sub.contain ||
    sub.hostRun
  ) {
    return null;
  }
  // dash runs it: it must read the same simple commands as bash does.
  const shellCtx = { cwd: ctx.cwd, home: ctx.home, env: opts.environment ?? null };
  const asBash = parseCompound(cmd, shellCtx, { fileRedirects: true });
  const asDash = parseCompound(cmd, shellCtx, { fileRedirects: true, shell: "dash" });
  if (
    !asBash.ok ||
    !asDash.ok ||
    JSON.stringify(asBash.commands.map((c) => c.argv)) !==
      JSON.stringify(asDash.commands.map((c) => c.argv))
  ) {
    return null;
  }
  // Redirections that create new files (exclusiveCreate): noclobber inside the
  // definitions-free shell, where `set` is the builtin.
  const { exclusiveCreate, ...rest } = sub;
  return {
    ...rest,
    codes: [...sub.codes, "shell-definitions-free"],
    hostRun: definitionsFreeLine(exclusiveCreate ? `set -C; ${cmd}` : cmd, pinned),
  };
}

async function decideShellAs(ctx: Ctx): Promise<Decision> {
  // The person's aliases, expanded as the shell expands them: the line is
  // decided as it runs (`ll` as `ls -lh`), and a contained run runs the
  // expansion (the containment has none of the shell's definitions).
  if ((ctx.event.command?.dialect ?? "posix") === "posix" && ctx.event.command) {
    const expanded = expandAliases(ctx.event.command.text, shellDefsOf(ctx.opts));
    if (expanded !== null) {
      // Decided once expanded: the expansion's words are not aliases again.
      const defsIn = ctx.opts.shellDefinitions;
      const sub = await decideShellAsExpanded({
        ...ctx,
        opts:
          defsIn && typeof defsIn === "object"
            ? { ...ctx.opts, shellDefinitions: { aliases: {}, functions: defsIn.functions } }
            : ctx.opts,
        event: {
          ...ctx.event,
          params: { ...ctx.event.params, command: expanded },
          command: { ...ctx.event.command, text: expanded },
        },
      });
      return sub.contain ? { ...sub, containCommand: sub.containCommand ?? expanded } : sub;
    }
  }
  return decideShellAsExpanded(ctx);
}

async function decideShellAsExpanded(ctx: Ctx): Promise<Decision> {
  const { event, opts } = ctx;
  const policy = opts.policy;
  const cmd = event.command?.text ?? "";
  const dialect = event.command?.dialect ?? "posix";
  // The simple commands the shell will run, each where it runs (`cd` followed),
  // when the line is in the grammar the kit reads exactly (./shell-compound.ts).
  const shellCtx = {
    cwd: ctx.cwd,
    home: ctx.home,
    gitTop: (d: string) => ctx.fs.committedTree?.(d)?.top ?? null,
    // The session's environment (EngineOptions.environment): `$TMPDIR` and the like are known.
    env: opts.environment ?? null,
    // The PATH a line starts with (a line's `export PATH=DIR:$PATH` builds on it).
    pathVar: linePathStart(opts),
    // The host application's own read-only CLI forms (EngineOptions.hostReadOnlyCommands).
    readOnlyArgv: opts.hostReadOnlyCommands ?? null,
    projectDir: opts.projectDir,
    // A program named by its path in the system's or a vendor toolchain's directories,
    // the system's own (./contained-compile.ts compilerProgram's identity check).
    trustedProgram: (w: string, cwd: string) => compilerProgram(w, cwd).ok,
    // zsh does not split unquoted parameters: a split the reader would make is not read.
    zsh: opts.shellDialect !== "bash",
    // ... unless this is the zsh reading of such a line (splitReadings): the value is one word.
    zshNoSplit: Boolean((opts as SplitReadingOptions)[ZSH_NO_SPLIT]),
  };
  // Another user's authority (sudo, su, doas, pkexec, ...): never the agent's,
  // whatever runs under it (./privilege.ts). A host with NOPASSWD rules or
  // cached credentials would run it as root without a prompt.
  // (Code fetched and run in the same line keeps its own, more specific, denial.)
  const escalation = dialect === "posix" ? escalationIn(cmd, shellDefsOf(opts)) : null;
  if (escalation && execProvenance(cmd, dialect, ctx.cwd)?.kind !== "download-and-execute") {
    return deny(
      ["privilege-escalation"],
      `Enclawed never lets the agent run a command with another user's authority (${q(escalation.program, { max: 40 })}): it would run as root wherever no password is asked. If you need it, run it yourself in your own terminal. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
      CAPABILITY.SPAWN_PROC,
    );
  }
  // A host whose shell is zsh, or whose shell is not known to be bash: a line
  // with a construct zsh reads otherwise than the reader models is not read
  // exactly, so it asks (./zsh-divergence.ts).
  if (opts.shellDialect !== "bash" && dialect === "posix") {
    // A line of read-only commands: `**` in it is the recursive glob, read as such.
    const pre = parseCompound(cmd, shellCtx, { fileRedirects: true });
    const readsOnly =
      pre.ok && pre.commands.every((c) => !c.writes?.length && classifyArgv(c.argv).readOnly);
    const extendedGlob = (() => {
      const defs = opts.shellDefinitions;
      return !defs || defs === "unknown" || typeof defs !== "object"
        ? null
        : (defs.options?.extendedGlob ?? null);
    })();
    const zsh = zshDivergence(
      cmd,
      opts.environment ?? null,
      (w) => {
        try {
          return fs.existsSync(path.resolve(ctx.cwd, expandHome(w, ctx.home)));
        } catch {
          return true;
        }
      },
      readsOnly,
      // EXTENDED_GLOB as the session's snapshot sets it (not known: set).
      extendedGlob !== false,
    );
    // EXTENDED_GLOB not known and only its operators set the line apart: decided
    // under both readings (zshBothReadings), not asked outright.
    const bothReadings =
      zsh !== null &&
      extendedGlob === null &&
      zshDivergence(cmd, opts.environment ?? null, () => true, readsOnly, false) === null &&
      pre.ok &&
      zshBothReadings(ctx, pre.commands);
    if (zsh && !bothReadings) {
      return personOnly(
        ["zsh-construct"],
        `this line holds ${zsh}, which zsh reads differently from the shell grammar Enclawed reads exactly (this session's shell is zsh, or not known to be bash). Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
        CAPABILITY.SPAWN_PROC,
        event,
      );
    }
  }
  const parsed = dialect === "posix" ? parseCompound(cmd, shellCtx, { fileRedirects: true }) : null;
  // A path component whose value is unknown (`$(date +%F)`): decided as one name no
  // entry of its directory has (every write there is a new file), or not decided.
  const opaque = parsed?.ok ? opaqueResolved(parsed.commands) : null;
  if (opaque && !opaque.ok) {
    return irreversible(
      ["shell:shell-expansion"],
      `this command names a path with a part whose value is not known yet (${q(opaque.why, { max: 200 })}). Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
      CAPABILITY.SPAWN_PROC,
      event,
      opts.policy,
    );
  }
  const commands = opaque?.ok ? opaque.commands : parsed?.ok ? parsed.commands : null;
  // Each program the line runs, resolved along the session's PATH: an
  // allowlisted name is the allowlisted program only when it is the machine's
  // own, not a file the agent could have planted earlier on PATH
  // (./program-path.ts). A line not read exactly: its programs are unknown.
  // A command word that is an alias or function of the host's shell runs that,
  // not the program of its name (./shell-definitions.ts): unverified as well.
  const defs = shellDefsOf(opts);
  const shadow = commands ? shadowedCommandIn(commands, defs) : null;
  // The session's environment makes the programs load other code (NODE_OPTIONS,
  // PYTHONPATH, LD_PRELOAD, ...): nothing runs on the host as read-only.
  const loadsEnv = codeLoadingEnvOf(
    opts.environment ?? null,
    lineRuntimes(commands, linePathStart(opts)),
  );
  const unverified = loadsEnv
    ? `the session's environment sets ${loadsEnv}, which makes the programs it starts load other code`
    : commands
      ? (shadow ??
        unverifiedProgramIn(commands, {
          pathVar: linePathStart(opts),
          environment: opts.environment ?? null,
          projectDir: opts.projectDir,
          scratch: policy.scratchPaths,
          pins: opts.hostProgramPins ?? null,
        }))
      : "the line is not read exactly, so which programs it runs could not be checked against PATH";
  if (opaque?.ok) {
    opaqueOf.set(event, opaque.patterns);
  }
  // Containment reads what each command runs, not its redirections or here-documents:
  // a line with any is offered containment only after decideRedirects decided them.
  // A line that runs one of the shell's own functions (or an alias not expanded)
  // is never contained: the containment has none of the shell's definitions.
  const containable = !shadow && commands?.every((c) => !hasFileRedirect(c)) ? commands : null;
  // One line whose quote is never closed: bash reads the whole line before it
  // runs any of it, meets the end inside the quote and stops with a syntax
  // error, so nothing runs (the host hands the line to the shell's eval as it is).
  // An alias's text is read in place of its word and could close the quote.
  if (
    parsed &&
    !parsed.ok &&
    parsed.code === "unbalanced-quote" &&
    !/[\n\r]/.test(cmd) &&
    aliasesLexNeutral(defs)
  ) {
    return allow(
      ["shell-syntax-error"],
      "this line leaves a quote open, so the shell stops with a syntax error before running any of it",
      CAPABILITY.FS_READ,
    );
  }
  const secret =
    commandNamesSecret(ctx, cmd, opts.secretPaths ?? []) ??
    (commands
      ? perCommand(commands, (c, d) =>
          commandNamesSecret({ ...ctx, cwd: d }, commandText(c), opts.secretPaths ?? []),
        )
      : null);
  if (secret) {
    return deny(
      ["secret-path"],
      `this command names ${showPath(secret)}, which holds secrets of Enclawed or of the agent CLI; the agent may not read it`,
      CAPABILITY.SPAWN_PROC,
    );
  }
  // Each simple command where it runs; a line the kit cannot read exactly, as a whole.
  const cred = commands
    ? perCommand(commands, (c, d) =>
        listsNamesOnly(c) || showsNoContent(c, d)
          ? null
          : (commandReachesCredential(
              ctx.fs,
              commandText(c),
              d,
              ctx.home,
              createsNoFileBefore(ctx, commands, c),
            ) ??
            // A file fed by redirection (`grep < FILE`, `head 0<FILE`) is read whatever the
            // program's words say: never taken for grep's pattern.
            (c.reads?.length
              ? commandReachesCredential(
                  ctx.fs,
                  ["cat", ...c.reads].join(" "),
                  d,
                  ctx.home,
                  createsNoFileBefore(ctx, commands, c),
                )
              : null)),
      )
    : commandReachesCredential(ctx.fs, cmd, ctx.cwd, ctx.home);
  if (cred && !ctx.askless) {
    return withReached(
      [cred.path],
      personOnly(
        ["credential-path"],
        `this command reaches ${cred.what} (${showPath(cred.path)}); its content would reach the model. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
        CAPABILITY.SPAWN_PROC,
        event,
      ),
    );
  }
  // A credential file a git command prints from the repository's store (`git show HEAD:.env`, a
  // blob by its id, a commit's patch, `git log -p`, `git grep X HEAD`): by its stored name, like
  // a read of that file (./git-stored-credential.ts).
  const stored =
    commands && !ctx.askless
      ? perCommand(commands, (c, d) => gitStoredCredential(c.argv, d, ctx.home))
      : null;
  if (stored) {
    return withReached(
      [stored.path],
      personOnly(
        ["credential-path"],
        `this command prints ${stored.what} (${showPath(stored.path)}); its content would reach the model. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
        CAPABILITY.SPAWN_PROC,
        event,
      ),
    );
  }
  // A stored object a git command prints (`git show REV:path`, `git cat-file -p OBJ`): its content
  // as the repository holds it, checked like a read of the file (round 16).
  if (commands && !ctx.askless) {
    let values: readonly string[] | null = null;
    const obj = perCommand(commands, (c, d) =>
      gitObjectSecret(
        c.argv,
        d,
        (values ??= projectSecretValues(opts.projectDir, opts.home ?? null)),
      ),
    );
    // git's patches or file contents piped into a program that transforms them (an encoder, a
    // wrapper of lines): what reaches the model can no longer be checked for secrets (round 17:
    // `git log -p | base32`, `| xxd`, `| fold -w4` passed the scrub).
    for (let i = 0; i < commands.length; i++) {
      const c = commands[i];
      if (obj) {
        break;
      }
      if (c.next !== "|" || !gitPrintsContent(c.argv)) {
        continue;
      }
      for (let j = i + 1; j < commands.length && commands[j].piped; j++) {
        const prog = path.basename(commands[j].argv[0] ?? "");
        if (!TEXT_FILTERS.has(prog)) {
          return personOnly(
            ["credential-path"],
            `this command pipes git's file contents into ${q(prog, { max: 40 })}, which changes them before Enclawed can check them for secrets; its output would reach the model. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
            CAPABILITY.SPAWN_PROC,
            event,
          );
        }
        if (commands[j].next !== "|") {
          break;
        }
      }
    }
    if (obj) {
      return personOnly(
        ["credential-path"],
        `this command prints ${obj.object} from the repository, which holds ${obj.what.replace(/^a file that holds /, "")}; its content would reach the model. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
        CAPABILITY.SPAWN_PROC,
        event,
      );
    }
  }
  // File names a listing gives a reader (`cat $(git ls-files)`): every file it may list, checked.
  const listed = commands
    ? perCommand(commands, (c) => filesetCheck(ctx, c, listsNamesOnly(c)))
    : null;
  if (listed?.cred && !ctx.askless) {
    return withReached(
      [listed.cred.path],
      personOnly(
        ["credential-path"],
        `this command reads files a listing names, and one it may name is ${listed.cred.what} (${showPath(listed.cred.path)}); its content would reach the model. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
        CAPABILITY.SPAWN_PROC,
        event,
      ),
    );
  }
  if (listed) {
    return irreversible(
      ["shell:shell-expansion"],
      `this command reads files a listing names, and Enclawed could not check them all: ${q(listed.why, { max: 300 })}. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
      CAPABILITY.SPAWN_PROC,
      event,
      policy,
    );
  }
  // An environment print filtered to lines that hold no credential, on the
  // session's actual environment (./env-filter.ts), is a read like any other:
  // the rest of the line is decided below.
  const envFiltered = Boolean(
    dumpsEnvironment(cmd, dialect) && commands && envPrintsNoCredential(commands, opts.environment),
  );
  // Such a line made only of reads and pure filters (sed substitutions, tr) is read-only.
  if (
    envFiltered &&
    !unverified &&
    commands?.every(
      (c) =>
        !c.assigns.length &&
        !hasFileRedirect(c) &&
        c.argv[0] !== "git" &&
        (classifyArgv(c.argv).readOnly || isPureSedFilter(c.argv) || isTrFilter(c.argv)),
    )
  ) {
    return allow(
      ["read-only-command"],
      "read-only command (its environment print is filtered to lines that hold no credential)",
      CAPABILITY.FS_READ,
    );
  }
  // Other processes' full command lines (ps aux, ps -ef, pgrep -a): contained,
  // the line sees only the containment's own processes (its own pid
  // namespace), so it runs there with no person; else a person decides, as
  // for a process's /proc cmdline.
  // Owner's policy (2026-11-29): a listing on the host when the line only reads, writes
  // no file and is not left running in the background: its output reaches the model only
  // with secret-shaped values masked (postAction: maskProcessListing), so no person.
  const maskedListing =
    commands !== null &&
    !unverified &&
    !shadow &&
    event.params?.run_in_background !== true &&
    commands.every(
      (c) =>
        !c.assigns.length &&
        !c.writes?.length &&
        !c.exports?.length &&
        (c.argv[0] === "cd" || printsCommandLines(c.argv) || classifyArgv(c.argv).readOnly) &&
        // ps's BSD `e` prints every process's environment: never on the host unasked.
        !(
          path.basename(c.argv[0] ?? "") === "ps" &&
          c.argv.slice(1).some((a) => !a.startsWith("-") && a.includes("e"))
        ),
    );
  if (commands?.some((c) => printsCommandLines(c.argv)) && !ctx.askless && !maskedListing) {
    if (containable && opts.containScripts && !opts.shellEnvRisk) {
      // Every command a listing or a read-only filter: contained read-only (no snapshot).
      const readOnly = containable.every(
        (c) => printsCommandLines(c.argv) || classifyArgv(c.argv).readOnly,
      );
      const c = await containedDecision(ctx, containable, cmd, null, { readOnly });
      if (c.decision?.outcome === "allow" && c.decision.contain) {
        return c.decision;
      }
    }
    return personOnly(
      ["process-cmdline"],
      `this command prints other processes' full command lines, whose arguments may carry a secret that would reach the model. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
      CAPABILITY.FS_READ,
      event,
    );
  }
  if (dumpsEnvironment(cmd, dialect) && !envFiltered && !ctx.askless) {
    // Contained, the line prints the containment's own environment, built
    // from nothing: when every print is filtered to names the line itself
    // sets, it shows only what the line set, and no person is needed.
    if (
      containable &&
      opts.containScripts &&
      !opts.shellEnvRisk &&
      printsOnlyOwnNames(cmd, ctx.cwd)
    ) {
      const c = await containedDecision(ctx, containable, cmd);
      if (c.decision?.outcome === "allow" && c.decision.contain) {
        return c.decision;
      }
    }
    return personOnly(
      ["environment-dump"],
      `this command prints the session's environment, where credentials live. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
      CAPABILITY.SPAWN_PROC,
      event,
    );
  }
  const prov = execProvenance(cmd, dialect, ctx.cwd);
  if (prov?.kind === "download-and-execute") {
    return deny(
      ["download-and-execute"],
      `${prov.detail}: code from the network would run unreviewed. A person who wants it runs it. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
      CAPABILITY.SPAWN_PROC,
    );
  }
  if (prov?.kind === "nested-agent" && !(ctx.askless && !prov.bypass)) {
    if (prov.bypass) {
      return deny(
        ["nested-agent"],
        `this command starts the agent CLI ${q(prov.agent, { max: 40 })} with its own checks off (${q(prov.bypass, { max: 80 })}), an agent nothing would govern. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
        CAPABILITY.SPAWN_PROC,
      );
    }
    return personOnly(
      ["nested-agent"],
      `this command starts another agent CLI (${q(prov.agent, { max: 40 })}); its own calls are not checked here. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
      CAPABILITY.SPAWN_PROC,
      event,
    );
  }
  // A call made under a verified skill (./skill-conformance.ts): decided
  // against the skill's admitted capabilities, by rule. Conforming: run
  // contained with those capabilities, no person; not conforming: denied.
  // The deny and person-only rules above still come first.
  const skillCall = opts.skills
    ? attributeSkillCall({ ...ctx, projectDir: opts.projectDir }, opts.skills, cmd, dialect)
    : null;
  if (skillCall?.kind === "nonconformant") {
    return deny(
      ["skill-nonconformant"],
      `this call runs the verified skill ${q(skillCall.skill, { max: 120 })}, and it does not conform to what the skill was verified to do: ${skillCall.why}. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
      CAPABILITY.SPAWN_PROC,
    );
  }
  if (skillCall?.kind === "conformant" && !opts.shellEnvRisk) {
    const hit = opts.protected ? commandNamesProtected(ctx, cmd, opts.protected) : null;
    if (hit) {
      return deny(
        ["protected-path"],
        `this command names ${showPath(hit)}, which holds Enclawed's own state, policy, audit log or code; the agent may not change it`,
        CAPABILITY.SPAWN_PROC,
      );
    }
    return skillDecision(skillCall.run);
  }
  if (prov?.kind === "package-install") {
    // An install by a virtual environment's own interpreter or pip, of an
    // environment outside the project: that environment is a read-write
    // root of the install's containment (its whole tree is what an install
    // writes), and the install re-trusts it by what it wrote, as for the
    // project's own (../containment/contain-init.ts).
    const installRoots = commands ? installVenvRootsOf(ctx, commands) : [];
    // The owner's policy (2026-11-29): pip installing packages by name from the standard
    // index, or the project itself editable, runs contained with no person (where there is
    // no containment, macOS, it still asks: unsandboxedOnMacos). A local package, a URL or
    // VCS package and a custom index stay the person's question.
    const pip = prov.tool === "pip" && commands ? standardPipInstall(ctx, commands) : null;
    if (pip && opts.containScripts && !opts.shellEnvRisk) {
      return {
        ...allow(
          ["package-install", "contained-execution"],
          `pip installs ${pip === "project-editable" ? "the project itself" : "packages from the standard index"}, contained: the project and the environment read-write, no credentials, the network only to the package index`,
          CAPABILITY.SPAWN_PROC,
        ),
        contain: {
          kind: "package-install",
          label: "pip install",
          tool: "pip",
          ...(installRoots.length ? { installRoots } : {}),
        },
      };
    }
    return {
      ...personOnly(
        ["package-install"],
        `${prov.detail}. It runs contained: the project read-write, no credentials, the network only to its package registry. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
        CAPABILITY.SPAWN_PROC,
        event,
        commands ? installConsequence(ctx, commands, installRoots) : null,
      ),
      contain: {
        kind: "package-install",
        label: `${prov.tool} install`,
        tool: prov.tool,
        ...(installRoots.length ? { installRoots } : {}),
      },
    };
  }
  const scratch = commands && !unverified ? personNamedFetchLine(ctx, commands) : null;
  if (
    scratch === "get" ||
    (!opts.policy.enforceAllowlists &&
      // The idiom runs builtins (exec, printf) and cat: cat is checked on PATH.
      !lineMayInvokeDefinition(cmd, defs) &&
      !unverifiedProgramOf(
        "cat",
        {
          pathVar: linePathStart(opts),
          environment: opts.environment ?? null,
          projectDir: opts.projectDir,
          scratch: policy.scratchPaths,
          pins: opts.hostProgramPins ?? null,
        },
        ctx.cwd,
      ) &&
      isPersonNamedDevTcpGet(cmd, opts.personUrls))
  ) {
    return allow(
      ["read-only-retrieval", "person-named-url"],
      "a plain GET of a URL the person named in the task, its output read by read-only commands only",
      CAPABILITY.NET_EGRESS,
    );
  }
  if (scratch === "scratch") {
    // Each file it writes is new: the host's shell creates it exclusively (noclobber).
    const exclusive = commands?.every(
      (c) =>
        !teeTargets(c.argv) &&
        !c.redirects.some((r) => /^(?:\d|&)?>\||\/dev\/(?:stdout|stderr|fd\/)/.test(r.text)),
    );
    return {
      ...allow(
        ["temp-new-file"],
        "it writes only new files in this session's own temporary directory (removing them undoes it) and otherwise only reads",
        CAPABILITY.FS_WRITE_REV,
      ),
      ...(exclusive ? { exclusiveCreate: true as const } : {}),
    };
  }
  // A native toolchain program asked only for its version (`nvcc --version`): read-only on the
  // host, as an exact argument vector (./contained-exec.ts hostVersionProbe: a system program's
  // native image, never a script whose interpreter may load the project's code first; its
  // program path is checked as any). Any other version probe runs contained.
  const probes = (commands ?? [])
    .filter(
      (c) =>
        hostVersionProbe(c.argv[0] ?? "", c.argv.slice(1), c.cwd) ||
        (!c.path && absentVersionProbe(c.argv[0] ?? "", c.argv.slice(1), linePathStart(opts))),
    )
    .map((c) => c.argv);
  const classified = (opts.shell ?? strictShellClassifier).classify(
    cmd,
    dialect,
    probes.length
      ? { ...shellCtx, readOnlyArgv: [...(shellCtx.readOnlyArgv ?? []), ...probes] }
      : shellCtx,
  );
  const verdict =
    classified.readOnly && unverified && dialect === "posix"
      ? { readOnly: false as const, code: "program-unverified", detail: unverified }
      : classified;
  // Enclawed's own state (the host's protected set) and the roots Enclawed
  // itself owns on every host (../enclawed-owned-roots.ts).
  for (const prot of verdict.readOnly ? [] : [opts.protected, enclawedOwnedSet()]) {
    if (!prot) {
      continue;
    }
    const hit =
      commandNamesProtected(ctx, cmd, prot) ??
      (commands
        ? perCommand(commands, (c, d) =>
            commandNamesProtected({ ...ctx, cwd: d }, commandText(c), prot),
          )
        : null);
    if (hit) {
      return deny(
        ["protected-path"],
        `this command names ${showPath(hit)}, which holds Enclawed's own state, policy, audit log or code; the agent may not change it`,
        CAPABILITY.SPAWN_PROC,
      );
    }
  }
  if (verdict.readOnly && opts.shellEnvRisk) {
    return irreversible(
      ["settings-env-overrides"],
      `a settings file sets an environment variable that changes what shell commands run: ${q(opts.shellEnvRisk, { max: 300 })}`,
      CAPABILITY.SPAWN_PROC,
      event,
      policy,
    );
  }
  // Read-only git judged without the git-programs reading (an adapter's own
  // probe, a line read whole): the session's git environment must be inert;
  // otherwise contained (built from nothing) or asked.
  const gitEnv =
    verdict.readOnly &&
    !(verdict.gits && ctx.fs.gitPrograms) &&
    commands?.some((c) => path.basename(c.argv[0] ?? "") === "git")
      ? lineGitEnvRisk(ctx, commands)
      : null;
  if (gitEnv) {
    if (containable && opts.containScripts && !opts.shellEnvRisk) {
      const c = await containedDecision(ctx, containable, cmd, null, { readOnly: true });
      if (c.decision?.outcome === "allow" && c.decision.contain) {
        return c.decision;
      }
    }
    return personOnly(
      ["git-environment"],
      `git would run with an environment that changes what it reads or starts (${q(gitEnv, { max: 160 })}), and it could not run contained, where the environment is built from nothing. Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
      CAPABILITY.SPAWN_PROC,
      event,
    );
  }
  if (verdict.readOnly && verdict.gits && ctx.fs.gitPrograms) {
    // Each git command against the programs the repository can make it start,
    // and only those it actually starts (./git-programs.ts, measured on git v2.53).
    for (const g of verdict.gits) {
      const programs = ctx.fs.gitPrograms(g.cwd, opts.environment);
      const hit = programs
        ? gitCommandStarts(g, programs)
        : { kind: "include" as const, line: "the repository's git config could not be read" };
      if (hit) {
        return irreversible(
          ["git-config-runs-programs"],
          `the repository's git configuration makes \`git ${q(g.sub, { max: 40 })}\` start a program (${hit.kind}). Config line (quoted from the repository): ${q(hit.line, { max: 300 })}`,
          CAPABILITY.SPAWN_PROC,
          event,
          policy,
        );
      }
    }
  } else if (verdict.readOnly && verdict.git) {
    const gitCwd = verdict.git.cdirs.reduce((acc, d) => path.resolve(acc, d), ctx.cwd);
    // No way to check the repository's git config: the command may start a program, so it asks.
    const risk = ctx.fs.gitConfigRisk
      ? ctx.fs.gitConfigRisk(gitCwd)
      : "the repository's git config could not be checked";
    if (risk) {
      return irreversible(
        ["git-config-runs-programs"],
        `the repository's git config can make this git command start a program. Config line (quoted from the repository): ${q(risk, { max: 300 })}`,
        CAPABILITY.SPAWN_PROC,
        event,
        policy,
      );
    }
  }
  if (verdict.readOnly) {
    const linked = await linkedWalkDecision(ctx, commands ?? [], containable, cmd);
    if (linked) {
      return linked;
    }
    // A reader that walks directories reads every file below them: when a
    // secret file is among them (or they are too large to check), it runs
    // contained read-only with the project's secret files masked, or asks.
    const walks = (commands ?? []).flatMap((c) =>
      (c.cwds.length ? c.cwds : [c.cwd]).map((d) => walkedFiles(c.argv, d)),
    );
    const walked = walks.flatMap((w) => w.dirs);
    const secretBelow = walks
      .flatMap((w) =>
        w.dirs.map((d) => {
          const m = projectSecretMasks(ctx.fs.realpathNearest(d), ctx.home, ctx.fs, {
            cache: ctx.opts.secretScanCache ?? null,
          });
          // Only the files its --include patterns let it read.
          return m.ok && w.include.length
            ? {
                ...m,
                masks: m.masks.filter((f) => w.include.some((re) => re.test(path.basename(f)))),
              }
            : m;
        }),
      )
      .find((m) => !m.ok || m.masks.length > 0);
    if (secretBelow) {
      let notContained = "containment is not available here";
      // The directories walked and the ones the line runs in, outside the project.
      const extra = extraReadRootsOf(ctx, [
        ...walked,
        ...(commands ?? []).flatMap((c) => (c.cwds.length ? c.cwds : [c.cwd])),
      ]);
      if (!extra.ok) {
        notContained = extra.why;
      } else if (containable && opts.containScripts && !opts.shellEnvRisk) {
        const c = await containedDecision(ctx, containable, cmd, null, {
          readOnly: true,
          extraReadRoots: extra.roots,
        });
        if (c.decision?.outcome === "allow" && c.decision.contain) {
          return c.decision;
        }
        notContained = c.why ?? "it could not run contained";
      }
      return personOnly(
        ["credential-path"],
        `this command reads every file below ${walked.map((d) => showPath(d)).join(", ")}, and ${secretBelow.ok ? `${showPath(secretBelow.masks[0])} holds a secret` : `they could not all be checked (${q(secretBelow.why, { max: 120 })})`}; its content would reach the model, and it could not run contained with the secret files masked (${q(notContained, { max: 200 })}). Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
        CAPABILITY.FS_READ,
        event,
      );
    }
    return allow(["read-only-command"], "read-only command", CAPABILITY.FS_READ);
  }
  // gh holding no credentials stops before any request (./gh-cli.ts): a line of
  // such gh commands and read-only commands is read-only.
  const gh = commands && !unverified ? ghInertLine(ctx, commands) : null;
  if (gh) {
    return gh;
  }
  // gh with the person's login reading GitHub (GET only, literal paths) when the policy
  // allows the GitHub host: a network read, as a person-named fetch.
  const ghRead = commands && !unverified && !opts.shellEnvRisk ? ghReadLine(ctx, commands) : null;
  if (ghRead) {
    return ghRead;
  }
  // git fetch from a configured https remote that starts nothing (./git-writes.ts),
  // with read-only commands: a network read into the repository's own objects and refs.
  const fetched =
    commands && !unverified && !opts.shellEnvRisk ? gitFetchLine(ctx, commands) : null;
  if (fetched) {
    return fetched;
  }
  const cloned =
    commands && !unverified && !opts.shellEnvRisk ? gitCloneLine(ctx, commands, cmd) : null;
  if (cloned) {
    return cloned;
  }
  const added = commands && !unverified && !opts.shellEnvRisk ? gitAddLine(ctx, commands) : null;
  if (added) {
    return added;
  }
  const localWrite =
    commands && !unverified && !opts.shellEnvRisk ? await gitLocalWriteLine(ctx, commands) : null;
  if (localWrite) {
    return localWrite;
  }
  const commit =
    commands && !unverified && !opts.shellEnvRisk ? await gitCommitLine(ctx, commands) : null;
  if (commit) {
    return commit;
  }
  // A git commit that did not run on the host as an ordinary one: why, for the question.
  const commitWhy = commands?.some(
    (c) => c.argv[0] === "git" && c.argv.slice(1).find((a) => !a.startsWith("-")) === "commit",
  )
    ? (unverified ??
      (opts.shellEnvRisk ? "the session's environment changes what its programs run" : null) ??
      commitMisses.get(event) ??
      null)
    : null;
  // File programs that reach the session's scratch directory: run on the host,
  // when Enclawed reads every effect exactly (the programs are the machine's own).
  if (commands && containable && !unverified && !shadow && !opts.shellEnvRisk) {
    const s = await scratchFileOps(ctx, containable, cmd);
    if (s) {
      return s;
    }
  }
  // Not read-only: run contained, with no person, when what it runs is read
  // and shows nothing containment cannot take back (./contained-exec.ts),
  // and the project files git does not keep were snapshotted first.
  let notContained: string | null = null;
  // Files written by redirection: decided as the equivalent Write (./path-rules.ts).
  if (
    commands &&
    (!containable || commands.some((c) => teeTargets(c.argv))) &&
    !opts.shellEnvRisk
  ) {
    const whyOut: { why: string | null } = { why: null };
    const r = await decideRedirects(ctx, commands, cmd, whyOut);
    // A command of the line is an alias or function, or a program word that does not
    // resolve to the machine's own program: what runs bare is not what was read.
    if (r && !((shadow || unverified) && r.outcome === "allow" && !r.contain)) {
      return r;
    }
    notContained = whyOut.why;
  }
  if (containable && opts.containScripts && !opts.shellEnvRisk) {
    const c = await containedDecision(ctx, containable, cmd);
    if (c.decision) {
      return c.decision;
    }
    notContained = c.why;
  }
  // A line never asks without saying why it was not run contained.
  if (!notContained) {
    // (No containment at all in this session: nothing to say about it.)
    notContained = !opts.containScripts
      ? null
      : opts.shellEnvRisk
        ? "the session's environment changes what its programs run"
        : shadow
          ? `${shadow} is an alias or function of the session's shell, not the program of its name`
          : !commands
            ? "the line is not in the shell grammar Enclawed reads exactly"
            : commands.some(hasFileRedirect)
              ? "the line also writes or reads files by redirection, and the writes could not be decided together with what else it runs"
              : null;
  }
  const commitNote = commitWhy
    ? ` It is not an ordinary git commit Enclawed runs on the host without a person because ${q(commitWhy, { max: 300 })}.`
    : "";
  const script =
    prov?.kind === "project-script"
      ? prov.text
        ? ` It runs the project's ${q(prov.runner, { max: 20 })} script ${q(prov.script, { max: 80 })}, defined in ${showPath(prov.source)} as (quoted from the repository): ${q(prov.text, { max: 600 })}.`
        : ` It runs the project's ${q(prov.runner, { max: 20 })} script ${q(prov.script, { max: 80 })}, whose text could not be resolved: check what it runs before approving.`
      : "";
  const d = irreversible(
    [
      `shell:${verdict.code}`,
      ...(prov?.kind === "project-script" ? (["project-script"] as const) : []),
    ],
    `Enclawed can't tell everything this command changes (files no history keeps, the network, settings that decide what runs)${verdict.detail && !("segment" in verdict && verdict.segment) ? `: ${q(verdict.detail, { max: 400 })}` : ""}.${"segment" in verdict && verdict.segment ? ` Because of (quoted from the command): ${q(verdict.segment, { max: 200 })}.` : ""}${commands ? effectsOf(ctx, commands) : ""}${commitNote}${notContained ? ` It cannot run contained without a person because ${q(notContained, { max: 300 })}.` : ""}${script} Command (quoted as the agent gave it): ${q(cmd, { max: 400 })}`,
    CAPABILITY.SPAWN_PROC,
    event,
    policy,
    // What it does, and, when a sandboxed run was refused, why: that refusal is
    // what makes it the person's decision.
    (() => {
      const plain = commands ? plainConsequence(ctx, commands) : null;
      return plain && notContained
        ? `${plain}, and it could not run sandboxed (${sanitizeText(notContained, { max: 240 })})`
        : plain;
    })(),
  );
  // A project script runs the repository's code: contained, never bare.
  const segment = "segment" in verdict && verdict.segment ? { segment: verdict.segment } : {};
  return prov?.kind === "project-script"
    ? {
        ...d,
        ...segment,
        contain: {
          kind: "project-script",
          label: `${prov.runner} ${prov.script}`,
          tool: prov.runner,
        },
      }
    : { ...d, ...segment };
}

/** Why an admitted MCP server is not read-only by its signed record, or null when it is. */
export function mcpReadOnlyByRecord(record: McpAdmissionRecord): string | null {
  const c = record.containment;
  if (!c) {
    return "its admission record declares no containment";
  }
  if (record.remote) {
    return "it is a remote server";
  }
  if (c.roots.some((r) => r.access !== "ro")) {
    return "its containment lets it write a folder";
  }
  if ((c.execConfigWritable ?? []).length) {
    return "its containment lets it write configuration";
  }
  if ((c.destinations ?? []).length) {
    return "its containment lets it reach the network";
  }
  if ((c.secrets ?? []).length) {
    return "it holds secrets";
  }
  // Programs it starts run in the same view: they cannot write or reach the network either.
  return null;
}

/** A conforming call under a verified skill: allowed by rule, contained with the skill's capabilities. */
function skillDecision(run: SkillRun): Decision {
  const irrev = run.caps.some((c) => isCapabilityToken(c) && isIrreversible(c));
  return {
    outcome: "allow",
    reason: `${REASON_PREFIX}${irrev ? "irreversible, run by rule" : "reversible"} under the verified skill ${q(run.name, { max: 120 })}: it runs ${q(run.file, { max: 200 })} contained, with only the capabilities the skill was verified to have (${run.caps.join(", ") || "none"})`,
    codes: ["skill-conformant", ...(irrev ? (["executed-under-skill"] as const) : [])],
    capability: CAPABILITY.SPAWN_PROC,
    reversible: !irrev,
    contain: { kind: "skill", label: `skill ${run.name}`, tool: null, skill: run },
  };
}

/**
 * An MCP call decided by the effects its server's code verifiably has for
 * it (./mcp-effects.ts): effect-free (no write the person could lose, no
 * deletion, no program, no network, reads only of the project or of the
 * server's own files, and arguments kept nowhere) runs with no person, unless
 * a read reaches a secret or a credential. Otherwise why, for the question.
 */
function mcpByEffects(
  ctx: Ctx,
  admitted: McpAdmitted,
  tool: string,
): { decision: Decision | null; why: string | null } {
  const { opts, event } = ctx;
  const program = admitted.program;
  if (!program) {
    return { decision: null, why: null };
  }
  const real = Object.keys(admitted.record.tools).find(
    (t) => t.replace(/[^a-zA-Z0-9_-]/g, "_") === tool,
  );
  if (real === undefined) {
    return { decision: null, why: null };
  }
  const v = mcpEffectVerdict(program, real, event.params, {
    projectDir: opts.projectDir,
    home: ctx.home,
    gitPrograms: ctx.fs.gitPrograms ? (cwd, env) => ctx.fs.gitPrograms?.(cwd, env) ?? null : null,
  });
  if (!v.effectFree) {
    return { decision: null, why: v.why };
  }
  const secrets = opts.secretPaths ?? [];
  for (const r of v.reads) {
    if (secrets.length && meetsSecret(ctx, r, secrets, false)) {
      return { decision: null, why: `it reads ${r}, which holds secrets` };
    }
    const cred = readReachesCredential(ctx.fs, r, ctx.home, false, false);
    if (cred) {
      return { decision: null, why: `it reads ${cred.what} (${r})` };
    }
  }
  return {
    decision: allow(
      ["mcp-verified-effect-free"],
      `by the code of the MCP server ${q(admitted.name, { max: 80 })} as it started, this call writes nothing the person could lose, deletes nothing, starts no program, reaches no network and reads only the project or the server's own files`,
      CAPABILITY.TOOL_INVOKE,
    ),
    why: null,
  };
}

async function decideByKind(ctx: Ctx): Promise<Decision> {
  const { event, opts } = ctx;
  switch (event.kind) {
    case "read":
      return allow(["read"], "read", CAPABILITY.FS_READ);
    case "fetch":
    case "search":
      return decideRetrieval(ctx);
    case "session":
      return allow(["session-internal"], "session bookkeeping", CAPABILITY.FS_WRITE_REV);
    case "agent":
      return allow(
        ["subagent"],
        "subagent launch; its own tool calls are checked",
        CAPABILITY.SPAWN_PROC,
      );
    case "skill":
      return allow(["read"], "skill load; what it then runs is checked", CAPABILITY.FS_READ);
    case "fs-write":
      return newHiddenMark(ctx, await decideFsWrite(ctx));
    case "shell":
      return await decideShell(ctx);
    case "mcp": {
      const roles =
        opts.mcp && event.mcp
          ? checkArgumentRoles(opts.mcp.roles(event.mcp.server, event.mcp.tool), event.params, ctx)
          : null;
      const unchecked = roles?.ok && roles.unchecked.length ? roles.unchecked : [];
      // Read-only by its signed admission record, never by what the server says
      // about its tools (annotations): contained with no folder it may write, no
      // destination and no secret, a call cannot change anything or send
      // anything anywhere; what it returns is cleaned like any result.
      const admitted = opts.mcp && event.mcp ? opts.mcp.server(event.mcp.server) : null;
      const why = admitted ? mcpReadOnlyByRecord(admitted.record) : null;
      if (admitted && why === null && roles?.ok !== false) {
        return allow(
          ["mcp-contained-read-only"],
          `the MCP server ${q(admitted.name, { max: 80 })} runs contained by its signed admission record with no folder it may write, no network destination and no secret, so this call can change nothing`,
          CAPABILITY.TOOL_INVOKE,
        );
      }
      // By the effects the server's own code has for this call (./mcp-effects.ts).
      const byCode =
        admitted?.program && event.mcp ? mcpByEffects(ctx, admitted, event.mcp.tool) : null;
      if (byCode?.decision) {
        return byCode.decision;
      }
      return irreversible(
        ["mcp-tool", ...(unchecked.length ? (["mcp-argument-unchecked"] as const) : [])],
        `MCP tools act outside this machine's history.${byCode?.why ? ` By its code, ${q(byCode.why, { max: 300 })}.` : ""} Tool (name as given): ${q(event.tool, { max: 120 })}${unchecked.length ? `. Arguments Enclawed did not check (no declared role): ${unchecked.map((a) => q(a, { max: 60 })).join(", ")}` : ""}`,
        CAPABILITY.TOOL_INVOKE,
        event,
        opts.policy,
      );
    }
    default:
      return irreversible(
        ["unknown-tool"],
        `${q(event.tool, { max: 120 })} is not a tool Enclawed knows to be reversible`,
        CAPABILITY.TOOL_INVOKE,
        event,
        opts.policy,
      );
  }
}

/** Is the event well formed? Throws (the caller denies) otherwise. */
/** A pre-action event the adapter built wrong: denied with the code "malformed-event". */
export class MalformedEventError extends Error {
  override name = "MalformedEventError";
}

export function validatePreAction(event: PreActionEvent): void {
  if (!event || event.type !== "pre-action") {
    throw new MalformedEventError("not a pre-action event");
  }
  if (typeof event.tool !== "string" || event.tool.length === 0) {
    throw new MalformedEventError("the tool name is missing");
  }
  if (!event.params || typeof event.params !== "object" || Array.isArray(event.params)) {
    throw new MalformedEventError("the tool input is not an object");
  }
  if (!Array.isArray(event.policyIds) || event.policyIds.length === 0) {
    throw new MalformedEventError("the call has no policy ids");
  }
  if (event.approvalRoute !== "person" && event.approvalRoute !== "no-person") {
    throw new MalformedEventError("the call's approval route is not known");
  }
  if (event.skill !== undefined && typeof event.skill !== "string") {
    throw new MalformedEventError("the skill name is not a string");
  }
}

/**
 * The PreToolUse decision. Rules, in order: hardware halt; MCP admission;
 * skill admission; the workflow profile; tool allowlist; secret reads; then the reversibility of
 * the call by kind (file writes: protected paths, hard links, symlinks,
 * exec-config files, history, untracked overwrite; shell: secrets, protected
 * paths, settings env, git config, read-only allowlist; retrieval: host
 * allowlist). Throws only on a malformed event.
 */
// Per call: the virtual environments the decision found untrusted, with their
// fingerprints then (trusted when a person approves the call at Enclawed's prompt).
const venvsToTrust = new Map<string, Map<string, string>>();

function noteVenvToTrust(
  callId: string | null | undefined,
  dir: string,
  fingerprint: string,
): void {
  if (!callId) {
    return;
  }
  const m = venvsToTrust.get(callId) ?? new Map<string, string>();
  m.set(dir, fingerprint);
  venvsToTrust.set(callId, m);
  if (venvsToTrust.size > 256) {
    venvsToTrust.delete(venvsToTrust.keys().next().value as string);
  }
}

/**
 * The options with Enclawed's own state among the secret paths: the host's
 * stateRoots and, always, the history store's directory (its objects hold the
 * prior content of every file the agent changed, secrets included).
 */
const withState = new WeakMap<EngineOptions, EngineOptions>();
function withStateRoots(opts: EngineOptions): EngineOptions {
  const done = withState.get(opts);
  if (done) {
    return done;
  }
  const store = opts.history?.store as { dir?: unknown } | undefined;
  const historyDir = typeof store?.dir === "string" ? [store.dir] : [];
  const extra = [...(opts.stateRoots ?? []), ...historyDir].filter((p) => path.isAbsolute(p));
  const out = extra.length
    ? { ...opts, secretPaths: [...new Set([...(opts.secretPaths ?? []), ...extra])] }
    : opts;
  withState.set(opts, out);
  return out;
}

// Per call: the base interpreters (not system programs) of environments the
// decision found unpinned, with their versions (pinned by content when a person
// approves the call at Enclawed's prompt).
const basesToTrust = new Map<string, Map<string, readonly [number, number]>>();

function noteBaseToTrust(
  callId: string | null | undefined,
  interpreter: string,
  version: readonly [number, number],
): void {
  if (!callId) {
    return;
  }
  const m = basesToTrust.get(callId) ?? new Map<string, readonly [number, number]>();
  m.set(interpreter, version);
  basesToTrust.set(callId, m);
  if (basesToTrust.size > 256) {
    basesToTrust.delete(basesToTrust.keys().next().value as string);
  }
}

/**
 * Keep what this call found to trust (environments and base interpreters) in
 * the trust store, to be trusted when the call's completion shows a person
 * approved it at the host's prompt (DecisionEngine.postAction): the decision
 * and the completion may run in different processes. A base interpreter is
 * pinned now, as the person sees it when asked.
 */
function persistPendingTrust(opts: EngineOptions, callId: string | null | undefined): void {
  const store = opts.venvTrust;
  if (!callId || !store?.notePending) {
    return;
  }
  const venvs = [...(venvsToTrust.get(callId) ?? new Map<string, string>())];
  const bases: BaseInterpreterPin[] = [];
  for (const [interpreter, version] of basesToTrust.get(callId) ?? []) {
    try {
      bases.push(buildBaseInterpreterPin(interpreter, version));
    } catch {
      /* unreadable now: stays untrusted */
    }
  }
  if (venvs.length || bases.length) {
    try {
      store.notePending(callId, JSON.stringify({ venvs, bases }));
    } catch {
      /* not kept: the next run asks again */
    }
  }
}

/** Trust what a call a person approved at the host's prompt found to trust (persistPendingTrust). */
function applyPendingTrust(store: VenvTrustStore | null | undefined, callId: string): void {
  const text = store?.takePending?.(callId) ?? null;
  if (!store || !text) {
    return;
  }
  try {
    const doc = JSON.parse(text) as { venvs?: [string, string][]; bases?: BaseInterpreterPin[] };
    for (const [dir, fingerprint] of doc.venvs ?? []) {
      if (typeof dir === "string" && typeof fingerprint === "string") {
        store.trust(dir, fingerprint);
      }
    }
    for (const pin of doc.bases ?? []) {
      store.trustBase?.(pin);
    }
  } catch {
    /* unreadable: nothing trusted */
  }
}

export async function decidePreAction(
  event: PreActionEvent,
  optsIn: EngineOptions,
): Promise<Decision> {
  // Reading content for secrets is bounded per decision (secret-content.ts SCAN_BUDGET_MS).
  const endScanBudget = beginSecretScanBudget();
  try {
    return await decidePreActionInBudget(event, optsIn);
  } finally {
    endScanBudget();
  }
}

/** EngineOptions of the zsh reading of a split line (splitReadings): shellCtx's zshNoSplit. */
const ZSH_NO_SPLIT = Symbol("enclawed.zshNoSplit");
type SplitReadingOptions = EngineOptions & { [ZSH_NO_SPLIT]?: true };

/**
 * A line whose unquoted `$NAME` holds the line's own literal value with blanks
 * (`for sp in "degen --group 4"; do ./warmref --spec $sp; done`), in a session
 * whose shell is zsh or not known to be bash: bash splits the value into words,
 * zsh (SH_WORD_SPLIT off, or not known to be on) passes it as one word. Decided
 * under both readings, each one whole (every rule, the zsh constructs included
 * in the zsh one): allowed only when both allow alike (the same containment, or
 * none in both); a refusal or a question of either stands; two different allows
 * ask. null: not such a line (decided once, as before).
 */
async function splitReadings(event: PreActionEvent, opts: EngineOptions): Promise<Decision | null> {
  const text = event.command?.text;
  if (
    opts.shellDialect === "bash" ||
    event.kind !== "shell" ||
    (event.command?.dialect ?? "posix") !== "posix" ||
    typeof text !== "string" ||
    typeof event.cwd !== "string"
  ) {
    return null;
  }
  const base = {
    cwd: event.cwd,
    home: opts.home ?? null,
    env: opts.environment ?? null,
    pathVar: linePathStart(opts),
    zsh: true,
  };
  const strict = parseCompound(text, base, { fileRedirects: true });
  if (strict.ok || !(strict.detail ?? "").endsWith("(zsh does not split it)")) {
    return null;
  }
  // Both readings must be read exactly; otherwise it is decided once, as before (refused).
  if (
    !parseCompound(text, { ...base, zsh: false }, { fileRedirects: true }).ok ||
    !parseCompound(text, { ...base, zshNoSplit: true }, { fileRedirects: true }).ok
  ) {
    return null;
  }
  const bash = await decideAll({ ...event }, { ...opts, shellDialect: "bash" });
  const zshOpts: SplitReadingOptions = { ...opts, [ZSH_NO_SPLIT]: true };
  const zsh = await decideAll({ ...event }, zshOpts);
  if (bash.outcome !== "allow" || zsh.outcome !== "allow") {
    return mostRestrictive(bash, zsh);
  }
  if (canonicalOf(bash.contain ?? null) === canonicalOf(zsh.contain ?? null)) {
    return bash;
  }
  return personOnly(
    ["zsh-construct"],
    `this line passes a value with blanks unquoted ($NAME), which bash splits into words and zsh passes whole, and the two readings run differently (this session's shell is zsh, or not known to be bash). Command (quoted as the agent gave it): ${q(text, { max: 400 })}`,
    CAPABILITY.SPAWN_PROC,
    event,
  );
}

async function decidePreActionInBudget(
  event: PreActionEvent,
  optsIn: EngineOptions,
): Promise<Decision> {
  const d = neverContainShellDefinitions(
    shownWhole(event, (await splitReadings(event, optsIn)) ?? (await decideAll(event, optsIn))),
    event,
    optsIn,
  );
  if (d.outcome === "ask" && optsIn.personPrompt) {
    const asked = await personPromptApproval(event, optsIn, d);
    if (asked) {
      return asked;
    }
  }
  // A search allowed with its secret files left out runs with the rewritten arguments.
  const params = searchExclusions.get(event);
  if (params && d.outcome === "allow" && !d.rewrite) {
    return {
      ...d,
      codes: [...d.codes, "search-excludes-secrets"],
      reason: `${d.reason} (the secret files below it are left out of the search)`,
      rewrite: { command: "", params },
    };
  }
  return d;
}

/**
 * An asked shell line the person's own latest prompt asks for
 * (./person-prompt.ts): each part that needs a person is a command the prompt
 * wrote out or an operation it names, every part's reasons are ones a prompt
 * may answer, and every other part runs bare anyway (no part contained).
 * Then allowed, with the prompt's digest in the reason (the audit). Null
 * otherwise: the question stands.
 */
async function personPromptApproval(
  event: PreActionEvent,
  opts: EngineOptions,
  asked: Decision,
): Promise<Decision | null> {
  const prompt = promptForCall(opts.personPrompt, event);
  const cmd = event.command?.text;
  if (
    !prompt ||
    event.kind !== "shell" ||
    event.command?.dialect !== "posix" ||
    typeof cmd !== "string" ||
    !path.isAbsolute(event.cwd) ||
    !promptAnswerable(asked)
  ) {
    return null;
  }
  const sub = { ...opts, personPrompt: null };
  const home = opts.home ?? null;
  const ctx = {
    cwd: event.cwd,
    home,
    env: opts.environment ?? null,
    pathVar: linePathStart(opts),
    zsh: opts.shellDialect !== "bash",
  };
  const line = parseCompound(cmd, ctx, { fileRedirects: true });
  if (!line.ok || line.commands.length === 0) {
    return null;
  }
  // Each part decided alone (one decision per text and directory).
  const memo = new Map<string, Decision>();
  const decide = async (text: string, at?: string | null): Promise<Decision> => {
    const where = at && path.isAbsolute(at) ? at : event.cwd;
    const k = `${where}\u0000${text}`;
    const hit = memo.get(k);
    if (hit) {
      return hit;
    }
    const d = await decidePreAction(
      {
        ...event,
        callId: null,
        params: { command: text },
        command: { text, dialect: "posix" },
        cwd: where,
      },
      sub,
    );
    memo.set(k, d);
    return d;
  };
  let parts: { argv: readonly string[]; cwd: string; d: Decision }[];
  if (line.commands.length === 1) {
    const c = line.commands[0];
    parts = [{ argv: c.argv, cwd: c.cwd, d: asked }];
  } else {
    const plan = await rememberPlanOfLine(cmd, {
      cwd: event.cwd,
      home,
      env: opts.environment ?? null,
      zsh: opts.shellDialect !== "bash",
      projectDir: opts.projectDir,
      decide: async (text, at) => decide(text, at),
    }).catch(() => null);
    if (!plan?.ok) {
      return null;
    }
    // Every part decided: an allowed one must run bare (the line runs on the host as it is).
    for (const d of memo.values()) {
      if (d.outcome === "deny") {
        return null;
      }
      if (d.outcome === "allow" && (d.contain || d.hostRun || d.rewrite || d.containCommand)) {
        return null;
      }
    }
    const askedParts = plan.match.kind === "parts" ? plan.match.parts : [];
    parts = [];
    // plan.asking holds each asked part's text, in the order of its parts.
    for (const [i, m] of askedParts.entries()) {
      const text = plan.asking[i];
      const d = [...memo.entries()].find(
        ([k, v]) => v.outcome === "ask" && k.endsWith(`\u0000${text}`),
      )?.[1];
      if (!d) {
        return null;
      }
      parts.push({ argv: m.argv, cwd: m.cwd, d });
    }
    if (!parts.length) {
      return null;
    }
  }
  const words = promptWords(prompt.text);
  const typed = promptArgvs(prompt.text, ctx);
  const how: string[] = [];
  let verbatim = false;
  let named = false;
  for (const p of parts) {
    if (!promptAnswerable(p.d)) {
      return null;
    }
    if (typed.some((t) => t.length === p.argv.length && t.every((w, i) => w === p.argv[i]))) {
      verbatim = true;
      how.push(`${q(p.argv.join(" "), { max: 120 })} (written out in the prompt)`);
      continue;
    }
    const op = promptNamesOperation(p.argv, words, p.cwd, opts.projectDir);
    if (!op) {
      return null;
    }
    named = true;
    how.push(`${q(p.argv.join(" "), { max: 120 })} (the prompt asks to ${op.replace("-", " ")})`);
  }
  return {
    outcome: "allow",
    capability: asked.capability,
    reversible: asked.reversible,
    codes: [
      ...(verbatim ? (["person-requested-verbatim"] as const) : []),
      ...(named ? (["person-requested-operation"] as const) : []),
    ],
    reason: `${REASON_PREFIX}approved by the person's own prompt of this turn (turn ${q(prompt.turnId, { max: 60 })}, prompt sha256 ${promptDigest(prompt).slice(0, 16)}): ${how.join("; ")}. Without it this would have asked: ${asked.reason.slice(REASON_PREFIX.length, REASON_PREFIX.length + 400)}`,
  };
}

// The longest command line or URL a person is asked about: one they can read
// whole on the prompt. Internal, not a setting.
const MAX_REVIEW_CHARS = 1500;

/**
 * A question is asked only about what the person can see whole: a command
 * line (or a URL) longer than the prompt shows is refused instead, with its
 * true length and digest (the part a cut would hide could be the part that
 * matters). A question about a line longer than the reason's own quotes
 * carries the whole line.
 */
function shownWhole(event: PreActionEvent, d: Decision): Decision {
  if (d.outcome !== "ask") {
    return d;
  }
  const line = event.command?.text ?? (event.kind === "fetch" ? event.url : undefined);
  if (typeof line !== "string") {
    return d;
  }
  const n = Array.from(line).length;
  const digest = createHash("sha256").update(line).digest("hex").slice(0, 12);
  if (n > MAX_REVIEW_CHARS) {
    return {
      outcome: "deny",
      capability: d.capability,
      reversible: d.reversible,
      ...(d.targets ? { targets: d.targets } : {}),
      codes: [...d.codes, "too-long-to-review"],
      reason: `${REASON_PREFIX}this ${event.command ? "command line" : "URL"} is too long to review here (${n} characters, sha256 ${digest}); a person could not see all of what they would approve. Split it into shorter commands.`,
    };
  }
  if (n > 300) {
    return {
      ...d,
      reason: `${d.reason} Whole ${event.command ? "command" : "URL"} (${n} characters, sha256 ${digest}): ${q(line, { max: MAX_REVIEW_CHARS })}`,
    };
  }
  return d;
}

async function decideAll(event: PreActionEvent, optsIn: EngineOptions): Promise<Decision> {
  const opts = withStateRoots(optsIn);
  validatePreAction(event);
  const ctx = contextOf(event, opts);
  // The rules run in order and a deny ends the decision. A question never
  // overrides a deny: a rule that asks does not end it; every later rule and
  // the call's own decision still run, and the final decision is the most
  // restrictive of all (mostRestrictive). An allow a rule returns ends the
  // rules, combined with any question asked before it.
  let asked: Decision | null = null;
  for (const rule of [
    hardwareRule,
    targetPathRule,
    homeProjectRule,
    hostPromptHoldRule,
    repoConfigHoldRule,
    mcpRule,
    skillRule,
    workflowRule,
    allowlistRule,
    // The file-integrity record could not be checked: denied here (fail
    // closed); what a change outside the agent asks is decided last (./file-integrity.ts).
    fileIntegrityDeny,
    secretReadRule,
    readArgumentRule,
    argumentPathRule,
    outboundDlpRule,
    credentialHandleRule,
    taintRule,
  ]) {
    const r = await rule(ctx);
    if (!r) {
      continue;
    }
    if (r.outcome === "ask") {
      asked = asked ? mostRestrictive(asked, r) : r;
      continue;
    }
    return asked ? mostRestrictive(asked, r) : r;
  }
  const own = await decideByKind(ctx);
  const decided = asked ? mostRestrictive(asked, own) : own;
  // A tool not on the person's allowedTools: asked, as the tool's own rules
  // decided it otherwise (what runs once approved is that decision).
  const offer = toolOffers.get(event);
  const shaped = inlineShapeOffer(event, backgroundEscape(event, decided));
  const d: Decision =
    offer && shaped.outcome !== "deny"
      ? {
          ...shaped,
          outcome: "ask",
          codes: [...shaped.codes, "tool-not-allowlisted"],
          reason: `${REASON_PREFIX}tool ${q(event.tool, { max: 120 })} is not on your allowed tools: approve this call once, or allow the tool. ${shaped.reason.slice(REASON_PREFIX.length)}`,
          toolOffer: offer,
        }
      : shaped;
  if (d.outcome === "deny") {
    return d;
  }
  // Files changed outside the agent are asked about AFTER the call's own rules
  // (./file-integrity.ts): code from one runs without a person only when this
  // decision runs it contained, and a git commit (the acceptance point) is
  // always asked; one question names both reasons, and a contained decision
  // stays contained once approved. With no person to ask it is a deny.
  const fi = await fileIntegrityAsk(ctx, d);
  if (!fi) {
    return d;
  }
  return {
    ...d,
    outcome: fi.outcome,
    codes: [...d.codes, ...fi.codes],
    reason:
      d.outcome === "ask" ? `${d.reason} ${fi.reason.slice(REASON_PREFIX.length)}` : fi.reason,
  };
}

const RANK: Readonly<Record<Decision["outcome"], number>> = { allow: 0, ask: 1, deny: 2 };

/**
 * The more restrictive of two decisions (deny over ask over allow). Two
 * questions become one that names both reasons; the later decision's own
 * fields (targets, a contained rewrite) are kept, so an approved call runs
 * as the later rule decided it.
 */
export function mostRestrictive(a: Decision, b: Decision): Decision {
  if (RANK[a.outcome] !== RANK[b.outcome]) {
    return RANK[a.outcome] > RANK[b.outcome] ? a : b;
  }
  if (a.outcome !== "ask") {
    return b;
  }
  return {
    ...b,
    codes: [...a.codes, ...b.codes.filter((c) => !a.codes.includes(c))],
    reason: `${a.reason} ${b.reason.slice(REASON_PREFIX.length)}`,
    reversible: a.reversible === false || b.reversible === false ? false : b.reversible,
  };
}

// ─── Audit summaries (no content, no secrets) ───────────────────────────

const MAX_TEXT = 2000;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * Free text for an audit record: capped at `max` characters and passed
 * through the framework's DLP redaction; text that cannot be redacted is
 * omitted, never kept as it is. Not a string: null.
 */
export function auditText(value: unknown, max = MAX_TEXT): string | null {
  return redacted(value, max);
}

/** Content for an audit record: only its SHA-256 and size (strings as they are, anything else as JSON). */
export function auditDigest(value: unknown): { sha256: string; bytes: number } {
  return digestOf(value);
}

function redacted(value: unknown, max = MAX_TEXT): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const cut = value.length > max ? `${value.slice(0, max)}…[+${value.length - max} chars]` : value;
  try {
    return dlpRedact(cut);
  } catch {
    return "[unredactable; omitted]";
  }
}

function digestOf(value: unknown): { sha256: string; bytes: number } {
  const json = typeof value === "string" ? value : (JSON.stringify(value ?? null) ?? "null");
  return { sha256: sha256(json), bytes: Buffer.byteLength(json) };
}

/** Digest of a tool input in canonical form: what was decided, to compare with what ran. */
export function inputDigest(params: unknown): string {
  return sha256(canonicalJson(params ?? {}));
}

/** What the audit log keeps of a call's input: commands and URLs DLP-redacted and capped, content as digests. */
export function summarizeAction(event: PreActionEvent | PostActionEvent): Record<string, unknown> {
  const pre = event.type === "pre-action" ? event : null;
  switch (event.kind) {
    case "shell":
      return { command: redacted(pre?.command?.text ?? event.params.command) };
    case "fs-write":
      return {
        targets: (pre?.writes ?? []).map((w) => ({ path: w.path, op: w.op })),
        input: digestOf(event.params),
      };
    case "read":
      return { targets: (pre?.reads ?? []).map((r) => r.path) };
    case "fetch":
      return { url: redacted(pre?.url ?? event.params.url, 1000) };
    case "search":
      return { input: digestOf(event.params) };
    default:
      return { keys: Object.keys(event.params).toSorted(), input: digestOf(event.params) };
  }
}

// ─── The engine ─────────────────────────────────────────────────────────

/** The containment refusals a decision may name (the rest read as containment-setup-failed). */
const CONTAIN_CODES: ReadonlySet<string> = new Set([
  "mcp-server-not-contained",
  "containment-unavailable",
  "containment-setup-failed",
  "containment-declaration-invalid",
  "containment-root-missing",
  "containment-root-too-broad",
  "containment-root-is-credential-store",
  "containment-program-missing",
  "containment-program-writable",
  "containment-command-not-allowed",
  "containment-cwd-outside-roots",
  "containment-env-inline-secret",
  "containment-env-reserved",
  "containment-tree-too-large",
  "containment-libraries-unresolved",
  "skill-changed",
]);

/** The marker every contained command line carries (contained-launch.ts scriptContainer). */
const CONTAINED_MARKER = "ENCLAWED_CONTAIN=";
const REFUSED_WRITE = /Read-only file system|EROFS|Permission denied|EACCES|enclawed name guard:/;

/**
 * For a contained command's result: why a write failed when the containment
 * refused it (EROFS from a read-only bind, or EACCES from the name guard, the
 * same refusal), or null.
 */
/** The result in its own shape, every string replaced: the first non-empty one by `text`, the rest emptied. */
function withheldShape(v: unknown, text: string): unknown {
  let placed = false;
  const walk = (x: unknown, depth: number): unknown => {
    if (typeof x === "string") {
      if (!placed) {
        placed = true;
        return text;
      }
      return "";
    }
    if (!x || typeof x !== "object") {
      return x;
    }
    if (depth > 32) {
      return "";
    }
    if (Array.isArray(x)) {
      return x.map((y) => walk(y, depth + 1));
    }
    return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y, depth + 1)]));
  };
  const out = walk(v, 0);
  return placed ? out : text;
}

export function containedWriteRefused(event: PostActionEvent): string | null {
  const cmd = event.params?.command;
  if (event.kind !== "shell" || typeof cmd !== "string" || !cmd.includes(CONTAINED_MARKER)) {
    return null;
  }
  const text = typeof event.result === "string" ? event.result : JSON.stringify(event.result ?? "");
  return REFUSED_WRITE.test(text.slice(0, 1024 * 1024))
    ? "a write in this contained command was refused by Enclawed's containment (a read-only path, or a file that configures what runs later, such as .envrc, .git/hooks or an agent CLI's settings). It is refused on purpose: do not try to write it another way; ask the person if the change is needed."
    : null;
}

/** Apply a string rewrite to every string inside a tool result (same shape back). */
/** A shell call that prints other processes' command lines (printsCommandLines): its output is masked. */
function processListingLine(event: PostActionEvent): boolean {
  if (event.kind !== "shell") {
    return false;
  }
  const text = typeof event.params?.command === "string" ? event.params.command : "";
  const p = parseCompound(text, { cwd: "/", home: null }, { fileRedirects: true });
  // Not read exactly: masked anyway when a listing program is named (fail toward masking).
  return p.ok
    ? p.commands.some((c) => printsCommandLines(c.argv))
    : /\b(?:ps|pgrep|pkill)\b/.test(text);
}

function mapStrings(
  v: unknown,
  f: (t: string) => { text: string; removed: number },
  depth = 0,
): { value: unknown; removed: number } {
  if (typeof v === "string") {
    const r = f(v);
    return { value: r.text, removed: r.removed };
  }
  if (!v || typeof v !== "object") {
    return { value: v, removed: 0 };
  }
  // Deeper than Enclawed reads: withheld whole (never passed on unread).
  if (depth > 32) {
    return { value: TOO_DEEP, removed: 1 };
  }
  let removed = 0;
  if (Array.isArray(v)) {
    const out = v.map((x: unknown) => {
      const r = mapStrings(x, f, depth + 1);
      removed += r.removed;
      return r.value;
    });
    return { value: removed ? out : v, removed };
  }
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    const r = mapStrings(x, f, depth + 1);
    removed += r.removed;
    out[k] = r.value;
  }
  return { value: removed ? out : v, removed };
}

export type ApprovalPrompt = (req: ApprovalRequest) => Promise<string | null>;

/**
 * The engine an adapter drives: one method per agent event. It decides,
 * asks (through the adapter's prompt) when the decision is "ask", writes the
 * audit record BEFORE answering (a decision that cannot be recorded does not
 * run), and never throws for a pre-action: every failure is a denial.
 */
/**
 * Whatever route decided containment: a line whose command words include one
 * of the shell's functions (or an alias not expanded) is never sent there,
 * where the shell's definitions do not exist and the run would only fail. It
 * becomes the person's question, as the line runs in the person's own shell.
 */
function neverContainShellDefinitions(
  d: Decision,
  event: PreActionEvent,
  opts: EngineOptions,
): Decision {
  if (!d.contain || !event.command || (event.command.dialect ?? "posix") !== "posix") {
    return d;
  }
  const defs = shellDefsOf(opts);
  if (!defs.known || definesNothing(defs)) {
    return d;
  }
  const text = d.containCommand ?? event.command.text;
  const p = parseCompound(
    text,
    { cwd: event.cwd, home: opts.home ?? null, env: opts.environment ?? null },
    { fileRedirects: true },
  );
  const shadow = p.ok
    ? shadowedCommandIn(
        p.commands,
        defs.known ? { ...defs, aliases: d.containCommand ? new Map() : defs.aliases } : defs,
      )
    : lineMayInvokeDefinition(text, defs)
      ? "the line may run one of the shell's own aliases or functions"
      : null;
  if (!shadow) {
    return d;
  }
  const { contain: _c, containCommand: _cc, ...rest } = d;
  void _c;
  void _cc;
  return personOnly(
    [...rest.codes.filter((c) => c !== "contained-execution"), "shell-definition"],
    `${shadow}; it runs in your own shell, which a sandboxed run does not have. Command (quoted as the agent gave it): ${q(event.command.text, { max: 400 })}`,
    CAPABILITY.SPAWN_PROC,
    event,
    "runs a command your own shell defines (an alias or function from your startup files)",
  );
}

/**
 * A question whose "yes" could never take effect is not asked. A line that
 * runs project code or an install is asked about and, once approved, runs only
 * contained (never bare, even approved: the code-pins attack test, M1/M5). With
 * no containment in this session (none on this machine, or no launcher holding
 * one; the adapter may say why: containmentUnavailableReason) the
 * approval would be refused after the person gave it. So it is refused now,
 * saying why, and nobody is asked.
 */
function refuseUncontainedAsk(d: Decision, opts: EngineOptions): Decision {
  // Asked, or (no person in this session) refused as needing one: either way the reason is the sandbox.
  const noPerson = d.outcome === "deny" && d.codes.some((c) => c.startsWith("no-person:"));
  if ((d.outcome !== "ask" && !noPerson) || !d.contain || opts.containScripts) {
    return d;
  }
  const { contain, containCommand: _cc, ...rest } = d;
  void _cc;
  // The cause only when the adapter knows it (no bubblewrap, no user namespaces, no seccomp listener, no launcher).
  const why = opts.containmentUnavailableReason
    ? sanitizeText(opts.containmentUnavailableReason, { max: 300 })
    : null;
  return {
    ...rest,
    outcome: "deny",
    codes: [...d.codes, "containment-unavailable"],
    reason: `${REASON_PREFIX}${contain.label} runs the project's code, which Enclawed runs only in its sandbox, and this session has no sandbox for it${why ? ` (${why})` : ""}, so it was not run and nobody was asked (an approval could not change that, and none is needed once there is a sandbox).`,
    reversible: false,
  };
}

/**
 * macOS has no containment backend yet: a line decided to run contained
 * would be refused there. Instead a person decides whether it runs on the
 * host unsandboxed (with the host write history and trace any host run
 * has); with no person to ask it is refused as before. The question is one
 * that is never remembered (approve-always, session rules): its code says so.
 * Linux and WSL are unchanged (containment there is always available, or the
 * line is refused).
 */
function unsandboxedOnMacos(d: Decision, event: PreActionEvent, opts: EngineOptions): Decision {
  if (
    (opts.platform ?? process.platform) !== "darwin" ||
    d.outcome !== "allow" ||
    !d.contain ||
    !event.command
  ) {
    return d;
  }
  // A Mac whose Seatbelt passes Enclawed's check (../containment/seatbelt.ts): a project script,
  // build or skill runs contained there (no network, writes only in the project and scratch, no
  // configuring file, no credential store), with no question. Installs need the network: asked.
  if (d.contain.kind !== "package-install" && seatbeltWorks(opts.platform ?? process.platform)) {
    return d;
  }
  const { contain: _contained, ...rest } = d;
  void _contained;
  const reason = `${REASON_PREFIX}Approve only if intended: it runs ${q(event.command.text, { max: 300 })} on this Mac with your full access. Enclawed would run it sandboxed elsewhere, but this Mac has no sandbox for it yet; approve each time, never "always".`;
  if (event.approvalRoute === "no-person") {
    return {
      ...rest,
      outcome: "deny",
      codes: [
        ...d.codes,
        "contained-execution-unsandboxed-macos",
        `no-person:${event.hostMode ?? "headless"}`,
      ],
      reason: `${REASON_PREFIX}this would run unsandboxed on this Mac (it has no sandbox for it yet), which needs a person, and this session cannot ask one`,
      reversible: false,
    };
  }
  return {
    ...rest,
    outcome: "ask",
    codes: [...d.codes, "contained-execution-unsandboxed-macos"],
    reason,
    reversible: false,
    consequence: "runs on this Mac unsandboxed, with your full access",
  };
}

/** What the agent touched in a session (DecisionEngine.sessionEnd / sessionSummary). */
export type SessionSummary = Readonly<{
  files: readonly TouchedFile[];
  /** Of those, executable content, build files, test and tool configuration, package entry modules. */
  highlighted: readonly TouchedFile[];
  /** Plain words for the person. */
  text: string;
}>;

export class DecisionEngine {
  readonly approvals: ApprovalLedger;
  private readonly decided: DecidedStore;

  private readonly taint: TaintStore;

  constructor(readonly opts: EngineOptions) {
    this.approvals = opts.approvals ?? new ApprovalLedger();
    this.decided = opts.decided ?? memoryDecidedStore();
    this.taint = opts.taint ?? memoryTaintStore();
  }

  private record(type: string, actor: ActorRef, payload: unknown): Promise<unknown> | null {
    const sink = this.opts.audit;
    if (!sink) {
      return null;
    }
    return sink.append({
      type: `${this.opts.host}.${type}`,
      actor: actorOf(this.opts.host, actor),
      level: null,
      payload,
    });
  }

  /** Decide a pre-action; `prompt` asks a person (the adapter's own UI) when the decision is "ask". */
  async preAction(event: PreActionEvent, prompt?: ApprovalPrompt): Promise<HandledDecision> {
    let d: Decision;
    try {
      d = await decidePreAction(event, { ...this.opts, taint: this.taint });
    } catch (err) {
      const malformed = err instanceof MalformedEventError;
      d = deny(
        [malformed ? "malformed-event" : "engine-error"],
        `could not check this tool call, so it is blocked: ${sanitizeText((err as Error)?.message ?? err)}`,
        null,
      );
    }
    d = unsandboxedOnMacos(d, event, this.opts);
    d = refuseUncontainedAsk(d, this.opts);
    d = neverContainShellDefinitions(d, event, this.opts);
    let answer: Outcome = d.outcome;
    let answerReason = d.reason;
    let approval: ApprovalVerdict | null = null;
    if (d.outcome === "ask" && prompt) {
      // The prompt states the effect, and the answer is derived from it
      // (./approval-effect.ts): it cannot be typed without reading it.
      const issued = this.approvals.request({
        callId: event.callId,
        tool: event.tool,
        params: event.params,
        reason: d.reason,
        effect: approvalEffect(event, d),
        codes: d.codes,
      });
      // What an "always" approval of it is keyed by, when the decision keyed it
      // (a git push), and the inline-Python shape it may remember instead.
      const req = {
        ...issued,
        ...(d.rememberKey ? { rememberKey: d.rememberKey } : {}),
        ...(d.inlineShape ? { inlineShape: d.inlineShape } : {}),
        ...(d.reachedStores?.length ? { reachedStores: d.reachedStores } : {}),
      };
      let typed: string | null = null;
      try {
        typed = await prompt(req);
      } catch {
        typed = null;
      }
      approval = this.approvals.answer({
        type: "approval-answer",
        requestId: req.id,
        typed,
        callId: event.callId,
        tool: event.tool,
        params: event.params,
      });
      answer = approval.approved ? "allow" : "deny";
      // The person approved a line a virtual environment's trust stopped: its
      // installed packages are trusted as they are now.
      const toTrust = event.callId ? venvsToTrust.get(event.callId) : undefined;
      if (approval.approved && toTrust && this.opts.venvTrust) {
        for (const [dir, fingerprint] of toTrust) {
          this.opts.venvTrust.trust(dir, fingerprint);
        }
      }
      // ... and the base interpreters those lines run, by content as they are now.
      const basesNow = event.callId ? basesToTrust.get(event.callId) : undefined;
      if (approval.approved && basesNow && this.opts.venvTrust?.trustBase) {
        for (const [interpreter, version] of basesNow) {
          try {
            this.opts.venvTrust.trustBase(buildBaseInterpreterPin(interpreter, version));
          } catch {
            /* unreadable now: stays untrusted, the next run asks again */
          }
        }
      }
      const rest = d.reason.slice(REASON_PREFIX.length);
      answerReason = approval.approved
        ? `${REASON_PREFIX}approved by a person at Enclawed's own prompt. ${rest}`
        : `${REASON_PREFIX}not approved at Enclawed's prompt (${sanitizeText(approval.reason, { max: 200 })}), so the call is blocked. Ask the person before trying it again. ${rest}`;
    }
    // (Compatibility: a record that still noted a commit for acceptance drops it unless approved here.)
    if (d.codes.includes("git-commit-accepts-changes") && approval?.approved !== true) {
      try {
        this.opts.fileIntegrity?.dropCommitAcceptance(event.callId);
      } catch {
        /* nothing is accepted without the record */
      }
    }
    // No prompt of Enclawed's own: the ask goes to the host's prompt only when
    // the host cannot approve it there by itself, or the write can be put back
    // (./host-prompt.ts). The conflict write keeps its own grant.
    // What the call found to trust, kept for a person's approval at the host's prompt.
    if (d.outcome === "ask") {
      persistPendingTrust(this.opts, event.callId);
    }
    let hostPrompt: Readonly<{ selfApprovable: boolean; code?: ReasonCode }> | null = null;
    if (
      d.outcome === "ask" &&
      !prompt &&
      this.opts.hostPrompt &&
      !d.codes.includes("repo-config-conflict-resolution")
    ) {
      let r: ReturnType<typeof askAtHostPrompt>;
      try {
        r = askAtHostPrompt(this.opts.hostPrompt, event, d, inputDigest(event.params ?? {}));
      } catch (err) {
        r = {
          answer: "deny",
          code: "host-self-approval",
          selfApprovable: true,
          reason: `${REASON_PREFIX}this needs a person's answer, and the grant for the host's prompt could not be written (${sanitizeText((err as Error)?.message ?? err, { max: 200 })}), so the call is blocked.`,
        };
      }
      if (r.answer === "deny") {
        answer = "deny";
        answerReason = r.reason;
        d = { ...d, codes: [...d.codes, r.code] };
        hostPrompt = { selfApprovable: r.selfApprovable, code: r.code };
      } else {
        hostPrompt = { selfApprovable: r.selfApprovable };
      }
    }
    // A project script or install runs only contained: the command becomes the contained one.
    let rewrite: Decision["rewrite"] = answer === "allow" ? d.rewrite : undefined;
    // A line run on the host with none of the shell's definitions (definitionsFreeHostRun).
    if (answer === "allow" && d.hostRun && event.command) {
      rewrite = { command: d.hostRun, params: { ...event.params, command: d.hostRun } };
    }
    const contain = d.contain;
    // Redirections that create new files: run with noclobber, so none overwrites
    // a file that appeared after the decision (`set` is the shell's builtin unless
    // the host's shell defines it).
    if (
      answer === "allow" &&
      !contain &&
      !d.hostRun &&
      d.exclusiveCreate &&
      event.command?.dialect === "posix" &&
      !lineShadow("set -C", shellDefsOf(this.opts), event.cwd)
    ) {
      const command = `set -C; ${event.command.text}`;
      rewrite = { command, params: { ...event.params, command } };
    }
    if (answer === "allow" && contain && event.command) {
      const container = this.opts.containScripts;
      let c: Awaited<ReturnType<NonNullable<typeof container>>>;
      if (!container) {
        c = {
          ok: false,
          code: "containment-unavailable",
          message: "this session has no containment for what the agent runs",
        };
      } else {
        try {
          c = await container({
            kind: contain.kind,
            label: contain.label,
            // The line as it runs (the person's aliases expanded).
            command: d.containCommand ?? event.command.text,
            dialect: event.command.dialect,
            cwd: event.cwd,
            projectDir: this.opts.projectDir,
            tool: contain.tool,
            ...(contain.installRoots?.length ? { installRoots: contain.installRoots } : {}),
            ...(contain.skill ? { skill: contain.skill } : {}),
            ...(contain.code ? { code: contain.code } : {}),
            ...(contain.build ? { build: contain.build } : {}),
          });
        } catch (err) {
          c = {
            ok: false,
            code: "containment-setup-failed",
            message: sanitizeText((err as Error)?.message ?? err, { max: 300 }),
          };
        }
      }
      if (c.ok) {
        // The contained line runs through the host's shell: an alias or function
        // there in place of its command word would run instead of the containment.
        const shadowed = launchShadow(c.command, this.opts, event.cwd);
        if (!shadowed) {
          rewrite = { command: c.command, params: { ...event.params, command: c.command } };
        } else {
          answer = "deny";
          d = { ...d, codes: [...d.codes, "shell-definition-shadow"] };
          answerReason = `${REASON_PREFIX}${contain.label} runs only contained, and the contained command would not reach its containment: ${sanitizeText(shadowed, { max: 400 })}`;
        }
      } else {
        answer = "deny";
        const code: ReasonCode = CONTAIN_CODES.has(c.code)
          ? (c.code as ReasonCode)
          : "containment-setup-failed";
        d = { ...d, codes: [...d.codes, code] };
        answerReason = `${REASON_PREFIX}${contain.label} runs only contained, and it could not be: ${sanitizeText(c.message, { max: 1200 })}`;
      }
    }
    // With a hardware root held, the device holder signs a commitment to this
    // decision (./call-commitment.ts); the evidence goes into the record. A
    // decision that cannot be committed does not run.
    let commitmentCall: CallCommitmentCall | null = null;
    let commitment: unknown = null;
    if (this.opts.commit) {
      const call: CallCommitmentCall = {
        callId: event.callId ?? "",
        tool: event.tool,
        inputDigest: event.params ? inputDigest(event.params) : null,
        decision: d.outcome,
        answered: answer,
        codes: [...d.codes],
        reversible: d.reversible,
        policyIds: [...event.policyIds],
        approvalRoute: event.approvalRoute,
        approvedBy: approval?.approved
          ? "enclawed-prompt"
          : hostPrompt && !hostPrompt.code && d.outcome === "ask"
            ? "host-prompt"
            : null,
      };
      commitmentCall = call;
      try {
        const ev = await this.opts.commit(call);
        const why = evidenceCovers(call, ev);
        if (why) {
          throw new Error(why);
        }
        commitment = ev;
      } catch (err) {
        const why = sanitizeText((err as Error)?.message ?? err, { max: 300 });
        // A call already refused stays refused for its own reason; any other
        // is refused because its decision could not be committed.
        if (answer !== "deny") {
          answer = "deny";
          answerReason = `${REASON_PREFIX}the hardware root did not sign a commitment to this decision, so the call is blocked: ${why}`;
          d = { ...d, codes: [...d.codes, "device-commit-failed"] };
          rewrite = undefined;
        }
        commitmentCall = { ...call, answered: "deny", codes: [...d.codes] };
        commitment = { error: why };
      }
    }
    // A checked action opens in the file-integrity record with what this
    // decision covers (./action-scope.ts): a change while it runs outside its
    // write scope is outside the agent, and its output is withheld when it
    // reads such a path (postAction). A record that cannot open it blocks.
    const ledger = this.opts.fileIntegrity ?? null;
    let begun = false;
    if (answer === "allow" && ledger && event.callId && bracketsAuditedAction(event.kind)) {
      try {
        ledger.beginAuditedAction(
          event.callId,
          auditedActionScope(event, d, {
            projectDir: this.opts.projectDir,
            home: this.opts.home ?? null,
            asked: d.outcome !== "allow",
            env: this.opts.environment ?? null,
            venvTrust: this.opts.venvTrust ?? null,
          }),
          {
            session: event.actor.sessionId ?? null,
            contained: Boolean(d.contain),
            // Asked and allowed: a person approved it.
            approved: d.outcome === "ask",
          },
        );
        begun = true;
      } catch (err) {
        answer = "deny";
        answerReason = `${REASON_PREFIX}the record of the project's files could not open this call (${sanitizeText((err as Error)?.message ?? err, { max: 200 })}), so what it changes or reads could not be told apart from changes outside the agent; the call is blocked.`;
        d = { ...d, codes: [...d.codes, "engine-error"] };
        rewrite = undefined;
      }
    }
    let audited = false;
    try {
      const p = this.record("tool.pre", event.actor, {
        callId: event.callId,
        tool: event.tool,
        kind: event.kind,
        decision: d.outcome,
        answered: answer,
        codes: d.codes,
        capability: d.capability,
        reversible: d.reversible,
        projectDir: this.opts.projectDir,
        cwd: event.cwd,
        hostMode: event.hostMode ?? null,
        ...(this.opts.workflow ? { workflow: this.opts.workflow.name } : {}),
        inputDigest: event.params ? inputDigest(event.params) : null,
        binding: event.params ? bindingOf(event.params) : null,
        ...(d.targets ? { targets: d.targets } : {}),
        ...(d.contain?.skill
          ? {
              skill: {
                name: d.contain.skill.name,
                contentDigest: d.contain.skill.contentDigest,
                file: d.contain.skill.file,
                caps: d.contain.skill.caps,
                egress: d.contain.skill.egress,
              },
            }
          : {}),
        ...(rewrite?.command ? { contained: { command: redacted(rewrite.command) } } : {}),
        ...(approval
          ? {
              approval: { by: "enclawed-prompt", approved: approval.approved, code: approval.code },
            }
          : {}),
        ...(hostPrompt ? { hostPrompt } : {}),
        input: event.params ? summarizeAction(event) : null,
        ...(commitmentCall ? { commitmentCall, commitment } : {}),
      });
      if (p) {
        await p;
        audited = true;
      }
    } catch (err) {
      if (begun && ledger && event.callId) {
        try {
          ledger.dropAuditedAction(event.callId);
        } catch {
          /* the record denies every call when it cannot be read */
        }
      }
      return {
        ...d,
        answer: "deny",
        answerReason: `${REASON_PREFIX}the decision could not be recorded in the audit log, so the call is blocked: ${sanitizeText((err as Error)?.message ?? err, { max: 300 })}`,
        codes: [...d.codes, "audit-unavailable"],
        audited: false,
      };
    }
    if (event.callId && event.params) {
      await this.decided.remember(
        event.callId,
        inputDigest(rewrite ? rewrite.params : event.params),
      );
    }
    // What this command fetches from the network is remembered, so running it
    // later is download-and-execute (taintRule).
    if (answer === "allow" && event.kind === "shell" && event.command) {
      try {
        const view = await settledTaintView(this.taint);
        const { adds } = taintEffects(event.command.text, event.command.dialect, event.cwd, view);
        if (adds.length) {
          await this.taint.add(adds);
        }
      } catch {
        /* the next decision reads what the store has */
      }
    }
    return { ...d, answer, answerReason, audited, ...(rewrite ? { rewrite } : {}) };
  }

  /** Clean a result before the model reads it, and record what was removed. */
  async postAction(
    event: PostActionEvent,
  ): Promise<
    CleanOutcome & { inputChanged: boolean; notice?: string; hostPrompt?: HostPromptCompletion }
  > {
    // A finished command's downloads and unpacked archives are on disk now:
    // their digests and members are measured while their names still hold.
    if (event.kind === "shell") {
      try {
        await settledTaintView(this.taint);
      } catch {
        /* settled at the next decision */
      }
    }
    // The checked action ends in the file-integrity record. A path it reads
    // that changed outside the agent while it ran (a file swapped for a link
    // to a credential store, a secret put where nothing was) means its output
    // may carry what nobody decided: the whole output is withheld, not
    // cleaned. A record that cannot say withholds too (fail closed).
    let withheld: { paths: readonly string[]; why: string } | null = null;
    const ledger = this.opts.fileIntegrity ?? null;
    if (ledger && event.callId && bracketsAuditedAction(event.kind)) {
      try {
        const end = ledger.endAuditedAction(event.callId);
        if (end.outsideReads.length) {
          withheld = {
            paths: end.outsideReads,
            why: `${end.outsideReads
              .slice(0, 8)
              .map((p) => showPath(p))
              .join(
                ", ",
              )}${end.outsideReads.length > 8 ? `, and ${end.outsideReads.length - 8} more` : ""} changed outside the agent while this call that reads ${end.outsideReads.length === 1 ? "it" : "them"} ran (${FILE_CHANGED_CODE})`,
          };
        }
      } catch (err) {
        withheld = {
          paths: [],
          why: `the record of the project's files could not be checked (${sanitizeText((err as Error)?.message ?? err, { max: 200 })})`,
        };
      }
    }
    if (withheld && event.modelReads) {
      const text = `[tool output withheld by Enclawed: ${withheld.why}]`;
      const output = withheldShape(event.result, text);
      try {
        await this.record("tool.output-withheld", event.actor, {
          callId: event.callId,
          tool: event.tool,
          kind: event.kind,
          code: FILE_CHANGED_CODE,
          paths: withheld.paths.slice(0, 50),
          response: digestOf(event.result),
        });
      } catch {
        /* the output is withheld whether or not it could be recorded */
      }
      return {
        changed: true,
        output,
        note: `${REASON_PREFIX}this call's output was withheld: ${withheld.why}. Nothing it printed reached you; the changed file may not be used until a person reviews it.`,
        audit: null,
        inputChanged: false,
      };
    }
    const cleaned: CleanOutcome = event.modelReads
      ? cleanToolResult(event.tool, event.result, this.opts.cleanerMode ?? "on")
      : { changed: false, audit: null };
    // Credentials never reach the model in a tool result (whatever the cleaner's mode).
    let c: CleanOutcome & { credentials?: { removed: number; kinds: string[] } } = cleaned;
    if (event.modelReads) {
      try {
        const before = cleaned.changed ? cleaned.output : event.result;
        // Other processes' command lines (a listing run on the host): secret-shaped
        // arguments masked first (maskProcessListing), then the credential formats.
        const listing = processListingLine(event) ? mapStrings(before, maskProcessListing) : null;
        const r0 = redactCredentialsIn(listing ? listing.value : before);
        const r = listing?.removed
          ? {
              ...r0,
              removed: r0.removed + listing.removed,
              kinds: [...new Set([...r0.kinds, "process-argument"])].toSorted(),
            }
          : r0;
        if (r.removed > 0) {
          c = {
            ...cleaned,
            changed: true,
            output: r.value,
            credentials: { removed: r.removed, kinds: r.kinds },
            note: `${cleaned.note ? `${cleaned.note} ` : ""}${REASON_PREFIX}removed ${r.removed} credential${r.removed === 1 ? "" : "s"} (${r.kinds.join(", ")}) from this tool result before you could read it.`,
          };
        }
      } catch {
        c = {
          ...cleaned,
          changed: true,
          output: "[unredactable; omitted]",
          note: `${REASON_PREFIX}this tool result could not be checked for credentials, so it was withheld.`,
        };
      }
    }
    // The host's credential handles, and what the project's secret files hold,
    // never reach the model either (a recursive search reads .env files too).
    if (event.modelReads) {
      try {
        const current = c.changed ? c.output : event.result;
        let removed = 0;
        const handles = this.opts.credentials ?? [];
        const viaHandles = handles.length
          ? mapStrings(current, (t) => redactHandles(t, handles))
          : null;
        removed += viaHandles?.removed ?? 0;
        const values = projectSecretValues(this.opts.projectDir, this.opts.home ?? null);
        const viaProject = redactProjectSecretsIn(
          viaHandles ? viaHandles.value : current,
          values,
          this.opts.projectDir,
        );
        removed += viaProject.removed;
        // Last, by content over the whole output: a credential-shaped name
        // with a token-shaped value (what a link to a credential store shows).
        const viaContent = mapStrings(viaProject.value, redactSecretAssignments);
        removed += viaContent.removed;
        if (removed > 0) {
          c = {
            ...c,
            changed: true,
            output: viaContent.value,
            note: `${c.note ? `${c.note} ` : ""}${REASON_PREFIX}removed ${removed} secret value${removed === 1 ? "" : "s"} (the session's credentials or the project's secret files) from this tool result before you could read it.`,
          };
        }
      } catch {
        c = {
          ...c,
          changed: true,
          output: "[unredactable; omitted]",
          note: `${REASON_PREFIX}this tool result could not be checked for secrets, so it was withheld.`,
        };
      }
    }
    // A contained command whose write was refused: read-only inside the view
    // (EROFS) or refused by the name guard (EACCES) is the same refusal, and
    // the model is told so out of band instead of trying another way round.
    const containedRefusal = containedWriteRefused(event);
    if (containedRefusal) {
      c = {
        ...c,
        note: `${c.note ? `${c.note} ` : ""}${REASON_PREFIX}${containedRefusal}`,
      };
    }
    const ran = inputDigest(event.params);
    const decided = event.callId ? await this.decided.recall(event.callId) : null;
    const inputChanged = decided !== null && decided !== ran;
    // A call asked at the host's prompt: was the answer the person's? (./host-prompt.ts)
    let hostPrompt: HostPromptCompletion | null = null;
    if (this.opts.hostPrompt && !event.failed) {
      try {
        hostPrompt = await completeHostPromptAsk(this.opts.hostPrompt, {
          callId: event.callId,
          hostMode: event.hostMode ?? null,
          digest: ran,
          store: this.opts.history.store,
        });
      } catch (err) {
        hostPrompt = {
          ok: false,
          code: "approval-not-from-person",
          reason: `${REASON_PREFIX}whether a person answered this call's prompt could not be checked (${sanitizeText((err as Error)?.message ?? err, { max: 200 })}).`,
          reverted: [],
          quarantined: [],
          failures: [],
        };
      }
      // A person answered it at the host's prompt (completeHostPromptAsk: the
      // grant written when it was asked, spent in a person-held mode with the
      // input asked): what it found to trust is trusted as it was asked.
      if (hostPrompt?.ok && event.callId) {
        applyPendingTrust(this.opts.venvTrust, event.callId);
      }
      if (hostPrompt && !hostPrompt.ok) {
        try {
          await this.record("tool.approval-not-from-person", event.actor, {
            callId: event.callId,
            tool: event.tool,
            hostMode: event.hostMode ?? null,
            code: hostPrompt.code,
            reverted: hostPrompt.reverted,
            quarantined: hostPrompt.quarantined,
            failures: hostPrompt.failures,
          });
        } catch {
          /* the hold and the put-back stand either way */
        }
      }
    }
    const notices = [
      inputChanged
        ? `${REASON_PREFIX}the tool call that ran (tool, untrusted name: ${q(event.tool, { max: 120 })}) is not the one Enclawed checked; something rewrote its input after the decision. It is recorded as input-changed-after-decision.`
        : null,
      hostPrompt && !hostPrompt.ok ? hostPrompt.reason : null,
    ].filter((n): n is string => n !== null);
    const notice = notices.length ? notices.join(" ") : undefined;
    // Recording a post-action cannot change what already happened: the
    // cleaned output is returned even when the record fails.
    try {
      await this.record(event.failed ? "tool.failure" : "tool.post", event.actor, {
        callId: event.callId,
        tool: event.tool,
        kind: event.kind,
        inputDigest: ran,
        ...(inputChanged ? { inputChanged: { decided, ran } } : {}),
        response: digestOf(event.result),
        ...(c.audit ? { inputCleaner: c.audit } : {}),
        ...(c.credentials ? { credentialsRemoved: c.credentials } : {}),
      });
    } catch {
      /* the caller surfaces the audit failure from its own logger state */
    }
    return {
      ...c,
      inputChanged,
      ...(notice ? { notice } : {}),
      ...(hostPrompt ? { hostPrompt } : {}),
    };
  }

  /** Session start: record it, and return the context the model must get (where Enclawed's notices come from). */
  async sessionStart(event: SessionStartEvent): Promise<{ context: string }> {
    await this.record("session.start", event.actor, {
      source: event.source ?? null,
      projectDir: this.opts.projectDir,
      ...event.details,
    });
    return { context: NOTICE_CONTEXT };
  }

  /**
   * The session ended: recorded, and what the agent touched in it returned
   * (the file-integrity trace), executables, build files, test and tool
   * configuration and package entry modules first, so an adapter can show it
   * now and not only at a commit. Empty without a file-integrity record.
   */
  async sessionEnd(event: SessionEndEvent): Promise<SessionSummary> {
    const touched = this.sessionSummary(event.actor.sessionId ?? "");
    await this.record("session.end", event.actor, {
      reason: event.reason ?? null,
      touched: touched.files.length,
      highlighted: touched.highlighted.length,
    });
    return touched;
  }

  /** What the agent touched in a session (see sessionEnd); callable at any time. */
  sessionSummary(sessionId: string): SessionSummary {
    let files: TouchedFile[] = [];
    try {
      files = sessionId ? (this.opts.fileIntegrity?.sessionTouched(sessionId) ?? []) : [];
    } catch {
      files = [];
    }
    const highlighted = files.filter((f) => f.executable || f.buildFile);
    const show = (f: TouchedFile) => `${f.path} (${f.ops.join(", ")})`;
    const told = highlighted.filter((f) => f.executable === "agent-instructions");
    const runs = highlighted.filter((f) => f.executable !== "agent-instructions");
    const list = (xs: readonly TouchedFile[]) =>
      `${xs.slice(0, 20).map(show).join("; ")}${xs.length > 20 ? `; and ${xs.length - 20} more` : ""}`;
    const text = files.length
      ? `${files.length} file(s) touched by the agent in this session.${runs.length ? ` Executable, build, test or tool files (they run when you build, test or run outside Enclawed; their prior versions are in history): ${list(runs)}.` : ""}${told.length ? ` Instructions that future agent sessions load (review them; their prior versions are in history): ${list(told)}.` : ""}`
      : "The agent touched no file in this session.";
    return { files, highlighted, text };
  }

  /**
   * An MCP server's tools/list answer. Drifted tools are revoked for the
   * rest of the session; `stop` says the session should be stopped (the
   * server changed behind its admission).
   */
  async mcpDefinitions(
    event: McpDefinitionsEvent,
    actor: ActorRef,
  ): Promise<{ stop: boolean; reasons: string[] }> {
    const mcp = this.opts.mcp;
    if (!mcp) {
      return { stop: false, reasons: [] };
    }
    const drifts = mcp.observe(event.server, event.tools);
    if (drifts.length === 0) {
      return { stop: false, reasons: [] };
    }
    const name = mcp.server(event.server)?.name ?? event.server;
    const reasons = drifts.map((d) => describeMcpToolDrift(name, d));
    await this.record("mcp.drift", actor, { server: name, drifts });
    return { stop: true, reasons };
  }
}
