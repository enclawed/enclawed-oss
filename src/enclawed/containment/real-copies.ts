// Execute-only copies of the real programs the containment's wrappers start
// (./name-guard.c wrapper mode). Made here, on the host, before a run: the
// supervisor opens each copy outside the sandbox and hands it only to a
// wrapper; the view never shows it. Execute-only (no read or write bit for
// anyone), a program started from it is not dumpable, so no other process of
// the run opens its executable or descriptors through /proc.
//
// Each copy is keyed by the SHA-256 of the program's bytes and its prefix (the
// directory its lib and share sit in), and recorded with its inode, size and
// times when it is made, with a twin: the same bytes, owner-readable, never
// executed. Before reuse the copy must still be the recorded inode, unchanged
// since (a write or a mode change moves its change time, which only root can
// set back), and the twin's bytes are hashed again: a copy that no longer
// matches is made again. A shared copy's mode is never changed in place
// (another session may be starting it). The cache
// lives under the user's own cache directory, which no contained run is
// shown, and which no agent write reaches (../enclawed-owned-roots.ts).

import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SCRATCH = ["/tmp", "/dev/shm", "/run"];
const under = (p: string, d: string) => p === d || p.startsWith(`${d}/`);

function cacheBaseOf(env: NodeJS.ProcessEnv): string {
  const xdg = env.XDG_CACHE_HOME;
  return xdg && path.isAbsolute(xdg) ? xdg : path.join(os.homedir(), ".cache");
}

/**
 * This user's uid outside any user namespace this process runs in (/proc/self/uid_map): under
 * `unshare -r` or a test runner's namespace the uid inside is 0 for everyone, so a name keyed by
 * it would collide between users. No map (not Linux) or no mapping: the uid as seen.
 */
export function outsideUid(uidMap: string | null = readUidMap()): number | null {
  const uid = process.getuid?.();
  if (uid === undefined) {
    return null;
  }
  for (const line of (uidMap ?? "").split("\n")) {
    const [inside, outside, count] = line.trim().split(/\s+/).map(Number);
    if ([inside, outside, count].every(Number.isFinite) && uid >= inside && uid < inside + count) {
      return outside + (uid - inside);
    }
  }
  return uid;
}

function readUidMap(): string | null {
  try {
    return fs.readFileSync("/proc/self/uid_map", "utf8");
  } catch {
    return null;
  }
}

/** The fallback in /var/tmp, used when the user's cache dir lies in a scratch place (by the real uid). */
export function realCopiesFallbackDir(): string {
  return `/var/tmp/enclawed-real-${outsideUid() ?? "u"}`;
}

/**
 * Every directory the copies may be kept in, whichever one realCopiesDir
 * picks: `<cache>/enclawed` (the copies' own dir and Enclawed's cache beside
 * it) and the /var/tmp fallback. Enclawed-owned (../enclawed-owned-roots.ts):
 * no agent write reaches them.
 */
export function realCopiesCandidateDirs(env: NodeJS.ProcessEnv = process.env): string[] {
  return [path.join(cacheBaseOf(env), "enclawed"), realCopiesFallbackDir()];
}

/**
 * Where the copies are kept: the user's cache directory, unless that lies in a
 * scratch place (a contained run's own /tmp shows there, and the prefix links
 * beside each copy must stay visible): then a directory of this user's own in
 * /var/tmp, which must be the user's and writable by no one else.
 */
export function realCopiesDir(): string {
  const dir = path.join(cacheBaseOf(process.env), "enclawed", "real");
  if (!SCRATCH.some((d) => under(path.resolve(dir), d) || under(path.resolve(dir), os.tmpdir()))) {
    return dir;
  }
  const own = realCopiesFallbackDir();
  try {
    fs.mkdirSync(own, { mode: 0o700 });
  } catch {
    /* there already */
  }
  const st = fs.lstatSync(own);
  if (!st.isDirectory() || st.uid !== process.getuid?.() || (st.mode & 0o077) !== 0) {
    throw new Error(`${own} is not a directory of this user's own`);
  }
  return own;
}

/**
 * Make (or check) `dir` and every directory below `top` on the way to it with
 * no symbolic link on the way (each component is lstat'ed, never followed),
 * each one a directory of this user's own that no one else may write. `top`
 * itself is resolved once (a home or /var/tmp may be a link the system made,
 * such as macOS /var); everything Enclawed creates below it is checked.
 */
function ownDirNoFollow(top: string, dir: string): string {
  const realTop = fs.realpathSync(top);
  const rel = path.relative(top, dir);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`${dir} is not below ${top}`);
  }
  let at = realTop;
  for (const part of rel.split(path.sep).filter(Boolean)) {
    at = path.join(at, part);
    try {
      fs.mkdirSync(at, { mode: 0o700 });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
        throw err;
      }
    }
    const st = fs.lstatSync(at);
    if (st.isSymbolicLink() || !st.isDirectory()) {
      throw new Error(`${at} is not a directory (a symbolic link or another file is there)`);
    }
    if (st.uid !== process.getuid?.() || (st.mode & 0o022) !== 0) {
      throw new Error(`${at} is not a directory of this user's own that no one else may write`);
    }
  }
  return at;
}

