// What a walk for secret files found, kept by content identity across the
// decisions of a session (each hook is its own process): a file's verdict
// (a secret by name or by content) by its path and identity (device, inode,
// size, modification and change time in nanoseconds), and a directory's
// listing by the directory's identity (a name added, removed or renamed
// there changes its modification time). A file's change of content changes
// its identity, so every file is still looked at (one lstat each); only an
// unchanged one is not read again. Nothing changed within the last seconds
// is kept (a write in the same clock tick would not show).
//
// The cache lives in files of Enclawed's own state (never in a project; no
// agent write reaches them), one per walked root, 0600 in a 0700 directory,
// each checked as this user's own regular file before it is read. A file
// that is not whole (its digest does not match), of another version, or
// unreadable is ignored: everything is judged again, never partly from it.

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { incompleteSecretVerdict } from "./secret-content.js";

/**
 * The version of what a verdict means: raise it whenever the secret
 * classification (./credentials.ts credentialPathOf, hardLinkedCredential,
 * ./secret-content.ts) or the walk's listing rules change, so verdicts of an
 * older reading are not reused.
 */
// 3: verdicts of a file not read whole (a decision's budget, a busy machine) were kept as
// secrets by 2.0.9 previews; none of them is reused.
export const SECRET_SCAN_CACHE_VERSION = 3;

/** File entries one root's table keeps (a walk reads at most 200,000 entries). */
const MAX_FILES = 250_000;
/** Roots kept: the least recently written go first. */
const MAX_ROOTS = 64;
/** Changed within this long before it was judged: not kept (racy). */
const SETTLED_NS = 2_000_000_000n;

/**
 * One entry of a directory as the walk judged it: its name, its kind
 * (directory, regular file, other: a link or a special file), and for a
 * regular file with one name its identity when judged and its verdict (an
 * empty identity: not to be reused).
 */
export type ScannedEntry = readonly [
  name: string,
  kind: "d" | "f" | "o",
  id: string,
  secret: 0 | 1,
];

/** One walk's table: the directories below its root. */
export interface SecretScanTable {
  /** Directory `dir`'s entries as last judged, when its identity is still `id`. */
  dir(dir: string, id: string): readonly ScannedEntry[] | undefined;
  setDir(dir: string, id: string, entries: readonly ScannedEntry[]): void;
  /** Keep what changed (a file cache writes it; a memory one does nothing). */
  flush(): void;
}

export interface SecretScanCache {
  /** The table of a walk from `root` for `home` (a verdict by name depends on it). */
  walk(root: string, home: string | null): SecretScanTable;
}

/** Nanoseconds since the epoch, now. */
const nowNs = () => BigInt(Date.now()) * 1_000_000n;
const settled = (st: fs.BigIntStats) => {
  const now = nowNs();
  return now - st.mtimeNs > SETTLED_NS && now - st.ctimeNs > SETTLED_NS;
};
const b36 = (n: bigint) => n.toString(36);

/** A regular file's identity, or "" when it has another name or changed too recently to be kept. */
export function settledFileId(st: fs.BigIntStats): string {
  return st.nlink === 1n && settled(st)
    ? [st.dev, st.ino, st.size, st.mtimeNs, st.ctimeNs].map(b36).join(":")
    : "";
}

/** A directory's identity, or "" when it changed too recently to be kept. */
export function settledDirId(st: fs.BigIntStats): string {
  return settled(st) ? [st.dev, st.ino, st.mtimeNs, st.ctimeNs].map(b36).join(":") : "";
}

type Table = Map<string, readonly [string, readonly ScannedEntry[]]>;

function tableOver(t: () => Table, onChange: () => void, flush: () => void): SecretScanTable {
  // File entries in the table, counted once and kept up to date.
  let files = -1;
  return {
    dir(dir, id) {
      const v = id ? t().get(dir) : undefined;
      return v && v[0] === id ? v[1] : undefined;
    },
    setDir(dir, id, entries) {
      if (!id) {
        return;
      }
      const m = t();
      if (files < 0) {
        files = 0;
        for (const [, [, e]] of m) {
          files += e.length;
        }
      }
      // Most recently judged last; the least recently judged go first.
      files -= m.get(dir)?.[1].length ?? 0;
      m.delete(dir);
      m.set(dir, [id, entries] as const);
      files += entries.length;
      for (const k of m.keys()) {
        if (files <= MAX_FILES) {
          break;
        }
        files -= m.get(k)?.[1].length ?? 0;
        m.delete(k);
      }
      onChange();
    },
    flush,
  };
}

const rootKey = (root: string, home: string | null) =>
  createHash("sha256")
    .update(`${home ?? ""}\0${root}`)
    .digest("hex");

/** A cache held in memory (a test, or a process that makes many decisions). */
export function memorySecretScanCache(): SecretScanCache {
  const tables = new Map<string, Table>();
  return {
    walk(root, home) {
      const k = rootKey(root, home);
      let t = tables.get(k);
      if (!t) {
        t = new Map();
        tables.set(k, t);
        for (const old of tables.keys()) {
          if (tables.size <= MAX_ROOTS) {
            break;
          }
          tables.delete(old);
        }
      }
      const table = t;
      return tableOver(
        () => table,
        () => {},
        () => {},
      );
    },
  };
}

/** Where an adapter keeps the cache: a directory in its containment state directory. */
export function secretScanCacheDir(stateDir: string): string {
  return path.join(stateDir, "secret-scan");
}

/**
 * The cache in directory `dir` (of Enclawed's own state): one file per walked
 * root, read when that root is walked, written whole (atomically, 0600) by
 * flush when something changed.
 */
