// enclawed adapter kit: when Enclawed offers to let go of kept history
// (version 1). Enclawed's history (the versions it kept before the agent's
// writes) is never pruned by a commit or any other call: only after a
// person's confirmation, and the engine offers it only at two points:
//
//   - storage-low: the filesystem that holds the history store has little
//     free space left (internal constants: under LOW_FREE_BYTES free, or
//     under LOW_FREE_FRACTION of its size). Offered: the kept versions of
//     files whose content now is the one git's HEAD commit holds (git keeps
//     that content);
//   - pushed: commits were pushed (a `git push` of the call ran). Offered:
//     the kept versions of files whose content now is the one the pushed
//     branch holds on the remote (as its remote-tracking ref records it).
//
// The engine decides the notice (pruneNoticeAfterCall); the adapter shows
// the question and, only when the person confirms, calls applyPruneNotice.
// Nothing here deletes anything by itself.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { HistoryEntry, HistoryStore } from "../history-store.js";
import { parseCompound } from "./shell-compound.js";
import type { PreActionEvent } from "./types.js";

export const PRUNE_NOTICE_VERSION = 1 as const;

// Internal constants, never settings.
const LOW_FREE_BYTES = 2 * 1024 * 1024 * 1024;
const LOW_FREE_FRACTION = 0.05;
const MAX_PATHS = 5000;

export type PruneNotice = Readonly<{
  v: 1;
  reason: "storage-low" | "pushed";
  /** The files whose kept versions the person may let go (absolute, sorted). */
  paths: readonly string[];
  /** The kept entries of those files recorded up to this time are the ones offered. */
  upTo: number;
  /** The bytes those entries' versions hold (shared objects counted once). */
  bytes: number;
  /** The question for the adapter's prompt, in plain words. */
  question: string;
  /** storage-low: the history filesystem's free and total bytes. */
  free?: Readonly<{ freeBytes: number; totalBytes: number }>;
  /** pushed: the remote, the branch and the commit the remote now holds. */
  pushed?: Readonly<{ remote: string; branch: string; commit: string }>;
}>;

type StatFs = (dir: string) => { bavail: number; blocks: number; bsize: number };

const GIT_ENV: Readonly<Record<string, string>> = {
  PATH: "/usr/bin:/bin",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_OPTIONAL_LOCKS: "0",
  GIT_TERMINAL_PROMPT: "0",
  GIT_NO_REPLACE_OBJECTS: "1",
  LC_ALL: "C",
};

function git(top: string, args: readonly string[]): string | null {
  const r = spawnSync(
    "git",
    ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-C", top, ...args],
    { env: GIT_ENV, encoding: "utf8", timeout: 20_000, maxBuffer: 64 * 1024 * 1024 },
  );
  return r.status === 0 ? r.stdout : null;
}

/** git's blob id of a file's content as it is now (null: not a regular file). */
function blobIdOf(abs: string, like: string): string | null {
  try {
    const st = fs.lstatSync(abs);
    if (!st.isFile()) {
      return null;
    }
    const b = fs.readFileSync(abs);
    return createHash(like.length === 64 ? "sha256" : "sha1")
      .update(`blob ${b.length}\0`)
      .update(b)
      .digest("hex");
  } catch {
    return null;
  }
}

/** The kept entries' paths inside `top` whose content now equals the blob `tree` holds. */
function heldBy(entries: readonly HistoryEntry[], top: string, tree: string): string[] {
  const listing = git(top, ["ls-tree", "-r", "-z", "--full-tree", tree]);
  if (listing === null) {
    return [];
  }
  const blobs = new Map<string, string>();
  for (const rec of listing.split("\0").filter(Boolean)) {
    const m = /^\d+ blob ([0-9a-f]+)\t([\s\S]*)$/.exec(rec);
    if (m) {
      blobs.set(path.join(top, ...m[2].split("/")), m[1]);
    }
  }
  const out = new Set<string>();
  for (const e of entries) {
    const abs = path.resolve(e.path);
    if (out.has(abs) || e.sandbox !== undefined) {
      continue;
    }
    const want = blobs.get(abs);
    if (want && blobIdOf(abs, want) === want) {
      out.add(abs);
    }
  }
  return [...out].toSorted().slice(0, MAX_PATHS);
}

async function bytesOf(
  store: HistoryStore,
  entries: readonly HistoryEntry[],
  paths: ReadonlySet<string>,
): Promise<number> {
  const seen = new Set<string>();
  let n = 0;
  for (const e of entries) {
    if (e.hash && paths.has(path.resolve(e.path)) && !seen.has(e.hash)) {
      seen.add(e.hash);
      try {
        n += fs.statSync(store.objectPath(e.hash)).size;
      } catch {
        /* gone */
      }
    }
  }
  return n;
}

function topOf(dir: string): string | null {
  const t = git(dir, ["rev-parse", "--show-toplevel"]);
  return t ? t.trim() : null;
}

