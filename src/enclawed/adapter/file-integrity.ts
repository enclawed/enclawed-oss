// enclawed adapter kit: files changed outside the agent.
//
// Enclawed keeps the content digest of every project file at the last
// audited state: the snapshot taken when a session starts, updated by every
// write the agent made through a checked call (a gated write) and by every
// checked command once it finished. A file that differs from that state
// without such an action was changed by someone else (another process, a
// person, a program running beside the session). Such a change is recorded,
// audited and kept reversible; it is not blocked (the owner's rule, 2026-11-27:
// a person's edits are not blocked but made reversible until the person
// approves the commit):
//
//   - reversible: the content of the last audited state is kept as each file
//     becomes the recorded state (./file-baseline.ts: HEAD's blob when git
//     holds it as it is, else a bounded copy), so a person can see the change
//     and put it back (baselineOf; in Enclawed Code: `ecwctl files`);
//   - used freely: a read, a read-only command, the agent's own edit, a
//     command that names a changed plain file: allowed, and recorded ("used",
//     "inspected");
//   - code runs only contained: a command that would run or load code from a
//     changed file (a script, source code, an executable, execution
//     configuration, an import or package script it reaches without naming
//     it, git over changed hooks or configuration) is allowed only when its
//     decision runs it contained (project-only writes, a snapshot first, no
//     network); outside containment it is asked of a person (denied where no
//     person can be asked). A changed link or special file followed, a skill
//     loaded from changed files, or a changed code file handed to an MCP or
//     unknown tool is always asked;
//   - accepted only by a person: a change stays recorded (and code from it
//     contained) until a person accepts it outside the agent (acceptByPerson;
//     in Enclawed Code `ecwctl files accept`). A `git commit` accepts nothing
//     and prunes nothing: it only adds to git's history. (acceptCommit and
//     dropCommitAcceptance remain for adapters that call them: no commit is
//     noted for acceptance, so they return null and change nothing.)
//
// The record covers the project bounded (file count and bytes): a path the
// record could not cover is treated as changed (fail closed). The version
// control object store is left out (git writes it on every command); its
// hooks and configuration are kept, they configure what runs.
//
// A checked action is credited only with what its decision decided it may
// change (its write scope: nothing for a read-only command or a read, the
// exact targets of a redirect or in-place edit, anything for a contained run
// or a call a person approved). A change made while it runs to any other path
// is a change outside the agent: recorded (the exec variant for links and
// executables), audited, and, when the path is in the action's read set (the
// files it names, the directories it searches; links and globs included as
// the prefixes they lie under), the action's output is withheld from the
// model (endAuditedAction reports it; the engine withholds). A read of a file
// swapped between the decision and the run never reaches the model.
//
// Detection: at launch (compareAtLaunch), at every use (the used files are
// digested again), before every command (a rescan) and, for promptness,
// while the session runs (watchProject, the adapter forwards its events).
// Every detection, block, approval and acceptance is written to the ledger's
// own event log and to the adapter's audit sink: the file, the digests before
// and after and a summary of the change (sizes, line counts), never content.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { executableKindOfPath, type ExecutableKind } from "../executable-content.js";
import { CAPABILITY } from "../skill-capabilities.js";
import { baseInterpreterPinMismatch, type BaseInterpreterPin } from "./base-interpreter-pin.js";
import { buildOutputTree, gitTracksBelow } from "./build-tree.js";
import { compilerProgram } from "./contained-compile.js";
import { INTERPRETERS, programOf, segments } from "./exec-provenance.js";
import {
  dirContentStore,
  gitBlobId,
  gitBlobOf,
  gitChangedPaths,
  gitHeadOf,
  gitIgnoredOf,
  gitRepoOf,
  gitTreeOf,
  MAX_KEPT_BYTES,
  MAX_KEPT_FILE_BYTES,
  memoryContentStore,
  readPlainFile,
  sha256Of,
  topRelOf,
  type ContentStore,
  type GitRepo,
  type KeptRef,
} from "./file-baseline.js";
import { keysOf, shardedRecord } from "./file-integrity-record.js";
import {
  expandHome,
  isInside,
  isProtectedPath,
  pathWords,
  realpathNearestSync,
  type ProtectedSet,
} from "./fs-probe.js";
import {
  deny,
  isBuildFilePath,
  isExecConfigPath,
  personOnly,
  type ExecConfigOption,
} from "./rule-decisions.js";
import { parseCompound, type ShellContext, type SimpleCommand } from "./shell-compound.js";
import { classifyArgv, classifyCompound } from "./shell-readonly.js";
import type { SkillSet } from "./skill-types.js";
import type { Decision, PreActionEvent, ReasonCode } from "./types.js";
import { quoteUntrusted as q, showPath } from "./untrusted.js";

/**
 * Reason codes: a changed file followed or loaded in a way containment does not cover (asked), code
 * from a changed file run outside containment (asked), and the former commit-acceptance code (no
 * longer produced: a commit accepts nothing; kept so adapters that name it still compile).
 */
export const FILE_CHANGED_CODE = "file-changed-outside-agent" as const;
export const FILE_CHANGED_EXEC_CODE = "file-changed-outside-agent-exec" as const;
export const GIT_COMMIT_ACCEPTS_CODE = "git-commit-accepts-changes" as const;

// Bounds of a snapshot (internal constants; the adapter may only lower them).
const MAX_FILES = 50_000;
const MAX_BYTES = 1024 * 1024 * 1024;
const MAX_UNCOVERED = 2_000;
const MAX_EVENTS = 500;
const CHUNK = 1024 * 1024;
const RACY_MS = 2000;

// ─── Snapshot ───────────────────────────────────────────────────────────

/** One recorded path: a file (digest, size, lines, executable bit), a link (its target, never followed), or something else. */
export type FileEntry =
  | Readonly<{
      kind: "file";
      sha256: string;
      size: number;
      lines: number;
      /** Any execute bit is set. */
      exec: boolean;
      /** Begins with #! or an executable format's magic number. */
      runnable: boolean;
      /** Stat identity (device, inode, size, times, mode): the digest is reused only while it is unchanged. */
      stat: string;
    }>
  | Readonly<{ kind: "link"; target: string }>
  | Readonly<{ kind: "special" }>;

export type ProjectSnapshot = Readonly<{
  root: string;
  /** Relative path ("/"-separated) → entry. */
  files: Readonly<Record<string, FileEntry>>;
  /**
   * Relative paths (files or directories, "" = everything not listed in
   * `files`) the snapshot could not cover: over a bound, or unreadable.
   */
  uncovered: readonly string[];
  /** Why it is incomplete, when it is. */
  incomplete: "too-many-files" | "too-many-bytes" | "unreadable" | null;
}>;

export type SnapshotOptions = Readonly<{
  maxFiles?: number;
  maxBytes?: number;
  /** Digests to reuse while a file's stat identity is unchanged. */
  prior?: Readonly<Record<string, FileEntry>> | null;
  /** Directories (relative) the adapter leaves out: they count as not covered. */
  exclude?: readonly string[];
  /**
   * Only these paths (relative; files or directories, walked below) instead of
   * the whole project: a scoped check. A path absent now is simply not listed.
   */
  under?: readonly string[] | null;
}>;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Whether a relative path is in scope: everything but a version-control
 * object store. In a `.git` directory (at any depth) only `config` and
 * `hooks/` are kept; in `.hg` only `hgrc`; `.svn` and `.bzr` are left out.
 */
export function inIntegrityScope(rel: string): boolean {
  const parts = rel.split("/");
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i];
    const rest = parts.slice(i + 1);
    if (seg === ".git" && rest.length > 0) {
      return (rest[0] === "config" && rest.length === 1) || rest[0] === "hooks";
    }
    if (seg === ".hg" && rest.length > 0) {
      return rest[0] === "hgrc" && rest.length === 1;
    }
    if (seg === ".svn" || seg === ".bzr") {
      return false;
    }
  }
  return true;
}

const ELF = [0x7f, 0x45, 0x4c, 0x46];
const MACHO = [
  [0xcf, 0xfa, 0xed, 0xfe],
  [0xce, 0xfa, 0xed, 0xfe],
  [0xfe, 0xed, 0xfa, 0xce],
  [0xfe, 0xed, 0xfa, 0xcf],
  [0xca, 0xfe, 0xba, 0xbe],
];
const WASM = [0x00, 0x61, 0x73, 0x6d];

function runnableHead(b: Buffer): boolean {
  const starts = (m: number[]) => m.every((x, i) => b[i] === x);
  return (b[0] === 0x23 && b[1] === 0x21) || starts(ELF) || starts(WASM) || MACHO.some(starts);
}

function statKey(st: fs.BigIntStats): string {
  return `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}:${st.mode}`;
}

/**
 * A file recorded by its identity only (device, inode, size, times, mode), its
 * content not read: what the record keeps past its byte bound. Any later change
 * to the file changes its identity, so it is still found; its content is never
 * kept (nothing to put back but what git or history holds).
 */