export function fileSecretScanCache(dir: string): SecretScanCache {
  return {
    walk(root, home) {
      const file = path.join(dir, `${rootKey(root, home)}.json`);
      let table: Table | null = null;
      let dirty = false;
      return tableOver(
        () => (table ??= readCacheFile(file, root, home)),
        () => {
          dirty = true;
        },
        () => {
          if (!dirty || !table) {
            return;
          }
          dirty = false;
          try {
            writeCacheFile(dir, file, root, home, table);
          } catch {
            /* not kept: the next decision judges again */
          }
        },
      );
    },
  };
}

const isEntry = (e: unknown): boolean =>
  Array.isArray(e) &&
  e.length === 4 &&
  typeof e[0] === "string" &&
  (e[1] === "d" || e[1] === "f" || e[1] === "o") &&
  typeof e[2] === "string" &&
  (e[3] === 0 || e[3] === 1);

/** The header line of a cache file: version, root and home it is for, digest of the rest. */
const header = (root: string, home: string | null, digest: string) =>
  JSON.stringify([SECRET_SCAN_CACHE_VERSION, root, home, digest]);

/**
 * The table in `file` for a walk from `root` with `home`, or an empty one when
 * it is missing, not whole, not this user's own private file, or of another
 * version, root or home.
 */
export function readCacheFile(file: string, root: string, home: string | null): Table {
  let text: string;
  try {
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    try {
      const st = fs.fstatSync(fd);
      const uid = process.getuid?.();
      if (!st.isFile() || (uid !== undefined && st.uid !== uid) || (st.mode & 0o077) !== 0) {
        return new Map();
      }
      text = fs.readFileSync(fd, "utf8");
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return new Map();
  }
  const nl = text.indexOf("\n");
  if (nl < 0) {
    return new Map();
  }
  const body = text.slice(nl + 1);
  if (text.slice(0, nl) !== header(root, home, createHash("sha256").update(body).digest("hex"))) {
    return new Map();
  }
  try {
    const raw: unknown = JSON.parse(body);
    if (!Array.isArray(raw)) {
      return new Map();
    }
    const t: Table = new Map();
    for (const d of raw) {
      if (
        !Array.isArray(d) ||
        typeof d[0] !== "string" ||
        typeof d[1] !== "string" ||
        !Array.isArray(d[2]) ||
        !d[2].every(isEntry)
      ) {
        return new Map();
      }
      t.set(d[0], [d[1], d[2] as ScannedEntry[]]);
    }
    return t;
  } catch {
    return new Map();
  }
}

function writeCacheFile(
  dir: string,
  file: string,
  root: string,
  home: string | null,
  t: Table,
): void {
  const body = JSON.stringify([...t].map(([k, [id, e]]) => [k, id, e]));
  const digest = createHash("sha256").update(body).digest("hex");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, `${header(root, home, digest)}\n${body}`, { mode: 0o600, flag: "wx" });
  fs.renameSync(tmp, file);
  // The least recently written roots past the bound go.
  const kept = fs
    .readdirSync(dir)
    .filter((n) => n.endsWith(".json"))
    .map((n) => {
      try {
        return { n, t: fs.lstatSync(path.join(dir, n)).mtimeMs };
      } catch {
        return { n, t: 0 };
      }
    })
    .toSorted((a, b) => b.t - a.t);
  for (const { n } of kept.slice(MAX_ROOTS)) {
    fs.rmSync(path.join(dir, n), { force: true });
  }
}

// The pseudo-root whose table holds the verdicts of files read by name (each
// file its own one-entry "directory", keyed by its real path and identity).
const NAMED_FILES = "\0named-files";

const verdictProbes = new WeakMap<object, WeakMap<SecretScanCache, object>>();
type FsProbeLike = {
  secretVerdict(real: string, judge: (real: string) => string | null): string | null;
};

/**
 * `probe` with secretVerdict over `cache`: a file judged clean before, with
 * the same identity (device, inode, size, change times; settled, one name),
 * is not read again. A secret verdict is judged again (its words are shown).
 * Without a cache, the probe as it is.
 */
export function withSecretVerdicts<P extends object>(probe: P, cache: SecretScanCache | null): P {
  if (!cache || "secretVerdict" in probe) {
    return probe;
  }
  let per = verdictProbes.get(probe);
  if (!per) {
    per = new WeakMap();
    verdictProbes.set(probe, per);
  }
  let wrapped = per.get(cache) as P | undefined;
  if (!wrapped) {
    const seen = new Map<string, string | null>();
    let table: SecretScanTable | null = null;
    const v: FsProbeLike = {
      secretVerdict(real, judge) {
        let id = "";
        try {
          const st = fs.lstatSync(real, { bigint: true });
          id = st.isFile() ? settledFileId(st) : "";
        } catch {
          return judge(real);
        }
        const k = `${id}\0${real}`;
        if (id && seen.has(k)) {
          return seen.get(k) ?? null;
        }
        table ??= cache.walk(NAMED_FILES, null);
        const kept = id ? table.dir(real, id) : undefined;
        if (kept?.[0]?.[3] === 0) {
          return null;
        }
        const what = judge(real);
        // Not read whole (a decision's budget, a busy machine): never remembered.
        if (id && !incompleteSecretVerdict(what)) {
          seen.set(k, what);
          table.setDir(real, id, [[path.basename(real), "f", id, what ? 1 : 0]]);
          table.flush();
        }
        return what;
      },
    };
    // One wrapped probe per (probe, cache): the same object for every decision.
    wrapped = Object.assign(Object.create(Object.getPrototypeOf(probe) as object) as P, probe, v);
    per.set(cache, wrapped);
  }
  return wrapped;
}
