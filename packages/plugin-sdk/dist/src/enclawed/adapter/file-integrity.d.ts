import { type ExecutableKind } from "../executable-content.js";
import { type BaseInterpreterPin } from "./base-interpreter-pin.js";
import { type ContentStore, type KeptRef } from "./file-baseline.js";
import { type ProtectedSet } from "./fs-probe.js";
import { type ExecConfigOption } from "./rule-decisions.js";
import type { SkillSet } from "./skill-types.js";
import type { Decision, PreActionEvent } from "./types.js";
/**
 * Reason codes: a changed file followed or loaded in a way containment does not cover (asked), code
 * from a changed file run outside containment (asked), and the former commit-acceptance code (no
 * longer produced: a commit accepts nothing; kept so adapters that name it still compile).
 */
export declare const FILE_CHANGED_CODE: "file-changed-outside-agent";
export declare const FILE_CHANGED_EXEC_CODE: "file-changed-outside-agent-exec";
export declare const GIT_COMMIT_ACCEPTS_CODE: "git-commit-accepts-changes";
/** One recorded path: a file (digest, size, lines, executable bit), a link (its target, never followed), or something else. */
export type FileEntry = Readonly<{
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
}> | Readonly<{
    kind: "link";
    target: string;
}> | Readonly<{
    kind: "special";
}>;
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
/**
 * Whether a relative path is in scope: everything but a version-control
 * object store. In a `.git` directory (at any depth) only `config` and
 * `hooks/` are kept; in `.hg` only `hgrc`; `.svn` and `.bzr` are left out.
 */
export declare function inIntegrityScope(rel: string): boolean;
/**
 * A file recorded by its identity only (device, inode, size, times, mode), its
 * content not read: what the record keeps past its byte bound. Any later change
 * to the file changes its identity, so it is still found; its content is never
 * kept (nothing to put back but what git or history holds).
 */
export declare const IDENTITY_PREFIX = "identity:";
/** The entry for one path now (lstat: a link is recorded, never followed); null when absent or a directory. */
export declare function entryOf(abs: string, prior?: FileEntry | null): FileEntry | null;
/**
 * A bounded, deterministic snapshot of a project: breadth first, names in
 * code-unit order, so the same tree always covers the same paths. Over a
 * bound, the rest is listed as not covered.
 */
export declare function snapshotProject(root: string, o?: SnapshotOptions): ProjectSnapshot;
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
export declare function lateWrites(root: string, snap: ProjectSnapshot, since: number, exclude?: readonly string[]): Record<string, FileEntry>;
/** Same content: digest and executable bit for a file, target for a link. */
export declare function sameEntry(a: FileEntry | null, b: FileEntry | null): boolean;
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
    type: "baseline" | "detected" | "reverted" | "blocked" | "asked" | "inspected" | "used" | "contained" | "build-file" | "approved" | "accepted" | "gated-write" | "agent-action" | "watch-lost" | "pyc-verified";
    at: number;
    paths: readonly string[];
    /** Plain words: digests before/after, sizes, line counts, the reason code; never content. */
    detail: string;
}>;
type Approval = {
    sha256: string;
    at: number;
    callId: string | null;
};
export type LedgerState = {
    v: 1;
    root: string;
    /** null: never recorded (nothing is covered until a launch snapshot). */
    recordedAt: number | null;
    files: Record<string, FileEntry>;
    uncovered: string[];
    changed: Record<string, ChangeRecord>;
    approvals: Record<string, Approval>;
    asked: Record<string, {
        at: number;
        files: {
            path: string;
            sha256: string;
        }[];
        /** The call is a git commit asked of a person: the directory git runs in and HEAD before it. */
        commit?: {
            dir: string;
            head: string | null;
        };
    }>;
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
export type TraceSide = Readonly<{
    kind: "file";
    sha256: string;
    size: number;
    exec: boolean;
} | {
    kind: "link";
    target: string;
} | {
    kind: "special";
}>;
/** Where the trace is kept (outside the project): appended to, read back in order. */
export type TraceSink = {
    append(r: TraceRecord): void;
    read(): TraceRecord[];
};
/** A trace in memory (tests, a ledger without a file). */
export declare function memoryTraceSink(): TraceSink;
/** A trace in a JSON-lines file (mode 0600), one record per line; a torn last line is skipped. */
export declare function fileTraceSink(file: string): TraceSink;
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
export declare function touchedFiles(records: readonly TraceRecord[]): TouchedFile[];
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
    load(o?: {
        shared?: boolean;
    }): LedgerState | null;
    save(s: LedgerState): void;
    /** Forget any object load returned shared (a change of it failed midway). */
    invalidate?(): void;
    /** wait false: throw LedgerBusyError at once when another process holds the record. */
    locked<T>(fn: () => T, wait?: boolean): T;
}
/** The record is held by another process and the caller asked not to wait (an event loop that must not stall). */
export declare class LedgerBusyError extends Error {
    readonly code: "ledger-busy";
    constructor(file: string);
}
/**
 * Runs `fn` (a ledger call made with { wait: false }) until the record is
 * free, yielding to the event loop between tries (never blocking it), up to
 * `timeoutMs` on the monotonic clock. For a long-lived process (a launcher)
 * whose event loop must keep running.
 */