export const IDENTITY_PREFIX = "identity:";
function identityEntry(abs: string): FileEntry | null {
  const st = fs.lstatSync(abs, { bigint: true });
  if (!st.isFile()) {
    return entryOf(abs, null);
  }
  let head: Buffer | null = null;
  try {
    const fd = fs.openSync(abs, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    try {
      const b = Buffer.alloc(4);
      const n = fs.readSync(fd, b, 0, 4, 0);
      head = b.subarray(0, n);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    head = null;
  }
  const key = statKey(st);
  return {
    kind: "file",
    sha256: `${IDENTITY_PREFIX}${key}`,
    size: Number(st.size),
    lines: 0,
    exec: (Number(st.mode) & 0o111) !== 0,
    runnable: head !== null && runnableHead(head),
    stat: key,
  };
}

/** lstat errors that mean the name names nothing. */
const ABSENT_CODES: ReadonlySet<string> = new Set(["ENOENT", "ENOTDIR"]);
/**
 * ENAMETOOLONG names nothing only when one of the path's names is longer than any
 * filesystem allows (255 bytes): a shell word `echo <5000 characters> > out`. A whole path
 * past PATH_MAX can still be a real file (reached by relative steps), so it is not absent.
 */
function absentByName(err: unknown, p: string): boolean {
  const code = (err as NodeJS.ErrnoException)?.code ?? "";
  return (
    ABSENT_CODES.has(code) ||
    (code === "ENAMETOOLONG" && p.split(path.sep).some((n) => Buffer.byteLength(n) > 255))
  );
}

/** The entry for one path now (lstat: a link is recorded, never followed); null when absent or a directory. */
export function entryOf(abs: string, prior?: FileEntry | null): FileEntry | null {
  let st: fs.BigIntStats;
  try {
    st = fs.lstatSync(abs, { bigint: true });
  } catch (err) {
    // Absent: no such name, a file where a folder is named, or a name too long to exist (a
    // shell word like `echo <5000 characters> > out` was refused as "could not be checked").
    if (absentByName(err, abs)) {
      return null;
    }
    throw err;
  }
  if (st.isSymbolicLink()) {
    return { kind: "link", target: fs.readlinkSync(abs) };
  }
  if (st.isDirectory()) {
    return null; // a directory is recorded by its files
  }
  if (!st.isFile()) {
    return { kind: "special" };
  }
  const key = statKey(st);
  if (prior?.kind === "file" && prior.stat === key) {
    // (a racy identity never equals a stat key)
    return prior;
  }
  const h = createHash("sha256");
  const fd = fs.openSync(abs, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  let size = 0;
  let lines = 0;
  let head: Buffer | null = null;
  try {
    const buf = Buffer.allocUnsafe(CHUNK);
    for (;;) {
      const n = fs.readSync(fd, buf, 0, CHUNK, null);
      if (n <= 0) {
        break;
      }
      const chunk = buf.subarray(0, n);
      head ??= Buffer.from(chunk.subarray(0, 4));
      h.update(chunk);
      size += n;
      for (let i = chunk.indexOf(0x0a); i !== -1; i = chunk.indexOf(0x0a, i + 1)) {
        lines++;
      }
    }
  } finally {
    fs.closeSync(fd);
  }
  // A file changed within the clock slack of this reading could change again
  // without a visible stat difference (same size, same coarse time): its
  // identity is not kept, so it is hashed again next time ("racily clean").
  const racy = Date.now() - Number(st.ctimeNs / 1_000_000n) < RACY_MS;
  return {
    kind: "file",
    sha256: h.digest("hex"),
    size,
    lines,
    exec: (Number(st.mode) & 0o111) !== 0,
    runnable: head !== null && runnableHead(head),
    stat: racy ? `racy:${key}` : key,
  };
}

/**
 * A bounded, deterministic snapshot of a project: breadth first, names in
 * code-unit order, so the same tree always covers the same paths. Over a
 * bound, the rest is listed as not covered.
 */
export function snapshotProject(root: string, o: SnapshotOptions = {}): ProjectSnapshot {
  const maxFiles = Math.min(o.maxFiles ?? MAX_FILES, MAX_FILES);
  const maxBytes = Math.min(o.maxBytes ?? MAX_BYTES, MAX_BYTES);
  const excluded = new Set((o.exclude ?? []).map((e) => e.replace(/\\/g, "/").replace(/\/+$/, "")));
  const files: Record<string, FileEntry> = {};
  const uncovered: string[] = [...excluded].toSorted(cmp);
  let incomplete: ProjectSnapshot["incomplete"] = null;
  let count = 0;
  let bytes = 0;
  const queue: string[] = o.under ? [] : [""];
  const stopAt = (rest: readonly string[], why: NonNullable<ProjectSnapshot["incomplete"]>) => {
    incomplete ??= why;
    uncovered.push(...rest);
  };
  for (const r of o.under ?? []) {
    if (!inIntegrityScope(r) || [...excluded].some((x) => r === x || r.startsWith(`${x}/`))) {
      continue;
    }
    let st: fs.Stats;
    try {
      st = fs.lstatSync(path.join(root, r));
    } catch (err) {
      if (!absentByName(err, path.join(root, r))) {
        stopAt([r], "unreadable");
      }
      continue;
    }
    if (st.isDirectory()) {
      queue.push(r);
      continue;
    }
    try {
      const e = entryOf(path.join(root, r), o.prior?.[r] ?? null);
      if (e) {
        files[r] = e;
        count++;
        bytes += e.kind === "file" ? e.size : 0;
      }
    } catch {
      stopAt([r], "unreadable");
    }
  }
  while (queue.length) {
    const dir = queue.shift() as string;
    let names: string[];
    try {
      names = fs.readdirSync(path.join(root, dir)).toSorted(cmp);
    } catch {
      stopAt([dir], "unreadable");
      continue;
    }
    for (let i = 0; i < names.length; i++) {
      const rel = dir ? `${dir}/${names[i]}` : names[i];
      if (!inIntegrityScope(rel) || excluded.has(rel)) {
        continue;
      }
      if (incomplete === "too-many-files" || incomplete === "too-many-bytes") {
        uncovered.push(rel);
        continue;
      }
      const abs = path.join(root, rel);
      let st: fs.Stats;
      try {
        st = fs.lstatSync(abs);
      } catch {
        stopAt([rel], "unreadable");
        continue;
      }
      if (st.isDirectory()) {
        queue.push(rel);
        continue;
      }
      if (count >= maxFiles) {
        stopAt(
          names.slice(i).map((n) => (dir ? `${dir}/${n}` : n)),
          "too-many-files",
        );
        uncovered.push(...queue.splice(0));
        break;
      }
      // Past the byte bound: recorded by identity (its content not read), so the
      // record still covers it and any later change to it is found.
      if (bytes + (st.isFile() ? st.size : 0) > maxBytes) {
        try {
          const prior = o.prior?.[rel] ?? null;
          const e =
            prior?.kind === "file" && prior.stat === statKey(fs.lstatSync(abs, { bigint: true }))
              ? prior
              : identityEntry(abs);
          if (e) {
            files[rel] = e;
            count++;
          }
        } catch {
          stopAt([rel], "unreadable");
        }
        continue;
      }
      try {
        const e = entryOf(abs, o.prior?.[rel] ?? null);
        if (e) {
          files[rel] = e;
          count++;
          bytes += e.kind === "file" ? e.size : 0;
        }
      } catch {
        stopAt([rel], "unreadable");
      }
    }
  }
  const unc = [...new Set(uncovered)].filter((u) => inIntegrityScope(u)).toSorted(cmp);
  return { root, files, uncovered: unc.length > MAX_UNCOVERED ? [""] : unc, incomplete };
}

// Bounds of the walk for what a checked action wrote beyond the snapshot's bounds (lateWrites).
const MAX_LATE_VISITS = 400_000;
const MAX_LATE_BYTES = 16 * 1024 * 1024 * 1024;

/**
 * What a checked action that may write changed in the part of the project a
 * bounded walk did not cover (`snap.uncovered`): every file or link there whose
 * change time is not before `since` (the action's start, less the clock slack),
 * with its entry. Only metadata is read for the rest; a file is digested only
 * when it changed then. Over a bound the rest stays not covered (fail closed:
 * decided at its next use as before). A build's large outputs (session
 * 7b2243a5: build-cpu/lib/libopenmc.so after an approved `cmake --build`) lie
 * past the snapshot's byte bound; without this they stayed "not covered by the
 * recorded state", so every later line that ran them asked.
 */
export function lateWrites(
  root: string,
  snap: ProjectSnapshot,
  since: number,
  exclude: readonly string[] = [],
): Record<string, FileEntry> {
  const out: Record<string, FileEntry> = {};
  if (snap.uncovered.length === 0) {
    return out;
  }
  const excluded = new Set(exclude.map((e) => e.replace(/\\/g, "/").replace(/\/+$/, "")));
  const skip = (rel: string) =>
    !inIntegrityScope(rel) || [...excluded].some((x) => rel === x || rel.startsWith(`${x}/`));
  let visits = 0;
  let bytes = 0;
  const queue = snap.uncovered.includes("") ? [""] : [...snap.uncovered];
  while (queue.length) {
    const rel = queue.shift() as string;
    if (rel !== "" && skip(rel)) {
      continue;
    }
    if (++visits > MAX_LATE_VISITS) {
      return out;
    }
    const abs = rel === "" ? root : path.join(root, rel);
    let st: fs.BigIntStats;
    try {
      st = fs.lstatSync(abs, { bigint: true });
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      let names: string[];
      try {
        names = fs.readdirSync(abs).toSorted(cmp);
      } catch {
        continue;
      }
      for (const n of names) {
        queue.push(rel === "" ? n : `${rel}/${n}`);
      }
      continue;
    }
    if (Object.hasOwn(snap.files, rel)) {
      continue; // covered by the walk
    }
    if (Number(st.ctimeNs / 1_000_000n) < since - CLOCK_SLACK_MS) {
      continue; // not changed while the action ran
    }
    if (st.isFile() && bytes + Number(st.size) > MAX_LATE_BYTES) {
      return out;
    }
    try {
      const e = entryOf(abs, null);
      if (e) {
        out[rel] = e;
        bytes += e.kind === "file" ? e.size : 0;
      }
    } catch {
      /* unreadable: stays not covered */
    }
  }
  return out;
}

function coveredBy(uncovered: readonly string[], rel: string): boolean {
  return !uncovered.some((u) => u === "" || rel === u || rel.startsWith(`${u}/`));
}

/** Same content: digest and executable bit for a file, target for a link. */
export function sameEntry(a: FileEntry | null, b: FileEntry | null): boolean {
  if (!a || !b) {
    return a === b;
  }
  if (a.kind === "file" && b.kind === "file") {
    return a.sha256 === b.sha256 && a.exec === b.exec;
  }
  if (a.kind === "link" && b.kind === "link") {
    return a.target === b.target;
  }
  return a.kind === b.kind;
}

// ─── Ledger ─────────────────────────────────────────────────────────────

export type ChangeSource = "launch" | "watch" | "use" | "rescan";

/** A change nobody's checked action made: the evidence. */
export type ChangeRecord = Readonly<{
  path: string;
  source: ChangeSource;
  at: number;
  before: FileEntry | null;
  after: FileEntry | null;
  /** false: the recorded state never covered this path (a bound, an unreadable directory). */
  covered: boolean;
}>;

export type FileIntegrityEvent = Readonly<{
  type:
    | "baseline"
    | "detected"
    | "reverted"
    | "blocked"
    | "asked"
    | "inspected"
    | "used"
    | "contained"
    | "build-file"
    | "approved"
    | "accepted"
    | "gated-write"
    | "agent-action"
    | "watch-lost"
    // A __pycache__ file flagged as changed outside the agent that the interpreter makes byte for
    // byte from its source (pycMatchesSources): the flag is cleared.
    | "pyc-verified";
  at: number;
  paths: readonly string[];
  /** Plain words: digests before/after, sizes, line counts, the reason code; never content. */
  detail: string;
}>;

type Approval = { sha256: string; at: number; callId: string | null };

export type LedgerState = {
  v: 1;
  root: string;
  /** null: never recorded (nothing is covered until a launch snapshot). */
  recordedAt: number | null;
  files: Record<string, FileEntry>;
  uncovered: string[];
  changed: Record<string, ChangeRecord>;
  approvals: Record<string, Approval>;
  asked: Record<
    string,
    {
      at: number;
      files: { path: string; sha256: string }[];
      /** The call is a git commit asked of a person: the directory git runs in and HEAD before it. */
      commit?: { dir: string; head: string | null };
    }
  >;
  /**
   * Where the recorded content of each path is kept (./file-baseline.ts): for a clean
   * file its current content, for a changed one its content before the change.
   */
  kept?: Record<string, KeptRef>;
  /** Paths the agent changed (gated writes, its checked commands) since they were last accepted or committed. */
  agent?: Record<string, number>;
  /** How many kept references each stored copy has, and the bytes the copies take (kept in step with `kept`). */
  copies?: Record<string, number>;
  copyBytes?: number;
  /** Recorded paths that configure what git starts (kept in step with `files`). */
  gitPaths?: string[];
  /**
   * Checked actions running now: a change meanwhile is theirs only inside
   * their write scope. A number is a record written before scopes (write
   * scope: anything, read set: nothing).
   */
  actions: Record<string, number | RunningAction>;
  /** Actions that ended recently (a second end of one is a no-op). */
  ended?: string[];
  events: FileIntegrityEvent[];
};

/**
 * What a checked action may change and what it reads, as its decision
 * decided (absolute paths or relative to the project; outside the project
 * they are ignored, an ancestor of the project covers all of it).
 * writes: "none" (a read-only command, a read), exact paths (a redirect, an
 * in-place edit), or "any" (contained execution, a call a person approved,
 * an MCP tool). reads: path prefixes (each covers itself and everything
 * below), or "any".
 */
export type AuditedActionScope = Readonly<{
  writes: "none" | "any" | readonly string[];
  reads: "any" | readonly string[];
  /**
   * The call runs Python on the host, which writes the bytecode of the modules it
   * imports beside them (`__pycache__/*.pyc`): those are its doing too.
   */
  bytecode?: boolean;
  /**
   * Base interpreters the call's Python runs that the person trusted by content
   * (./base-interpreter-pin.ts, the venv-trust store): beside the system's own, the
   * bytecode they make is recompiled with them to check it (pycMatchesSource).
   */
  bytecodePins?: readonly BaseInterpreterPin[];
}>;

type RunningAction = {
  at: number;
  /** The session whose call this is, and whether it runs contained (the trace records both). */
  session?: string;
  contained?: boolean;
  /** A person approved the call (the trace records it). */
  approved?: boolean;
  /** It runs Python on the host: the bytecode it leaves in __pycache__ is its doing. */
  bytecode?: boolean;
  /** The trusted base interpreters it runs (AuditedActionScope.bytecodePins). */
  bytecodePins?: BaseInterpreterPin[];
  writes: "none" | "any" | string[];
  reads: "any" | string[];
  /** Paths in the read set changed outside the agent while it ran (sticky: a revert does not clear it). */
  outside: string[];
};

/** What ending a checked action found. */
export type AuditedActionEnd = Readonly<{
  /** Whether a running action of this id was ended now (false: unknown or already ended). */
  ended: boolean;
  /** Paths changed outside the agent while it ran (flagged now or by the watcher). */
  outside: readonly string[];
  /** Of those, the ones in its read set: its output may carry them and is withheld. */
  outsideReads: readonly string[];
}>;

export type PathStatus = Readonly<{
  path: string;
  state: "clean" | "changed" | "approved" | "absent";
  entry: FileEntry | null;
  change: ChangeRecord | null;
}>;

export type LaunchComparison = Readonly<{
  /** No earlier record: this snapshot becomes the baseline (nothing to compare). */
  firstRun: boolean;
  /** Changes found now. */
  found: readonly ChangeRecord[];
  /** Every change still outstanding (found now or earlier, not reverted or accepted). */
  outstanding: readonly ChangeRecord[];
  incomplete: ProjectSnapshot["incomplete"];
}>;

export type IntegrityAudit = (e: FileIntegrityEvent) => void | Promise<void>;

/**
 * One file the agent touched: every change the record credits to the agent
 * (a gated write the host made for a tool call, or what a checked command,
 * contained or not, changed while it ran), in order, never pruned by an
 * acceptance or a commit. What `ecwctl files` shows as "touched by the agent".
 */
export type TraceRecord = Readonly<{
  v: 1;
  at: number;
  /** Relative to the project ("/"-separated). */
  path: string;
  op: "create" | "write" | "delete" | "mode" | "link";
  /** The tool call that made it (null: a gated write named without one). */
  callId: string | null;
  /** How it was seen: the host's own write for a tool call, or the end of a checked command. */
  via: "gated-write" | "checked-call";
  /** The agent session whose call it was, when the engine named it. */
  session?: string;
  /** The checked call ran contained (its effects came from a contained run). */
  contained?: true;
  /** A person approved the checked call (it was asked, and ran). */
  approved?: true;
  before: TraceSide | null;
  after: TraceSide | null;
  /** Executable content before or after (../executable-content.ts): its prior version is always in history. */
  executable: ExecutableKind | null;
  /** A build file: review it before building outside Enclawed. */
  buildFile: boolean;
}>;

export type TraceSide = Readonly<
  | { kind: "file"; sha256: string; size: number; exec: boolean }
  | { kind: "link"; target: string }
  | { kind: "special" }
>;

/** Where the trace is kept (outside the project): appended to, read back in order. */
export type TraceSink = {
  append(r: TraceRecord): void;
  read(): TraceRecord[];
};

/** A trace in memory (tests, a ledger without a file). */
export function memoryTraceSink(): TraceSink {
  const all: TraceRecord[] = [];
  return { append: (r) => void all.push(r), read: () => [...all] };
}

/** A trace in a JSON-lines file (mode 0600), one record per line; a torn last line is skipped. */
export function fileTraceSink(file: string): TraceSink {
  return {
    append(r) {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      fs.appendFileSync(file, `${JSON.stringify(r)}\n`, { mode: 0o600 });
    },
    read() {
      let text = "";
      try {
        text = fs.readFileSync(file, "utf8");
      } catch {
        return [];
      }
      const out: TraceRecord[] = [];
      for (const line of text.split("\n")) {
        if (!line) {
          continue;
        }
        try {
          const r = JSON.parse(line) as TraceRecord;
          if (r?.v === 1 && typeof r.path === "string") {
            out.push(r);
          }
        } catch {
          /* a torn line (a crash mid-append) */
        }
      }
      return out;
    },
  };
}

/** One path the agent touched, summed over its trace records (`ecwctl files`). */
export type TouchedFile = Readonly<{
  path: string;
  /** Every operation, in order. */
  ops: readonly TraceRecord["op"][];
  first: number;
  last: number;
  callIds: readonly string[];
  /** Its state after the agent's last change (null: deleted). */
  now: TraceSide | null;
  executable: ExecutableKind | null;
  buildFile: boolean;
}>;

/** The trace summed per path, executables and build files first, then by path. */
export function touchedFiles(records: readonly TraceRecord[]): TouchedFile[] {
  const by = new Map<string, TouchedFile>();
  for (const r of records) {
    const t = by.get(r.path);
    by.set(r.path, {
      path: r.path,
      ops: [...(t?.ops ?? []), r.op],
      first: t?.first ?? r.at,
      last: r.at,
      callIds: [...new Set([...(t?.callIds ?? []), ...(r.callId ? [r.callId] : [])])],
      now: r.after,
      executable: r.executable ?? t?.executable ?? null,
      buildFile: r.buildFile || Boolean(t?.buildFile),
    });
  }
  const rank = (t: TouchedFile) => (t.executable || t.buildFile ? 0 : 1);
  return [...by.values()].toSorted((a, b) => rank(a) - rank(b) || cmp(a.path, b.path));
}

function traceSide(e: FileEntry | null): TraceSide | null {
  if (!e) {
    return null;
  }
  return e.kind === "file"
    ? { kind: "file", sha256: e.sha256, size: e.size, exec: e.exec }
    : e.kind === "link"
      ? { kind: "link", target: e.target }
      : { kind: "special" };
}

function traceOp(before: FileEntry | null, after: FileEntry | null): TraceRecord["op"] {
  if (!after) {
    return "delete";
  }
  if (after.kind === "link") {
    return "link";
  }
  if (!before) {
    return "create";
  }
  if (before.kind === "file" && after.kind === "file" && before.sha256 === after.sha256) {
    return before.exec !== after.exec ? "mode" : "write";
  }
  return "write";
}

/** The recorded content of a path changed outside the agent: what putting the change back writes. */
export type Baseline = Readonly<{
  path: string;
  /** The recorded entry before the change (null: the path did not exist, putting back deletes it). */
  before: FileEntry | null;
  /** The bytes of a recorded file (checked against its digest), or null. */
  content: Buffer | null;
  /** Where it was found: git (HEAD's blob), copy (the store), the record itself (link, absent), or none (not kept). */
  kept: "git" | "copy" | "link" | "absent" | "none";
}>;

/** What a person's approved commit accepted. */
export type CommitAcceptance = Readonly<{
  /** The new commit, or null when HEAD did not move (nothing was committed). */
  commit: string | null;
  /** Changes outside the agent the commit includes as they are on disk: accepted now. */
  accepted: readonly string[];
  /** Every project path the commit includes as it is on disk (relative): its history may be pruned. */
  committed: readonly string[];
}>;

interface Backend {
  /**
   * The record. shared: the backend's own object (read-only for the caller,
   * or owned under the lock by mutate); otherwise a copy the caller may keep.
   */
  load(o?: { shared?: boolean }): LedgerState | null;
  save(s: LedgerState): void;
  /** Forget any object load returned shared (a change of it failed midway). */
  invalidate?(): void;
  /** wait false: throw LedgerBusyError at once when another process holds the record. */
  locked<T>(fn: () => T, wait?: boolean): T;
}

/** The record is held by another process and the caller asked not to wait (an event loop that must not stall). */
export class LedgerBusyError extends Error {
  readonly code = "ledger-busy" as const;
  constructor(file: string) {
    super(`the file-integrity record ${file} is held by another process`);
    this.name = "LedgerBusyError";
  }
}

/**
 * Runs `fn` (a ledger call made with { wait: false }) until the record is
 * free, yielding to the event loop between tries (never blocking it), up to
 * `timeoutMs` on the monotonic clock. For a long-lived process (a launcher)
 * whose event loop must keep running.
 */
export async function whenLedgerFree<T>(fn: () => T, o: { timeoutMs?: number } = {}): Promise<T> {
  const deadline = performance.now() + (o.timeoutMs ?? LOCK_WAIT_MS);
  for (;;) {
    try {
      return fn();
    } catch (err) {
      if (!(err instanceof LedgerBusyError) || performance.now() > deadline) {
        throw err;
      }
    }
    await new Promise((r) => setTimeout(r, 5));
  }
}

const RECORDS = new Set([
  "files",
  "uncovered",
  "changed",
  "approvals",
  "asked",
  "actions",
  "ended",
  "kept",
  "agent",
  "events",
]);

/**
 * The record, with every change to it or to one of its maps noted (so an
 * unchanged record is not written). Nested values are changed only by
 * replacing them in their map (or through log, which marks it too).
 */
function tracked(s: LedgerState, mark: () => void): LedgerState {
  const wrapped = new Map<string, { target: object; proxy: object }>();
  const watch = (o: object): object =>
    new Proxy(o, {
      set(t, k, v) {
        mark();
        return Reflect.set(t, k, v);
      },
      deleteProperty(t, k) {
        mark();
        return Reflect.deleteProperty(t, k);
      },
    });
  return new Proxy(s, {
    get(t, k, r) {
      const v: unknown = Reflect.get(t, k, r);
      if (typeof k !== "string" || !RECORDS.has(k) || !v || typeof v !== "object") {
        return v;
      }
      let w = wrapped.get(k);
      if (!w || w.target !== v) {
        w = { target: v, proxy: watch(v) };
        wrapped.set(k, w);
      }
      return w.proxy;
    },
    set(t, k, v) {
      mark();
      return Reflect.set(t, k, v);
    },
    deleteProperty(t, k) {
      mark();
      return Reflect.deleteProperty(t, k);
    },
  });
}

/** What one change of the record keeps (./file-baseline.ts), written when the change is saved. */
type KeepBatch = {
  /** HEAD's tree may hold the content (one git call per batch). */
  git: boolean;
  /** Paths whose recorded content becomes the entry given (null: nothing to keep). */
  want: Map<string, FileEntry | null>;
  /** Copies no longer referenced by the paths that dropped them (removed unless another path references them). */
  dropped: Set<string>;
};

/** Bound of the record of paths the agent changed (internal). */
const MAX_AGENT_PATHS = 50_000;

const empty = (root: string): LedgerState => ({
  v: 1,
  root,
  recordedAt: null,
  files: {},
  uncovered: [""],
  changed: {},
  approvals: {},
  asked: {},
  actions: {},
  kept: {},
  agent: {},
  events: [],
});

function shortSha(e: FileEntry | null): string {
  return e?.kind === "file"
    ? e.sha256.slice(0, 16)
    : e?.kind === "link"
      ? "link"
      : e
        ? e.kind
        : "absent";
}

const byIdentity = (e: FileEntry | null | undefined) =>
  e?.kind === "file" && e.sha256.startsWith(IDENTITY_PREFIX);

/** Two file entries of which exactly one is recorded by identity. */
function representationDiffers(a: FileEntry | null, b: FileEntry | null): boolean {
  return a?.kind === "file" && b?.kind === "file" && byIdentity(a) !== byIdentity(b);
}

/** The change in plain words: digests, sizes, line counts (no content). */
export function changeSummary(c: ChangeRecord): string {
  const b = c.before;
  const a = c.after;
  const parts = [`sha256 ${shortSha(b)} -> ${shortSha(a)}`];
  if (b?.kind === "file" || a?.kind === "file") {
    const bs = b?.kind === "file" ? b.size : 0;
    const as = a?.kind === "file" ? a.size : 0;
    const bl = b?.kind === "file" ? b.lines : 0;
    const al = a?.kind === "file" ? a.lines : 0;
    parts.push(`${bs} -> ${as} bytes`);
    // A file recorded by identity has no line count.
    if (!byIdentity(b) && !byIdentity(a)) {
      parts.push(
        `${bl} -> ${al} lines (at least ${Math.max(0, al - bl)} added, ${Math.max(0, bl - al)} removed)`,
      );
    }
    if (b?.kind === "file" && a?.kind === "file" && b.exec !== a.exec) {
      parts.push(a.exec ? "made executable" : "no longer executable");
    }
  }
  if (b?.kind === "link" || a?.kind === "link") {
    parts.push(
      `link target ${b?.kind === "link" ? JSON.stringify(b.target) : "none"} -> ${a?.kind === "link" ? JSON.stringify(a.target) : "none"}`,
    );
  }
  if (!b && c.covered) {
    parts.push("created");
  }
  if (!a) {
    parts.push("deleted");
  }
  if (!c.covered) {
    parts.push("not covered by the recorded state");
  }
  return parts.join(", ");
}

/**
 * The record of a project's files at the last audited state, the changes
 * nobody's checked action made, and the approvals a person gave. Every
 * method reads the current record (several processes share one file); the
 * ones that change it hold the ledger's lock.
 */
export class FileIntegrityLedger {
  readonly root: string;
  private readonly backend: Backend;
  private readonly audit: IntegrityAudit | null;
  private readonly snapOpts: SnapshotOptions;
  private readonly now: () => number;
  /** The record's own file, when it has one (never part of the record, never judged). */
  readonly own: string | null;
  /** Where copies of recorded content are kept (null: none are kept). */
  readonly store: ContentStore | null;
  private readonly useGit: boolean;
  private repoCache: GitRepo | null | undefined = undefined;
  private batch: KeepBatch | null = null;
  /** Every file the agent touched (TraceRecord), kept outside the project; null: not traced. */
  readonly trace: TraceSink | null;
  // Trace records of the change being made: appended once the record is saved.
  private traceBatch: TraceRecord[] | null = null;

  constructor(
    root: string,
    backend: Backend,
    o: {
      audit?: IntegrityAudit | null;
      snapshot?: SnapshotOptions;
      now?: () => number;
      own?: string | null;
      store?: ContentStore | null;
      /** false: never read git (tests of a project outside any repository). */
      git?: boolean;
      trace?: TraceSink | null;
    } = {},
  ) {
    this.trace = o.trace ?? null;
    this.root = path.resolve(root);
    this.backend = backend;
    this.audit = o.audit ?? null;
    this.now = o.now ?? Date.now;
    this.own = o.own ? path.resolve(o.own) : null;
    this.store = o.store ?? null;
    this.useGit = o.git !== false;
    // The record's directory inside the project (a project at the state directory's parent) is left out.
    const ownDir = this.own ? path.relative(this.root, path.dirname(this.own)) : null;
    const inside = ownDir !== null && !ownDir.startsWith("..") && !path.isAbsolute(ownDir);
    this.snapOpts = inside
      ? {
          ...o.snapshot,
          exclude: [
            ...(o.snapshot?.exclude ?? []),
            ownDir === "" ? path.basename(this.own as string) : ownDir.split(path.sep).join("/"),
          ],
        }
      : (o.snapshot ?? {});
  }

  /** The current record (a copy). Throws when the record is unreadable or for another project. */
  state(): LedgerState {
    return this.loaded(false);
  }

  // The record as the backend holds it (not a copy): only read, never kept or changed.
  private peek(): LedgerState {
    return this.loaded(true);
  }

  private loaded(shared: boolean): LedgerState {
    const s = this.backend.load({ shared });
    if (s && s.root !== this.root) {
      throw new Error(`the file-integrity record is for ${s.root}, not ${this.root}`);
    }
    return s ?? empty(this.root);
  }

  /** The path relative to the project ("/"-separated), or null outside it. */
  relOf(p: string): string | null {
    const abs = path.resolve(this.root, p);
    const rel = path.relative(this.root, abs);
    if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) {
      return null;
    }
    const r = rel.split(path.sep).join("/");
    return inIntegrityScope(r) ? r : null;
  }

  snapshot(prior?: Readonly<Record<string, FileEntry>> | null): ProjectSnapshot {
    return snapshotProject(this.root, { ...this.snapOpts, prior: prior ?? null });
  }

  // Changes the record under its lock: the record as held (no copy), every
  // change noted, written only when something changed. A failure midway
  // drops the held object (the next load reads the file again).
  private mutate<T>(
    fn: (s: LedgerState, log: (e: Omit<FileIntegrityEvent, "at">) => void, k: KeepBatch) => T,
    o: { wait?: boolean } = {},
  ): T {
    const pending: FileIntegrityEvent[] = [];
    const out = this.backend.locked(() => {
      const raw = this.loaded(true);
      let dirty = false;
      const s = tracked(raw, () => {
        dirty = true;
      });
      try {
        s.kept ??= {};
        s.agent ??= {};
        const log = (e: Omit<FileIntegrityEvent, "at">) => {
          const ev = { ...e, at: this.now() };
          s.events.push(ev);
          pending.push(ev);
        };
        const k: KeepBatch = { git: false, want: new Map(), dropped: new Set() };
        this.batch = k;
        const traced: TraceRecord[] = [];
        this.traceBatch = traced;
        let r: T;
        try {
          r = fn(s, log, k);
        } finally {
          this.batch = null;
          this.traceBatch = null;
        }
        this.flushKeep(s, k);
        if (s.events.length > MAX_EVENTS) {
          s.events.splice(0, s.events.length - MAX_EVENTS);
        }
        if (dirty) {
          this.backend.save(raw);
        }
        // Under the record's lock, after it is saved: in order across processes.
        for (const t of traced) {
          this.trace?.append(t);
        }
        return r;
      } catch (err) {
        this.backend.invalidate?.();
        throw err;
      }
    }, o.wait !== false);
    for (const e of pending) {
      try {
        void Promise.resolve(this.audit?.(e)).catch(() => {});
      } catch {
        /* the ledger's own event log keeps it */
      }
    }
    return out;
  }

  /** The git repository holding the project (looked up once), or null. */
  private repo(): GitRepo | null {
    if (this.repoCache === undefined) {
      this.repoCache = this.useGit ? gitRepoOf(this.root) : null;
    }
    return this.repoCache;
  }

  /** The path's recorded content becomes `e` (kept when the change is saved). */
  private keep(rel: string, e: FileEntry | null): void {
    this.batch?.want.set(rel, e);
  }

  /**
   * The agent changed this path (a gated write, its checked command). A build
   * file is flagged (a "build-file" event): the commit's question names it.
   */
  private noteAgent(
    s: LedgerState,
    rel: string,
    log?: (e: Omit<FileIntegrityEvent, "at">) => void,
    t?: Readonly<{
      before: FileEntry | null;
      after: FileEntry | null;
      callId: string | null;
      via: TraceRecord["via"];
      session?: string;
      contained?: boolean;
      approved?: boolean;
    }>,
  ): void {
    if (t && this.trace) {
      // The trace is the complete record: a failure to append it is the call's failure.
      const abs = path.join(this.root, rel);
      const runnable = (e: FileEntry | null) =>
        e?.kind === "file" ? (e.exec ? "exec-bit" : e.runnable ? "shebang" : null) : null;
      (this.traceBatch ?? []).push({
        v: 1,
        at: this.now(),
        path: rel,
        op: traceOp(t.before, t.after),
        callId: t.callId,
        via: t.via,
        before: traceSide(t.before),
        after: traceSide(t.after),
        executable: runnable(t.before) ?? runnable(t.after) ?? executableKindOfPath(abs, this.root),
        buildFile: isBuildFilePath(rel),
        ...(t.session ? { session: t.session } : {}),
        ...(t.contained ? { contained: true as const } : {}),
        ...(t.approved ? { approved: true as const } : {}),
      });
    }
    const a = (s.agent ??= {});
    const fresh = !Object.hasOwn(a, rel);
    if (!fresh || Object.keys(a).length < MAX_AGENT_PATHS) {
      a[rel] = this.now();
    }
    if (fresh && isBuildFilePath(rel)) {
      log?.({
        type: "build-file",
        paths: [rel],
        detail:
          "build file changed by the agent: review it before a build outside Enclawed (the commit's question names it)",
      });
    }
  }

  // Keeps the recorded content of the paths a change of the record named
  // (./file-baseline.ts): HEAD's blob when git holds the file as it is, else a
  // copy within the bounds (not for a file git ignores); releases copies no
  // path references any more. Content that no longer matches its digest is not
  // kept (the file is changing; its next check detects it).
  private flushKeep(s: LedgerState, k: KeepBatch): void {
    const kept = (s.kept ??= {});
    const store = this.store;
    countCopies(s);
    const todo: [string, Extract<FileEntry, { kind: "file" }>][] = [];
    for (const [rel, e] of k.want) {
      const old = kept[rel];
      if (e?.kind !== "file" || s.changed[rel] || e.sha256.startsWith(IDENTITY_PREFIX)) {
        if (!s.changed[rel]) {
          setKept(s, rel, null, k);
        }
        continue;
      }
      if (old && old.sha256 === e.sha256 && (old.at === "git" || store?.has(old.sha256))) {
        continue;
      }
      setKept(s, rel, null, k);
      if (store && e.size <= MAX_KEPT_FILE_BYTES) {
        todo.push([rel, e]);
      }
    }
    if (store && todo.length) {
      const repo = this.repo();
      const head = repo && k.git ? gitHeadOf(repo) : null;
      const tree = repo && head ? gitTreeOf(repo, head) : null;
      const copies: typeof todo = [];
      for (const [rel, e] of todo) {
        const t = repo && tree ? topRelOf(repo, this.root, rel) : null;
        const blob = t ? tree?.get(t) : undefined;
        if (blob && head) {
          const data = readPlainFile(path.join(this.root, rel), MAX_KEPT_FILE_BYTES);
          if (data && sha256Of(data) === e.sha256 && gitBlobId(data, blob.length) === blob) {
            setKept(s, rel, { sha256: e.sha256, size: e.size, at: "git", blob, commit: head }, k);
            continue;
          }
        }
        if (store.has(e.sha256)) {
          setKept(s, rel, { sha256: e.sha256, size: e.size, at: "copy" }, k);
          continue;
        }
        copies.push([rel, e]);
      }
      if (copies.length) {
        const tops = repo ? copies.map(([rel]) => topRelOf(repo, this.root, rel)) : [];
        const ignored = repo
          ? gitIgnoredOf(
              repo,
              tops.filter((t): t is string => t !== null),
            )
          : new Set<string>();
        copies.forEach(([rel, e], i) => {
          const t = tops[i];
          // What the copies take is counted in the record (no walk of the store or the map).
          if ((t && ignored.has(t)) || (s.copyBytes ?? 0) + onDisk(e.size) > MAX_KEPT_BYTES) {
            return;
          }
          const data = readPlainFile(path.join(this.root, rel), MAX_KEPT_FILE_BYTES);
          if (!data || sha256Of(data) !== e.sha256 || !store.put(e.sha256, data)) {
            return;
          }
          setKept(s, rel, { sha256: e.sha256, size: e.size, at: "copy" }, k);
        });
      }
    }
    if (store) {
      for (const sha of k.dropped) {
        if (!s.copies?.[sha]) {
          store.remove(sha);
        }
      }
    }
  }

  // Verifies one path against the record, flagging a change nobody's checked action made.
  private verify(
    s: LedgerState,
    rel: string,
    source: ChangeSource,
    log: (e: Omit<FileIntegrityEvent, "at">) => void,
    current?: FileEntry | null,
  ): PathStatus {
    const prior = s.files[rel] ?? null;
    const ch = s.changed[rel] ?? null;
    let cur = current === undefined ? entryOf(path.join(this.root, rel), prior) : current;
    // One recorded by content and the other by identity (the byte bound crossed): only a
    // representation change. Read again against the record's own entry: the same file is
    // that entry; a file whose identity changed is hashed and compared by content.
    const ref = prior ?? ch?.before ?? null;
    if (current !== undefined && representationDiffers(ref, cur)) {
      cur = entryOf(path.join(this.root, rel), ref);
    }
    // A change recorded across that switch by an earlier version (before by content, after by
    // identity, the record's entry now by identity too) is not a change: read the file against
    // the change's own before (the same file is that entry; one whose identity moved is hashed).
    if (ch && representationDiffers(ch.before, cur)) {
      cur = entryOf(path.join(this.root, rel), ch.before);
    }
    if (ch) {
      if (sameEntry(cur, ch.before) && ch.covered) {
        delete s.changed[rel];
        delete s.approvals[rel];
        setEntry(s, rel, cur);
        this.keep(rel, cur);
        log({
          type: "reverted",
          paths: [rel],
          detail: `back to the recorded state (sha256 ${shortSha(cur)})`,
        });
        return { path: rel, state: cur ? "clean" : "absent", entry: cur, change: null };
      }
      let c = ch;
      if (!sameEntry(cur, ch.after)) {
        c = { ...ch, after: cur, at: this.now(), source };
        s.changed[rel] = c;
        delete s.approvals[rel];
        setEntry(s, rel, cur);
        markOutside(s, rel, cur);
        log({ type: "detected", paths: [rel], detail: changeSummary(c) });
      }
      if (!cur) {
        return { path: rel, state: "absent", entry: null, change: c };
      }
      const ap = s.approvals[rel];
      const approved = ap && cur.kind === "file" && ap.sha256 === cur.sha256;
      return { path: rel, state: approved ? "approved" : "changed", entry: cur, change: c };
    }
    const recorded = Object.hasOwn(s.files, rel);
    if (recorded ? sameEntry(prior, cur) : cur === null) {
      if (cur && prior !== cur) {
        s.files[rel] = cur;
      }
      return { path: rel, state: cur ? "clean" : "absent", entry: cur, change: null };
    }
    if (duringAction(s, rel, cur)) {
      // A checked command whose write scope covers this path is running and
      // the file changed after it started: the change is attributed to it,
      // and recorded when it ends. Any other change is outside the agent.
      return { path: rel, state: cur ? "clean" : "absent", entry: cur, change: null };
    }
    const c: ChangeRecord = {
      path: rel,
      source,
      at: this.now(),
      before: prior,
      after: cur,
      covered: recorded || coveredBy(s.uncovered, rel),
    };
    s.changed[rel] = c;
    setEntry(s, rel, cur);
    markOutside(s, rel, cur);
    log({ type: "detected", paths: [rel], detail: changeSummary(c) });
    return { path: rel, state: cur ? "changed" : "absent", entry: cur, change: c };
  }

  /**
   * At launch: the current snapshot against the recorded state. What differs
   * is recorded as changed outside the agent; the snapshot becomes the
   * recorded state (the changes stay outstanding until reverted, accepted
   * by a person outside the agent, or, for a plain file, approved).
   */
  compareAtLaunch(current: ProjectSnapshot): LaunchComparison {
    return this.mutate((s, log, k) => {
      // The recorded content of every clean file is kept (HEAD's blob or a
      // copy), so a change made before the next use can be put back; a record
      // from before content was kept keeps it from now on.
      const keepClean = () => {
        k.git = true;
        for (const rel of new Set([...Object.keys(s.files), ...Object.keys(s.kept ?? {})])) {
          if (!s.changed[rel]) {
            this.keep(rel, s.files[rel] ?? null);
          }
        }
      };
      const firstRun = s.recordedAt === null;
      const found: ChangeRecord[] = [];
      s.actions = {};
      s.ended = [];
      s.asked = {};
      if (firstRun) {
        s.files = { ...current.files };
        s.gitPaths = Object.keys(current.files)
          .filter((r) => GIT_CONFIG.test(r))
          .toSorted(cmp);
        s.uncovered = [...current.uncovered];
        s.recordedAt = this.now();
        keepClean();
        log({
          type: "baseline",
          paths: [],
          detail: `${Object.keys(current.files).length} files recorded${current.incomplete ? ` (incomplete: ${current.incomplete})` : ""}`,
        });
        return {
          firstRun,
          found,
          outstanding: Object.values(s.changed),
          incomplete: current.incomplete,
        };
      }
      const rels = [
        ...new Set([
          ...Object.keys(s.files),
          ...Object.keys(current.files),
          ...Object.keys(s.changed),
        ]),
      ].toSorted(cmp);
      for (const rel of rels) {
        const inNow = Object.hasOwn(current.files, rel);
        if (!inNow && !coveredBy(current.uncovered, rel)) {
          continue; // not seen now: decided when used
        }
        const had = s.changed[rel];
        const st = this.verify(s, rel, "launch", log, inNow ? current.files[rel] : null);
        if (st.change && st.change !== had) {
          found.push(st.change);
        }
      }
      s.uncovered = [...current.uncovered];
      s.recordedAt = this.now();
      s.gitPaths = Object.keys(s.files)
        .filter((r) => GIT_CONFIG.test(r))
        .toSorted(cmp);
      keepClean();
      return {
        firstRun,
        found,
        outstanding: Object.values(s.changed),
        incomplete: current.incomplete,
      };
    });
  }

  /** The used paths, each verified now (a new difference is flagged). */
  check(rels: readonly string[]): PathStatus[] {
    return this.mutate((s, log) =>
      [...new Set(rels)].toSorted(cmp).map((r) => this.verify(s, r, "use", log)),
    );
  }

  /** Every path in scope verified now (a rescan); returns the changes found (a running command's own changes are left to it). */
  rescan(under: readonly string[] | null = null): ChangeRecord[] {
    const roots = scopeRoots(under);
    const prior = this.peek().files;
    const snap = snapshotProject(this.root, { ...this.snapOpts, prior, under: roots });
    return this.mutate((s, log) => {
      const found: ChangeRecord[] = [];
      for (const rel of [
        ...new Set([...keysWithin(s.files, roots), ...Object.keys(snap.files)]),
      ].toSorted(cmp)) {
        const inNow = Object.hasOwn(snap.files, rel);
        if (!inNow && !coveredBy(snap.uncovered, rel)) {
          continue;
        }
        const had = s.changed[rel];
        // Read again under the lock where the walk saw something else than the record: another
        // process may have recorded a write since (the walk ran before the lock).
        const cur = this.fresh(s, rel, inNow ? snap.files[rel] : null);
        const st = this.verify(s, rel, "rescan", log, cur);
        if (st.change && st.change !== had) {
          found.push(st.change);
        }
      }
      return found;
    });
  }

  /**
   * After a gated write (the agent's own write, checked before it ran): the
   * file's new digest is the recorded state. A change flagged on the file
   * stays unless the write replaced the whole content, or the flag was this
   * very write seen before this call recorded it: by the watcher (same
   * digest), or by any scan (a fork's Bash or Read ending while this Edit
   * ran; session 7b2243a5 denied every later call on the file) when the
   * flagged content is exactly what the write was decided to produce
   * (`expectedSha256`). A change found at launch is never this write.
   */
  noteGatedWrite(
    p: string,
    op: "write" | "edit" | "delete" = "edit",
    callId: string | null = null,
    session: string | null = null,
    /**
     * SHA-256 (hex) of the content this write was decided to produce
     * (gatedWriteResult over the content before it and the tool input), or
     * null when the adapter does not know it.
     */
    expectedSha256: string | null = null,
  ): PathStatus | null {
    const rel = this.relOf(p);
    if (!rel) {
      return null;
    }
    return this.mutate((s, log) => {
      const prior = s.files[rel] ?? null;
      const cur = entryOf(path.join(this.root, rel), prior);
      const ch = s.changed[rel];
      // The flag is this very write only when what was flagged is what the write was
      // decided to produce (never the file's bytes now: an outside write right after the
      // Edit would be cleared as the agent's own). By the watcher, the digest it saw.
      const thisWrite =
        ch !== undefined &&
        ch.source !== "launch" &&
        (expectedSha256 !== null
          ? ch.after?.kind === "file" &&
            ch.after.sha256 === expectedSha256 &&
            cur?.kind === "file" &&
            cur.sha256 === expectedSha256
          : ch.source === "watch" && sameEntry(cur, ch.after));
      // The bytes there now are the agent's only when they are what this write was decided to
      // produce: a person's save between the write and this note is not the agent's (agent undo
      // then overwrote it: round 15). Unknown (no expected digest): as before.
      const agents =
        expectedSha256 === null || cur?.kind !== "file" || cur.sha256 === expectedSha256;
      if (agents) {
        this.noteAgent(s, rel, log, {
          before: prior,
          after: cur,
          callId,
          via: "gated-write",
          ...(session ? { session } : {}),
        });
      } else if (s.agent) {
        delete s.agent[rel];
      }
      log({
        type: "gated-write",
        paths: [rel],
        detail: `${op}, sha256 ${shortSha(cur)}${agents ? "" : " (not the bytes it was decided to write)"}`,
      });
      if (ch && !(op === "write" || op === "delete" || thisWrite)) {
        // The outside change is still in the file: it stays flagged; an
        // approval carries over the agent's own edit.
        const ap = s.approvals[rel];
        if (
          ap &&
          ch.after?.kind === "file" &&
          ap.sha256 === ch.after.sha256 &&
          cur?.kind === "file"
        ) {
          s.approvals[rel] = { ...ap, sha256: cur.sha256 };
        }
        s.changed[rel] = { ...ch, after: cur };
        setEntry(s, rel, cur);
        return { path: rel, state: "changed", entry: cur, change: s.changed[rel] };
      }
      if (thisWrite) {
        // This very write (the agent's own, checked) was seen before this
        // call recorded it: it was never a change outside the agent.
        for (const [id, v] of Object.entries(s.actions)) {
          const a = runningOf(v);
          a.outside = a.outside.filter((r) => r !== rel);
          s.actions[id] = a;
        }
      }
      delete s.changed[rel];
      delete s.approvals[rel];
      setEntry(s, rel, cur);
      this.keep(rel, cur);
      return { path: rel, state: cur ? "clean" : "absent", entry: cur, change: null };
    });
  }

  /** A watcher event: the path verified now (null: the watcher lost track, everything is rescanned). */
  noteOutsideChange(p: string | null, o: { wait?: boolean } = {}): ChangeRecord[] {
    if (p === null) {
      this.mutate((_s, log) =>
        log({
          type: "watch-lost",
          paths: [],
          detail: "the watcher reported a change without a path",
        }),
      );
      return this.rescan();
    }
    const rel = this.relOf(p);
    if (!rel) {
      return [];
    }
    return this.mutate((s, log) => {
      const had = s.changed[rel];
      const st = this.verify(s, rel, "watch", log);
      return st.change && st.change !== had ? [st.change] : [];
    }, o);
  }

  /**
   * A checked action starts (once the call is allowed), with what its
   * decision decided it may change and reads (the engine passes the scope of
   * every call it allows: ./action-scope.ts). An action already running
   * under this id keeps its scope, so an adapter's own later call changes
   * nothing. Without a scope (an adapter bracketing a call the engine did
   * not open) it is the record's behavior before scopes: everything changed
   * after it started is credited to it, and it has no read set.
   */
  beginAuditedAction(
    id: string,
    scope?: AuditedActionScope | null,
    who?: Readonly<{ session: string | null; contained: boolean; approved?: boolean }> | null,
  ): void {
    const writes = !scope
      ? ("any" as const)
      : scope.writes === "none"
        ? ("none" as const)
        : scope.writes === "any"
          ? ("any" as const)
          : [...new Set(scope.writes.flatMap((p) => this.scopeRels(p, false)))].toSorted(cmp);
    const reads = !scope
      ? []
      : scope.reads === "any"
        ? ("any" as const)
        : [...new Set(scope.reads.flatMap((p) => this.scopeRels(p, true)))].toSorted(cmp);
    // An action that may write anything is credited with what changes while it runs: every change
    // made before it begins is found first (a call's end checks only its own scope).
    if (writes === "any" && !Object.hasOwn(this.peek().actions, id)) {
      this.rescan();
    }
    this.mutate((s) => {
      if (Object.hasOwn(s.actions, id)) {
        return;
      }
      s.actions[id] = {
        at: this.now(),
        writes,
        reads,
        outside: [],
        ...(who?.session ? { session: who.session } : {}),
        ...(who?.contained ? { contained: true } : {}),
        ...(who?.approved ? { approved: true } : {}),
        ...(scope?.bytecode ? { bytecode: true } : {}),
        ...(scope?.bytecode && scope.bytecodePins?.length
          ? { bytecodePins: [...scope.bytecodePins] }
          : {}),
      };
    });
  }

  /** A begun action that will not run (its call was blocked after all): removed, nothing credited to it. */
  dropAuditedAction(id: string): void {
    this.mutate((s) => {
      delete s.actions[id];
      s.ended = [...(s.ended ?? []).filter((x) => x !== id), id].slice(-64);
    });
  }

  // A scope path as the record's relative paths: the path as named (its
  // directory resolved) and, for a read, where it resolves to (a link's
  // target inside the project). An ancestor of the project covers all of it
  // for a read; a path outside the project is not the record's.
  private scopeRels(p: string, read: boolean): string[] {
    if (typeof p !== "string" || p === "") {
      return [];
    }
    const abs = path.resolve(this.root, p);
    const named = path.join(realpathNearestSync(path.dirname(abs)), path.basename(abs));
    const out: string[] = [];
    for (const cand of read ? [named, realpathNearestSync(abs)] : [named]) {
      if (read && isInside(cand, this.root)) {
        out.push("");
        continue;
      }
      const r = path.relative(this.root, cand);
      if (r === "" || r.startsWith("..") || path.isAbsolute(r)) {
        continue;
      }
      out.push(r.split(path.sep).join("/"));
    }
    return out;
  }

  /**
   * A checked action ended: what changed since it started inside its write
   * scope is its own and becomes the recorded state; every other change is
   * outside the agent (flagged, audited). Returns what was outside, and what
   * of that is in its read set (the caller withholds its output). Ending an
   * action that already ended does nothing; ending one never begun (an
   * adapter that brackets without beginning) credits only what changed
   * after this moment, as before scopes.
   */
  endAuditedAction(id: string, o: { wait?: boolean } = {}): AuditedActionEnd {
    const seen = this.peek();
    if ((seen.ended ?? []).includes(id)) {
      return { ended: false, outside: [], outsideReads: [] };
    }
    // Only what the action may write or reads is walked (a read-only command: its read set); an
    // action that may write anything, reads anything or has no scope: the whole project. A change
    // elsewhere is no business of this action: the next use, rescan or the watcher finds it.
    const v = seen.actions[id];
    const ra = v === undefined ? null : runningOf(v);
    // (Python on the host leaves bytecode beside whatever it imported, anywhere in the
    // project: such an action's end walks the whole project.)
    const roots =
      ra && ra.writes !== "any" && ra.reads !== "any" && !ra.bytecode
        ? scopeRoots([...(ra.writes === "none" ? [] : ra.writes), ...ra.reads])
        : null;
    const snap: ProjectSnapshot =
      roots && roots.length === 0
        ? { root: this.root, files: {}, uncovered: [], incomplete: null }
        : snapshotProject(this.root, { ...this.snapOpts, prior: seen.files, under: roots });
    // What the action may have written past the walk's bounds (lateWrites): credited below
    // like what the walk saw, so its own outputs are never "not covered" at their next use.
    const late =
      ra && (ra.writes !== "none" || ra.bytecode) && snap.uncovered.length
        ? lateWrites(this.root, snap, ra.at, this.snapOpts.exclude ?? [])
        : {};
    return this.mutate((s, log) => {
      const known = Object.hasOwn(s.actions, id);
      const a: RunningAction = known
        ? runningOf(s.actions[id])
        : { at: this.now(), writes: "any", reads: [], outside: [] };
      // Changes are the command's only when made after it started (change
      // time, which no program can set back) and inside its write scope.
      const started = a.at;
      delete s.actions[id];
      s.ended = [...(s.ended ?? []).filter((x) => x !== id), id].slice(-64);
      const accepted: string[] = [];
      const outside = new Set(a.outside);
      for (const rel of [
        ...new Set([...keysWithin(s.files, roots), ...Object.keys(snap.files)]),
      ].toSorted(cmp)) {
        const inNow = Object.hasOwn(snap.files, rel);
        if (s.changed[rel] || (!inNow && !coveredBy(snap.uncovered, rel))) {
          continue;
        }
        // The walk ran before the lock: where it saw something else than the record, read again
        // now, so a gated write another hook recorded meanwhile is never credited back to the
        // older content (session 7b2243a5: a parallel fork's Bash end undid a recorded Edit).
        const cur = this.fresh(s, rel, inNow ? snap.files[rel] : null);
        if (sameEntry(s.files[rel] ?? null, cur)) {
          setEntry(s, rel, cur);
          continue;
        }
        if (changedBefore(cur, started)) {
          this.verify(s, rel, "rescan", log, cur);
          continue;
        }
        // Bytecode credited only by the call's Python allowance: exactly what the
        // interpreter makes of its source (pycMatchesSource), never other bytes there.
        const byBytecodeOnly =
          a.writes !== "any" &&
          !(Array.isArray(a.writes) && a.writes.includes(rel)) &&
          a.bytecode === true;
        if (
          writesCover(a, rel) &&
          (!byBytecodeOnly || pycMatchesSource(path.join(this.root, rel), a.bytecodePins))
        ) {
          accepted.push(rel);
          const before = s.files[rel] ?? null;
          setEntry(s, rel, cur);
          this.keep(rel, cur);
          this.noteAgent(s, rel, log, {
            before,
            after: cur,
            callId: id,
            via: "checked-call",
            session: a.session,
            contained: a.contained,
            approved: a.approved,
          });
          continue;
        }
        if (duringAction(s, rel, cur)) {
          continue; // another running action may have made it: decided when that one ends
        }
        // Made while this action ran, outside what it may change: not the agent's.
        this.verify(s, rel, "rescan", log, cur);
        outside.add(rel);
      }
      for (const [rel, seenLate] of Object.entries(late)) {
        if (
          s.changed[rel] ||
          !writesCover(a, rel) ||
          (a.writes !== "any" &&
            !(Array.isArray(a.writes) && a.writes.includes(rel)) &&
            !pycMatchesSource(path.join(this.root, rel), a.bytecodePins))
        ) {
          continue;
        }
        const cur = this.fresh(s, rel, seenLate);
        if (!cur || sameEntry(s.files[rel] ?? null, cur)) {
          if (cur) {
            setEntry(s, rel, cur);
          }
          continue;
        }
        if (changedBefore(cur, started)) {
          continue; // changed again since the walk, before this action: decided at its use
        }
        accepted.push(rel);
        const before = s.files[rel] ?? null;
        setEntry(s, rel, cur);
        this.keep(rel, cur);
        this.noteAgent(s, rel, log, {
          before,
          after: cur,
          callId: id,
          via: "checked-call",
          session: a.session,
          contained: a.contained,
          approved: a.approved,
        });
      }
      if (!roots) {
        s.uncovered = [...snap.uncovered];
      }
      if (accepted.length) {
        log({
          type: "agent-action",
          paths: accepted.slice(0, 50),
          detail: `${accepted.length} files changed by the checked call ${JSON.stringify(id)}`,
        });
      }
      const all = [...outside].toSorted(cmp);
      const reads = all.filter((r) => readsCover(a, r));
      if (reads.length) {
        log({
          type: "blocked",
          paths: reads.slice(0, 50),
          detail: `${FILE_CHANGED_CODE}: changed outside the agent while the checked call ${JSON.stringify(id)} that reads it ran; its output is withheld from the model`,
        });
      }
      return { ended: known, outside: all, outsideReads: reads };
    }, o);
  }

  // The entry the walk saw, or, when it differs from the record, the path read again now.
  private fresh(s: LedgerState, rel: string, seen: FileEntry | null): FileEntry | null {
    const prior = s.files[rel] ?? null;
    if (sameEntry(prior, seen)) {
      return seen;
    }
    try {
      return entryOf(path.join(this.root, rel), prior);
    } catch {
      return seen;
    }
  }

  /** An "ask" was returned for a call: what the person would approve (bound to the digests now). */
  noteAsked(
    callId: string | null,
    statuses: readonly PathStatus[],
    detail: string,
    commit: { dir: string; head: string | null } | null = null,
  ): void {
    this.mutate((s, log) => {
      const files = statuses.flatMap((x) =>
        x.entry?.kind === "file" ? [{ path: x.path, sha256: x.entry.sha256 }] : [],
      );
      if (callId) {
        s.asked[callId] = { at: this.now(), files, ...(commit ? { commit } : {}) };
        const ids = Object.keys(s.asked);
        for (const old of ids.slice(0, Math.max(0, ids.length - 64))) {
          delete s.asked[old];
        }
      }
      log({ type: "asked", paths: statuses.map((x) => x.path), detail });
    });
  }

  /**
   * The call ran (the adapter's post-call event): an "ask" it carried was
   * approved by a person, so the plain files it named are approved at the
   * digests they were asked with.
   */
  noteCallRan(callId: string | null): void {
    if (!callId || !this.peek().asked[callId]) {
      return;
    }
    this.mutate((s, log) => {
      const a = s.asked[callId];
      if (!a) {
        return;
      }
      delete s.asked[callId];
      // Only an approval that changes is recorded: a file already approved at this digest
      // (or identity) stays approved as it was, and is not logged again.
      const changed = a.files.filter((f) => s.approvals[f.path]?.sha256 !== f.sha256);
      for (const f of changed) {
        s.approvals[f.path] = { sha256: f.sha256, at: this.now(), callId };
      }
      if (changed.length === 0) {
        return;
      }
      log({
        type: "approved",
        paths: changed.map((f) => f.path),
        detail: changed.map((f) => `${f.path} sha256 ${f.sha256.slice(0, 16)}`).join("; "),
      });
    });
  }

  /**
   * A changed file that runs or configures what runs was read as text (a Read, or a read-only
   * command): reading is not use, so it was allowed, and recorded here.
   */
  noteInspected(paths: readonly string[], detail: string): void {
    this.mutate((_s, log) => log({ type: "inspected", paths: [...paths], detail }));
  }

  noteBlocked(paths: readonly string[], detail: string): void {
    this.mutate((_s, log) => log({ type: "blocked", paths: [...paths], detail }));
  }

  /** Changed files an allowed call reads, edits or names (not as code): allowed, and recorded. */
  noteUsed(paths: readonly string[], detail: string): void {
    this.mutate((_s, log) => log({ type: "used", paths: [...paths], detail }));
  }

  /** Code from changed files runs in an allowed contained call: allowed, and recorded. */
  noteContained(paths: readonly string[], detail: string): void {
    this.mutate((_s, log) => log({ type: "contained", paths: [...paths], detail }));
  }

  /** These paths' agent changes were accepted by a person (their history may be pruned): no longer listed. */
  forgetAgentChanges(paths: readonly string[]): void {
    this.mutate((s) => {
      for (const p of paths) {
        const rel = this.relOf(p);
        if (rel) {
          delete s.agent?.[rel];
        }
      }
    });
  }

  /**
   * Flagged bytecode re-examined (lazily, bounded): every `__pycache__/*.pyc` flagged as changed
   * outside the agent is recompiled from its source by the system's interpreter of its version
   * (pycMatchesSources, at most PYC_RECHECK_MAX per call, each pair of pyc identity and source
   * digest examined once per process); a byte-identical one is no longer flagged (audited as
   * pyc-verified), any other stays flagged. Returns the paths cleared.
   */
  reverifyBytecode(): string[] {
    const flagged = Object.values(this.peek().changed)
      .filter((c) => BYTECODE.test(c.path) && c.after?.kind === "file")
      .map((c) => c.path)
      .filter((rel) => !pycSeen.has(pycSeenKey(this.root, rel)))
      .toSorted(cmp)
      .slice(0, PYC_RECHECK_MAX);
    if (!flagged.length) {
      return [];
    }
    const abs = flagged.map((rel) => path.join(this.root, rel));
    const ok = pycMatchesSources(abs);
    const matched = flagged.filter((_rel, i) => ok[i]);
    for (const rel of flagged) {
      pycSeen.add(pycSeenKey(this.root, rel));
    }
    if (!matched.length) {
      return [];
    }
    return this.mutate((s, log) => {
      const cleared: string[] = [];
      for (const rel of matched) {
        const c = s.changed[rel];
        const cur = entryOf(path.join(this.root, rel), null);
        // Still the bytes examined (the same file, the same digest): the flag goes.
        if (!c || !cur || cur.kind !== "file" || c.after?.kind !== "file") {
          continue;
        }
        if (cur.sha256 !== c.after.sha256 && !c.after.sha256.startsWith(IDENTITY_PREFIX)) {
          continue;
        }
        delete s.changed[rel];
        setEntry(s, rel, cur);
        cleared.push(rel);
      }
      if (cleared.length) {
        log({
          type: "pyc-verified",
          paths: cleared,
          detail: `${cleared.length} bytecode file(s) the interpreter makes byte for byte from their sources`,
        });
      }
      return cleared;
    });
  }

  /** The changes outside the agent outstanding now (read only: the record as held, not a copy). */
  changes(): Readonly<Record<string, ChangeRecord>> {
    return this.peek().changed;
  }

  /** Recorded paths that configure what git starts (hooks, config, attributes, modules). */
  gitConfigPaths(): string[] {
    const s = this.peek();
    return s.gitPaths ?? Object.keys(s.files).filter((r) => GIT_CONFIG.test(r));
  }

  /**
   * Content provenance: the (real path, SHA-256) pairs a contained run of
   * `session` left as its output (created or rewritten), by the trace. A
   * later change to such a file by anyone else replaces the pair's content,
   * so a pair matches only while the file holds what the run made.
   */
  producedByContainedRun(session: string): (real: string, sha256: string) => boolean {
    const made = new Map<string, string>();
    for (const t of this.trace?.read() ?? []) {
      const abs = path.join(this.root, t.path);
      if (t.contained && t.session === session && t.after?.kind === "file") {
        made.set(abs, t.after.sha256);
      } else {
        made.delete(abs); // a later change by another call or outside: not the run's content
      }
    }
    return (real, sha256) => made.get(real) === sha256;
  }

  /**
   * What the agent touched in `session` (every trace record of it), summed per
   * path: executables, build files, test and tool configuration and package
   * entry modules first. What an adapter shows when the session ends.
   */
  sessionTouched(session: string): TouchedFile[] {
    return touchedFiles((this.trace?.read() ?? []).filter((t) => t.session === session));
  }

  /** Build files the agent changed since they were last accepted or committed, sorted. */
  agentBuildFiles(): string[] {
    return this.agentChanged().filter((r) => isBuildFilePath(r));
  }

  /**
   * Whether a build tree's marker (CMakeCache.txt, build.ninja, ...) is the
   * build system's own, not one the agent planted: the agent has not changed it
   * since it was last accepted or committed, or what it holds now is what a
   * contained run of any session made (a contained cmake configure) or a call a
   * person approved made (a configure or build approved on the host), or what
   * it holds now is not what the agent's last change left (rewritten outside
   * the agent since). Only a marker holding what the agent wrote unasked (a
   * write tool, an unasked redirect or edit) is not.
   */
  settledMarker(abs: string, session: string | null = null): boolean {
    const rel = this.relOf(abs);
    if (!rel) {
      return false;
    }
    if (!(rel in (this.peek().agent ?? {}))) {
      return true;
    }
    let sha: string;
    try {
      sha = createHash("sha256").update(fs.readFileSync(abs)).digest("hex");
    } catch {
      return false;
    }
    let made: string | null = null;
    let last: TraceRecord | null = null;
    for (const t of this.trace?.read() ?? []) {
      if (t.path !== rel) {
        continue;
      }
      last = t;
      made = (t.contained || t.approved) && t.after?.kind === "file" ? t.after.sha256 : null;
    }
    // A marker present when this session began and unchanged since: its last change is an
    // earlier session's (rewritten by builds approved before approvals were recorded), and
    // it holds exactly what that change left. Any change in this session decides as above.
    if (
      session !== null &&
      last !== null &&
      last.session !== session &&
      last.after?.kind === "file" &&
      last.after.sha256 === sha
    ) {
      return true;
    }
    // What it holds now is not what the agent's last recorded change left (the person, or the
    // build system run outside the agent, rewrote it since: the owner's reconfigure of a tree
    // the agent once configured): the marker is no more the agent's than one it never touched
    // (settled above). Only content the agent's own last change left is decided by how that
    // change ran; with no record of the agent's change at all it stays unsettled.
    if (last !== null && (last.after?.kind !== "file" || last.after.sha256 !== sha)) {
      return true;
    }
    return made === sha;
  }

  /** Paths the agent changed since they were last accepted or committed, sorted. */
  agentChanged(): string[] {
    return Object.keys(this.peek().agent ?? {}).toSorted(cmp);
  }

  /** Bytes the copies of recorded content take now (the store's own count). */
  keptBytes(): number {
    return this.store?.bytes() ?? 0;
  }

  /**
   * The recorded content of a path changed outside the agent: what putting
   * the change back writes. Null: the path is not changed outside the agent.
   * A kept blob or copy is checked against the recorded digest; one that is
   * gone or does not match is "none" (the change is recorded, but Enclawed
   * cannot put it back).
   */
  baselineOf(p: string): Baseline | null {
    const rel = this.relOf(p);
    const s = this.peek();
    const ch = rel ? s.changed[rel] : undefined;
    if (!rel || !ch) {
      return null;
    }
    const before = ch.covered ? ch.before : null;
    if (!ch.covered) {
      return { path: rel, before: null, content: null, kept: "none" };
    }
    if (!before) {
      return { path: rel, before: null, content: null, kept: "absent" };
    }
    if (before.kind === "link") {
      return { path: rel, before, content: null, kept: "link" };
    }
    if (before.kind !== "file") {
      return { path: rel, before, content: null, kept: "none" };
    }
    const ref = s.kept?.[rel];
    if (ref && ref.sha256 === before.sha256) {
      if (ref.at === "copy") {
        const b = this.store?.get(ref.sha256) ?? null;
        if (b) {
          return { path: rel, before, content: b, kept: "copy" };
        }
      } else {
        const repo = this.repo();
        const b = repo ? gitBlobOf(repo, ref.blob) : null;
        if (b && sha256Of(b) === before.sha256) {
          return { path: rel, before, content: b, kept: "git" };
        }
      }
    }
    return { path: rel, before, content: null, kept: "none" };
  }

  /** A git commit asked of a person was not approved at Enclawed's own prompt: running it accepts nothing. */
  dropCommitAcceptance(callId: string | null): void {
    if (!callId || !this.peek().asked[callId]?.commit) {
      return;
    }
    this.mutate((s) => {
      const a = s.asked[callId];
      if (a) {
        const { commit: _dropped, ...rest } = a;
        s.asked[callId] = rest;
      }
    });
  }

  /**
   * A git commit a person approved ran (the adapter's post-call event, ran or
   * failed: HEAD moving is what counts). Every path the new commit changed
   * that is on disk exactly as committed (same blob id; absent when the
   * commit deletes it) is accepted: a change outside the agent on it is
   * cleared (audited, with the digests), its recorded content is now HEAD's
   * blob (its copy is released), and it leaves the list of paths the agent
   * changed. A path committed with content other than what is on disk (a
   * partial staging) stays as it is. Null: the call was no such commit.
   */
  acceptCommit(callId: string | null): CommitAcceptance | null {
    const asked = callId ? this.peek().asked[callId] : undefined;
    const c = asked?.commit;
    if (!callId || !c) {
      return null;
    }
    const repo = this.useGit ? gitRepoOf(c.dir) : null;
    const head = repo ? gitHeadOf(repo) : null;
    const moved = repo !== null && head !== null && head !== c.head;
    const paths = moved && repo && head ? gitChangedPaths(repo, c.head, head) : null;
    const tree = moved && repo && head ? gitTreeOf(repo, head) : null;
    return this.mutate((s, log) => {
      const a = s.asked[callId];
      if (a) {
        const { commit: _dropped, ...rest } = a;
        s.asked[callId] = rest;
      }
      if (!repo || !head || !moved || !paths || !tree) {
        return { commit: null, accepted: [], committed: [] };
      }
      const accepted: string[] = [];
      const committed: string[] = [];
      for (const p of paths) {
        const abs = path.join(repo.top, p);
        const rel = this.relOf(abs);
        if (!rel) {
          continue;
        }
        const blob = tree.get(p) ?? null;
        const cur = entryOf(abs, s.files[rel] ?? null);
        let asOnDisk: boolean;
        if (blob === null) {
          asOnDisk = cur === null;
        } else if (cur?.kind === "file") {
          const data = readPlainFile(abs, Number.MAX_SAFE_INTEGER);
          asOnDisk =
            data !== null && sha256Of(data) === cur.sha256 && gitBlobId(data, blob.length) === blob;
        } else {
          asOnDisk = false;
        }
        if (!asOnDisk) {
          continue;
        }
        committed.push(rel);
        const ch = s.changed[rel];
        if (ch) {
          accepted.push(rel);
          log({
            type: "accepted",
            paths: [rel],
            detail: `${changeSummary({ ...ch, after: cur })}; included in the git commit ${head.slice(0, 12)} a person approved at Enclawed's prompt`,
          });
          delete s.changed[rel];
          delete s.approvals[rel];
        }
        setEntry(s, rel, cur);
        delete s.agent?.[rel];
        countCopies(s);
        setKept(
          s,
          rel,
          cur?.kind === "file" && blob
            ? { sha256: cur.sha256, size: cur.size, at: "git", blob, commit: head }
            : null,
          this.batch,
        );
      }
      log({
        type: "accepted",
        paths: committed.slice(0, 50),
        detail: `git commit ${head.slice(0, 12)} approved by a person: ${committed.length} committed file(s) as on disk, ${accepted.length} of them changed outside the agent (accepted)`,
      });
      return { commit: head, accepted, committed };
    });
  }

  /**
   * A person, outside the agent (a command of the adapter's own, never a
   * tool call), reviewed the changes and makes them part of the recorded
   * state. The only way back for an executable or execution configuration,
   * besides putting the file back.
   */
  acceptByPerson(paths: readonly string[], note: string): string[] {
    return this.mutate((s, log, k) => {
      k.git = true;
      const done: string[] = [];
      for (const p of paths) {
        const rel = this.relOf(p);
        if (!rel) {
          continue;
        }
        const cur = entryOf(path.join(this.root, rel), null);
        const ch = s.changed[rel];
        delete s.changed[rel];
        delete s.approvals[rel];
        setEntry(s, rel, cur);
        this.keep(rel, cur);
        done.push(rel);
        log({
          type: "accepted",
          paths: [rel],
          detail: `${ch ? changeSummary({ ...ch, after: cur }) : `sha256 ${shortSha(cur)}`}; ${note.slice(0, 200)}`,
        });
      }
      return done;
    });
  }

  /** The session ended: running actions and unanswered asks are dropped (the record and changes stay). */
  endSession(): void {
    this.mutate((s) => {
      s.actions = {};
      s.asked = {};
      s.ended = [];
    });
  }
}

// Kernel change times run on a coarse clock: a change made just after a
// command started may carry a time slightly before it.
const CLOCK_SLACK_MS = 1000;

function ctimeMs(e: FileEntry): number | null {
  if (e.kind !== "file") {
    return null;
  }
  const ns = e.stat.replace(/^racy:/, "").split(":")[4];
  return ns && /^\d+$/.test(ns) ? Number(BigInt(ns) / 1_000_000n) : null;
}

/** A file whose change time is before `since` (minus the clock slack): not changed by what started then. */
function changedBefore(e: FileEntry | null, since: number): boolean {
  const t = e ? ctimeMs(e) : null;
  return t !== null && t < since - CLOCK_SLACK_MS;
}

/** A running action as recorded (a bare start time is a record written before scopes). */
function runningOf(v: number | RunningAction): RunningAction {
  return typeof v === "number" ? { at: v, writes: "any", reads: [], outside: [] } : v;
}

const BYTECODE = /(?:^|\/)__pycache__\/[^/]+\.pyc$/;
/** Flagged bytecode files recompiled in one call (one interpreter process per version). */
const PYC_RECHECK_MAX = 200;
// (root, path, identity) of flagged bytecode already examined in this process.
const pycSeen = new Set<string>();
function pycSeenKey(root: string, rel: string): string {
  try {
    const st = fs.lstatSync(path.join(root, rel), { bigint: true });
    const src = path.join(
      root,
      path.dirname(path.dirname(rel)),
      `${path.basename(rel).split(".")[0]}.py`,
    );
    const ss = fs.lstatSync(src, { bigint: true });
    return `${root}\0${rel}\0${statKey(st)}\0${statKey(ss)}`;
  } catch {
    return `${root}\0${rel}\0gone`;
  }
}

/**
 * pycMatchesSource for many files, one isolated interpreter process per Python version (the
 * system's own of that version): each source compiled (never run) into a temporary file at the
 * optimization level and invalidation mode its .pyc declares, and compared byte for byte.
 * A file without its source, interpreter or a readable header, or any failure: false.
 */
export function pycMatchesSources(
  pycs: readonly string[],
  systemDirs: readonly string[] = ["/usr/bin", "/usr/local/bin"],
): boolean[] {
  const out = pycs.map(() => false);
  const byPython = new Map<
    string,
    { i: number; src: string; target: string; opt: string; mode: string; have: Buffer }[]
  >();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-pycs-"));
  try {
    pycs.forEach((pyc, i) => {
      const m = /^(.+)\.cpython-(\d)(\d+)(?:\.opt-([12]))?\.pyc$/.exec(path.basename(pyc));
      if (!m || path.basename(path.dirname(pyc)) !== "__pycache__") {
        return;
      }
      const src = path.join(path.dirname(path.dirname(pyc)), `${m[1]}.py`);
      const python = systemDirs
        .map((d) => `${d}/python${m[2]}.${m[3]}`)
        .find((p) => {
          try {
            return fs.statSync(p).isFile();
          } catch {
            return false;
          }
        });
      let have: Buffer;
      try {
        if (!python || !fs.statSync(src).isFile()) {
          return;
        }
        have = fs.readFileSync(pyc);
      } catch {
        return;
      }
      if (have.length < 16) {
        return;
      }
      const flags = have.readUInt32LE(4);
      const mode = flags & 1 ? (flags & 2 ? "CHECKED_HASH" : "UNCHECKED_HASH") : "TIMESTAMP";
      const list = byPython.get(python) ?? [];
      list.push({ i, src, target: path.join(tmp, `${i}.pyc`), opt: m[4] ?? "0", mode, have });
      byPython.set(python, list);
    });
    for (const [python, list] of byPython) {
      const r = spawnSync(
        python,
        [
          "-I",
          "-S",
          "-E",
          "-B",
          "-c",
          "import json,py_compile,sys\nfor src,target,opt,mode in json.load(sys.stdin):\n  try: py_compile.compile(src, cfile=target, doraise=True, optimize=int(opt), invalidation_mode=getattr(py_compile.PycInvalidationMode, mode))\n  except Exception: pass",
        ],
        {
          cwd: tmp,
          env: { PATH: "/usr/bin:/bin" },
          input: JSON.stringify(list.map((x) => [x.src, x.target, x.opt, x.mode])),
          timeout: 30_000,
          stdio: ["pipe", "ignore", "ignore"],
        },
      );
      if (r.status !== 0) {
        continue;
      }
      for (const x of list) {
        try {
          out[x.i] = fs.readFileSync(x.target).equals(x.have);
        } catch {
          out[x.i] = false;
        }
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return out;
}

/**
 * Whether a `__pycache__/NAME.cpython-XY[.opt-N].pyc` holds exactly the bytes the
 * system's Python X.Y compiles from its sibling source NAME.py (the same
 * optimization level and the invalidation mode its header declares): bytecode a
 * Python run left, never bytes another process put there. The source is compiled
 * (never run) by that interpreter, isolated, into a temporary file. No source, no
 * such interpreter, or other bytes: false.
 */
export function pycMatchesSource(
  pyc: string,
  pins: readonly BaseInterpreterPin[] = [],
  /** Where the system's own interpreters are (tests pass none, to exercise the pins). */
  systemDirs: readonly string[] = ["/usr/bin", "/usr/local/bin"],
): boolean {
  const m = /^(.+)\.cpython-(\d)(\d+)(?:\.opt-([12]))?\.pyc$/.exec(path.basename(pyc));
  if (!m || path.basename(path.dirname(pyc)) !== "__pycache__") {
    return false;
  }
  const src = path.join(path.dirname(path.dirname(pyc)), `${m[1]}.py`);
  const python =
    systemDirs
      .map((d) => `${d}/python${m[2]}.${m[3]}`)
      .find((p) => {
        try {
          return fs.statSync(p).isFile();
        } catch {
          return false;
        }
      }) ??
    // A base interpreter the person trusted (a uv or pyenv Python under the home): only by
    // its pin, of this version (its standard library's directory), and holding it now.
    pins.find(
      (p) =>
        path.basename(p.stdlib) === `python${m[2]}.${m[3]}` &&
        baseInterpreterPinMismatch(p) === null,
    )?.interpreter;
  let have: Buffer;
  try {
    if (!fs.statSync(src).isFile()) {
      return false;
    }
    have = fs.readFileSync(pyc);
  } catch {
    return false;
  }
  if (!python || have.length < 16) {
    return false;
  }
  const flags = have.readUInt32LE(4);
  const mode = flags & 1 ? (flags & 2 ? "CHECKED_HASH" : "UNCHECKED_HASH") : "TIMESTAMP";
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-pyc-"));
  try {
    const target = path.join(out, "x.pyc");
    const r = spawnSync(
      python,
      [
        "-I",
        "-S",
        "-E",
        "-B",
        "-c",
        "import py_compile,sys\npy_compile.compile(sys.argv[1], cfile=sys.argv[2], doraise=True, optimize=int(sys.argv[3]), invalidation_mode=getattr(py_compile.PycInvalidationMode, sys.argv[4]))",
        src,
        target,
        m[4] ?? "0",
        mode,
      ],
      {
        cwd: out,
        env: { PATH: "/usr/bin:/bin" },
        timeout: 20_000,
        stdio: ["ignore", "ignore", "ignore"],
      },
    );
    return r.status === 0 && fs.readFileSync(target).equals(have);
  } catch {
    return false;
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
}

function writesCover(a: RunningAction, rel: string): boolean {
  return (
    a.writes === "any" ||
    (Array.isArray(a.writes) && a.writes.includes(rel)) ||
    (a.bytecode === true && BYTECODE.test(rel))
  );
}

function readsCover(a: RunningAction, rel: string): boolean {
  return a.reads === "any" || a.reads.some((p) => p === "" || rel === p || rel.startsWith(`${p}/`));
}

/**
 * A checked command whose write scope covers `rel` runs, and the entry may be
 * its doing (changed after it started).
 */
function duringAction(s: LedgerState, rel: string, e: FileEntry | null): boolean {
  return Object.values(s.actions).some((v) => {
    const a = runningOf(v);
    return writesCover(a, rel) && !changedBefore(e, a.at);
  });
}

/** A change outside the agent: every running action it happened during notes it (its output may carry it). */
function markOutside(s: LedgerState, rel: string, e: FileEntry | null): void {
  for (const [id, v] of Object.entries(s.actions)) {
    const a = runningOf(v);
    if (!writesCover(a, rel) && !changedBefore(e, a.at) && !a.outside.includes(rel)) {
      a.outside = [...a.outside, rel].slice(-256);
      s.actions[id] = a;
    }
  }
}

/** Scope roots as relative paths, or null for the whole project ("" or none given). */
function scopeRoots(under: readonly string[] | null): string[] | null {
  if (!under) {
    return null;
  }
  const rs = [...new Set(under.map((r) => r.replace(/\/+$/, "")))].toSorted(cmp);
  if (rs.includes("")) {
    return null;
  }
  return rs.filter((r) => !rs.some((o) => o !== r && r.startsWith(`${o}/`)));
}

/** The record's paths under the roots (all of them for null), loading only the shards needed. */
function keysWithin(files: Readonly<Record<string, FileEntry>>, roots: readonly string[] | null) {
  return keysOf(files, roots);
}

function setEntry(s: LedgerState, rel: string, e: FileEntry | null): void {
  if (e) {
    s.files[rel] = e;
  } else {
    delete s.files[rel];
  }
  if (GIT_CONFIG.test(rel)) {
    const g = new Set(s.gitPaths ?? []);
    if (e ? !g.has(rel) : g.has(rel)) {
      if (e) {
        g.add(rel);
      } else {
        g.delete(rel);
      }
      s.gitPaths = [...g].toSorted(cmp);
    }
  }
}

/** The copy counters, computed from `kept` once for a record from before they existed. */
function countCopies(s: LedgerState): void {
  if (s.copies && typeof s.copyBytes === "number") {
    return;
  }
  const refs: Record<string, number> = {};
  let bytes = 0;
  for (const r of Object.values(s.kept ?? {})) {
    if (r.at === "copy") {
      if (!refs[r.sha256]) {
        bytes += onDisk(r.size);
      }
      refs[r.sha256] = (refs[r.sha256] ?? 0) + 1;
    }
  }
  s.copies = refs;
  s.copyBytes = bytes;
}

/** What a copy takes on disk: whole 4 KiB blocks (a small file still takes one). */
const onDisk = (size: number) => Math.max(1, Math.ceil(size / 4096)) * 4096;

/** Where a path's recorded content is kept (null: nowhere), with the copy counters in step. */
function setKept(s: LedgerState, rel: string, ref: KeptRef | null, k: KeepBatch | null): void {
  const kept = (s.kept ??= {});
  const copies = (s.copies ??= {});
  const old = kept[rel];
  if (old?.at === "copy") {
    const n = (copies[old.sha256] ?? 1) - 1;
    if (n > 0) {
      copies[old.sha256] = n;
    } else {
      delete copies[old.sha256];
      s.copyBytes = Math.max(0, (s.copyBytes ?? 0) - onDisk(old.size));
      k?.dropped.add(old.sha256);
    }
  }
  if (ref) {
    kept[rel] = ref;
    if (ref.at === "copy") {
      if (!copies[ref.sha256]) {
        s.copyBytes = (s.copyBytes ?? 0) + onDisk(ref.size);
      }
      copies[ref.sha256] = (copies[ref.sha256] ?? 0) + 1;
      k?.dropped.delete(ref.sha256);
    }
  } else if (old) {
    delete kept[rel];
  }
}

/** A ledger kept in memory (tests, a single-process adapter). */
export function memoryFileIntegrityLedger(
  root: string,
  o: {
    audit?: IntegrityAudit | null;
    snapshot?: SnapshotOptions;
    now?: () => number;
    store?: ContentStore | null;
    git?: boolean;
    trace?: TraceSink | null;
  } = {},
): FileIntegrityLedger {
  let held: LedgerState | null = null;
  return new FileIntegrityLedger(
    root,
    {
      load: (lo) => (held === null ? null : lo?.shared ? held : structuredClone(held)),
      save: (s) => {
        held = s;
      },
      invalidate: () => {
        held = held === null ? null : (JSON.parse(JSON.stringify(held)) as LedgerState);
      },
      locked: (fn) => fn(),
    },
    {
      ...o,
      store: o.store === undefined ? memoryContentStore() : o.store,
      trace: o.trace === undefined ? memoryTraceSink() : o.trace,
    },
  );
}

const LOCK_WAIT_MS = 10_000;
const LOCK_STALE_MS = 60_000;

/**
 * A ledger in a JSON file the adapter places in its own state directory
 * (out of the agent's reach), written atomically (temporary file, fsync,
 * rename) under a lock directory, so the launcher's watcher and every hook
 * process share it. An unreadable record throws: the rule then denies.
 */
export function fileIntegrityLedger(
  file: string,
  root: string,
  o: {
    audit?: IntegrityAudit | null;
    snapshot?: SnapshotOptions;
    now?: () => number;
    git?: boolean;
    trace?: TraceSink | null;
  } = {},
): FileIntegrityLedger {
  const lockDir = `${file}.lock`;
  const sleeper = new Int32Array(new SharedArrayBuffer(4));
  const validate = (s: LedgerState): LedgerState => {
    if (
      !s ||
      s.v !== 1 ||
      typeof s.root !== "string" ||
      typeof s.files !== "object" ||
      typeof s.changed !== "object"
    ) {
      throw new Error(`the file-integrity record ${file} is not a version 1 record`);
    }
    s.approvals ??= {};
    s.asked ??= {};
    s.actions ??= {};
    s.ended ??= [];
    s.events ??= [];
    s.uncovered ??= [""];
    s.kept ??= {};
    s.agent ??= {};
    return s;
  };
  // Sharded on disk, read shard by shard and held between calls of one
  // process while the files are the ones it read (./file-integrity-record.ts).
  const record = shardedRecord(file, validate);
  return new FileIntegrityLedger(
    root,
    {
      load: (lo) => record.load(lo),
      save: (s) => record.save(s),
      invalidate: () => record.invalidate(),
      locked: (fn, wait = true) => {
        fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
        // Monotonic: a wall-clock step never shortens or stretches the wait.
        const deadline = performance.now() + LOCK_WAIT_MS;
        for (;;) {
          try {
            fs.mkdirSync(lockDir);
            break;
          } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
              throw err;
            }
            try {
              // A lock left by a process that died: its age is the file's own time.
              if (Date.now() - fs.statSync(lockDir).mtimeMs > LOCK_STALE_MS) {
                fs.rmdirSync(lockDir);
                continue;
              }
            } catch {
              continue;
            }
            if (!wait) {
              throw new LedgerBusyError(file);
            }
            if (performance.now() > deadline) {
              throw new Error(`the file-integrity record ${file} stayed locked`, { cause: err });
            }
            // A short process (a hook) waits here; a long-lived one passes wait: false and
            // retries from its event loop (whenLedgerFree).
            Atomics.wait(sleeper, 0, 0, 5);
          }
        }
        try {
          return fn();
        } finally {
          fs.rmdirSync(lockDir);
        }
      },
    },
    // The copies of recorded content live beside the record (<file>.kept/objects/<sha256>),
    // the trace of what the agent touched beside it too (<file>.trace.jsonl).
    {
      ...o,
      own: file,
      store: dirContentStore(`${file}.kept`),
      trace: o.trace === undefined ? fileTraceSink(`${file}.trace.jsonl`) : o.trace,
    },
  );
}

// ─── Watching during the session ────────────────────────────────────────

/**
 * Reports changes under `root` (recursive fs.watch; inotify on Linux): each
 * changed relative path once per settle period, `null` when the watcher
 * could not name it (the caller rescans). The adapter passes each to
 * ledger.noteOutsideChange, which tells the agent's own writes apart by
 * digest. Correctness never rests on the watcher: every use verifies again.
 */
export function watchProject(
  root: string,
  onChange: (rel: string | null) => void,
  o: { onError?: (err: unknown) => void; settleMs?: number } = {},
): { stop(): void } {
  const pending = new Set<string | null>();
  let timer: NodeJS.Timeout | null = null;
  const flush = () => {
    timer = null;
    const items = [...pending].toSorted((a, b) => cmp(a ?? "", b ?? ""));
    pending.clear();
    for (const r of items) {
      try {
        onChange(r);
      } catch (err) {
        o.onError?.(err);
      }
    }
  };
  const w = fs.watch(root, { recursive: true, persistent: false }, (_ev, name) => {
    const rel = typeof name === "string" ? name.split(path.sep).join("/") : null;
    if (rel !== null && !inIntegrityScope(rel)) {
      return;
    }
    pending.add(rel);
    timer ??= setTimeout(flush, o.settleMs ?? 50);
  });
  w.on("error", (err) => o.onError?.(err));
  return {
    stop() {
      w.close();
      if (timer) {
        clearTimeout(timer);
        flush();
      }
    },
  };
}

// ─── The decision ───────────────────────────────────────────────────────

/** What the rule decides with (a subset of the engine's options). */
// The fields are EngineOptions' own (./rule-kit.ts), named here so this module
// does not import the engine options (a type-level import cycle).
export type FileIntegrityRuleOptions = Readonly<{
  projectDir: string;
  home?: string | null;
  execConfig?: ExecConfigOption;
  skills?: SkillSet | null;
  protected?: ProtectedSet | null;
  secretPaths?: readonly string[];
  fileIntegrity?: FileIntegrityLedger | null;
  // The engine's own shell context (EngineOptions, ./rule-kit.ts): the engine passes its options
  // here, so a line is read with the same environment, PATH and dialect as its classifier reads it.
  environment?: Readonly<Record<string, string>> | null;
  shellDialect?: "bash" | "zsh" | null;
  hostShell?: "bash" | null;
  hostPath?: string | null;
  pinnedPath?: string | null;
}>;

// Source code and compiled code: a changed one runs when anything imports or
// loads it, so it is never approvable.
const CODE_EXT = new Set(
  (
    "sh bash zsh ksh fish csh py pyw pyc pyo pyx pxd js mjs cjs jsx ts mts cts tsx rb erb pl pm t php lua ps1 psm1 psd1 bat cmd vbs vba " +
    "r jl go rs java kt kts scala groovy gradle c h cc cpp cxx hh hpp hxx m mm cs fs swift dart ex exs erl hrl clj cljs el vim tcl awk " +
    "sed mk cmake ninja bzl star nix ipynb wasm so dylib dll exe com jar class war node lib a o elc"
  ).split(" "),
);

/** Why a changed path is never approvable (it runs or configures what runs), or null for a plain file. */
export function execClassOf(
  abs: string,
  rel: string,
  entry: FileEntry | null,
  opts: FileIntegrityRuleOptions,
): string | null {
  if (entry?.kind === "link") {
    return "a symbolic link";
  }
  if (entry?.kind === "special") {
    return "not a regular file";
  }
  if (isExecConfigPath(abs, opts.execConfig)) {
    return "execution configuration";
  }
  // The output of the project's own build in its build tree (./build-tree.ts:
  // CMakeFiles, objects, libraries, generated makefiles): regenerated from the
  // sources, which are what a person vets; not code that gates a call.
  if (entry?.kind === "file" && buildOutputTree(opts.projectDir, abs, gitTracksBelow)) {
    return null;
  }
  if (isBuildFilePath(abs)) {
    return "a build file";
  }
  if (entry?.kind === "file" && entry.exec) {
    return "an executable file";
  }
  if (entry?.kind === "file" && entry.runnable) {
    return "a program or script";
  }
  const base = rel.slice(rel.lastIndexOf("/") + 1).toLowerCase();
  const dot = base.lastIndexOf(".");
  if (dot > 0 && CODE_EXT.has(base.slice(dot + 1))) {
    return "source or compiled code";
  }
  const skillDirs = [...(opts.skills?.verified ?? []), ...(opts.skills?.excluded ?? [])].map(
    (s) => s.dir,
  );
  if (
    [...skillDirs, ...(opts.skills?.roots ?? [])].some(
      (d) => abs === d || abs.startsWith(`${d}${path.sep}`),
    )
  ) {
    return "part of a skill";
  }
  return null;
}

type How = "read" | "edit" | "mention" | "run" | "load";
type Use = { abs: string; how: How; recursive: boolean; word?: string };

// Programs that only handle files as data and never load project code
// (the files they are given are checked as named).
const PLAIN_PROGRAMS = new Set(
  (
    "ls cat head tail wc grep egrep fgrep rg echo printf pwd mkdir rmdir rm touch cp mv ln chmod stat file diff cmp " +
    "sort uniq cut tr true false test [ basename dirname realpath readlink du df date sleep which cd tree nl od xxd hexdump " +
    "sha256sum sha1sum md5sum b2sum base64 column fold paste comm join tac rev tee mktemp truncate"
  ).split(" "),
);
// Programs that never show content or run anything: their words are not uses.
const CONTENT_FREE = new Set(
  "ls pwd cd mkdir rmdir rm touch stat du df which test [ true false basename dirname realpath readlink date sleep tree wc sha256sum sha1sum md5sum b2sum".split(
    " ",
  ),
);
const GIT_CONFIG = /(^|\/)\.git\/(config$|hooks\/)|(^|\/)\.git(attributes|modules)$/;

/**
 * Whether a sed command's script may execute a program: GNU sed's `e` command or the s///e
 * flag. Any script it does not read plainly (a script file, -f) counts as executing.
 */
function sedExecutes(args: readonly string[]): boolean {
  if (args.some((a) => a === "-f" || a.startsWith("--file") || /^-[a-zA-Z]*f/.test(a))) {
    return true;
  }
  const scripts: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-e" || a === "--expression") {
      scripts.push(args[++i] ?? "");
    } else if (a.startsWith("--expression=")) {
      scripts.push(a.slice(13));
    } else if (
      !a.startsWith("-") &&
      scripts.length === 0 &&
      !args.slice(0, i).some((x) => x === "-e")
    ) {
      scripts.push(a);
      break;
    }
  }
  // `e` as a command (at the start, after ; { } or an address) or as a flag after s///.
  return scripts.some(
    (t) => /(^|[;{}\n]|\d|\$|\/)\s*e(\s|;|}|$)/.test(t) || /s(.).*?\1.*?\1[gpIiMm0-9w]*e/.test(t),
  );
}

// git subcommands that start no hook (only what the configuration names: drivers, filters).
const GIT_NO_HOOK_SUBCOMMANDS = new Set([
  "status",
  "diff",
  "log",
  "show",
  "ls-files",
  "grep",
  "rev-parse",
  "branch",
  "describe",
  "blame",
  "shortlog",
  "remote",
  "config",
]);

const isGlob = (w: string) => /[*?[]/.test(w);

/** The PATH a line starts with, as the engine reads it (engine.ts linePathStart). */
function linePathOf(opts: FileIntegrityRuleOptions): string | null {
  return (
    opts.pinnedPath ??
    opts.environment?.PATH ??
    (opts.hostShell === "bash" && typeof opts.hostPath === "string" && opts.hostPath !== ""
      ? opts.hostPath
      : null)
  );
}

/** The context the engine's shell reader runs with (engine.ts decideShellAsExpanded), host forms left out. */
function shellContextOf(
  cwd: string,
  home: string | null,
  opts: FileIntegrityRuleOptions,
): ShellContext {
  return {
    cwd,
    home,
    env: opts.environment ?? null,
    pathVar: linePathOf(opts),
    projectDir: opts.projectDir,
    // A program named by its path that is the machine's own (the engine's identity check).
    trustedProgram: (w: string, at: string) => compilerProgram(w, at).ok,
    zsh: opts.shellDialect !== "bash",
  };
}

/**
 * sed's arguments with the in-place options taken out (-i[SUFFIX], --in-place[=SUFFIX],
 * --follow-symlinks): they choose where the output is written, never what runs, so the rest is
 * read by the read-only check exactly as it would be without them. GNU sed reads everything after
 * -i in a word as its suffix; BSD sed (which reads the next word as the suffix) has no command
 * that executes. The value of -e/-f/-l is never taken for an option.
 */
function sedWithoutInPlace(args: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--") {
      out.push(...args.slice(i));
      break;
    }
    if (/^--in-place(=|$)/.test(a) || a === "--follow-symlinks") {
      continue;
    }
    if (["-e", "-f", "-l", "--expression", "--file", "--line-length"].includes(a)) {
      out.push(a, ...(i + 1 < args.length ? [args[++i]] : []));
      continue;
    }
    if (/^-[A-Za-z]/.test(a)) {
      let j = 1;
      while (j < a.length && "nErsuz".includes(a[j])) {
        j++;
      }
      if (a[j] === "i") {
        if (j > 1) {
          out.push(a.slice(0, j));
        }
        continue;
      }
      out.push(a);
      // -e, -f or -l ending the word: the next word is its value.
      if (j === a.length - 1 && "efl".includes(a[j]) && i + 1 < args.length) {
        out.push(args[++i]);
      }
      continue;
    }
    out.push(a);
  }
  return out;
}

