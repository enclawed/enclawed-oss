// Enclawed's private runtime dir: where Enclawed stages files a program it
// starts will load as code or configuration (the Claude CLI's --plugin-dir).
// Never a scratch place: it is an Enclawed-owned root
// (./enclawed-owned-roots.ts) that no agent write may reach, it is created
// 0700 with no symbolic link on the way, and what is staged there is pinned
// by content when it is made and checked again right before use.

import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { privateRuntimeDirPath } from "./enclawed-owned-roots.js";

function checkOwnDir(dir: string): void {
  const st = fs.lstatSync(dir);
  if (st.isSymbolicLink() || !st.isDirectory()) {
    throw new Error(`${dir} is not a directory (a symbolic link or another file is there)`);
  }
  const uid = process.getuid?.();
  if (uid !== undefined && st.uid !== uid) {
    throw new Error(`${dir} is not this user's own`);
  }
  if (process.platform !== "win32" && (st.mode & 0o077) !== 0) {
    // Ours: tighten it; anything else is refused above.
    fs.chmodSync(dir, 0o700);
    if ((fs.lstatSync(dir).mode & 0o077) !== 0) {
      throw new Error(`${dir} is open to other users`);
    }
  }
}

/** The private runtime dir, created when missing and checked (owner, 0700, no link). */
export function ensurePrivateRuntimeDir(env: NodeJS.ProcessEnv = process.env): string {
  const dir = privateRuntimeDirPath(env);
  fs.mkdirSync(path.dirname(dir), { recursive: true, mode: 0o700 });
  try {
    fs.mkdirSync(dir, { mode: 0o700 });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
      throw err;
    }
  }
  checkOwnDir(dir);
  return dir;
}

const MAX_ENTRIES = 20_000;

/**
 * The content digest of a staged tree: every entry's relative path, type and
 * mode, a file's bytes, a link's target (links are never followed). Any
 * entry added, removed or changed changes it. Throws past MAX_ENTRIES.
 */
export async function stagedTreeDigest(root: string): Promise<string> {
  const h = createHash("sha256");
  let count = 0;
  const walk = async (rel: string): Promise<void> => {
    const abs = rel ? path.join(root, rel) : root;
    const st = await fsp.lstat(abs);
    if (++count > MAX_ENTRIES) {
      throw new Error(`${root} has more than ${MAX_ENTRIES} entries`);
    }
    const mode = (st.mode & 0o7777).toString(8);
    if (st.isSymbolicLink()) {
      h.update(`L\0${rel}\0${mode}\0${await fsp.readlink(abs)}\0`);
    } else if (st.isFile()) {
      const fh = createHash("sha256")
        .update(await fsp.readFile(abs))
        .digest("hex");
      h.update(`F\0${rel}\0${mode}\0${fh}\0`);
    } else if (st.isDirectory()) {
      h.update(`D\0${rel}\0${mode}\0`);
      const names = (await fsp.readdir(abs)).toSorted();
      for (const n of names) {
        await walk(rel ? path.join(rel, n) : n);
      }
    } else {
      h.update(`O\0${rel}\0${mode}\0`);
    }
  };
  await walk("");
  return h.digest("hex");
}
