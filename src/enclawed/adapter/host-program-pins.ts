// enclawed adapter kit: programs trusted by content, not by owner.
//
// A program on PATH counts as the machine's own when its whole path is
// root-owned (./fs-probe.ts untrustedBinaryReason). An adapter's own CLI is
// often installed by the person, owned by the person's uid (an npm global
// prefix under $HOME), and so writable by any session whose project holds it.
// Such a program is trusted only by content: a manifest of its installed
// package tree (every entry: kind, mode, SHA-256 of each file, link targets)
// and of the node binary it runs with, recorded when a decided install or
// update made it (the adapter keeps it in its own state, never the project),
// and checked again before the program is taken as verified. Every entry's
// identity (inode, size, modification and change times) is recorded too: an
// entry whose identity is unchanged keeps its hash (a change time cannot be
// set back by an unprivileged writer on a native file system), and any other
// is hashed again. An entry added, removed or changed fails the pin.

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { untrustedBinaryReason } from "./fs-probe.js";

type Identity = Readonly<{ ino: string; size: string; mtimeNs: string; ctimeNs: string }>;

export type HostProgramPinEntry = Readonly<
  | ({ kind: "file"; mode: number; sha256: string } & Identity)
  | { kind: "link"; target: string }
  | { kind: "dir"; mode: number }
>;

export type HostProgramPin = Readonly<{
  /** The real path of the installed package tree the manifest covers. */
  root: string;
  /** Every entry below `root` (relative path, "" for root itself). */
  entries: Readonly<Record<string, HostProgramPinEntry>>;
  /** The node binary the tree's programs run with, when it is not a system program. */
  node?: Readonly<{ path: string; sha256: string } & Identity> | null;
}>;

const MAX_ENTRIES = 500_000;

const identityOf = (st: fs.BigIntStats): Identity => ({
  ino: String(st.ino),
  size: String(st.size),
  mtimeNs: String(st.mtimeNs),
  ctimeNs: String(st.ctimeNs),
});
const sameIdentity = (a: Identity, b: Identity) =>
  a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;

function sha256File(file: string): string {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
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

function walk(root: string, visit: (rel: string, abs: string, st: fs.BigIntStats) => void): void {
  let count = 0;
  const go = (rel: string) => {
    const abs = rel ? path.join(root, rel) : root;
    const st = fs.lstatSync(abs, { bigint: true });
    if (++count > MAX_ENTRIES) {
      throw new Error(`${root} has more than ${MAX_ENTRIES} entries`);
    }
    visit(rel, abs, st);
    if (st.isDirectory()) {
      for (const n of fs.readdirSync(abs).toSorted()) {
        go(rel ? path.join(rel, n) : n);
      }
    }
  };
  go("");
}

/**
 * The manifest of the tree at `root` (followed to its real path) and of
 * `node` (a real path; omitted when it is a system program). Made by the
 * adapter right after a decided install or update of its own package.
 */
export function buildHostProgramPin(root: string, node: string | null = null): HostProgramPin {
  const real = fs.realpathSync(root);
  const entries: Record<string, HostProgramPinEntry> = {};
  walk(real, (rel, abs, st) => {
    if (st.isSymbolicLink()) {
      entries[rel] = { kind: "link", target: fs.readlinkSync(abs) };
    } else if (st.isDirectory()) {
      entries[rel] = { kind: "dir", mode: Number(st.mode) & 0o7777 };
    } else if (st.isFile()) {
      entries[rel] = {
        kind: "file",
        mode: Number(st.mode) & 0o7777,
        sha256: sha256File(abs),
        ...identityOf(st),
      };
    } else {
      throw new Error(`${abs} is not a file, a directory or a link`);
    }
  });
  let nodePin: HostProgramPin["node"] = null;
  if (node) {
    const nodeReal = fs.realpathSync(node);
    if (untrustedBinaryReason(nodeReal) !== null) {
      const st = fs.lstatSync(nodeReal, { bigint: true });
      nodePin = { path: nodeReal, sha256: sha256File(nodeReal), ...identityOf(st) };
    }
  }
  return { root: real, entries, node: nodePin };
}

/** Why the tree no longer holds exactly what `pin` recorded, or null when it does. */
export function hostProgramPinMismatch(pin: HostProgramPin): string | null {
  const seen = new Set<string>();
  try {
    let bad: string | null = null;
    walk(pin.root, (rel, abs, st) => {
      if (bad) {
        return;
      }
      seen.add(rel);
      const e = pin.entries[rel];
      if (!e) {
        bad = `${abs} was added after the recorded install`;
      } else if (st.isSymbolicLink()) {
        if (e.kind !== "link" || fs.readlinkSync(abs) !== e.target) {
          bad = `${abs} changed after the recorded install`;
        }
      } else if (st.isDirectory()) {
        if (e.kind !== "dir" || (Number(st.mode) & 0o7777) !== e.mode) {
          bad = `${abs} changed after the recorded install`;
        }
      } else if (
        !st.isFile() ||
        e.kind !== "file" ||
        (Number(st.mode) & 0o7777) !== e.mode ||
        (!sameIdentity(identityOf(st), e) && sha256File(abs) !== e.sha256)
      ) {
        bad = `${abs} changed after the recorded install`;
      }
    });
    if (bad) {
      return bad;
    }
  } catch (err) {
    return `${pin.root} could not be read whole (${(err as Error).message})`;
  }
  const missing = Object.keys(pin.entries).find((rel) => !seen.has(rel));
  return missing === undefined ? null : `${path.join(pin.root, missing)} is gone`;
}

/** Why the node binary at `node` (resolved) is neither a system program nor the pinned one, or null. */
export function pinnedNodeMismatch(
  pin: Pick<HostProgramPin, "node">,
  node: string | null,
): string | null {
  if (!node) {
    return "no node is found on PATH";
  }
  let real: string;
  try {
    real = fs.realpathSync(node);
  } catch {
    return `${node} could not be resolved`;
  }
  if (untrustedBinaryReason(real) === null) {
    return null;
  }
  const p = pin.node;
  if (!p || p.path !== real) {
    return `${real} is not a system program and not the node recorded with the install`;
  }
  try {
    const st = fs.lstatSync(real, { bigint: true });
    if (!sameIdentity(identityOf(st), p) && sha256File(real) !== p.sha256) {
      return `${real} changed after the recorded install`;
    }
  } catch {
    return `${real} could not be read`;
  }
  return null;
}