/** The first executable named `name` along `pathVar` (relative entries from `cwd`), or null. */
function onPath(name: string, pathVar: string, cwd: string): string | null {
  for (const d of pathVar.split(":")) {
    const cand = path.resolve(cwd, d === "" ? "." : d, name);
    try {
      const st = fs.statSync(cand);
      if (st.isFile() && st.mode & 0o111) {
        return cand;
      }
    } catch {
      /* next */
    }
  }
  return null;
}

/**
 * Whether one simple command (as the engine's reader parsed it) may load project code: "none"
 * when it provably runs nothing of the project, "git" when it runs git (only the repository's own
 * configuration and hooks), else "any". Never "none" for a program named by a path the machine
 * does not own, a bare name found along PATH inside the project, a command with assignments in
 * front (LD_PRELOAD=..., PYTHONPATH=...), or a program the read-only classifier does not pass.
 */
function commandLoads(
  c: SimpleCommand,
  opts: FileIntegrityRuleOptions,
  trusted: (w: string, at: string) => boolean,
): "none" | "git" | "any" {
  // NAME=VALUE alone or `export NAME=VALUE` the reader took as a binding (names that change
  // what programs run are refused by the reader, ./shell-compound.ts exportedName), and `cd`.
  if (!c.commandWord || c.argv[0] === "cd") {
    return "none";
  }
  if (c.assigns.length || c.argv.length === 0) {
    return "any";
  }
  const prog = c.argv[0];
  let named: readonly string[] = c.argv;
  if (prog.includes("/")) {
    if (!trusted(prog, c.cwd)) {
      return "any";
    }
    named = [path.basename(prog), ...c.argv.slice(1)];
  } else {
    const pathVar = c.path ?? linePathOf(opts);
    const found = pathVar !== null ? onPath(prog, pathVar, c.cwd) : null;
    if (
      found !== null &&
      (isInside(opts.projectDir, found) || isInside(opts.projectDir, realpathNearestSync(found)))
    ) {
      return "any"; // the project's own program of that name
    }
  }
  if (named[0] === "git") {
    return "git";
  }
  if (PLAIN_PROGRAMS.has(named[0])) {
    return "none";
  }
  const v = classifyArgv(
    named[0] === "sed" || named[0] === "gsed"
      ? [named[0], ...sedWithoutInPlace(named.slice(1))]
      : named,
  );
  if (v.readOnly) {
    return v.git || v.gitImplicit ? "git" : "none";
  }
  return "any";
}

