// The snapshot plan keeps every file git does not hold as it is: a tracked
// file by its content (hashed), an untracked one as it is (no hash needed),
// executables past the caps, plain files within them.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { gitBlobId, projectSnapshotPlan } from "./contained-exec.js";

let proj: string;
const put = (rel: string, content: string | Buffer, mode = 0o644) => {
  const p = path.join(proj, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  fs.chmodSync(p, mode);
  return Buffer.from(content);
};
beforeAll(() => {
  proj = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-snapshot-plan-")));
});
afterAll(() => fs.rmSync(proj, { recursive: true, force: true }));

it("keeps what git does not hold as it is, tracked or not, executable or not", () => {
  const elf = Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.alloc(4096)]);
  const committed = new Map<string, string>([
    ["same.txt", gitBlobId(put("same.txt", "a\n"))],
    ["same-big-elf", gitBlobId(put("same-big-elf", elf))],
    ["same.py", gitBlobId(put("same.py", "print(1)\n"))],
    ["changed.txt", gitBlobId(Buffer.from("old\n"))],
    ["changed-big-elf", gitBlobId(Buffer.from("old\n"))],
  ]);
  put("changed.txt", "new\n");
  put("changed-big-elf", elf);
  put("new.txt", "n\n");
  put("new.py", "print(2)\n");
  put("new-big-elf", elf);
  put("new-run", "#!/bin/sh\n");
  const plan = projectSnapshotPlan(proj, committed, {
    maxFiles: 100,
    maxBytes: 1 << 20,
    maxFileBytes: 1024,
  });
  expect(plan.ok, plan.ok ? "" : plan.why).toBe(true);
  expect(plan.ok ? plan.files.map((f) => path.relative(proj, f)).toSorted() : []).toEqual([
    "changed-big-elf",
    "changed.txt",
    "new-big-elf",
    "new-run",
    "new.py",
    "new.txt",
  ]);
  // A plain file past the per-file cap, tracked or not: no snapshot.
  put("big.txt", Buffer.alloc(4096, 0x61));
  const big = projectSnapshotPlan(proj, committed, {
    maxFiles: 100,
    maxBytes: 1 << 20,
    maxFileBytes: 1024,
  });
  expect(big.ok ? null : big.why).toMatch(/big\.txt is larger/);
  fs.rmSync(path.join(proj, "big.txt"));
  // Untracked plain files count against the byte cap by their size.
  put("n2.txt", Buffer.alloc(900, 0x61));
  const capped = projectSnapshotPlan(proj, committed, {
    maxFiles: 100,
    maxBytes: 800,
    maxFileBytes: 1024,
  });
  expect(capped.ok ? null : capped.why).toMatch(/more files git does not keep/);
});
