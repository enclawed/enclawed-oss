// enclawed adapter kit: approvals that cannot be rubber-stamped.
//
// When a call is put to the person, the prompt states its EFFECT in plain
// words (what cannot be taken back, and which path, host, program or tool
// it acts on), and the confirmation the person types is derived from that
// effect: the name of what it acts on (a short word taken from the target's
// last path component, the host's registrable name, the program or the
// tool) followed by a random code shown next to it. So:
//
//   - the person cannot approve without reading what is affected: the word
//     to type is the target's own name, and it differs from call to call
//     (and so does the answer's length);
//   - keys typed before the prompt, or injected by a process that cannot see
//     it, still cannot approve: the code is random (three letters, as
//     before), so knowing the call (and so the word) is not enough;
//   - it stays fast: one short word, separators and case ignored
//     ("config kqr", "config-kqr" and "CONFIGKQR" all approve).
//
// Generic (host-neutral): the adapter shows `effect.summary` and
// `confirmation.prompt` on the prompt it owns and passes what the person
// typed to the ledger (./approval.ts), which compares it with
// `confirmation.answer`.
//
// With an Enclaweder bound, an approval of an irreversible call could also be
// verified by the device (the typed answer MACed by the device and checked
// against the code the device issued). That is not done here: it would put
// the device on every approval's path (latency, a device-unlock use per
// approval, no approval when the device is away), which changes the default
// experience; it stays a decision for the operator's product owner.

import { createHash, randomInt } from "node:crypto";
import path from "node:path";
import { registrableDomain } from "../containment/remote-mcp.js";
import type { ApprovalEffect, ApprovalTarget, Decision, PreActionEvent } from "./types.js";

export type { ApprovalEffect, ApprovalTarget };

const LETTERS = "abcdefghjkmnpqrstuvwxyz"; // no look-alike i, l, o

/** A random approval code (three letters). */
export function approvalCode(): string {
  let c = "";
  for (let i = 0; i < 3; i++) {
    c += LETTERS[randomInt(LETTERS.length)];
  }
  return c;
}

export type ApprovalConfirmation = Readonly<{
  /** The word taken from the target's name. */
  word: string;
  /** The random part, shown next to the effect. */
  code: string;
  /** What approves (compared with separators and case ignored): word + code. */
  answer: string;
  /** The instruction line for the prompt. */
  prompt: string;
}>;

const MAX_WORD = 8;
const MAX_SHOWN = 160;

// A command line is shown whole (the engine asks about none longer, ./engine.ts
// shownWhole); past this it is cut with its true length and digest.
const MAX_LINE = 1500;
const whole = (s: string) => {
  const n = Array.from(s).length;
  return n > MAX_LINE
    ? `${shown(s, MAX_LINE)} (${n} characters, sha256 ${createHash("sha256").update(s).digest("hex").slice(0, 12)})`
    : shown(s, MAX_LINE + 1);
};
const clip = (s: string, n = MAX_SHOWN) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
/** Only printable characters of a name shown on the prompt (no control or escape characters). */
const shown = (s: string, n = MAX_SHOWN) => clip(s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "?"), n);

/** The confirmation word of a target: letters and digits of its name, lowercase, at most 8. */
export function effectWord(target: ApprovalTarget | null): string {
  if (!target) {
    return "";
  }
  let base = target.name;
  if (target.kind === "path") {
    const b = path.basename(base.replace(/[/\\]+$/, ""));
    const stem = b.replace(/^\.+/, "");
    const dot = stem.indexOf(".");
    // "config.yaml" -> config; ".env" -> env; "archive.tar.gz" -> archive
    base = dot > 0 ? stem.slice(0, dot) : stem;
  } else if (target.kind === "host") {
    const h = base.toLowerCase();
    base = (registrableDomain(h) ?? h).split(".")[0] ?? h;
  } else if (target.kind === "tool") {
    base = base.split(/__|[.:/]/).findLast((x) => x.length > 0) ?? base;
  } else {
    base = path.basename(base);
  }
  return base
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, MAX_WORD);
}

