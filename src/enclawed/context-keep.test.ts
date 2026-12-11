// The agent's whole session kept before a compaction (context-keep.ts).
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { keepSessionContext } from "./context-keep.js";
import { HistoryStore } from "./history-store.js";
import { DEFAULT_HISTORY_POLICY } from "./policy.js";
import { clearRuntime, setRuntime } from "./runtime.js";

let dir: string;
let records: Array<{ type: string; payload: unknown }>;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "context-keep-"));
  records = [];
  setRuntime({
    flavor: "enclaved",
    policy: { history: DEFAULT_HISTORY_POLICY } as never,
    audit: { append: async (r: { type: string; payload: unknown }) => records.push(r) } as never,
    restoreFetch: () => undefined,
    fipsRequired: false,
    moduleDecisions: null,
  } as never);
});
afterEach(() => {
  clearRuntime();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("keeping the session before a compaction", () => {
  it("stores the session file byte for byte, indexes it as context, and puts its hash on the audit log", async () => {
    const file = path.join(dir, "s.jsonl");
    fs.writeFileSync(file, Array.from({ length: 500 }, (_, i) => JSON.stringify({ i })).join("\n"));
    const store = new HistoryStore({
      dir: path.join(dir, "history"),
      limits: DEFAULT_HISTORY_POLICY,
    });
    const r = await keepSessionContext(file, "before-compaction (manual)", { store });
    const want = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    expect(r).toMatchObject({ kept: true, sha256: want });
    expect((await store.context(fs.realpathSync(file))).equals(fs.readFileSync(file))).toBe(true);
    expect((await store.list()).some((e) => e.op === "context" && e.context?.sha256 === want)).toBe(
      true,
    );
    expect(records.at(-1)).toMatchObject({
      type: "enclawed.context.kept",
      payload: { kept: true, sha256: want },
    });
  });

  it("a session that cannot be kept is recorded as such and never fails the compaction", async () => {
    await expect(keepSessionContext(path.join(dir, "missing.jsonl"), "x")).resolves.toMatchObject({
      kept: false,
    });
    await expect(keepSessionContext(null, "x")).resolves.toMatchObject({
      kept: false,
      why: "no session file",
    });
    expect(records.filter((r) => r.type === "enclawed.context.kept")).toHaveLength(2);
  });
});
