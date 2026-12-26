// The directories Enclawed itself writes and later trusts: no agent write
// may reach them, by any tool, on any host path. One list, shared by every
// write decision (the adapter kit's file-write and shell rules, the gateway's
// file tools through the same decision, and the scratch classification,
// which never counts them as scratch).
//
//   - the private runtime dir: code and configuration Enclawed stages for a
//     program it starts (the Claude CLI's --plugin-dir), created 0700 and
//     verified by content before use (./private-runtime-dir.ts);
//   - the execute-only program copies of the containment
//     (./containment/real-copies.ts), in the user's cache dir or its
//     fallback in /var/tmp.
//
// A root is listed whether or not it exists yet: a write that would create
// it is refused like a write inside it.

import fs from "node:fs";
import path from "node:path";
import { resolveStateDir } from "../config/paths.js";
import { realCopiesCandidateDirs } from "./containment/real-copies.js";

/** Where Enclawed stages its own runtime files (see ./private-runtime-dir.ts). */
export function privateRuntimeDirPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(resolveStateDir(env), "private-runtime");
}

function withReal(p: string): string[] {
  const abs = path.resolve(p);
  try {
    const real = fs.realpathSync(abs);
    return real === abs ? [abs] : [abs, real];
  } catch {
    return [abs];
  }
}

/** Every Enclawed-owned root, as given and as real path. */
export function enclawedOwnedRoots(env: NodeJS.ProcessEnv = process.env): string[] {
  const out = new Set<string>();
  for (const p of [privateRuntimeDirPath(env), ...realCopiesCandidateDirs(env)]) {
    for (const x of withReal(p)) {
      out.add(x);
    }
  }
  return [...out];
}

// Compared folded (NFC, lower case), as the kit compares paths: on a
// case-insensitive file system the folded name is the same file, and on a
// case-sensitive one folding only refuses more.
const fold = (p: string) => path.resolve(p).normalize("NFC").toLowerCase();
const inside = (root: string, p: string) => {
  const rel = path.relative(fold(root), fold(p));
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};

/** The Enclawed-owned root one of `paths` (absolute; given and real) is in, or null. */
export function enclawedOwnedRootOf(
  paths: readonly (string | null | undefined)[],
  roots: readonly string[] = enclawedOwnedRoots(),
): string | null {
  for (const p of paths) {
    if (typeof p !== "string" || !path.isAbsolute(p)) {
      continue;
    }
    const hit = roots.find((r) => inside(r, path.resolve(p)));
    if (hit) {
      return hit;
    }
  }
  return null;
}
