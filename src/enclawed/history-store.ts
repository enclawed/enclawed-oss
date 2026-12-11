// Customer-local, content-addressed history of file content that agent
// writes replaced or deleted. It is what makes those writes reversible: the
// prior content of a target is stored here BEFORE the write runs, under the
// SHA-256 of its bytes, and `enclawed history restore <hash>` puts it back
// after verifying the bytes still hash to their name.
//
// Layout under the history folder: ENCLAWED_HISTORY_DIR given at launch, else
// the policy's history.dir (any folder, e.g. on a second SSD or HDD), else
// ~/.enclawed/history:
//   objects/<sha256>   prior content, mode 0600, written via rename
//   index.jsonl        one line per snapshot (what was written, when, by whom)
//
// Every copy is stored encrypted, post-quantum (./history-seal.ts: ML-KEM-768 and
// X25519, AES-256-GCM), under the SHA-256 of its plain content; the key is in the
// state folder, never here. Copies stored before 2.0.23 stay readable as they are.
//
// Nothing here leaves the host. Retention: snapshots older than
// history.maxAgeDays are pruned. A snapshot that would push the store past
// history.maxTotalBytes does what history.whenFull says (the person's
// choice): "extend" (default) stores it while the filesystem the store is on
// stays at or under 80% used; "erase" erases the oldest history until it
// fits; "ask" refuses it (history-full) so the person chooses. Refused, the
// write that needed it becomes irreversible and waits for a person.

import { AsyncLocalStorage } from "node:async_hooks";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { constants as fsConstants, existsSync } from "node:fs";
import fs from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { resolveStateDir } from "../config/paths.js";
import {
  type HistoryKey,
  HistoryKeyMissingError,
  copyName,
  historyKeyAt,
  isSealed,
  openCopy,
  openLine,
  isSealedLine,
  sealCopy,
  sealLine,
} from "./history-seal.js";
import {
  HISTORY_EXTEND_DISK_FRACTION,
  HISTORY_MIN_AGE_DAYS,
  type HistoryPolicy,
} from "./policy.js";

export const SNAPSHOT_HASH_RE = /^[0-9a-f]{64}$/;

/**
 * "context": not a file the agent changed but the agent's whole conversation as the host
 * kept it (Claude Code's transcript), stored before the host compacts it and when the
 * session ends, so the context survives with full accuracy (enclawed 2.0.23).
 */
export type HistoryOp = "write" | "edit" | "delete" | "restore" | "context";

export type HistoryEntry = Readonly<{
  v: 1;
  ts: number;
  /** The path the tool was asked to write. */
  path: string;
  /** Its resolved location on disk (symlinks followed). */
  realPath: string;
  op: HistoryOp;
  /** Content hash of the prior content; null when the file did not exist. */
  hash: string | null;
  size: number;
  tool: string;
  toolCallId: string | null;
  agentId: string | null;
  /**
   * Not a file's history: this session copied `source` (content hash
   * `contentHash`, sha256) to a path whose name has a part unknown when it was
   * decided (`pattern`, a regular expression over real paths; nothing matched
   * it then). hash stays null and path names no file, so restore ignores it.
   */
  copyPattern?: Readonly<{ pattern: string; source: string; contentHash: string }>;
  /**
   * op "context": this copy is the part of the conversation from byte `offset` to `end`;
   * the whole conversation then had SHA-256 `sha256` (HistoryStore.context reassembles it).
   */
  context?: Readonly<{ offset: number; end: number; sha256: string }>;
  /**
   * The prior state was a symbolic link, not a file: the snapshot (hash) holds
   * the link's own target text, and restore makes the link again (it never
   * follows it).
   */
  kind?: "symlink";
  /** The prior content is executable content (../executable-content.ts): kept with no cap or opt-out. */
  executable?:
    | "exec-bit"
    | "shebang"
    | "binary"
    | "script-type"
    | "build-file"
    | "tool-config"
    | "package-entry"
    | "agent-instructions";
  /** The prior file's permission bits (0o777 mask), kept with executable content: restore puts them back. */
  mode?: number;
  /** Set when the file lives in a sandbox: restore writes back through it. */
  sandbox?: Readonly<{
    backendId: string;
    runtimeId: string;
    sessionKey: string;
    containerPath: string;
    /** The path and cwd the file tool handed the bridge, replayed on restore. */
    bridgePath: string;
    bridgeCwd: string;
  }>;
}>;

export type PutResult =
  | { ok: true; hash: string; stored: boolean }
  | {
      ok: false;
      code: "over-retention-budget" | "history-full" | "store-failed";
      detail?: string;
    };

/** A filesystem's size and what is available on it, in bytes (fs.statfs). */
export type DiskSpace = (dir: string) => Promise<{ total: number; available: number }>;

const statfsSpace: DiskSpace = async (dir) => {
  // The nearest existing directory: the store may not exist yet.
  for (let probe = path.resolve(dir); ; probe = path.dirname(probe)) {
    try {
      const s = await fs.statfs(probe);
      return {
        total: s.blocks * s.bsize,
        available: s.bavail * s.bsize,
      };
    } catch (err) {
      if (path.dirname(probe) === probe) {
        throw err;
      }
    }
  }
};

export class HistoryTamperedError extends Error {
  readonly code = "tampered" as const;
  constructor(hash: string) {
    super(`snapshot ${hash} does not match its content hash; refusing to use it`);
    this.name = "HistoryTamperedError";
  }
}

export function resolveHistoryDir(
  env: NodeJS.ProcessEnv = process.env,
  limits?: Pick<HistoryPolicy, "dir">,
): string {
  const explicit = env.ENCLAWED_HISTORY_DIR?.trim();
  if (explicit) {
    return path.resolve(explicit);
  }
  return limits?.dir ? path.resolve(limits.dir) : path.join(resolveStateDir(env), "history");
}

