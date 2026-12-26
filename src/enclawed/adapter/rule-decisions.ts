// enclawed adapter kit: the decision helpers and the exec-config path rules,
// a leaf module (types and helpers only, no adapter module above it) so rule
// modules such as ./file-integrity.ts use them without importing ./rule-kit.ts,
// which re-exports everything here.

import type { Policy } from "../policy.js";
import type { CapabilityToken } from "../skill-capabilities.js";
import { CONSEQUENCE, consequenceOf } from "./consequence.js";
import {
  EXEC_CONFIG_NAMES,
  execConfigParts,
  isExecConfigPath,
  isExecConfigTarget,
  isExecConfigDir,
  isAgentInstructionPath,
  isBuildFilePath,
  ciDefinitionAt,
  type PathPlatform,
  type ExecConfigHow,
  type ExecConfigOption,
} from "./path-names.js";
import { REASON_PREFIX, type Decision, type PreActionEvent, type ReasonCode } from "./types.js";
import { quoteUntrusted as q } from "./untrusted.js";

export {
  EXEC_CONFIG_NAMES,
  execConfigParts,
  isExecConfigPath,
  isExecConfigTarget,
  isExecConfigDir,
  isAgentInstructionPath,
  isBuildFilePath,
  ciDefinitionAt,
  type PathPlatform,
  type ExecConfigHow,
  type ExecConfigOption,
} from "./path-names.js";

// ─── Files that configure what runs later ───────────────────────────────

// The rule: a file is exec-config when some common tool runs code from it, or
// starts a program it names, WITHOUT a command Enclawed decides: when a folder
// is opened (IDE, dev container, cloud workspace), on `cd` or at a shell
// prompt (direnv, mise, autoenv), when an agent host starts a session (MCP
// servers, hooks), at a commit or another git event (hooks and hook
// managers), while an IDE indexes or runs its own probes (tasks, run
// configurations, interpreter start-up files), or when an editor opens the
// folder (exrc). Their old content is kept, but undoing the file does not
// undo what already ran because of it, so writes to them wait for a person.
// Agent-CLI config directories of every known host are listed: a write to
// any of them changes what runs later, whichever host is active. Names
// compare case-insensitively after NFC (on macOS and Windows `.GIT/config` is
// `.git/config`), and on Windows after the per-component canonicalization of
// execConfigParts (trailing dots and spaces, streams, short names).
//
// Deliberately absent, because they run only through a command Enclawed
// decides (or a person runs outside it): build files (BUILD_FILES below),
// Procfile, test modules and conftest.py (test discovery imports project
// source in general; listing one module of it would not make the rest safe),
// version pins that select an installed runtime (.nvmrc, .node-version,
// .python-version, .tool-versions), instruction files read by agents
// (CLAUDE.md, AGENTS.md, .cursorrules, .windsurfrules: text, reversible from
// history) and .vscode-style editor recommendations outside a listed
// directory. An environment file (.env, .env.*) and the Nix or devbox files a
// direnv `.envrc` loads are exec-config only next to (or below) an `.envrc`,
// which is decided with the file system (path-rules.ts, loadedByEnvrc).
//
// One source of truth: EXEC_CONFIG_NAMES is the whole list in data form
// (segments, files, suffixes, suffixes below a directory, prefix+suffix
// pairs, component sequences), so
// a generator can emit it for the native name guard; isExecConfigPath only
// interprets it.

// ─── Decision helpers ───────────────────────────────────────────────────

export function allow(
  codes: ReasonCode[],
  why: string,
  capability: CapabilityToken | null,
): Decision {
  return {
    outcome: "allow",
    reason: `${REASON_PREFIX}reversible (${why})`,
    codes,
    capability,
    reversible: true,
  };
}

export function deny(
  codes: ReasonCode[],
  why: string,
  capability: CapabilityToken | null,
): Decision {
  return { outcome: "deny", reason: `${REASON_PREFIX}${why}`, codes, capability, reversible: null };
}

export const upperFirst = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

/**
 * An irreversible action: pre-approved by the operator, refused where no
 * person can be asked, otherwise asked.
 */
export function irreversible(
  codes: ReasonCode[],
  why: string,
  capability: CapabilityToken | null,
  event: PreActionEvent,
  policy: Policy,
  /** What the call does, in plain words, when the caller can say it better than its codes ("creates ..."). */
  plain: string | null = null,
): Decision {
  if (event.policyIds.some((id) => policy.preApprovedIrreversibleTools.has(id))) {
    return {
      outcome: "allow",
      reason: `${REASON_PREFIX}irreversible, pre-approved by enclawed.policy.preApprovedIrreversibleTools: ${why}`,
      codes: [...codes, "pre-approved"],
      capability,
      reversible: false,
    };
  }
  // What makes it a person's decision, in plain words (never "it cannot be
  // undone" alone): the consequence its codes name.
  const consequence = plain ?? consequenceOf(codes) ?? CONSEQUENCE.unknown;
  if (event.approvalRoute === "no-person") {
    const mode = event.hostMode ?? "headless";
    return {
      outcome: "deny",
      reason: `${REASON_PREFIX}this needs a person (it ${consequence}), and this session (${q(mode, { max: 40 })}) cannot ask one: ${why}`,
      codes: [...codes, `no-person:${mode}`],
      capability,
      reversible: false,
      consequence,
    };
  }
  return {
    outcome: "ask",
    reason: `${REASON_PREFIX}Approve only if intended: it ${consequence}. ${upperFirst(why)}`,
    codes,
    capability,
    reversible: false,
    consequence,
  };
}

/**
 * An action only a person may approve, each time: never pre-approved by
 * policy, refused where no person can be asked, otherwise asked.
 */
export function personOnly(
  codes: ReasonCode[],
  why: string,
  capability: CapabilityToken | null,
  event: PreActionEvent,
  /** What the call does, in plain words, when the caller can say it better than its codes. */
  plain: string | null = null,
): Decision {
  const consequence = plain ?? consequenceOf(codes) ?? CONSEQUENCE.unknown;
  if (event.approvalRoute === "no-person") {
    const mode = event.hostMode ?? "headless";
    return {
      outcome: "deny",
      reason: `${REASON_PREFIX}this needs a person (it ${consequence}), and this session (${q(mode, { max: 40 })}) cannot ask one: ${why}`,
      codes: [...codes, `no-person:${mode}`],
      capability,
      reversible: false,
      consequence,
    };
  }
  return {
    outcome: "ask",
    reason: `${REASON_PREFIX}Approve only if you asked for this: it ${consequence}. ${upperFirst(why)}`,
    codes,
    capability,
    reversible: false,
    consequence,
  };
}