/** The storage-low notice, when the history store's filesystem is low on free space. */
export async function storagePruneNotice(
  store: HistoryStore,
  projectDir: string,
  o: Readonly<{ statfs?: StatFs; now?: number }> = {},
): Promise<PruneNotice | null> {
  let s: { bavail: number; blocks: number; bsize: number };
  try {
    s = (o.statfs ?? ((d: string) => fs.statfsSync(d)))(
      fs.existsSync(store.dir) ? store.dir : path.dirname(store.dir),
    );
  } catch {
    return null;
  }
  const freeBytes = s.bavail * s.bsize;
  const totalBytes = s.blocks * s.bsize;
  if (!(freeBytes < LOW_FREE_BYTES || freeBytes < totalBytes * LOW_FREE_FRACTION)) {
    return null;
  }
  const now = o.now ?? Date.now();
  const entries = await store.list();
  const top = topOf(projectDir);
  const paths = top ? heldBy(entries, top, "HEAD") : [];
  const bytes = await bytesOf(store, entries, new Set(paths));
  const gib = (b: number) => `${(b / 1024 ** 3).toFixed(1)} GiB`;
  return {
    v: PRUNE_NOTICE_VERSION,
    reason: "storage-low",
    paths,
    upTo: now,
    bytes,
    free: { freeBytes, totalBytes },
    question: paths.length
      ? `The disk that holds Enclawed's history has ${gib(freeBytes)} free of ${gib(totalBytes)}. Let go of the kept earlier versions of ${paths.length} file(s) whose current content is committed in git (${(bytes / 1024 ** 2).toFixed(1)} MiB)? git keeps the committed content; the earlier versions Enclawed kept would be deleted.`
      : `The disk that holds Enclawed's history has ${gib(freeBytes)} free of ${gib(totalBytes)}. No kept version is of a file whose content git holds; free space elsewhere, or review Enclawed's history.`,
  };
}

/** The pushed notice for a push that ran in `cwd` to `remote` (the current branch's remote-tracking ref). */
export async function pushPruneNotice(
  store: HistoryStore,
  cwd: string,
  remote: string,
  o: Readonly<{ now?: number }> = {},
): Promise<PruneNotice | null> {
  const top = topOf(cwd);
  if (!top || !/^[A-Za-z0-9._-]+$/.test(remote)) {
    return null;
  }
  const branch = git(top, ["symbolic-ref", "--short", "-q", "HEAD"])?.trim();
  if (!branch || !/^[A-Za-z0-9._/-]+$/.test(branch)) {
    return null;
  }
  const ref = `refs/remotes/${remote}/${branch}`;
  const commit = git(top, ["rev-parse", "--verify", "-q", `${ref}^{commit}`])?.trim();
  if (!commit) {
    return null;
  }
  const entries = await store.list();
  const paths = heldBy(entries, top, commit);
  if (!paths.length) {
    return null;
  }
  const bytes = await bytesOf(store, entries, new Set(paths));
  return {
    v: PRUNE_NOTICE_VERSION,
    reason: "pushed",
    paths,
    upTo: o.now ?? Date.now(),
    bytes,
    pushed: { remote, branch, commit },
    question: `The push put ${paths.length} file(s) on ${remote}/${branch} (commit ${commit.slice(0, 12)}) exactly as they are now. Let go of the earlier versions Enclawed kept of them (${(bytes / 1024 ** 2).toFixed(1)} MiB)? The remote and git keep the pushed content; the earlier versions Enclawed kept would be deleted.`,
  };
}

/** The remotes a POSIX line pushes to with `git push` (the remote word, or origin), or []. */
export function pushedRemotes(command: string, cwd: string, home: string | null): string[] {
  const p = parseCompound(command, { cwd, home }, { fileRedirects: true });
  if (!p.ok) {
    return [];
  }
  const out = new Set<string>();
  for (const c of p.commands) {
    if (path.basename(c.argv[0] ?? "") !== "git") {
      continue;
    }
    let i = 1;
    while (i < c.argv.length && c.argv[i].startsWith("-")) {
      i += c.argv[i] === "-C" || c.argv[i] === "-c" ? 2 : 1;
    }
    if (c.argv[i] !== "push") {
      continue;
    }
    const remote = c.argv.slice(i + 1).find((a) => !a.startsWith("-"));
    out.add(remote ?? "origin");
  }
  return [...out].toSorted();
}

/**
 * After a call ran (the adapter's post-call event): the notice to put to the
 * person, or null. A shell call whose line pushes: the pushed notice (first
 * remote with something to offer); otherwise, or when it offers nothing,
 * the storage-low notice when the history filesystem is low.
 */
export async function pruneNoticeAfterCall(
  event: PreActionEvent,
  o: Readonly<{
    store: HistoryStore;
    projectDir: string;
    home: string | null;
    ran: boolean;
    statfs?: StatFs;
    now?: number;
  }>,
): Promise<PruneNotice | null> {
  if (
    o.ran &&
    event.kind === "shell" &&
    event.command?.dialect === "posix" &&
    path.isAbsolute(event.cwd)
  ) {
    for (const r of pushedRemotes(event.command.text ?? "", event.cwd, o.home)) {
      const n = await pushPruneNotice(o.store, event.cwd, r, { now: o.now });
      if (n) {
        return n;
      }
    }
  }
  return storagePruneNotice(o.store, o.projectDir, { statfs: o.statfs, now: o.now });
}

/**
 * The person confirmed a notice: its files' kept entries recorded up to its
 * time go, and the objects nothing references any more. Each path is checked
 * again (the content still the one git or the remote holds is the adapter's
 * to re-derive before asking; here only what the notice names is touched).
 */
export async function applyPruneNotice(
  store: HistoryStore,
  notice: PruneNotice,
): Promise<{ removedEntries: number; removedObjects: number; freedBytes: number }> {
  if (notice?.v !== PRUNE_NOTICE_VERSION || !Array.isArray(notice.paths)) {
    return { removedEntries: 0, removedObjects: 0, freedBytes: 0 };
  }
  return store.pruneFor(
    notice.paths.filter((p) => typeof p === "string" && path.isAbsolute(p)),
    notice.upTo,
  );
}