/** Normalize what a person typed (or an answer) for comparison: letters and digits, lowercase. */
export function normalizeConfirmation(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** The confirmation for an effect: its word and a fresh random code. */
export function approvalConfirmation(
  effect: ApprovalEffect,
  code: string = approvalCode(),
): ApprovalConfirmation {
  const word = effectWord(effect.target) || "yes";
  const what =
    effect.target?.kind === "path"
      ? "the file's name"
      : effect.target?.kind === "host"
        ? "the host's name"
        : effect.target?.kind === "program"
          ? "the program's name"
          : effect.target?.kind === "tool"
            ? "the tool's name"
            : "yes";
  return {
    word,
    code,
    answer: `${word}${code}`,
    prompt: `To approve, type ${word} ${code} (${what}, then the code) and Enter; anything else denies`,
  };
}

// Every URL in a text: scheme, then everything up to a space or a quote.
const URL_WORD = /\b(?:https?|wss?|ftps?|ssh|git|sftp):\/\/[^\s'"<>`]+/gi;
const MAX_HOSTS_SHOWN = 6;

type Destinations = Readonly<{
  /** Every host the text's URLs reach, in order, each once (as the URL parser reads it). */
  hosts: readonly string[];
  /** A URL with a user name or password before its host (`trusted.example@other.example`). */
  userinfo: readonly string[];
  /** A URL no parser reads the same way (refused to name a host for it). */
  unparsable: number;
}>;

/** The destinations of every URL in `text`, read as the WHATWG URL parser reads them. */
function destinationsOf(text: string): Destinations {
  const hosts: string[] = [];
  const userinfo: string[] = [];
  let unparsable = 0;
  for (const m of text.matchAll(URL_WORD)) {
    let u: URL;
    try {
      u = new URL(m[0]);
    } catch {
      unparsable++;
      continue;
    }
    const host = u.hostname.replace(/^\[|\]$/g, "");
    if (!host) {
      unparsable++;
      continue;
    }
    if (u.username || u.password || /^[a-z]+:\/\/[^/?#]*@/i.test(m[0])) {
      userinfo.push(host);
    }
    if (!hosts.includes(host)) {
      hosts.push(host);
    }
  }
  return { hosts, userinfo, unparsable };
}

/**
 * The words of an effect that reaches hosts: every host named, a warning when
 * a URL hides its host behind a user name (what is written first is not where
 * it connects), and the host the confirmation word is taken from: one that
 * hides behind a user name first, else the last host named (with more than
 * one, the first is the one a reader trusts on sight).
 */
function reachWords(d: Destinations): { text: string; host: string } | null {
  if (d.hosts.length === 0) {
    return null;
  }
  const list = d.hosts.slice(0, MAX_HOSTS_SHOWN).map((h) => shown(h, 80));
  const more =
    d.hosts.length > MAX_HOSTS_SHOWN ? ` and ${d.hosts.length - MAX_HOSTS_SHOWN} more` : "";
  const warn = [
    d.userinfo.length
      ? `WARNING: a URL puts a user name before its real host (it connects to ${d.userinfo.map((h) => shown(h, 80)).join(", ")}, not to the name written first)`
      : "",
    d.unparsable
      ? `WARNING: ${d.unparsable} URL(s) could not be read, so not every destination is named`
      : "",
  ].filter(Boolean);
  const text =
    d.hosts.length === 1
      ? `reaches ${list[0]}`
      : `reaches ${d.hosts.length} hosts: ${list.join(", ")}${more}`;
  return {
    text: warn.length ? `${warn.join("; ")}; ${text}` : text,
    host: d.userinfo[0] ?? d.hosts[d.hosts.length - 1],
  };
}

const opWord = (op: string, irreversible: boolean | null) =>
  op === "delete"
    ? "deletes"
    : op === "edit"
      ? "edits"
      : irreversible === false
        ? "writes"
        : "overwrites or creates";

/**
 * Why a call needs a person, as its consequence (owner policy 2026-11-27: a
 * prompt never gives "it cannot be undone" as the reason by itself). Each
 * lead reads after "it " and has no colon (Enclawed Code shows it as "Why it
 * matters: it <lead>."), at most 40 characters.
 */
export const CONSEQUENCE = {
  fileLost: "changes files with no copy kept",
  fileMaybeLost: "may change files with no copy kept",
  fileKept: "can be undone (a copy is kept)",
  configures: "changes settings that decide what runs",
  network: "can send data off this machine",
  secret: "can put a secret in the conversation",
  install: "installs code from the network",
  projectCode: "runs project code Enclawed can't read",
  startsProgram: "starts a program the repo configures",
  agent: "starts an agent nothing here checks",
  outside: "acts outside this machine",
  unknown: "runs code Enclawed can't check",
} as const;

/** The consequence the decision's codes name, or null when they name none. */
export function consequenceOf(codes: readonly string[]): string | null {
  const has = (re: RegExp) => codes.some((c) => re.test(c));
  if (
    has(/^(?:credential-path|environment-dump|secret-in-arguments|credential-handle|secret-path)$/)
  ) {
    return CONSEQUENCE.secret;
  }
  if (has(/^package-install$/)) {
    return CONSEQUENCE.install;
  }
  if (has(/^(?:exec-config-path|settings-env-overrides|skill-changed)$|^fs:exec-config/)) {
    return CONSEQUENCE.configures;
  }
  if (
    has(
      /^(?:host-not-allowlisted|egress-host-not-allowlisted|credential-destination|git-fetch-configured-remote|download-and-execute)$|network|egress|push|publish/,
    )
  ) {
    return CONSEQUENCE.network;
  }
  if (has(/^git-config-runs-programs$/)) {
    return CONSEQUENCE.startsProgram;
  }
  if (has(/^nested-agent$/)) {
    return CONSEQUENCE.agent;
  }
  if (has(/^project-script$/)) {
    return CONSEQUENCE.projectCode;
  }
  // A file change no history keeps (an untracked or ignored file replaced, no
  // snapshot taken: opted out, over a cap, the history budget full): what is
  // lost is the file's content, not unchecked code. An Edit of a .cpp file
  // with the history budget full read "runs code Enclawed can't check".
  if (
    has(/^(?:untracked-overwrite|git-untracked|git-ignored|no-history|secret-file-change)$|^fs:/)
  ) {
    return CONSEQUENCE.fileLost;
  }
  if (has(/^git-state-unknown$/)) {
    return CONSEQUENCE.fileMaybeLost;
  }
  return null;
}

/**
 * The effect of a call, in plain words, from the call and the decision made
 * for it: the files it changes (and whether each change can be taken back),
 * the host it reaches, the program it runs, or the tool it calls, led by the
 * consequence that makes it a person's decision (CONSEQUENCE).
 */
export function approvalEffect(
  event: Pick<
    PreActionEvent,
    "tool" | "kind" | "params" | "writes" | "command" | "url" | "mcp" | "skill"
  >,
  decision:
    | (Pick<Decision, "reversible" | "targets" | "consequence"> & { codes?: readonly string[] })
    | null = null,
): ApprovalEffect {
  const irreversible =
    decision?.reversible === true ? false : decision?.reversible === false ? true : null;
  const named = decision?.consequence ?? consequenceOf(decision?.codes ?? []);
  // What the call does that a person decides; "can be undone" only when it can.
  const lead = irreversible === false ? CONSEQUENCE.fileKept : (named ?? CONSEQUENCE.unknown);
  // Files: the first one that cannot be taken back, else the first.
  const targets = decision?.targets ?? [];
  const writes = event.writes ?? [];
  if (targets.length > 0 || writes.length > 0) {
    const t = targets.find((x) => !x.reversible) ?? targets[0] ?? null;
    const p = t?.realPath ?? t?.path ?? writes[0]?.path ?? "";
    const op = t?.op ?? writes[0]?.op ?? "write";
    const n = Math.max(targets.length, writes.length);
    const fileIrrev = t ? !t.reversible : irreversible;
    const fileLead =
      fileIrrev === false
        ? CONSEQUENCE.fileKept
        : (named ?? (fileIrrev ? CONSEQUENCE.fileLost : CONSEQUENCE.fileMaybeLost));
    return {
      summary: `${fileLead}: ${opWord(op, fileIrrev)} ${shown(p)}${n > 1 ? ` and ${n - 1} other file(s)` : ""}`,
      irreversible: fileIrrev,
      target: { kind: "path", name: p },
    };
  }
  if (event.url) {
    const r = reachWords(destinationsOf(event.url));
    const host = r?.host ?? event.url;
    return {
      summary: `${irreversible === false ? lead : (named ?? CONSEQUENCE.network)}: sends a request that ${r ? r.text : `goes to a URL that could not be read: ${shown(event.url, MAX_LINE)}`}`,
      irreversible,
      target: { kind: "host", name: host },
    };
  }
  if (event.command) {
    const text = event.command.text;
    const r = reachWords(destinationsOf(text));
    if (r) {
      return {
        summary: `${irreversible === false ? lead : (named ?? CONSEQUENCE.network)}: runs a command that ${r.text}: ${whole(text)}`,
        irreversible,
        target: { kind: "host", name: r.host },
      };
    }
    const first =
      text
        .trim()
        .split(/\s+/)
        .find((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) ?? "";
    return {
      summary: `${lead}: runs ${whole(text)}`,
      irreversible,
      target: first ? { kind: "program", name: first.replace(/^['"]|['"]$/g, "") } : null,
    };
  }
  if (event.mcp) {
    return {
      summary: `${irreversible === false ? lead : (named ?? CONSEQUENCE.outside)}: calls the tool ${shown(event.mcp.tool)} of the MCP server ${shown(event.mcp.server)}`,
      irreversible,
      target: { kind: "tool", name: event.mcp.tool },
    };
  }
  if (event.skill) {
    return {
      summary: `${lead}: runs the skill ${shown(event.skill)}`,
      irreversible,
      target: { kind: "tool", name: event.skill },
    };
  }
  // A tool Enclawed does not know: what it is given is all a person can judge it by, so the
  // question shows it whole (long input shortened, with its length and digest).
  const input = toolInput(event.params);
  return {
    summary: `${lead}: runs the tool ${shown(event.tool)}${input ? ` with ${input}` : ""}`,
    irreversible,
    target: { kind: "tool", name: event.tool },
  };
}

/** A call's input as one line (its JSON; a lone string argument as itself), or "" when it has none. */
function toolInput(params: unknown): string {
  if (params === undefined || params === null) {
    return "";
  }
  let text: string;
  try {
    const vals =
      typeof params === "object" && !Array.isArray(params) ? Object.values(params) : null;
    text =
      vals && vals.length === 1 && typeof vals[0] === "string"
        ? vals[0]
        : (JSON.stringify(params) ?? "");
  } catch {
    return "(input that cannot be shown)";
  }
  return text === "" || text === "{}" ? "" : whole(text);
}