export declare function whenLedgerFree<T>(fn: () => T, o?: {
    timeoutMs?: number;
}): Promise<T>;
/** The change in plain words: digests, sizes, line counts (no content). */
export declare function changeSummary(c: ChangeRecord): string;
/**
 * The record of a project's files at the last audited state, the changes
 * nobody's checked action made, and the approvals a person gave. Every
 * method reads the current record (several processes share one file); the
 * ones that change it hold the ledger's lock.
 */
export declare class FileIntegrityLedger {
    readonly root: string;
    private readonly backend;
    private readonly audit;
    private readonly snapOpts;
    private readonly now;
    /** The record's own file, when it has one (never part of the record, never judged). */
    readonly own: string | null;
    /** Where copies of recorded content are kept (null: none are kept). */
    readonly store: ContentStore | null;
    private readonly useGit;
    private repoCache;
    private batch;
    /** Every file the agent touched (TraceRecord), kept outside the project; null: not traced. */
    readonly trace: TraceSink | null;
    private traceBatch;
    constructor(root: string, backend: Backend, o?: {
        audit?: IntegrityAudit | null;
        snapshot?: SnapshotOptions;
        now?: () => number;
        own?: string | null;
        store?: ContentStore | null;
        /** false: never read git (tests of a project outside any repository). */
        git?: boolean;
        trace?: TraceSink | null;
    });
    /** The current record (a copy). Throws when the record is unreadable or for another project. */
    state(): LedgerState;
    private peek;
    private loaded;
    /** The path relative to the project ("/"-separated), or null outside it. */
    relOf(p: string): string | null;
    snapshot(prior?: Readonly<Record<string, FileEntry>> | null): ProjectSnapshot;
    private mutate;
    /** The git repository holding the project (looked up once), or null. */
    private repo;
    /** The path's recorded content becomes `e` (kept when the change is saved). */
    private keep;
    /**
     * The agent changed this path (a gated write, its checked command). A build
     * file is flagged (a "build-file" event): the commit's question names it.
     */
    private noteAgent;
    private flushKeep;
    private verify;
    /**
     * At launch: the current snapshot against the recorded state. What differs
     * is recorded as changed outside the agent; the snapshot becomes the
     * recorded state (the changes stay outstanding until reverted, accepted
     * by a person outside the agent, or, for a plain file, approved).
     */
    compareAtLaunch(current: ProjectSnapshot): LaunchComparison;
    /** The used paths, each verified now (a new difference is flagged). */
    check(rels: readonly string[]): PathStatus[];
    /** Every path in scope verified now (a rescan); returns the changes found (a running command's own changes are left to it). */
    rescan(under?: readonly string[] | null): ChangeRecord[];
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
    noteGatedWrite(p: string, op?: "write" | "edit" | "delete", callId?: string | null, session?: string | null, 
    /**
     * SHA-256 (hex) of the content this write was decided to produce
     * (gatedWriteResult over the content before it and the tool input), or
     * null when the adapter does not know it.
     */
    expectedSha256?: string | null): PathStatus | null;
    /** A watcher event: the path verified now (null: the watcher lost track, everything is rescanned). */
    noteOutsideChange(p: string | null, o?: {
        wait?: boolean;
    }): ChangeRecord[];
    /**
     * A checked action starts (once the call is allowed), with what its
     * decision decided it may change and reads (the engine passes the scope of
     * every call it allows: ./action-scope.ts). An action already running
     * under this id keeps its scope, so an adapter's own later call changes
     * nothing. Without a scope (an adapter bracketing a call the engine did
     * not open) it is the record's behavior before scopes: everything changed
     * after it started is credited to it, and it has no read set.
     */
    beginAuditedAction(id: string, scope?: AuditedActionScope | null, who?: Readonly<{
        session: string | null;
        contained: boolean;
        approved?: boolean;
    }> | null): void;
    /** A begun action that will not run (its call was blocked after all): removed, nothing credited to it. */
    dropAuditedAction(id: string): void;
    private scopeRels;
    /**
     * A checked action ended: what changed since it started inside its write
     * scope is its own and becomes the recorded state; every other change is
     * outside the agent (flagged, audited). Returns what was outside, and what
     * of that is in its read set (the caller withholds its output). Ending an
     * action that already ended does nothing; ending one never begun (an
     * adapter that brackets without beginning) credits only what changed
     * after this moment, as before scopes.
     */
    endAuditedAction(id: string, o?: {
        wait?: boolean;
    }): AuditedActionEnd;
    private fresh;
    /** An "ask" was returned for a call: what the person would approve (bound to the digests now). */
    noteAsked(callId: string | null, statuses: readonly PathStatus[], detail: string, commit?: {
        dir: string;
        head: string | null;
    } | null): void;
    /**
     * The call ran (the adapter's post-call event): an "ask" it carried was
     * approved by a person, so the plain files it named are approved at the
     * digests they were asked with.
     */
    noteCallRan(callId: string | null): void;
    /**
     * A changed file that runs or configures what runs was read as text (a Read, or a read-only
     * command): reading is not use, so it was allowed, and recorded here.
     */
    noteInspected(paths: readonly string[], detail: string): void;
    noteBlocked(paths: readonly string[], detail: string): void;
    /** Changed files an allowed call reads, edits or names (not as code): allowed, and recorded. */
    noteUsed(paths: readonly string[], detail: string): void;
    /** Code from changed files runs in an allowed contained call: allowed, and recorded. */
    noteContained(paths: readonly string[], detail: string): void;
    /** These paths' agent changes were accepted by a person (their history may be pruned): no longer listed. */
    forgetAgentChanges(paths: readonly string[]): void;
    /**
     * Flagged bytecode re-examined (lazily, bounded): every `__pycache__/*.pyc` flagged as changed
     * outside the agent is recompiled from its source by the system's interpreter of its version
     * (pycMatchesSources, at most PYC_RECHECK_MAX per call, each pair of pyc identity and source
     * digest examined once per process); a byte-identical one is no longer flagged (audited as
     * pyc-verified), any other stays flagged. Returns the paths cleared.
     */
    reverifyBytecode(): string[];
    /** The changes outside the agent outstanding now (read only: the record as held, not a copy). */
    changes(): Readonly<Record<string, ChangeRecord>>;
    /** Recorded paths that configure what git starts (hooks, config, attributes, modules). */
    gitConfigPaths(): string[];
    /**
     * Content provenance: the (real path, SHA-256) pairs a contained run of
     * `session` left as its output (created or rewritten), by the trace. A
     * later change to such a file by anyone else replaces the pair's content,
     * so a pair matches only while the file holds what the run made.
     */
    producedByContainedRun(session: string): (real: string, sha256: string) => boolean;
    /**
     * What the agent touched in `session` (every trace record of it), summed per
     * path: executables, build files, test and tool configuration and package
     * entry modules first. What an adapter shows when the session ends.
     */
    sessionTouched(session: string): TouchedFile[];
    /** Build files the agent changed since they were last accepted or committed, sorted. */
    agentBuildFiles(): string[];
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
    settledMarker(abs: string, session?: string | null): boolean;
    /** Paths the agent changed since they were last accepted or committed, sorted. */
    agentChanged(): string[];
    /** Bytes the copies of recorded content take now (the store's own count). */
    keptBytes(): number;
    /**
     * The recorded content of a path changed outside the agent: what putting
     * the change back writes. Null: the path is not changed outside the agent.
     * A kept blob or copy is checked against the recorded digest; one that is
     * gone or does not match is "none" (the change is recorded, but Enclawed
     * cannot put it back).
     */
    baselineOf(p: string): Baseline | null;
    /** A git commit asked of a person was not approved at Enclawed's own prompt: running it accepts nothing. */
    dropCommitAcceptance(callId: string | null): void;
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
    acceptCommit(callId: string | null): CommitAcceptance | null;
    /**
     * A person, outside the agent (a command of the adapter's own, never a
     * tool call), reviewed the changes and makes them part of the recorded
     * state. The only way back for an executable or execution configuration,
     * besides putting the file back.
     */
    acceptByPerson(paths: readonly string[], note: string): string[];
    /** The session ended: running actions and unanswered asks are dropped (the record and changes stay). */
    endSession(): void;
}
/**
 * pycMatchesSource for many files, one isolated interpreter process per Python version (the
 * system's own of that version): each source compiled (never run) into a temporary file at the
 * optimization level and invalidation mode its .pyc declares, and compared byte for byte.
 * A file without its source, interpreter or a readable header, or any failure: false.
 */
