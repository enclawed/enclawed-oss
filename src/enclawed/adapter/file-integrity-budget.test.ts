// Past the record's byte bound a project's files are recorded by identity
// (device, inode, size, times, mode) instead of left uncovered: a project of
// large build outputs is covered completely, an unchanged file is clean, and
// any change to one is still found (it is never "not covered" by its size).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  changeSummary,
  FileIntegrityLedger,
  IDENTITY_PREFIX,
  type LedgerState,
  memoryFileIntegrityLedger,
  snapshotProject,
} from "./file-integrity.js";

let root: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fi-budget-")));
  fs.mkdirSync(path.join(root, "build-cuda", "lib"), { recursive: true });
  fs.mkdirSync(path.join(root, "bench-runs", "r1"), { recursive: true });
  fs.writeFileSync(path.join(root, "a.py"), "print(1)\n");
  fs.writeFileSync(path.join(root, "build-cuda", "lib", "libopenmc_test.a"), Buffer.alloc(4096, 1));
  fs.writeFileSync(path.join(root, "bench-runs", "r1", "statepoint.10.h5"), Buffer.alloc(4096, 2));
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

it("past the byte bound every file is recorded by identity, nothing is left uncovered", () => {
  const snap = snapshotProject(root, { maxBytes: 100 });
  expect(snap.incomplete).toBeNull();
  expect(snap.uncovered).toEqual([]);
  const big = snap.files["build-cuda/lib/libopenmc_test.a"];
  expect(big?.kind === "file" && big.sha256.startsWith(IDENTITY_PREFIX)).toBe(true);
  const small = snap.files["a.py"];
  expect(small?.kind === "file" && !small.sha256.startsWith(IDENTITY_PREFIX)).toBe(true);
});

it("an unchanged large file is clean; attack: one changed outside the agent is found", () => {
  const ledger = memoryFileIntegrityLedger(root, { git: false, snapshot: { maxBytes: 100 } });
  ledger.compareAtLaunch(ledger.snapshot());
  const rels = ["build-cuda/lib/libopenmc_test.a", "bench-runs/r1/statepoint.10.h5"];
  const states = () => Object.fromEntries(ledger.check(rels).map((x) => [x.path, x.state]));
  expect(states()).toEqual({ [rels[0]]: "clean", [rels[1]]: "clean" });
  fs.writeFileSync(path.join(root, "bench-runs", "r1", "statepoint.10.h5"), Buffer.alloc(4096, 3));
  expect(states()).toEqual({ [rels[0]]: "clean", [rels[1]]: "changed" });
});

it("a file recorded by content, then past the byte bound by identity, is the same file; attack: one really changed across the switch is still found", () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fi-switch-")));
  try {
    fs.mkdirSync(path.join(dir, "build-cpu", "_deps", "catch2-src"), { recursive: true });
    const files = ["BUILD.bazel", "MODULE.bazel", "CatchAddTests.cmake"].map((n) =>
      path.join("build-cpu", "_deps", "catch2-src", n),
    );
    for (const f of files) {
      fs.writeFileSync(path.join(dir, f), "line\n".repeat(117));
    }
    const ledger = memoryFileIntegrityLedger(dir, { git: false });
    // Launch 1: everything within the bound, recorded by content.
    ledger.compareAtLaunch(snapshotProject(dir, {}));
    // Launch 2: the project grew past the bound; the same files are now recorded by identity.
    const second = snapshotProject(dir, { maxBytes: 10 });
    expect(
      Object.values(second.files).every(
        (e) => e.kind === "file" && e.sha256.startsWith(IDENTITY_PREFIX),
      ),
    ).toBe(true);
    const c2 = ledger.compareAtLaunch(second);
    expect(c2.found.map((x) => x.path)).toEqual([]);
    // Launch 3: one file changed outside the agent, past the bound: found, with no line counts.
    fs.writeFileSync(path.join(dir, files[1]), "LINE\n".repeat(117));
    const c3 = ledger.compareAtLaunch(snapshotProject(dir, { maxBytes: 10 }));
    expect(c3.found.map((x) => x.path)).toEqual([files[1]]);
    expect(changeSummary(c3.found[0])).not.toMatch(/-> 0 lines|identity/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

it("a change involving a file recorded by identity names no line counts", () => {
  const content = {
    kind: "file",
    sha256: "ab".repeat(32),
    size: 5008,
    lines: 117,
    exec: false,
    runnable: false,
    stat: "1:2:5008:3:4:420",
  } as const;
  const ident = { ...content, sha256: `${IDENTITY_PREFIX}9:9:5008:9:9:420`, lines: 0 } as const;
  const text = changeSummary({
    path: "x",
    source: "launch",
    at: 0,
    before: content,
    after: ident,
    covered: true,
  } as never);
  expect(text).toMatch(/5008 -> 5008 bytes/);
  expect(text).not.toMatch(/lines/);
});

it("a change an earlier version recorded across the switch (content before, identity after) clears on the next check when the file is the same; attack: a file really changed stays changed", () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fi-legacy-")));
  try {
    fs.mkdirSync(path.join(dir, "src"), { recursive: true });
    const same = "src/transport_benchmark.cpp";
    const moved = "src/transport.cu";
    fs.writeFileSync(path.join(dir, same), "int main() { return 0; }\n".repeat(40));
    fs.writeFileSync(path.join(dir, moved), "__global__ void k() {}\n".repeat(40));
    let held: LedgerState | null = null;
    const ledger = new FileIntegrityLedger(
      dir,
      {
        load: () => (held === null ? null : structuredClone(held)),
        save: (st) => {
          held = st;
        },
        invalidate: () => {},
        locked: (fn) => fn(),
      },
      { git: false, store: null },
    );
    ledger.compareAtLaunch(snapshotProject(dir, {}));
    // The state an earlier version left: the record's entry and the change's after by identity.
    const ident = snapshotProject(dir, { maxBytes: 1 }).files;
    const st = held as unknown as LedgerState;
    for (const rel of [same, moved]) {
      st.changed[rel] = {
        path: rel,
        source: "launch",
        at: 1,
        before: st.files[rel],
        after: ident[rel],
        covered: true,
      };
      st.files[rel] = ident[rel];
    }
    // The other file really changed (its content differs from the change's before).
    fs.writeFileSync(path.join(dir, moved), "__global__ void k() { evil(); }\n".repeat(40));
    const states = Object.fromEntries(ledger.check([same, moved]).map((x) => [x.path, x.state]));
    expect(states).toEqual({ [same]: "clean", [moved]: "changed" });
    expect(Object.keys(ledger.changes())).toEqual([moved]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