/**
 * What the line's simple commands may load, decided per command with the engine's reader, or
 * null when the line is not read exactly (the coarser per-word reading then decides).
 */
function lineLoads(
  text: string,
  cwd: string,
  home: string | null,
  opts: FileIntegrityRuleOptions,
): "none" | "git" | "any" | null {
  const ctx = shellContextOf(cwd, home, opts);
  const p = parseCompound(text, ctx, { fileRedirects: true });
  if (!p.ok) {
    return null;
  }
  let loads: "none" | "git" | "any" = "none";
  for (const c of p.commands) {
    const l = commandLoads(c, opts, ctx.trustedProgram as (w: string, at: string) => boolean);
    if (l === "any") {
      return "any";
    }
    if (l === "git") {
      loads = "git";
    }
  }
  return loads;
}

function usesOf(
  event: PreActionEvent,
  cwd: string,
  home: string | null,
  opts: FileIntegrityRuleOptions,
): {
  uses: Use[];
  loadsCode: "none" | "git" | "any";
  gitNoHooks: boolean;
  /** A program of the line may run Python (and so import a module's bytecode). */
  runsPython: boolean;
} {
  const at = (p: string) => path.resolve(cwd, expandHome(p, home));
  const uses: Use[] = [];
  let loadsCode: "none" | "git" | "any" = "none";
  let runsPython = false;
  // Every git command of the line is one that starts no hook (status, diff, log, ...): it
  // runs only what the repository's git configuration names.
  let gitNoHooks = true;
  if (event.kind === "read") {
    for (const r of event.reads ?? []) {
      if (!r.listOnly) {
        uses.push({ abs: at(r.path), how: "read", recursive: r.recursive === true });
      }
    }
  } else if (event.kind === "fs-write") {
    for (const w of event.writes ?? []) {
      if (w.op === "edit") {
        uses.push({ abs: at(w.path), how: "edit", recursive: false });
      }
    }
  } else if (event.kind === "shell") {
    const text = event.command?.text ?? "";
    const runWords = new Set<string>();
    // Every program of the line only lists, counts or removes names (no
    // content reaches the model, nothing runs): the words are not uses.
    let contentFree = event.command?.dialect === "posix" && !text.includes("`");
    if (event.command?.dialect === "posix") {
      let onlyGit = true;
      let prevWords: readonly string[] = [];
      for (const seg of segments(text)) {
        const p = programOf(seg.words);
        const words = seg.words;
        if (!p) {
          prevWords = words;
          continue;
        }
        contentFree &&= CONTENT_FREE.has(p.prog) && !words.includes("<") && !words.includes("<<<");
        const argv0 = words.find((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) ?? "";
        if (argv0.includes("/")) {
          runWords.add(argv0);
        }
        if (INTERPRETERS.has(p.prog)) {
          // An interpreter runs the script it is given (its first word that is
          // not an option, unless -c, -e, -m or - gives its code otherwise): that
          // file is run, whatever its name. Every other word, a code string, a
          // here-document or here-string, the command piped into it: files it
          // may open, which count as run only when they are code (their kind,
          // ./execClassOf), so a data file (.xml, .h5, .json) it reads is a use.
          let script: string | null = null;
          for (let i = 0; i < p.args.length; i++) {
            const a = p.args[i];
            if (/^-(?:[cemp]|-command|-eval|-module)?$/.test(a) || /^-[A-Za-z]*[cem]$/.test(a)) {
              break;
            }
            // Its input from a file (`bash < x`, `python3 < x.py`): that file is its code.
            if (/^<[^<]/.test(a)) {
              runWords.add(a.slice(1));
              continue;
            }
            if (a === "<" || a === "<<<") {
              if (a === "<" && p.args[i + 1] !== undefined) {
                runWords.add(p.args[i + 1]);
              }
              i++;
              continue;
            }
            // Options that take the next word (python -X OPT, -W ARG; node -r MOD).
            if (/^-(?:X|W|r|-require|-import|-loader)$/.test(a)) {
              i++;
              continue;
            }
            if (!a.startsWith("-")) {
              script = a;
              break;
            }
          }
          if (script !== null) {
            runWords.add(script);
          }
          // What the command before it prints is its code (`cat x | sh`): run.
          for (const w of seg.pipedFromPrev ? prevWords : []) {
            for (const x of [w, ...pathWords(w)]) {
              runWords.add(x);
            }
          }
          // (Those words are mentions: with code loading in the line, a mention of
          // a code file counts as run below; one of a data file is a use.)
        }
        if (!PLAIN_PROGRAMS.has(p.prog)) {
          // sed without its execute command (`e`, the s///e flag) runs no program at all.
          runsPython ||= !(p.prog === "sed" && !sedExecutes(p.args));
          loadsCode = "any";
          onlyGit &&= p.prog === "git";
          if (p.prog === "git") {
            const sub = p.args.find((a) => !a.startsWith("-"));
            gitNoHooks &&=
              !p.args.some(
                (a) => a === "-c" || a.startsWith("--exec-path") || a.startsWith("-c"),
              ) && GIT_NO_HOOK_SUBCOMMANDS.has(sub ?? "");
          }
        }
        prevWords = words;
      }
      if (loadsCode === "any" && onlyGit) {
        loadsCode = "git";
      }
      // The per-word reading above takes every program it does not list as loading code. When
      // the engine's reader reads the line exactly, each simple command decides instead (sed
      // without its execute command, awk without system/pipes/getline, jq, read-only programs,
      // builtins and assignments load nothing; assignments in front of a program, or a program
      // found inside the project, load code); the words named are still uses as read above.
      loadsCode = lineLoads(text, cwd, home, opts) ?? loadsCode;
    } else {
      loadsCode = "any";
      runsPython = true;
    }
    for (const w of contentFree ? [] : pathWords(text)) {
      const glob = isGlob(w);
      const base = glob ? w.slice(0, w.search(/[*?[]/)).replace(/[^/]*$/, "") || "." : w;
      uses.push({
        abs: at(base),
        how: runWords.has(w) ? "run" : "mention",
        recursive: glob,
        word: w,
      });
    }
  } else if (event.kind === "mcp" || event.kind === "unknown") {
    const seen = new Set<string>();
    const walk = (v: unknown, d: number) => {
      if (d > 16 || seen.size > 256) {
        return;
      }
      if (
        typeof v === "string" &&
        v.length > 0 &&
        v.length < 4096 &&
        !v.includes("\n") &&
        !/^[a-z][a-z0-9+.-]*:\/\//i.test(v)
      ) {
        seen.add(v);
      } else if (Array.isArray(v)) {
        v.forEach((x) => walk(x, d + 1));
      } else if (v && typeof v === "object") {
        Object.values(v).forEach((x) => walk(x, d + 1));
      }
    };
    walk(event.params, 0);
    for (const v of seen) {
      const abs = at(v);
      if (fs.existsSync(abs)) {
        uses.push({ abs, how: "mention", recursive: false, word: v });
      }
    }
  } else if (event.kind === "skill") {
    const name = (event.skill ?? "").replace(/^\//, "");
    for (const s of opts.skills?.verified ?? []) {
      if (s.name === name) {
        uses.push({ abs: s.dir, how: "load", recursive: true });
      }
    }
  }
  // A directory named is read below it (a copy, an archive, a search).
  for (const u of uses) {
    if (!u.recursive) {
      try {
        u.recursive = fs.lstatSync(u.abs).isDirectory();
      } catch {
        /* absent: the path itself */
      }
    }
  }
  return { uses, loadsCode, gitNoHooks, runsPython };
}

type Finding = { status: PathStatus; how: How; abs: string; why: string | null };

/** Where a person accepts a change outside the agent (the adapter's own command, never a tool call). */
const ACCEPT_HINT =
  "a person accepts it outside the agent (in Enclawed Code: `ecwctl files accept`; `ecwctl files` shows the change and can put it back); a git commit that includes it does not accept it";

const CONTAINMENT =
  "Enclawed's containment (the project read-write and nothing else, a snapshot first, no network)";

/**
 * Whether the call only reads: a Read tool call, or a POSIX line the strict read-only classifier
 * (./shell-readonly.ts classifyCompound) accepts. Such a call builds, runs, sources and imports
 * nothing, so reading a changed file with it is not running its code. `git` says whether the line
 * runs git, which still reads the repository's own configuration (hooks, diff drivers), so a
 * changed one of those still counts as code it runs. Null: not read-only.
 */
function readOnlyCall(
  event: PreActionEvent,
  cwd: string,
  home: string | null,
  opts: FileIntegrityRuleOptions,
): { git: boolean } | null {
  if (event.kind === "read") {
    return { git: false };
  }
  if (event.kind === "shell" && event.command?.dialect === "posix") {
    const v = classifyCompound(event.command.text ?? "", shellContextOf(cwd, home, opts));
    return v.readOnly ? { git: v.gits.length > 0 } : null;
  }
  return null;
}

const linkish = (f: Finding) =>
  f.status.entry?.kind === "link" || f.status.entry?.kind === "special";

/** One reason a call is asked: its codes, the files, and the words. */
type Part = { code: ReasonCode; files: PathStatus[]; why: string };

type Assessment = {
  /** Fail closed: the record could not be read or checked. */
  deny: Decision | null;
  /** Asked whatever runs it (a changed link followed, a skill loaded, code handed to a tool). */
  always: Part | null;
  /** Asked unless the call's decision runs it contained (code from a changed file). */
  uncontained: Part | null;
  /** Changed files the call reads, edits or names, not as code: allowed, recorded. */
  used: Finding[];
  /** Never set (a commit is no acceptance point); kept for the record's asked-commit shape. */
  commit: { dir: string; head: string | null; why: string } | null;
};

const cache = new WeakMap<PreActionEvent, Assessment>();
const finalized = new WeakMap<PreActionEvent, Decision | null>();

function callText(event: PreActionEvent): string {
  return event.kind === "shell"
    ? `Command (quoted as the agent gave it): ${q(event.command?.text ?? "", { max: 400 })}`
    : `Tool (name as given): ${q(event.tool, { max: 120 })}`;
}

const VERB: Record<How, string> = {
  read: "read",
  edit: "edited",
  mention: "used",
  run: "run",
  load: "loaded",
};

const USE_VERB: Record<How, string> = {
  read: "read",
  edit: "edit",
  mention: "use",
  run: "run",
  load: "load",
};

const more = (xs: readonly { path: string }[], what: string) =>
  xs.length > 1
    ? ` (${xs.length - 1} more ${what}: ${xs
        .slice(1, 6)
        .map((x) => showPath(x.path))
        .join(", ")}${xs.length > 6 ? ", ..." : ""})`
    : "";

function assess(event: PreActionEvent, opts: FileIntegrityRuleOptions): Assessment {
  const none: Assessment = { deny: null, always: null, uncontained: null, used: [], commit: null };
  const ledger = opts.fileIntegrity;
  if (!ledger || !["read", "fs-write", "shell", "mcp", "skill", "unknown"].includes(event.kind)) {
    return none;
  }
  const cwd = path.isAbsolute(event.cwd) ? event.cwd : opts.projectDir;
  const used = usesOf(event, cwd, opts.home ?? null, opts);
  const uses = used.uses;
  const readOnly = readOnlyCall(event, cwd, opts.home ?? null, opts);
  // A read-only line loads no project code; one that runs git still reads the repository's own
  // configuration, so only that counts for it.
  const loadsCode = readOnly ? (readOnly.git ? "git" : "none") : used.loadsCode;
  // What the call can reach is checked now (the used paths themselves are checked below): a
  // command that may load project code, the whole project; git, the repository's configuration;
  // a directory read or searched, that directory. The rest is no business of this decision.
  const roots: string[] = [];
  let whole = loadsCode === "any";
  for (const u of uses.filter((x) => x.recursive)) {
    for (const abs of new Set([u.abs, realpathNearestSync(u.abs)])) {
      const rel = ledger.relOf(abs);
      if (rel) {
        roots.push(rel);
      } else if (isInside(path.resolve(abs), ledger.root)) {
        whole = true; // the project itself, or a directory holding it
      }
    }
  }
  if (loadsCode === "git") {
    roots.push(
      ".git/config",
      ".git/hooks",
      ".gitattributes",
      ".gitmodules",
      ...ledger.gitConfigPaths(),
    );
  }
  if (whole) {
    ledger.rescan();
  } else if (roots.length) {
    ledger.rescan(roots);
  }
  // Enclawed's own state, policy and code, the agent CLI's secrets and the
  // record itself are judged by their own rules (protected / secret paths),
  // never as files of the project.
  const owned = (rel: string) => {
    const abs = path.join(ledger.root, rel);
    return (
      (ledger.own !== null &&
        (isInside(ledger.own, abs) || isInside(path.dirname(ledger.own), abs))) ||
      (opts.protected ? isProtectedPath(opts.protected, [abs]) : false) ||
      (opts.secretPaths ?? []).some((x) => isInside(x, abs))
    );
  };
  const rels = new Map<string, Use>();
  const changedNow = ledger.changes();
  for (const u of uses) {
    for (const abs of new Set([u.abs, realpathNearestSync(u.abs)])) {
      const rel = ledger.relOf(abs);
      const top = rel ?? (path.resolve(abs) === ledger.root ? "" : null);
      if (top === null) {
        continue;
      }
      if (rel && !owned(rel)) {
        rels.set(rel, pick(rels.get(rel), u));
      }
      if (u.recursive) {
        for (const c of Object.keys(changedNow)) {
          if ((top === "" || c.startsWith(`${top}/`)) && !owned(c)) {
            rels.set(c, pick(rels.get(c), u));
          }
        }
      }
    }
  }
  const findings: Finding[] = ledger
    .check([...rels.keys()])
    .filter((st) => st.state === "changed" || st.state === "approved")
    .map((st) => {
      const abs = path.join(ledger.root, st.path);
      return {
        status: st,
        how: (rels.get(st.path) as Use).how,
        abs,
        why: execClassOf(abs, st.path, st.entry, opts),
      };
    });
  const always: Finding[] = [];
  const uncontained: Finding[] = [];
  const usedFiles: Finding[] = [];
  for (const f of findings) {
    if (event.kind === "fs-write") {
      // The agent's own edit: allowed; its history is kept as for any edit.
      usedFiles.push(f);
    } else if (linkish(f)) {
      // A changed link or special file is followed by what reads it: asked; run by a command, it
      // may still run contained (containment reads only the files it pinned).
      (event.kind === "shell" && !readOnly ? uncontained : always).push(f);
    } else if (event.kind === "read" || (readOnly && (f.how === "read" || f.how === "mention"))) {
      usedFiles.push(f);
    } else if (event.kind === "skill") {
      always.push(f);
    } else if (event.kind === "shell") {
      // Run as code, or code named by a command that may load code: only contained.
      // A line whose only code-loading program is git (git status, git diff) runs none of the
      // files it names: only the repository's own git configuration and hooks count for it.
      const runs =
        f.how === "run" ||
        f.how === "load" ||
        (f.why !== null &&
          (loadsCode === "any" ||
            (loadsCode === "git" && (!used.gitNoHooks || GIT_CONFIG.test(f.status.path)))));
      (runs ? uncontained : usedFiles).push(f);
    } else {
      // An MCP or unknown tool handed a changed code file may run it, outside any containment.
      (f.why !== null ? always : usedFiles).push(f);
    }
  }
  // A command that may load project code reaches a changed code file without naming it (an
  // import, a package script, a git hook).
  let reached: ChangeRecord[] = [];
  if (loadsCode !== "none") {
    // Bytecode flagged before it could be credited: re-examined now (cleared when the
    // interpreter makes exactly those bytes), lazily and bounded.
    if (used.runsPython) {
      ledger.reverifyBytecode();
    }
    const named = new Set(findings.map((f) => f.status.path));
    reached = Object.values(ledger.changes())
      .filter(
        (c) =>
          c.after !== null &&
          !named.has(c.path) &&
          !owned(c.path) &&
          (loadsCode === "any" || GIT_CONFIG.test(c.path)) &&
          // A module's bytecode is loaded only by Python: never by a line that cannot run it.
          (used.runsPython || !BYTECODE.test(c.path)),
      )
      .filter((c) => execClassOf(path.join(ledger.root, c.path), c.path, c.after, opts) !== null)
      .toSorted((a, b) => cmp(a.path, b.path));
  }
  const a: Assessment = { ...none, used: usedFiles };
  if (always.length) {
    const f = always[0];
    const what =
      f.status.entry?.kind === "link"
        ? "a symbolic link, which would be followed"
        : f.status.entry?.kind === "special"
          ? "not a regular file"
          : event.kind === "skill"
            ? "part of the skill that would be loaded"
            : `${f.why ?? "code"}, handed to a tool that may run it outside ${CONTAINMENT}`;
    a.always = {
      code: FILE_CHANGED_CODE,
      files: always.map((x) => x.status),
      why: `the file ${showPath(f.status.path)} was changed outside the agent (${changeSummary(f.status.change as ChangeRecord)}), and it is ${what}${more(
        always.map((x) => x.status),
        "such files",
      )}`,
    };
  }
  if (uncontained.length || reached.length) {
    const f = uncontained[0];
    const why = f
      ? `the file ${showPath(f.status.path)} was changed outside the agent (${changeSummary(f.status.change as ChangeRecord)}), and it is ${linkish(f) ? "a symbolic link or special file" : (f.why ?? "a file the agent would run as code")} that this command would ${USE_VERB[f.how]} outside ${CONTAINMENT}${more(
          uncontained.map((x) => x.status),
          "such files",
        )}`
      : `this command may load code of the project, and ${showPath(reached[0].path)} was changed outside the agent (${changeSummary(reached[0])}); it is ${execClassOf(path.join(ledger.root, reached[0].path), reached[0].path, reached[0].after, opts)}, and the command would run outside ${CONTAINMENT}${more(reached, "such files")}`;
    a.uncontained = {
      code: FILE_CHANGED_EXEC_CODE,
      files: [
        ...uncontained.map((x) => x.status),
        ...reached.map((c) => ({
          path: c.path,
          state: "changed" as const,
          entry: c.after,
          change: c,
        })),
      ],
      why: `${why}. Code from a file changed outside the agent runs without asking only contained, until ${ACCEPT_HINT}. Approve only if you made or reviewed the change`,
    };
  }
  // A git commit is not an acceptance point: it adds to git's history and
  // deletes none of Enclawed's (no kept version pruned, no change outside the
  // agent accepted). Only a person, outside the agent, accepts (acceptByPerson).
  return a;
}

const RANK: Record<How, number> = { mention: 0, read: 1, edit: 2, run: 3, load: 4 };
const pick = (a: Use | undefined, b: Use): Use => (a && RANK[a.how] >= RANK[b.how] ? a : b);

function assessed(event: PreActionEvent, opts: FileIntegrityRuleOptions): Assessment {
  let a = cache.get(event);
  if (!a) {
    try {
      a = assess(event, opts);
    } catch (err) {
      // The record cannot be read or checked: nothing is decided on it (fail closed).
      a = {
        deny: deny(
          [FILE_CHANGED_EXEC_CODE],
          `the record of the project's files could not be checked (${q((err as Error)?.message ?? String(err), { max: 200 })}), so whether this call runs code from a file changed outside the agent is unknown. ${callText(event)}`,
          null,
        ),
        always: null,
        uncontained: null,
        used: [],
        commit: null,
      };
    }
    cache.set(event, a);
  }
  return a;
}

/**
 * The deny half: only fail closed (the record could not be read or
 * checked). A change outside the agent is never denied by itself; it is
 * asked about only where code from it would run outside containment (the
 * ask half). Goes before every rule that may ask or allow (it also rescans
 * the project for the call).
 */
export async function fileIntegrityDenyRule(
  event: PreActionEvent,
  opts: FileIntegrityRuleOptions,
): Promise<Decision | null> {
  return assessed(event, opts).deny;
}

/**
 * The ask half, given the decision the call's own rules reached (`decided`;
 * null: as if not contained). Asked of a person (denied where no person can
 * be asked):
 *   - code from a changed file run outside containment (not when `decided`
 *     runs the call contained: then allowed, recorded as "contained");
 *   - a changed link or special file followed, a skill loaded from changed
 *     files, a changed code file handed to an MCP or unknown tool;
 * Reads, edits and other uses of changed files are allowed and recorded
 * ("used", "inspected"). Null: nothing to ask. Goes after the call's own
 * rules (the engine merges both reasons into one question).
 */
export async function fileIntegrityAskRule(
  event: PreActionEvent,
  opts: FileIntegrityRuleOptions,
  decided: Decision | null = null,
): Promise<Decision | null> {
  if (finalized.has(event)) {
    return finalized.get(event) ?? null;
  }
  const a = assessed(event, opts);
  const ledger = opts.fileIntegrity;
  if (a.deny || !ledger) {
    return null;
  }
  const contained = Boolean(decided?.contain) && decided?.outcome !== "deny";
  const parts: Part[] = [];
  if (a.always) {
    parts.push(a.always);
  }
  if (a.uncontained && contained) {
    ledger.noteContained(
      a.uncontained.files.map((x) => x.path),
      `runs contained (${a.uncontained.files
        .map((x) => `${x.path}: ${x.change ? changeSummary(x.change) : "changed"}`)
        .join("; ")
        .slice(0, 1500)})`,
    );
  } else if (a.uncontained) {
    parts.push(a.uncontained);
  }
  if (a.used.length) {
    const inspected = a.used.filter((f) => f.why !== null);
    const plain = a.used.filter((f) => f.why === null);
    const detail = (xs: Finding[]) =>
      xs
        .map(
          (x) =>
            `${x.status.path}${x.why ? ` (${x.why})` : ""}: ${changeSummary(x.status.change as ChangeRecord)}`,
        )
        .join("; ")
        .slice(0, 1500);
    if (inspected.length) {
      ledger.noteInspected(
        inspected.map((x) => x.status.path),
        `${event.kind === "fs-write" ? "edited by the agent" : "read as text, not run"} (${detail(inspected)})`,
      );
    }
    if (plain.length) {
      ledger.noteUsed(
        plain.map((x) => x.status.path),
        `${event.kind === "fs-write" ? "edited by the agent" : `${VERB[plain[0].how]} by an allowed call`} (${detail(plain)})`,
      );
    }
  }
  if (a.commit) {
    parts.push({ code: GIT_COMMIT_ACCEPTS_CODE, files: [], why: a.commit.why });
  }
  if (!parts.length) {
    finalized.set(event, null);
    return null;
  }
  const codes = [...new Set(parts.map((p) => p.code))];
  const why = `${parts.map((p) => p.why).join(". Also: ")}. ${callText(event)}`;
  const d = personOnly(
    codes,
    why,
    a.uncontained && !contained ? CAPABILITY.SPAWN_PROC : CAPABILITY.FS_READ,
    event,
  );
  const files = parts.flatMap((p) => p.files);
  const detail = parts
    .map(
      (p) =>
        `${p.code}: ${p.files.length ? p.files.map((x) => `${x.path} (${x.change ? changeSummary(x.change) : "changed"})`).join("; ") : "git commit"}`,
    )
    .join(" | ")
    .slice(0, 1500);
  if (d.outcome === "ask") {
    ledger.noteAsked(
      event.callId,
      files,
      detail,
      a.commit ? { dir: a.commit.dir, head: a.commit.head } : null,
    );
  } else {
    ledger.noteBlocked(
      files.map((x) => x.path),
      `${detail} (no person to ask)`,
    );
  }
  finalized.set(event, d);
  return d;
}

/**
 * The content a gated write produces from `before` (null: no file): a Write
 * its content, an Edit `old_string` replaced by `new_string` (the first, or
 * every one with `replace_all`), applied in order for several edits. Null when
 * the input cannot produce a result (an Edit whose old text is absent).
 * Adapters hash it for FileIntegrityLedger.noteGatedWrite's expectedSha256.
 */
export function gatedWriteResult(
  before: string | null,
  input: Readonly<{
    content?: unknown;
    edits?: readonly Readonly<{
      old_string?: unknown;
      new_string?: unknown;
      replace_all?: unknown;
    }>[];
    old_string?: unknown;
    new_string?: unknown;
    replace_all?: unknown;
  }>,
): string | null {
  if (typeof input.content === "string") {
    return input.content;
  }
  const edits = Array.isArray(input.edits) ? input.edits : [input];
  let text = before;
  for (const e of edits) {
    if (text === null || typeof e.old_string !== "string" || typeof e.new_string !== "string") {
      return null;
    }
    if (e.old_string === "" || !text.includes(e.old_string)) {
      return null;
    }
    text =
      e.replace_all === true
        ? text.split(e.old_string).join(e.new_string)
        : text.replace(e.old_string, () => e.new_string as string);
  }
  return text;
}

/**
 * The call kinds bracketed with begin/endAuditedAction: those whose effects
 * on files are not known by path, and reads (what a read shows must be what
 * was decided: a file swapped while it runs withholds its output).
 */
export function bracketsAuditedAction(kind: PreActionEvent["kind"]): boolean {
  return (
    kind === "shell" || kind === "mcp" || kind === "skill" || kind === "unknown" || kind === "read"
  );
}