export declare function pycMatchesSources(pycs: readonly string[], systemDirs?: readonly string[]): boolean[];
/**
 * Whether a `__pycache__/NAME.cpython-XY[.opt-N].pyc` holds exactly the bytes the
 * system's Python X.Y compiles from its sibling source NAME.py (the same
 * optimization level and the invalidation mode its header declares): bytecode a
 * Python run left, never bytes another process put there. The source is compiled
 * (never run) by that interpreter, isolated, into a temporary file. No source, no
 * such interpreter, or other bytes: false.
 */
export declare function pycMatchesSource(pyc: string, pins?: readonly BaseInterpreterPin[], 
/** Where the system's own interpreters are (tests pass none, to exercise the pins). */
systemDirs?: readonly string[]): boolean;
/** A ledger kept in memory (tests, a single-process adapter). */
export declare function memoryFileIntegrityLedger(root: string, o?: {
    audit?: IntegrityAudit | null;
    snapshot?: SnapshotOptions;
    now?: () => number;
    store?: ContentStore | null;
    git?: boolean;
    trace?: TraceSink | null;
}): FileIntegrityLedger;
/**
 * A ledger in a JSON file the adapter places in its own state directory
 * (out of the agent's reach), written atomically (temporary file, fsync,
 * rename) under a lock directory, so the launcher's watcher and every hook
 * process share it. An unreadable record throws: the rule then denies.
 */