export function sha256Hex(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

const PRUNE_INTERVAL_MS = 10 * 60 * 1000;
// Objects younger than this are never deleted as unreferenced: another
// process may have stored one and not yet indexed it.
const UNREFERENCED_GRACE_MS = 60 * 1000;
// An orphan (no entry names it) of ours is deleted only this old: a put whose record never came.
const ORPHAN_AGE_MS = 7 * 24 * 60 * 60 * 1000;

// Snapshots this process stored and has not indexed yet. A prune (from any
// store instance in this process) never deletes one, however long the write
// that depends on it takes; other processes are covered by the grace period.
const pinnedSnapshots = new Map<string, number>();

function pinSnapshot(hash: string): void {
  pinnedSnapshots.set(hash, (pinnedSnapshots.get(hash) ?? 0) + 1);
}

function unpinSnapshot(hash: string): void {
  const n = pinnedSnapshots.get(hash) ?? 0;
  if (n <= 1) {
    pinnedSnapshots.delete(hash);
  } else {
    pinnedSnapshots.set(hash, n - 1);
  }
}

// The history each running call holds the index lock of (re-entry is that call's alone), and the
// queue of this process's calls per history.
const lockContext = new AsyncLocalStorage<string>();
const processLocks = new Map<string, Promise<void>>();
/** A folder whose lock could not be had after a full wait: for LOCK_RECENT_MS, later locks in this
 * process wait only LOCK_RETRY_MS (a command that keeps two copies waited twice and outran the
 * hook's limit: round 7); a short wait that fails does not extend it (round 8). */
const lockUnavailableUntil = new Map<string, number>();

/**
 * Read a file of the history folder only when it is a regular file, never through a link, never
 * blocking on a FIFO or device (planted by whoever holds the folder: red team round 7), and at
 * most `max` bytes when given.
 */
async function readRegular(file: string, max?: number): Promise<Buffer> {
  const fh = await fs.open(
    file,
    fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0),
  );
  try {
    const st = await fh.stat();
    if (!st.isFile()) {
      throw Object.assign(new Error(`${file} is not a regular file`), { code: "ENOTREG" });
    }
    if (max !== undefined && st.size > max) {
      throw Object.assign(new Error(`${file} is larger than ${max} bytes`), { code: "EFBIG" });
    }
    return await fh.readFile();
  } finally {
    await fh.close();
  }
}
/** How long a writer waits for the index lock: within the hook's own 10 s limit, then it fails closed. */
const LOCK_WAIT_MS = 8_000;
/**
 * The largest index read (about 350 000 entries; 50 000 take 36 MB). A larger one, planted by
 * whoever holds the folder, is refused at once (its size from fstat) instead of read on every
 * call (2 GB took 4.5 s and 2 GB of memory per hook: round 9): writes then fail closed.
 */
const MAX_INDEX_BYTES = 256 * 1024 * 1024;
/** Within LOCK_RECENT_MS of a full wait that failed: a short wait only (both fit the hook's 10 s). */
const LOCK_RETRY_MS = 1_000;
const LOCK_RECENT_MS = 15_000;
const lockWaitMs = (dir: string) =>
  (lockUnavailableUntil.get(dir) ?? 0) > Date.now() ? LOCK_RETRY_MS : LOCK_WAIT_MS;
/** flock(1) from util-linux, at fixed places only (never looked up on a PATH). */
const FLOCK_BINS = ["/usr/bin/flock", "/bin/flock"];

export class HistoryStore {
  readonly dir: string;
  private readonly limits: HistoryPolicy;
  private readonly now: () => number;
  private totalBytes: number | null = null;
  private lastPrune = 0;

  private readonly disk: DiskSpace;
  private readonly dirMustExist: boolean;
  private readonly keyOf: (create: boolean) => HistoryKey;
  private key: HistoryKey | null = null;
  /** Index lines the last list() could not open (kept verbatim on a rewrite). */
  private unreadable = new Set<string>();

  constructor(opts: {
    dir?: string;
    limits: HistoryPolicy;
    now?: () => number;
    /** Tests: the filesystem's size and free space. */
    disk?: DiskSpace;
    /** The history key (default: this computer's, in the state folder, made at the first copy). */
    key?: () => HistoryKey;
    /**
     * The folder is one the person chose (a setting, another disk): it must exist already;
     * only its objects folder is made (an unplugged disk's empty mount point would otherwise
     * take the copies, hidden once the disk is back).
     */
    dirMustExist?: boolean;
  }) {
    this.dirMustExist = opts.dirMustExist === true;
    this.dir = opts.dir ?? resolveHistoryDir(process.env, opts.limits);
    this.limits = opts.limits;
    this.now = opts.now ?? Date.now;
    this.disk = opts.disk ?? statfsSpace;
    const given = opts.key;
    this.keyOf = given
      ? () => given()
      : (create) => historyKeyAt(resolveStateDir(process.env), { create });
  }

  /** The key for reading: never made here (a new key would not open what is kept). */
  private historyKey(): HistoryKey {
    this.key ??= this.keyOf(false);
    return this.key;
  }

  /**
   * The key for keeping a copy: made only for a history that holds nothing sealed yet. With
   * sealed copies already kept and the key gone, a new key would leave them unreadable while
   * new writes counted as undoable: the store refuses instead (HistoryKeyMissingError).
   */
  private async writeKey(): Promise<HistoryKey> {
    if (this.key) {
      return this.key;
    }
    try {
      this.key = this.keyOf(false);
      return this.key;
    } catch (err) {
      if (!(err instanceof HistoryKeyMissingError) || (await this.holdsSealed())) {
        throw err;
      }
    }
    this.key = this.keyOf(true);
    return this.key;
  }

  /**
   * The history folder names the key it is sealed with (key-id: a hash of the public half, no
   * secret). Writing into a history sealed with another key would mix them; it is refused. Key
   * import checks the same name (lines torn by a crash do not matter: red team round 5).
   */
  private keyBound = false;
  /** While the flock lock is held: checks it still is (withFlockLock). */
  private lockCheck: (() => Promise<void>) | null = null;
  private async bindKey(key: HistoryKey): Promise<void> {
    if (this.keyBound) {
      return;
    }
    const id = createHash("sha256").update(key.ek).digest("hex");
    const file = path.join(this.dir, "key-id");
    let have: string | null = null;
    try {
      have = (await readRegular(file, 256)).toString("utf8").trim();
    } catch {
      have = null;
    }
    // Made whole elsewhere and linked into place (a crash or a full disk never leaves a partial
    // one); one that is not a key name (an empty one from before) counts as absent (round 6).
    const wellFormed = (v: string | null) => v !== null && /^[0-9a-f]{64}$/.test(v);
    if (!wellFormed(have)) {
      const tmp = `${file}.new.${randomBytes(6).toString("hex")}`;
      await fs.writeFile(tmp, `${id}\n`, { mode: 0o600, flag: "wx" });
      try {
        if (have === null) {
          await fs.link(tmp, file).catch(async (err: NodeJS.ErrnoException) => {
            if (err.code !== "EEXIST") {
              throw err;
            }
          });
        } else {
          await fs.rename(tmp, file);
        }
      } finally {
        await fs.rm(tmp, { force: true });
      }
      have = (await readRegular(file, 256)).toString("utf8").trim();
    }
    if (have !== null && have !== id) {
      throw new Error(
        `this history is sealed with another key (${have.slice(0, 12)}), not this computer's (${id.slice(0, 12)}): no copy is kept in it; import its key (ecwctl history key import) or choose another history folder`,
      );
    }
    this.keyBound = true;
  }