/** The top a copies dir is checked from: the cache base or /var/tmp. */
function topOf(dir: string): string {
  const fallback = realCopiesFallbackDir();
  if (dir === fallback || dir.startsWith(`${fallback}/`)) {
    return path.dirname(fallback);
  }
  const base = cacheBaseOf(process.env);
  if (dir.startsWith(`${base}/`) && fs.existsSync(base)) {
    return base;
  }
  // Another dir (a caller's own): checked from its nearest existing ancestor.
  let top = path.dirname(dir);
  while (!fs.existsSync(top) && path.dirname(top) !== top) {
    top = path.dirname(top);
  }
  return top;
}

type Identity = { ino: string; size: string; mtimeNs: string; ctimeNs: string };
// The copy's own identity, and that of its verification twin: the same bytes
// kept owner-readable (0400) beside it, never executed, so the content is
// re-hashed without ever changing the shared copy's mode (another session may
// be starting it at that moment).
type Record = { sha256: string; copy: Identity; twin: Identity };

const identityOf = (st: fs.BigIntStats): Identity => ({
  ino: String(st.ino),
  size: String(st.size),
  mtimeNs: String(st.mtimeNs),
  ctimeNs: String(st.ctimeNs),
});

const O_NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;

function sha256Of(file: string): string | null {
  let fd: number;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | O_NOFOLLOW);
  } catch {
    return null;
  }
  try {
    const h = createHash("sha256");
    const buf = Buffer.allocUnsafe(1 << 20);
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) {
        break;
      }
      h.update(buf.subarray(0, n));
    }
    return h.digest("hex");
  } finally {
    fs.closeSync(fd);
  }
}

/** Write `content` to a fresh temporary file beside `file` with `mode`, then move it into place. */
function placeFile(file: string, content: Buffer, mode: number): void {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  const fd = fs.openSync(
    tmp,
    fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | O_NOFOLLOW,
    0o600,
  );
  try {
    fs.writeSync(fd, content);
    fs.fsyncSync(fd);
    fs.fchmodSync(fd, mode);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

/**
 * The execute-only copy of `program` (a real path) whose prefix is `prefix`:
 * an existing one when it is still the inode its record names, unchanged
 * since (size, modification and change times: a write or a mode change moves
 * the change time, which only root can set back), and its twin (the same
 * bytes, owner-readable, made with it) still hashes to the program's SHA-256;
 * else made now. Nothing changes a copy in place: a new one is moved over the
 * old name (a run already starting the old one keeps its inode), so two
 * sessions sharing the copies never see one in another mode. The cache path
 * is walked with no symbolic link on the way.
 */
export function realProgramCopy(program: string, prefix: string, dir = realCopiesDir()): string {
  const content = fs.readFileSync(program);
  const sha256 = createHash("sha256").update(content).digest("hex");
  const key = createHash("sha256").update(`${sha256}\0${prefix}`).digest("hex").slice(0, 32);
  const bin = ownDirNoFollow(topOf(dir), path.join(dir, key, "bin"));
  const file = path.join(bin, path.basename(program));
  const twin = `${file}.twin`;
  const side = `${file}.record.json`;
  try {
    const st = fs.lstatSync(file, { bigint: true });
    const tw = fs.lstatSync(twin, { bigint: true });
    const sideSt = fs.lstatSync(side);
    if (!sideSt.isFile() || sideSt.isSymbolicLink()) {
      throw new Error("record is not a file");
    }
    const rec = JSON.parse(fs.readFileSync(side, "utf8")) as Record;
    const uid = process.getuid?.();
    if (
      rec.sha256 === sha256 &&
      st.isFile() &&
      tw.isFile() &&
      (Number(st.mode) & 0o7777) === 0o111 &&
      (Number(tw.mode) & 0o7777) === 0o400 &&
      Number(st.uid) === uid &&
      Number(tw.uid) === uid &&
      JSON.stringify(rec.copy) === JSON.stringify(identityOf(st)) &&
      JSON.stringify(rec.twin) === JSON.stringify(identityOf(tw)) &&
      sha256Of(twin) === sha256
    ) {
      return file;
    }
  } catch {
    /* none yet, an older form, or no longer as recorded */
  }
  placeFile(twin, content, 0o400);
  placeFile(file, content, 0o111);
  const rec: Record = {
    sha256,
    copy: identityOf(fs.lstatSync(file, { bigint: true })),
    twin: identityOf(fs.lstatSync(twin, { bigint: true })),
  };
  placeFile(side, Buffer.from(JSON.stringify(rec)), 0o400);
  return file;
}