export declare function fileIntegrityLedger(file: string, root: string, o?: {
    audit?: IntegrityAudit | null;
    snapshot?: SnapshotOptions;
    now?: () => number;
    git?: boolean;
    trace?: TraceSink | null;
}): FileIntegrityLedger;
/**
 * Reports changes under `root` (recursive fs.watch; inotify on Linux): each
 * changed relative path once per settle period, `null` when the watcher
 * could not name it (the caller rescans). The adapter passes each to
 * ledger.noteOutsideChange, which tells the agent's own writes apart by
 * digest. Correctness never rests on the watcher: every use verifies again.
 */
export declare function watchProject(root: string, onChange: (rel: string | null) => void, o?: {
    onError?: (err: unknown) => void;
    settleMs?: number;
}): {
    stop(): void;
};
/** What the rule decides with (a subset of the engine's options). */
export type FileIntegrityRuleOptions = Readonly<{
    projectDir: string;
    home?: string | null;
    execConfig?: ExecConfigOption;
    skills?: SkillSet | null;
    protected?: ProtectedSet | null;
    secretPaths?: readonly string[];
    fileIntegrity?: FileIntegrityLedger | null;
    environment?: Readonly<Record<string, string>> | null;
    shellDialect?: "bash" | "zsh" | null;
    hostShell?: "bash" | null;
    hostPath?: string | null;
    pinnedPath?: string | null;
}>;
/** Why a changed path is never approvable (it runs or configures what runs), or null for a plain file. */
export declare function execClassOf(abs: string, rel: string, entry: FileEntry | null, opts: FileIntegrityRuleOptions): string | null;
/**
 * The deny half: only fail closed (the record could not be read or
 * checked). A change outside the agent is never denied by itself; it is
 * asked about only where code from it would run outside containment (the
 * ask half). Goes before every rule that may ask or allow (it also rescans
 * the project for the call).
 */
export declare function fileIntegrityDenyRule(event: PreActionEvent, opts: FileIntegrityRuleOptions): Promise<Decision | null>;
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
export declare function fileIntegrityAskRule(event: PreActionEvent, opts: FileIntegrityRuleOptions, decided?: Decision | null): Promise<Decision | null>;
/**
 * The content a gated write produces from `before` (null: no file): a Write
 * its content, an Edit `old_string` replaced by `new_string` (the first, or
 * every one with `replace_all`), applied in order for several edits. Null when
 * the input cannot produce a result (an Edit whose old text is absent).
 * Adapters hash it for FileIntegrityLedger.noteGatedWrite's expectedSha256.
 */
export declare function gatedWriteResult(before: string | null, input: Readonly<{
    content?: unknown;
    edits?: readonly Readonly<{
        old_string?: unknown;
        new_string?: unknown;
        replace_all?: unknown;
    }>[];
    old_string?: unknown;
    new_string?: unknown;
    replace_all?: unknown;
}>): string | null;
/**
 * The call kinds bracketed with begin/endAuditedAction: those whose effects
 * on files are not known by path, and reads (what a read shows must be what
 * was decided: a file swapped while it runs withholds its output).
 */
export declare function bracketsAuditedAction(kind: PreActionEvent["kind"]): boolean;
export {};
