// enclawed adapter kit: protected names by their physical place.
//
// A file is protected by what loads it, and tools load by name: `.claude`,
// `.vscode`, `.github`, `.envrc`, CLAUDE.md. A project may hold such a name as
// a symbolic link (`.claude -> conf`), so the files that configure what runs
// live under another name (`conf/settings.json`). Every rule that judges a
// path by name judges it here also by the protected name it is reached as:
// the symbolic links of the project whose own path is a protected name map
// their real target back to that name.

import fs from "node:fs";
import path from "node:path";
import { isInside } from "./fs-probe.js";

type Alias = Readonly<{ real: string; alias: string }>;
type Index = { dirs: Map<string, number>; links: string[]; complete: boolean };

const MAX_ENTRIES = 200_000;
const SKIP = new Set([".git", "node_modules"]);
const cache = new Map<string, Index>();

/** Every symbolic link below `root` (.git and node_modules left out), with each directory's mtime. */
function indexOf(root: string): Index {
  const dirs = new Map<string, number>();
  const links: string[] = [];
  const stack = [root];
  let left = MAX_ENTRIES;
  while (stack.length) {
    const d = stack.pop() as string;
    let ents: fs.Dirent[];
    try {
      dirs.set(d, fs.lstatSync(d).mtimeMs);
      ents = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of ents) {
      if (--left < 0) {
        return { dirs, links, complete: false };
      }
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) {
        links.push(p);
      } else if (e.isDirectory() && !SKIP.has(e.name)) {
        stack.push(p);
      }
    }
  }
  return { dirs, links, complete: true };
}

/** The index of `root`, made again when any directory in it changed (one stat per directory). */
function currentIndex(root: string): Index {
  const known = cache.get(root);
  if (known) {
    let same = true;
    for (const [d, m] of known.dirs) {
      try {
        if (fs.lstatSync(d).mtimeMs !== m) {
          same = false;
          break;
        }
      } catch {
        same = false;
        break;
      }
    }
    if (same) {
      return known;
    }
  }
  const ix = indexOf(root);
  if (cache.size > 64) {
    cache.clear();
  }
  cache.set(root, ix);
  return ix;
}

/**
 * The project's symbolic links whose own path is protected (`isProtected`),
 * each with its real target. `complete` false: the project held more entries
 * than are walked (callers treat a path they cannot place as protected).
 */
export function protectedAliasesOf(
  root: string,
  isProtected: (abs: string) => boolean,
): { aliases: Alias[]; complete: boolean } {
  let real: string;
  try {
    real = fs.realpathSync(root);
  } catch {
    return { aliases: [], complete: true };
  }
  const ix = currentIndex(real);
  const aliases: Alias[] = [];
  for (const l of ix.links) {
    if (!isProtected(l)) {
      continue;
    }
    try {
      aliases.push({ real: fs.realpathSync(l), alias: l });
    } catch {
      /* dangling: nothing is reached through it */
    }
  }
  return { aliases, complete: ix.complete };
}

/**
 * The protected name `real` (a real path) is reached as through one of the
 * project's protected links (`conf/settings.json` as `.claude/settings.json`),
 * or null.
 */
export function protectedAliasOf(
  root: string,
  real: string,
  isProtected: (abs: string) => boolean,
): string | null {
  const { aliases } = protectedAliasesOf(root, isProtected);
  for (const a of aliases) {
    if (isInside(a.real, real)) {
      const rest = path.relative(a.real, real);
      const named = rest ? path.join(a.alias, rest) : a.alias;
      if (isProtected(named) || isProtected(a.alias)) {
        return named;
      }
    }
  }
  return null;
}
