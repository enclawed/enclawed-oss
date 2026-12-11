// Enclawed's kept history is let go only after a person confirms, and is
// offered only when the history filesystem is low on space or after a push
// put the files' current content on the remote. A commit offers nothing; a
// notice deletes nothing by itself.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { HistoryStore } from "../history-store.js";
import { DEFAULT_HISTORY_POLICY } from "../policy.js";
import {
  applyPruneNotice,
  pruneNoticeAfterCall,
  pushedRemotes,
  pushPruneNotice,
  storagePruneNotice,
} from "./prune-notice.js";
import type { PreActionEvent } from "./types.js";

let root: string, proj: string, store: HistoryStore;
const ENV = () => ({ PATH: "/usr/bin:/bin", HOME: root, GIT_CONFIG_NOSYSTEM: "1" });
const git = (cwd: string, ...a: string[]) => {
  const r = spawnSync("git", a, { cwd, encoding: "utf8", env: ENV() });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout;
};
const put = (rel: string, text: string) => fs.writeFileSync(path.join(proj, rel), text);
async function keep(rel: string, before: string) {
  const r = await store.put(Buffer.from(before));
  await store.record({
    path: path.join(proj, rel),
    realPath: path.join(proj, rel),
    hash: r.ok ? r.hash : null,
    size: before.length,
    tool: "Write",
    toolCallId: null,
    agentId: null,
    op: "write",
  } as never);
}
const kept = async (rel: string) => (await store.list(path.join(proj, rel))).length;
const shell = (command: string): PreActionEvent => ({
  type: "pre-action",
  actor: { sessionId: "s", subagentId: null },
  callId: "c",
  tool: "Bash",
  policyIds: ["bash"],
  kind: "shell",
  params: { command },
  command: { text: command, dialect: "posix" },
  cwd: proj,
  approvalRoute: "person",
});
const roomy = () => ({ bavail: 1e9, blocks: 2e9, bsize: 4096 });
const tight = () => ({ bavail: 1000, blocks: 2e9, bsize: 4096 });

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-prune-notice-")));
  proj = path.join(root, "proj");
  fs.mkdirSync(proj);
  git(root, "init", "-q", "--bare", "remote.git");
  git(proj, "init", "-q", "-b", "main");
  git(proj, "config", "user.name", "t");
  git(proj, "config", "user.email", "t@example.invalid");
  put("a.txt", "a1\n");
  put("b.txt", "b1\n");
  git(proj, "add", "-A");
  git(proj, "commit", "-qm", "one");
  git(proj, "remote", "add", "origin", path.join(root, "remote.git"));
  git(proj, "push", "-q", "-u", "origin", "main");
  store = new HistoryStore({ dir: path.join(root, "hist"), limits: DEFAULT_HISTORY_POLICY });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

it("which remotes a line pushes to", () => {
  expect(pushedRemotes("git add -A && git commit -qm x && git push", proj, null)).toEqual([
    "origin",
  ]);
  expect(pushedRemotes("git -C . push -q upstream main", proj, null)).toEqual(["upstream"]);
  expect(pushedRemotes("git commit -qm x; git status", proj, null)).toEqual([]);
});

it("a commit offers nothing; a push offers the files the remote now holds as they are; only a confirmation deletes", async () => {
  // The agent changed a.txt and b.txt; Enclawed kept their earlier content.
  await keep("a.txt", "a1\n");
  put("a.txt", "a2\n");
  await keep("b.txt", "b1\n");
  put("b.txt", "b2\n");
  git(proj, "add", "a.txt");
  git(proj, "commit", "-qm", "two");
  // Committed, not pushed: nothing is offered for the push, nothing on roomy storage.
  expect(
    await pruneNoticeAfterCall(shell("git commit -qm two"), {
      store,
      projectDir: proj,
      home: null,
      ran: true,
      statfs: roomy,
    }),
  ).toBeNull();
  expect(await pushPruneNotice(store, proj, "origin")).toBeNull();
  git(proj, "push", "-q", "origin", "main");
  const n = await pruneNoticeAfterCall(shell("git push"), {
    store,
    projectDir: proj,
    home: null,
    ran: true,
    statfs: roomy,
  });
  expect(n?.reason).toBe("pushed");
  // b.txt's change is not committed: its kept version is not offered.
  expect(n?.paths).toEqual([path.join(proj, "a.txt")]);
  expect(n?.pushed?.branch).toBe("main");
  expect(n?.question).toMatch(/Let go of the earlier versions Enclawed kept/);
  // The notice deleted nothing.
  expect(await kept("a.txt")).toBe(1);
  // A push that did not run offers nothing.
  expect(
    await pruneNoticeAfterCall(shell("git push"), {
      store,
      projectDir: proj,
      home: null,
      ran: false,
      statfs: roomy,
    }),
  ).toBeNull();
  // Changed again after the push: no longer what the remote holds, not offered.
  put("a.txt", "a3\n");
  expect(await pushPruneNotice(store, proj, "origin")).toBeNull();
  put("a.txt", "a2\n");
  // The person confirmed: a.txt's kept versions go, b.txt's stay.
  const r = await applyPruneNotice(store, n as NonNullable<typeof n>);
  expect(r.removedEntries).toBe(1);
  expect(await kept("a.txt")).toBe(0);
  expect(await kept("b.txt")).toBe(1);
});

it("low free space on the history filesystem offers the files git's HEAD holds as they are", async () => {
  await keep("a.txt", "a-old\n");
  expect(await storagePruneNotice(store, proj, { statfs: roomy })).toBeNull();
  const n = await storagePruneNotice(store, proj, { statfs: tight });
  expect(n?.reason).toBe("storage-low");
  expect(n?.paths).toEqual([path.join(proj, "a.txt")]);
  expect(n?.free?.freeBytes).toBe(1000 * 4096);
  expect(await kept("a.txt")).toBe(1);
  // Under 5% free, even with more than 2 GiB free.
  const big = () => ({ bavail: 1e9, blocks: 1e11, bsize: 4096 });
  expect((await storagePruneNotice(store, proj, { statfs: big }))?.reason).toBe("storage-low");
  // A malformed notice deletes nothing.
  expect(
    (await applyPruneNotice(store, { ...(n as NonNullable<typeof n>), v: 2 as never }))
      .removedEntries,
  ).toBe(0);
  expect(await kept("a.txt")).toBe(1);
});
