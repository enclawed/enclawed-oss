// The agent's whole session, kept before it is compacted (owner, 2026-12-10:
// "enclawed must be able to store the full llm context before compaction occurs.
// this way history can be preserved with full accuracy"). The session file is
// read at once (before the compaction writes anything), stored in the history
// store under its SHA-256 with an index entry of op "context", and the store's
// hash, the size and the file go on the audit log. Nothing here blocks or fails
// the compaction: a session that could not be kept is recorded as such.

import fs from "node:fs";
import path from "node:path";
import { HistoryStore } from "./history-store.js";
import { getRuntime } from "./runtime.js";

export type ContextKept =
  | { kept: true; sha256: string; bytes: number; file: string }
  | { kept: false; why: string };

export async function keepSessionContext(
  sessionFile: string | undefined | null,
  when: string,
  deps: { store?: HistoryStore; content?: Buffer } = {},
): Promise<ContextKept> {
  const runtime = getRuntime();
  let result: ContextKept;
  try {
    if (!sessionFile) {
      result = { kept: false, why: "no session file" };
    } else {
      const file = fs.realpathSync(path.resolve(sessionFile));
      const st = fs.lstatSync(file);
      if (!st.isFile()) {
        result = { kept: false, why: "not a regular file" };
      } else {
        const content = deps.content ?? fs.readFileSync(file);
        const store =
          deps.store ?? (runtime ? new HistoryStore({ limits: runtime.policy.history }) : null);
        if (!store) {
          result = { kept: false, why: "no enclawed runtime" };
        } else {
          // Only what the session gained since its last copy, within the history's budget.
          const k = await store.keepContext(file, content, `session.${when}`);
          result = k.kept
            ? { kept: true, sha256: k.sha256, bytes: k.bytes, file }
            : { kept: false, why: k.why };
        }
      }
    }
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    result = { kept: false, why: (e?.code ?? e?.message ?? "unknown error").slice(0, 120) };
  }
  await runtime?.audit
    .append({
      type: "enclawed.context.kept",
      actor: "enclawed",
      level: null,
      payload: { when, ...result },
    })
    .catch(() => undefined);
  return result;
}

/**
 * For a caller that cannot wait (an automatic compaction's start event): the
 * file is read now, synchronously, so what is kept is the session as it was
 * before the compaction; storing it finishes in the background.
 */
export function keepSessionContextNow(sessionFile: string | undefined | null, when: string): void {
  let content: Buffer | undefined;
  try {
    content = sessionFile ? fs.readFileSync(sessionFile) : undefined;
  } catch {
    content = undefined;
  }
  void keepSessionContext(sessionFile, when, content ? { content } : {}).catch(() => undefined);
}
