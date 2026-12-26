// An approval is recorded when it changes: the same file approved again at the same digest
// (or identity) on later calls is not logged again; a new digest is a new approval.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it } from "vitest";
import { memoryFileIntegrityLedger, type FileIntegrityEvent } from "./file-integrity.js";

const proj = fs.mkdtempSync(path.join(os.tmpdir(), "fi-approved-once-"));
afterAll(() => fs.rmSync(proj, { recursive: true, force: true }));

const status = (p: string, sha256: string) =>
  ({ path: p, state: "changed", entry: { kind: "file", sha256 }, change: null }) as never;

it("three calls over the same approved set: one approved record; a new digest: one more", () => {
  const events: FileIntegrityEvent[] = [];
  const ledger = memoryFileIntegrityLedger(proj, { git: false, audit: (e) => void events.push(e) });
  const set = [status("run.sh", "a".repeat(64)), status("big.bin", "identity:dev1:ino2:size3")];
  for (const id of ["c1", "c2", "c3"]) {
    ledger.noteAsked(id, set, "asked");
    ledger.noteCallRan(id);
  }
  expect(events.filter((e) => e.type === "approved").length).toBe(1);
  ledger.noteAsked("c4", [status("run.sh", "b".repeat(64))], "asked");
  ledger.noteCallRan("c4");
  const approved = events.filter((e) => e.type === "approved");
  expect(approved.length).toBe(2);
  expect(approved[1].paths).toEqual(["run.sh"]);
});