  private async holdsSealed(): Promise<boolean> {
    try {
      const raw = (await readRegular(this.indexPath, MAX_INDEX_BYTES)).toString("utf8");
      return raw.split("\n").some((l) => isSealedLine(l));
    } catch (err) {
      // None yet: nothing sealed. Any other failure (too large, not a file) fails the write closed.
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return false;
      }
      throw err;
    }
  }

  /**
   * "extend": the filesystem the store is on stays at or under 80% used with
   * `bytes` more on it. Unknown space: not extended.
   */
  private async diskAllows(bytes: number): Promise<boolean> {
    try {
      const { total, available } = await this.disk(this.dir);
      if (!(total > 0) || !(available >= 0)) {
        return false;
      }
      return total - available + bytes <= HISTORY_EXTEND_DISK_FRACTION * total;
    } catch {
      return false;
    }
  }

  /**
   * "erase": drop the oldest entries until `bytes` more fit in the budget.
   * A snapshot a write of this process still needs (pinned), or one another
   * process may not have indexed yet, is never erased. True when it fits.
   */
  private async eraseFor(bytes: number): Promise<boolean> {
    return this.withIndexLock(() => this.eraseForLocked(bytes));
  }

  private async eraseForLocked(bytes: number): Promise<boolean> {
    const budget = this.limits.maxTotalBytes;
    const entries = (await this.list()).toSorted((a, b) => a.ts - b.ts);
    const sizes = new Map<string, number>();
    const aliases = await this.aliases();
    for (const e of entries) {
      if (e.hash && !sizes.has(e.hash)) {
        // A copy kept before sealing is stored under its keyed name now (its alias).
        const at = [e.hash, aliases.get(e.hash)].filter((h): h is string => Boolean(h));
        let size = 0;
        for (const h of at) {
          try {
            size = (await fs.lstat(this.objectPath(h))).size;
            break;
          } catch {
            /* not under this name */
          }
        }
        sizes.set(e.hash, size);
      }
    }
    const refs = new Map<string, number>();
    for (const e of entries) {
      if (e.hash) {
        refs.set(e.hash, (refs.get(e.hash) ?? 0) + 1);
      }
    }
    let used = await this.usedBytes();
    // Oldest first; a conversation's parts go together (a kept later part without its first
    // one reassembles to nothing: red team round 2).
    const dropped = new Set<HistoryEntry>();
    const release = (e: HistoryEntry) => {
      if (dropped.has(e)) {
        return;
      }
      dropped.add(e);
      const h = e.hash;
      if (h) {
        const left = (refs.get(h) ?? 1) - 1;
        refs.set(h, left);
        if (left === 0 && !pinnedSnapshots.has(h)) {
          used -= sizes.get(h) ?? 0;
        }
      }
    };
    for (const e of entries) {
      if (used + bytes <= budget) {
        break;
      }
      if (dropped.has(e)) {
        continue;
      }
      if (e.op === "context" && e.context) {
        for (const c of entries) {
          if (c.op === "context" && c.realPath === e.realPath) {
            release(c);
          }
        }
      } else {
        release(e);
      }
    }
    if (dropped.size > 0) {
      const kept = entries.filter((e) => !dropped.has(e));
      await this.writeIndex(kept);
      await this.removeUnreferenced(kept, [...dropped]);
    }
    return (await this.usedBytes()) + bytes <= budget;
  }

  private get objectsDir(): string {
    return path.join(this.dir, "objects");
  }

  private get indexPath(): string {
    return path.join(this.dir, "index.jsonl");
  }

  objectPath(hash: string): string {
    return path.join(this.objectsDir, hash);
  }

  /** The history and its objects folder: real folders of this user's (a link there sent copies elsewhere). */
  private async ensureDirs(): Promise<void> {
    if (this.dirMustExist) {
      await fs.mkdir(this.objectsDir, { mode: 0o700 }).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== "EEXIST") {
          throw err;
        }
      });
    } else {
      await fs.mkdir(this.objectsDir, { recursive: true, mode: 0o700 });
    }
    for (const d of [this.dir, this.objectsDir]) {
      const st = await fs.lstat(d);
      if (
        !st.isDirectory() ||
        (typeof process.getuid === "function" && st.uid !== process.getuid())
      ) {
        throw new Error(
          `${d} is not a folder of this user's (a link or another user's): no copy is kept there`,
        );
      }
    }
  }

  /**
   * One writer of the index at a time (a prune that rewrote the index lost another hook's line
   * appended meanwhile: red team round 2). In this process: a queue per history, re-entered by
   * the same call alone (an instance flag let a concurrent call through: round 3). Across
   * processes: a lock folder naming its owner (pid and token). It is stale when its owner's
   * process is gone, or when the same owner has held it 15 s by this process's own clock (a
   * planted lock with a future time was never stale: round 3). Taking a stale lock over is one
   * rename, which only one taker wins; a process removes only its own lock.
   */
  private async withIndexLock<T>(fn: () => Promise<T>): Promise<T> {
    if (lockContext.getStore() === this.dir) {
      return fn();
    }
    const prev = processLocks.get(this.dir) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((r) => {
      release = r;
    });
    processLocks.set(
      this.dir,
      prev.then(() => mine),
    );
    await prev;
    try {
      const flockBin =
        process.platform === "linux" ? FLOCK_BINS.find((b) => existsSync(b)) : undefined;
      const locked = flockBin
        ? (f: () => Promise<T>) => this.withFlockLock(f, flockBin)
        : process.platform === "linux"
          ? this.withSocketLock.bind(this)
          : this.withFolderLock.bind(this);
      return await locked(() => lockContext.run(this.dir, fn));
    } finally {
      release();
      if (processLocks.get(this.dir) === mine) {
        processLocks.delete(this.dir);
      }
    }
  }

  /**
   * Linux: the lock is the kernel's advisory lock (flock) on `index.flock` in the history folder
   * (0600: this user's processes only). A child `flock -o` holds it while this process works and
   * lets go when told, or when this process ends however it ends (its input closes); a paused
   * holder still holds it. No staleness to guess, no name to connect to or bind first, the same
   * lock whatever network namespace a process is in (red team rounds 3 to 6). The wait ends
   * within the hook's own time limit (LOCK_WAIT_MS), and then the write fails closed.
   */
  private async withFlockLock<T>(fn: () => Promise<T>, flockBin: string): Promise<T> {
    await this.ensureDirs();
    const file = path.join(this.dir, "index.flock");
    const fh = await fs.open(
      file,
      fsConstants.O_RDWR |
        fsConstants.O_CREAT |
        (fsConstants.O_NOFOLLOW ?? 0) |
        (fsConstants.O_NONBLOCK ?? 0),
      0o600,
    );
    const waitMs = lockWaitMs(this.dir);
    let ino: number;
    let child: ReturnType<typeof spawn>;
    let ended: Promise<void>;
    try {
      const st = await fh.stat();
      if (!st.isFile()) {
        throw new Error(`${file} is not a file: the history index is not written`);
      }
      ino = st.ino;
      // flock(1) locks this very open file (inherited as descriptor 3), never the path again (a
      // FIFO swapped in between made it wait on the FIFO: round 8). The lock belongs to the open
      // file, held by the child's descriptor once ours is closed: freed when the child ends.
      child = spawn(
        "/bin/sh",
        ["-c", `${flockBin} -x -w ${waitMs / 1000} 3 && echo held && exec /bin/cat >/dev/null`],
        { stdio: ["pipe", "pipe", "ignore", fh.fd], env: { PATH: "/usr/bin:/bin" } },
      );
      // Heard at once, before any await: a spawn that fails (EAGAIN: no process left) emits only
      // "error", on the next tick, never "exit"; unheard, it ended the process (rounds 7 and 8).
      const c = child;
      ended = new Promise<void>((r) => {
        c.once("exit", () => r());
        c.on("error", () => r());
        c.stdin?.on("error", () => undefined);
      });
    } finally {
      await fh.close();
    }
    const held = await Promise.race([
      new Promise<boolean>((r) => child.stdout?.once("data", () => r(true))),
      ended.then(() => false),
    ]);
    if (!held) {
      child.kill("SIGKILL");
      if (waitMs === LOCK_WAIT_MS) {
        lockUnavailableUntil.set(this.dir, Date.now() + LOCK_RECENT_MS);
      }
      throw new Error(`another process holds the history (${file}): nothing was written`);
    }
    // Lost while held (its holder killed, the lock file replaced): every write checks first, and
    // a lost lock writes nothing (round 7).
    this.lockCheck = async () => {
      const st = await fs.lstat(file).catch(() => null);
      if (child.exitCode !== null || child.signalCode !== null || !st || st.ino !== ino) {
        throw new Error(`the history lock (${file}) was lost while held: nothing more is written`);
      }
    };
    try {
      return await fn();
    } finally {
      this.lockCheck = null;
      child.stdin?.end();
      await ended;
    }
  }

  /**
   * Linux without flock(1): a name in the kernel's abstract socket namespace. Every connection is
   * closed at once (one left open held the holder: round 6).
   */
  private async withSocketLock<T>(fn: () => Promise<T>): Promise<T> {
    await this.ensureDirs();
    const real = await fs.realpath(this.dir);
    const name = `\0enclawed-history-${createHash("sha256").update(real).digest("hex").slice(0, 40)}`;
    const started = Date.now();
    const waitMs = lockWaitMs(this.dir);
    let server: net.Server;
    for (;;) {
      server = net.createServer((c) => c.destroy());
      const held = await new Promise<boolean>((resolve, reject) => {
        server.once("error", (e: NodeJS.ErrnoException) => {
          if (e.code === "EADDRINUSE") {
            resolve(false);
          } else {
            reject(e);
          }
        });
        server.listen(name, () => resolve(true));
      });
      if (held) {
        break;
      }
      if (Date.now() - started >= waitMs) {
        if (waitMs === LOCK_WAIT_MS) {
          lockUnavailableUntil.set(this.dir, Date.now() + LOCK_RECENT_MS);
        }
        throw new Error("the history index is held by another process: not written");
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    server.unref();
    try {
      return await fn();
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  }

  /**
   * Other systems: the lock folder: made whole elsewhere (its owner file inside) and renamed into place, so it
   * never exists without its owner. Its holder beats a heartbeat file every 2 s while it works.
   * Stale: its owner's process is gone, or its heartbeat has not moved for 15 s by our clock (a
   * long prune keeps beating; a crash stops it). One taker at a time (a takeover folder), and it
   * removes only the lock whose owner it found stale (red team round 4: a taker removed a lock
   * another had just made, and a long erase let a second writer in).
   */
  private async withFolderLock<T>(fn: () => Promise<T>): Promise<T> {
    await this.ensureDirs();
    const lock = path.join(this.dir, "index.lock");
    const token = `${process.pid}:${randomBytes(8).toString("hex")}`;
    const started = Date.now();
    const waitMs = lockWaitMs(this.dir);
    let seen: { state: string; since: number } | null = null;
    for (;;) {
      const fresh = `${lock}.new.${randomBytes(6).toString("hex")}`;
      await fs.mkdir(fresh, { mode: 0o700 });
      await fs.writeFile(path.join(fresh, "owner"), token, { mode: 0o600, flag: "wx" });
      await fs.writeFile(path.join(fresh, "beat"), "0", { mode: 0o600, flag: "wx" });
      const took = await fs.rename(fresh, lock).then(
        () => true,
        (err: NodeJS.ErrnoException) => {
          if (err.code !== "EEXIST" && err.code !== "ENOTEMPTY" && err.code !== "ENOTDIR") {
            throw err;
          }
          return false;
        },
      );
      if (took) {
        break;
      }
      await fs.rm(fresh, { recursive: true, force: true }).catch(() => undefined);
      const owner = await readRegular(path.join(lock, "owner"), 256)
        .then((b) => b.toString("utf8"))
        .catch(() => "");
      const beat = await readRegular(path.join(lock, "beat"), 256)
        .then((b) => b.toString("utf8"))
        .catch(() => "");
      const state = `${owner}|${beat}`;
      if (!seen || seen.state !== state) {
        seen = { state, since: Date.now() };
      }
      const pid = Number(owner.split(":")[0]);
      let gone = false;
      if (Number.isInteger(pid) && pid > 0) {
        try {
          process.kill(pid, 0);
        } catch (e) {
          gone = (e as NodeJS.ErrnoException).code === "ESRCH";
        }
      }
      if (gone || Date.now() - seen.since > 15_000) {
        await this.takeOver(lock, owner);
        seen = null;
        continue;
      }
      if (Date.now() - started >= waitMs) {
        if (waitMs === LOCK_WAIT_MS) {
          lockUnavailableUntil.set(this.dir, Date.now() + LOCK_RECENT_MS);
        }
        throw new Error(`the history index is locked by another process (${lock})`);
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    let n = 0;
    const heart = setInterval(() => {
      void fs
        .writeFile(path.join(lock, "beat"), String(++n), { mode: 0o600 })
        .catch(() => undefined);
    }, 2000);
    heart.unref?.();
    try {
      return await fn();
    } finally {
      clearInterval(heart);
      // Only our own lock: one taken over meanwhile is someone else's now.
      const owner = await readRegular(path.join(lock, "owner"), 256)
        .then((b) => b.toString("utf8"))
        .catch(() => "");
      if (owner === token) {
        const aside = `${lock}.done.${randomBytes(6).toString("hex")}`;
        if (
          await fs.rename(lock, aside).then(
            () => true,
            () => false,
          )
        ) {
          await fs.rm(aside, { recursive: true, force: true }).catch(() => undefined);
        }
      }
    }
  }

  /** Remove the stale lock owned by `owner`, one taker at a time, and nothing else. */
  private async takeOver(lock: string, owner: string): Promise<void> {
    const gate = `${lock}.takeover`;
    try {
      await fs.mkdir(gate, { mode: 0o700 });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
        throw err;
      }
      // Another taker is at it (or died at it: its gate goes after 30 s).
      const st = await fs.stat(gate).catch(() => null);
      if (st && Date.now() - st.mtimeMs > 30_000) {
        await fs.rm(gate, { recursive: true, force: true }).catch(() => undefined);
      }
      return;
    }
    try {
      const now = await readRegular(path.join(lock, "owner"), 256)
        .then((b) => b.toString("utf8"))
        .catch(() => null);
      const st = await fs.lstat(lock).catch(() => null);
      // Still the stale one (or a lock that never got an owner, or a file in its place): moved aside.
      if (st && (now === owner || now === null || !st.isDirectory())) {
        const aside = `${lock}.stale.${randomBytes(6).toString("hex")}`;
        if (
          await fs.rename(lock, aside).then(
            () => true,
            () => false,
          )
        ) {
          await fs.rm(aside, { recursive: true, force: true }).catch(() => undefined);
        }
      }
    } finally {
      await fs.rm(gate, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private get aliasPath(): string {
    return path.join(this.dir, "aliases.jsonl");
  }

  /**
   * Copies kept before 2.0.23 were named by their plain hash, which the audit log still names;
   * sealed since, they are stored under their keyed name, and this sealed map says which
   * (a plain name in the folder let its holder confirm a guessed content: red team round 2).
   */
  private async aliases(): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    let raw = "";
    try {
      raw = (await readRegular(this.aliasPath, MAX_INDEX_BYTES)).toString("utf8");
    } catch {
      return out;
    }
    for (const line of raw.split("\n")) {
      if (!line.trim()) {
        continue;
      }
      try {
        const a = JSON.parse(openLine(line, () => this.historyKey())) as {
          from?: unknown;
          to?: unknown;
        };
        if (
          typeof a.from === "string" &&
          typeof a.to === "string" &&
          SNAPSHOT_HASH_RE.test(a.from) &&
          SNAPSHOT_HASH_RE.test(a.to)
        ) {
          out.set(a.from, a.to);
        }
      } catch {
        /* a line this key cannot open */
      }
    }
    return out;
  }

  /** Append one line to the index, never through a link. */
  private async appendLine(line: string, file = this.indexPath): Promise<void> {
    await this.lockCheck?.();
    // Never waiting on a FIFO planted there (O_NONBLOCK: no reader is ENXIO), only a regular file.
    const fh = await fs.open(
      file,
      fsConstants.O_WRONLY |
        fsConstants.O_APPEND |
        fsConstants.O_CREAT |
        (fsConstants.O_NOFOLLOW ?? 0) |
        (fsConstants.O_NONBLOCK ?? 0),
      0o600,
    );
    try {
      if (!(await fh.stat()).isFile()) {
        throw new Error(`${file} is not a regular file: nothing was written`);
      }
      // A line torn by a crash or a full disk ends without a newline: end it first, so this line
      // is not swallowed into it (red team round 3).
      const { size } = await fh.stat();
      let lead = "";
      if (size > 0) {
        const last = Buffer.alloc(1);
        const r = await fs.open(
          file,
          fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0),
        );
        try {
          await r.read(last, 0, 1, size - 1);
        } finally {
          await r.close();
        }
        lead = last[0] === 0x0a ? "" : "\n";
      }
      await fh.appendFile(`${lead}${line}\n`);
    } finally {
      await fh.close();
    }
  }

  private async scanTotal(): Promise<number> {
    let total = 0;
    let names: string[] = [];
    try {
      names = await fs.readdir(this.objectsDir);
    } catch {
      return 0;
    }
    for (const name of names) {
      if (!SNAPSHOT_HASH_RE.test(name)) {
        continue;
      }
      try {
        total += (await fs.lstat(this.objectPath(name))).size;
      } catch {
        /* removed concurrently */
      }
    }
    return total;
  }

  /** Bytes the store holds now. */
  async usedBytes(): Promise<number> {
    if (this.totalBytes === null) {
      this.totalBytes = await this.scanTotal();
    }
    return this.totalBytes;
  }

  /**
   * Store content under its hash, unless that would exceed the budget.
   * mandatory: executable content (../executable-content.ts), kept whatever
   * the budget; only a failure to write it refuses.
   */
  async put(content: Buffer, o: { mandatory?: boolean } = {}): Promise<PutResult> {
    try {
      const key = await this.writeKey();
      // Named by a keyed hash of the content (history-seal.ts copyName), not its plain hash.
      const hash = copyName(content, key);
      await this.ensureDirs();
      if (!this.keyBound) {
        // Under the lock: two first writers with different keys race no more (round 7).
        await this.withIndexLock(() => this.bindKey(key));
      }
      await this.maybePrune();
      const target = this.objectPath(hash);
      // Already kept: only when what is there opens with this key to this content (an object
      // planted at the name, or sealed with another key, is replaced, not trusted).
      try {
        if ((await this.readVerified(hash)).equals(content)) {
          pinSnapshot(hash);
          // Touched: a prune in another process leaves it alone until this process records it.
          // If a prune elsewhere removed it meanwhile, the touch fails: it is stored again below
          // (it was reported kept while gone: round 17).
          const t = new Date();
          const touched = await fs.lutimes(target, t, t).then(
            () => true,
            () => false,
          );
          if (touched && (await fs.lstat(target).then((st) => st.isFile(), () => false))) {
            return { ok: true, hash, stored: false };
          }
        }
      } catch {
        /* not stored yet, or not this content under this key */
      }
      // The budget counts what is stored: the sealed copy (SEAL_OVERHEAD bytes over the content).
      const sealed = sealCopy(content, key);
      let used = await this.usedBytes();
      if (!o.mandatory && used + sealed.length > this.limits.maxTotalBytes) {
        const when = this.limits.whenFull ?? "extend";
        if (when === "ask") {
          return { ok: false, code: "history-full" };
        }
        if (
          when === "extend"
            ? !(await this.diskAllows(sealed.length))
            : !(await this.eraseFor(sealed.length))
        ) {
          return { ok: false, code: "over-retention-budget" };
        }
        used = await this.usedBytes();
      }
      const tmp = `${target}.${randomBytes(6).toString("hex")}.tmp`;
      await fs.writeFile(tmp, sealed, { mode: 0o600, flag: "wx" });
      await fs.rename(tmp, target);
      pinSnapshot(hash);
      this.totalBytes = used + sealed.length;
      return { ok: true, hash, stored: true };
    } catch (err) {
      return { ok: false, code: "store-failed", detail: String(err) };
    }
  }

  async record(entry: Omit<HistoryEntry, "v" | "ts">): Promise<HistoryEntry> {
    const full: HistoryEntry = { v: 1, ts: this.now(), ...entry };
    // Sealed: the folder says nothing of which files were kept or how large (when a copy was
    // kept, and how many, its file times and line count still show).
    const key = await this.writeKey();
    const line = sealLine(JSON.stringify(full), key);
    await this.withIndexLock(async () => {
      await this.bindKey(key);
      // The first sealed line of a history kept before 2.0.23: its plain lines are sealed first,
      // else they would be set aside as not Enclawed's own (red team round 4).
      if (!(await this.holdsSealed()) && (await this.holdsPlainLines())) {
        const legacy = await this.list();
        await this.writeIndex(legacy);
        await this.resealPlain(legacy);
      }
      await this.appendLine(line);
    });
    // Indexed now: the entry itself keeps the snapshot from being pruned.
    if (full.hash !== null) {
      unpinSnapshot(full.hash);
    }
    return full;
  }

  async list(filterPath?: string): Promise<HistoryEntry[]> {
    this.unreadable = new Set();
    let raw = "";
    try {
      raw = (await readRegular(this.indexPath, MAX_INDEX_BYTES)).toString("utf8");
    } catch (err) {
      // None yet: no entries. One that cannot be read (too large, not a file) is not "no entries":
      // a write recorded into it could never be listed or restored (round 9).
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return [];
      }
      throw err;
    }
    const out: HistoryEntry[] = [];
    const wanted = filterPath ? path.resolve(filterPath) : null;
    const lines = raw.split("\n");
    // Plain lines are the history kept before 2.0.23: honored only while none is sealed. Once
    // the index is sealed, a plain line is the folder holder's, not Enclawed's (red team round 3).
    const sealedIndex = lines.some((l) => isSealedLine(l));
    for (const line of lines) {
      if (!line.trim()) {
        continue;
      }
      if (sealedIndex && !isSealedLine(line)) {
        this.unreadable.add(line);
        continue;
      }
      let json: string;
      try {
        json = openLine(line, () => this.historyKey());
      } catch (err) {
        if (err instanceof HistoryKeyMissingError) {
          throw err;
        }
        // A line this key cannot open (torn by a crash, or planted) blocks nothing: a rewrite
        // sets it aside in index.unreadable (red team rounds 2 and 3).
        this.unreadable.add(line);
        continue;
      }
      let entry: HistoryEntry;
      try {
        entry = JSON.parse(json) as HistoryEntry;
      } catch {
        continue;
      }
      if (
        wanted &&
        path.resolve(entry.path) !== wanted &&
        path.resolve(entry.realPath) !== wanted
      ) {
        continue;
      }
      out.push(entry);
    }
    return out;
  }

  /** The content of a snapshot, after checking it still hashes to its name. */
  async readVerified(hash: string): Promise<Buffer> {
    if (!SNAPSHOT_HASH_RE.test(hash)) {
      throw new TypeError(`not a snapshot hash: ${hash}`);
    }
    let stored: Buffer;
    try {
      stored = await readRegular(this.objectPath(hash));
    } catch (err) {
      // A copy kept before 2.0.23, now stored under its keyed name: its content must still
      // hash to the plain name the audit log records.
      const to =
        (err as NodeJS.ErrnoException).code === "ENOENT"
          ? (await this.aliases()).get(hash)
          : undefined;
      if (!to) {
        throw err;
      }
      const content = await this.readVerified(to);
      if (sha256Hex(content) !== hash) {
        throw new HistoryTamperedError(hash);
      }
      return content;
    }
    if (!isSealed(stored)) {
      // Kept before 2.0.23: named by its plain hash.
      if (sha256Hex(stored) !== hash) {
        throw new HistoryTamperedError(hash);
      }
      return stored;
    }
    const key = this.historyKey(); // HistoryKeyMissingError: the key is gone, not "tampered"
    let content: Buffer;
    try {
      content = openCopy(stored, key);
    } catch {
      // Not openable with this computer's key, or changed since it was sealed.
      throw new HistoryTamperedError(hash);
    }
    // Its keyed name, or the plain hash of a copy kept before 2.0.23 and sealed since.
    if (copyName(content, key) !== hash && sha256Hex(content) !== hash) {
      throw new HistoryTamperedError(hash);
    }
    return content;
  }

  /**
   * Keep a conversation (op "context"): only what it gained since the last copy of the same
   * file, when that copy is still its beginning (a host's transcript grows by appending), else
   * the whole of it; within the budget like any copy (the context is kept, not at any cost).
   */
  async keepContext(
    realPath: string,
    content: Buffer,
    tool: string,
  ): ReturnType<HistoryStore["keepContextLocked"]> {
    // One decision of where this conversation continues at a time (concurrent keeps forked it).
    return this.withIndexLock(() => this.keepContextLocked(realPath, content, tool));
  }

  private async keepContextLocked(
    realPath: string,
    content: Buffer,
    tool: string,
  ): Promise<
    | {
        kept: true;
        sha256: string;
        bytes: number;
        offset: number;
        partBytes: number;
        copy: string | null;
      }
    | { kept: false; why: string }
  > {
    const whole = sha256Hex(content);
    const last = (await this.list(realPath)).findLast((e) => e.op === "context" && e.context);
    let offset = 0;
    if (
      last?.context &&
      content.length >= last.context.end &&
      sha256Hex(content.subarray(0, last.context.end)) === last.context.sha256
    ) {
      offset = last.context.end;
    }
    if (offset === content.length && last) {
      return { kept: true, sha256: whole, bytes: content.length, offset, partBytes: 0, copy: null };
    }
    let part = content.subarray(offset);
    let put = await this.put(part);
    if (!put.ok) {
      return { kept: false, why: put.code };
    }
    // Keeping this part may have erased the earlier ones (whenFull "erase"): then the whole.
    if (
      offset > 0 &&
      !(await this.list(realPath)).some((e) => e.op === "context" && e.context?.end === offset)
    ) {
      // The part just stored is this process's own and no entry names it: it goes, so the whole
      // fits where it can.
      if (put.stored) {
        unpinSnapshot(put.hash);
        await fs.rm(this.objectPath(put.hash), { force: true });
        this.totalBytes = null;
      }
      offset = 0;
      part = content;
      put = await this.put(part);
      if (!put.ok) {
        return { kept: false, why: put.code };
      }
    }
    await this.record({
      path: realPath,
      realPath,
      op: "context",
      hash: put.hash,
      size: part.length,
      tool,
      toolCallId: null,
      agentId: null,
      context: { offset, end: content.length, sha256: whole },
    });
    return {
      kept: true,
      sha256: whole,
      bytes: content.length,
      offset,
      partBytes: part.length,
      copy: put.hash,
    };
  }

  /**
   * A kept conversation of `realPath`, whole: the version whose SHA-256 is `sha256` (the
   * newest without it), reassembled from its parts and checked against that hash.
   */
  async context(realPath: string, sha256?: string): Promise<Buffer> {
    const parts = (await this.list(realPath)).filter(
      (e) => e.op === "context" && e.context && e.hash,
    );
    // A version is its part after the version it was appended to: parts recorded concurrently
    // fork the chain (red team round 3). Candidate chains are found by offsets alone, and each
    // is joined and checked once (joining and hashing at every step grew quadratically: round 4).
    // By offsets alone, never by the wall clock (a clock set back broke the chain: round 5); a
    // part is used once per chain (offsets always grow along a chain, so a cycle is no chain).
    function* chains(
      e: HistoryEntry,
      depth: number,
      on: Set<HistoryEntry>,
    ): Generator<HistoryEntry[]> {
      const c = e.context!;
      if (c.offset === 0) {
        yield [e];
        return;
      }
      if (depth > 10_000) {
        return;
      }
      on.add(e);
      for (const p of parts) {
        if (on.has(p) || p.context!.end !== c.offset || p.context!.offset >= c.offset) {
          continue;
        }
        for (const ch of chains(p, depth + 1, on)) {
          yield [...ch, e];
        }
      }
      on.delete(e);
    }
    for (const e of parts.toReversed()) {
      if (sha256 && e.context!.sha256 !== sha256) {
        continue;
      }
      let tried = 0;
      for (const ch of chains(e, 0, new Set())) {
        if (++tried > 64) {
          break;
        }
        try {
          const pieces = await Promise.all(ch.map((x) => this.readVerified(x.hash!)));
          const b = Buffer.concat(pieces);
          if (b.length === e.context!.end && sha256Hex(b) === e.context!.sha256) {
            return b;
          }
        } catch {
          /* a part that does not open: another chain */
        }
      }
    }
    throw new Error(
      `no whole kept conversation of ${realPath}${sha256 ? ` with SHA-256 ${sha256.slice(0, 12)}` : ""}`,
    );
  }

  /**
   * At most one prune per interval for all processes (every hook process pruned the whole
   * history on its first copy, holding the lock for seconds: red team round 3): the time of the
   * last one is kept beside the index (a time in the future counts as none).
   */
  private async maybePrune(): Promise<void> {
    if (this.now() - this.lastPrune < PRUNE_INTERVAL_MS) {
      return;
    }
    const mark = path.join(this.dir, ".pruned");
    try {
      // lstat: never a link's target's time (round 8).
      const st = await fs.lstat(mark);
      if (!st.isFile()) {
        throw new Error("not a mark");
      }
      const at = st.mtimeMs;
      if (at <= this.now() && this.now() - at < PRUNE_INTERVAL_MS) {
        this.lastPrune = at;
        return;
      }
    } catch {
      /* never pruned here */
    }
    await this.prune();
    try {
      // Never through a link (one planted here emptied any file, the history key too) or waiting
      // on a FIFO (round 8): anything but a regular file is removed (the entry itself, not what it
      // names), then the mark is made, and its time set through its own handle.
      const st = await fs.lstat(mark).catch(() => null);
      if (st && !st.isFile()) {
        await fs.rm(mark, { recursive: true, force: true });
      }
      const fh = await fs.open(
        mark,
        fsConstants.O_WRONLY |
          fsConstants.O_CREAT |
          (fsConstants.O_NOFOLLOW ?? 0) |
          (fsConstants.O_NONBLOCK ?? 0),
        0o600,
      );
      try {
        if ((await fh.stat()).isFile()) {
          const t = new Date(this.now());
          await fh.utimes(t, t);
        }
      } finally {
        await fh.close();
      }
    } catch {
      /* pruned again next time */
    }
  }

  /**
   * The person accepted these files as they are (a commit they approved, an
   * acceptance outside the agent): drop every entry of theirs recorded at or
   * before `upTo` (matched by path or real path, resolved), whatever its age,
   * and the objects no entry references any more. The retention floor does
   * not apply: the accepted content is held elsewhere (git, or the file
   * itself as accepted). Returns what it removed and the bytes freed.
   */
  async pruneFor(
    paths: readonly string[],
    upTo: number,
  ): Promise<{ removedEntries: number; removedObjects: number; freedBytes: number }> {
    return this.withIndexLock(() => this.pruneForLocked(paths, upTo));
  }

  private async pruneForLocked(
    paths: readonly string[],
    upTo: number,
  ): Promise<{ removedEntries: number; removedObjects: number; freedBytes: number }> {
    const wanted = new Set(paths.map((p) => path.resolve(p)));
    if (!wanted.size || !Number.isFinite(upTo)) {
      return { removedEntries: 0, removedObjects: 0, freedBytes: 0 };
    }
    const entries = await this.list();
    const kept = entries.filter(
      (e) =>
        e.ts > upTo ||
        e.sandbox !== undefined ||
        !(wanted.has(path.resolve(e.path)) || wanted.has(path.resolve(e.realPath))),
    );
    if (kept.length !== entries.length) {
      await this.writeIndex(kept);
    }
    const r = await this.removeUnreferenced(
      kept,
      entries.filter((e) => !kept.includes(e)),
    );
    return { removedEntries: entries.length - kept.length, ...r };
  }

  private async writeIndex(entries: readonly HistoryEntry[]): Promise<void> {
    const tmp = `${this.indexPath}.${randomBytes(6).toString("hex")}.tmp`;
    const key = await this.writeKey();
    if (this.unreadable.size > 0) {
      await this.appendLine(
        [...this.unreadable].join("\n"),
        path.join(this.dir, "index.unreadable"),
      );
      this.unreadable = new Set();
    }
    const lines = entries.map((e) => sealLine(JSON.stringify(e), key));
    await fs.writeFile(tmp, lines.map((l) => `${l}\n`).join(""), { mode: 0o600, flag: "wx" });
    try {
      await this.lockCheck?.();
    } catch (err) {
      await fs.rm(tmp, { force: true });
      throw err;
    }
    await fs.rename(tmp, this.indexPath);
  }

  // Objects no kept entry references, pinned by no write of this process and
  // older than the grace period (another process may not have indexed one yet).
  /**
   * Delete the copies the dropped entries held and no kept entry holds; and orphans only when
   * they open with this computer's key and are a week old. A copy no readable entry names is
   * otherwise kept: one sealed with another key, one kept before sealing whose line was set
   * aside, one another process kept and has not recorded yet (deleting "everything nothing
   * names" lost whole histories: red team round 4). Nothing touched within the grace period
   * is deleted (a copy reused by another process is touched then).
   */
  private async removeUnreferenced(
    kept: readonly HistoryEntry[],
    dropped: readonly HistoryEntry[] = [],
  ): Promise<{ removedObjects: number; freedBytes: number }> {
    const aliases = await this.aliases();
    const names = (list: readonly HistoryEntry[]) => {
      const out = new Set<string>();
      for (const e of list) {
        if (e.hash) {
          out.add(e.hash);
          const to = aliases.get(e.hash);
          if (to) {
            out.add(to);
          }
        }
      }
      return out;
    };
    const referenced = names(kept);
    const released = names(dropped);
    let removedObjects = 0;
    let freedBytes = 0;
    // A clock that is not a number cannot tell an object's age: nothing is removed.
    if (!Number.isFinite(this.now())) {
      this.totalBytes = null;
      return { removedObjects, freedBytes };
    }
    let all: string[] = [];
    try {
      all = await fs.readdir(this.objectsDir);
    } catch {
      all = [];
    }
    for (const name of all) {
      if (!SNAPSHOT_HASH_RE.test(name) || referenced.has(name) || pinnedSnapshots.has(name)) {
        continue;
      }
      try {
        const st = await fs.lstat(this.objectPath(name));
        const age = this.now() - st.mtimeMs;
        if (age < UNREFERENCED_GRACE_MS) {
          continue;
        }
        if (!released.has(name)) {
          // An orphan: only one of ours (it opens with this key), a week old.
          if (age < ORPHAN_AGE_MS) {
            continue;
          }
          const stored = await readRegular(this.objectPath(name));
          if (!isSealed(stored)) {
            continue;
          }
          try {
            openCopy(stored, this.historyKey());
          } catch {
            continue;
          }
        }
        await fs.rm(this.objectPath(name));
        removedObjects++;
        freedBytes += st.size;
      } catch {
        /* removed concurrently */
      }
    }
    this.totalBytes = null;
    return { removedObjects, freedBytes };
  }

  /** Drop entries older than maxAgeDays and the objects nothing references. */
  async prune(): Promise<{ removedEntries: number; removedObjects: number }> {
    this.lastPrune = this.now();
    return this.withIndexLock(() => this.pruneLocked());
  }

  private async pruneLocked(): Promise<{ removedEntries: number; removedObjects: number }> {
    // Nothing is pruned on a limit or clock that is not a number: limits
    // without maxAgeDays made the cutoff NaN, no entry compared as recent, and
    // one prune erased a whole store (2026-12-02). Deleting fails safe.
    const age = this.limits.maxAgeDays;
    if (typeof age !== "number" || !Number.isFinite(age) || !Number.isFinite(this.now())) {
      return { removedEntries: 0, removedObjects: 0 };
    }
    // The floor applies even when a caller passes its own limits: a restore
    // point is kept at least HISTORY_MIN_AGE_DAYS.
    const ageDays = Math.max(age, HISTORY_MIN_AGE_DAYS);
    const cutoff = this.now() - ageDays * 24 * 60 * 60 * 1000;
    const entries = await this.list();
    // An entry whose time is not a number is kept: its age is not known.
    const keep = new Set(entries.filter((e) => !Number.isFinite(e.ts) || e.ts >= cutoff));
    // A kept part of a conversation keeps the earlier parts it is reassembled from.
    const chains = new Map<string, HistoryEntry[]>();
    for (const e of entries) {
      if (e.op === "context" && e.context) {
        chains.set(e.realPath, [...(chains.get(e.realPath) ?? []), e]);
      }
    }
    for (const chain of chains.values()) {
      const first = chain.findIndex((e) => keep.has(e));
      if (first < 0) {
        continue;
      }
      let j = first;
      while (j > 0 && chain[j].context!.offset !== 0) {
        j--;
      }
      for (let k = j; k < first; k++) {
        keep.add(chain[k]);
      }
    }
    const kept = entries.filter((e) => keep.has(e));
    if (kept.length !== entries.length || (await this.holdsPlainLines())) {
      await this.writeIndex(kept);
    }
    const { removedObjects } = await this.removeUnreferenced(
      kept,
      entries.filter((e) => !keep.has(e)),
    );
    await this.resealPlain(kept);
    return { removedEntries: entries.length - kept.length, removedObjects };
  }

  private async holdsPlainLines(): Promise<boolean> {
    try {
      const raw = (await readRegular(this.indexPath, MAX_INDEX_BYTES)).toString("utf8");
      return raw.split("\n").some((l) => l.trim() !== "" && !isSealedLine(l));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return false;
      }
      throw err;
    }
  }

  /**
   * Copies kept before 2.0.23 (plain, named by their plain hash) are sealed in place, under
   * the same name, once their content still hashes to it: every kept copy ends up encrypted.
   */
  private async resealPlain(kept: readonly HistoryEntry[]): Promise<void> {
    const hashes = new Set(
      kept.map((e) => e.hash).filter((h): h is string => typeof h === "string"),
    );
    for (const h of hashes) {
      try {
        const target = this.objectPath(h);
        // Five bytes say whether it is sealed; only a plain copy is read whole.
        const head = Buffer.alloc(5);
        const fh = await fs.open(
          target,
          fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0),
        );
        try {
          await fh.read(head, 0, 5, 0);
        } finally {
          await fh.close();
        }
        if (head.subarray(0, 4).toString() === "ECWH") {
          continue;
        }
        const stored = await readRegular(target);
        if (sha256Hex(stored) !== h) {
          continue;
        }
        // Stored sealed under its keyed name, the plain name mapped to it, the plain file gone.
        const key = await this.writeKey();
        const to = copyName(stored, key);
        const dest = this.objectPath(to);
        const tmp = `${dest}.${randomBytes(6).toString("hex")}.tmp`;
        await fs.writeFile(tmp, sealCopy(stored, key), { mode: 0o600, flag: "wx" });
        await fs.rename(tmp, dest);
        await this.appendLine(sealLine(JSON.stringify({ from: h, to }), key), this.aliasPath);
        await fs.rm(target, { force: true });
      } catch {
        /* sealed at the next prune */
      }
    }
    this.totalBytes = null;
  }
}
