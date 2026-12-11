// ENAMETOOLONG: a name longer than any filesystem allows names nothing; a real file whose
// whole path is past PATH_MAX is not "absent" (red team round 1, rt-C #5).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { entryOf } from "./file-integrity.js";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "fi-long-"));
// rm walks a tree past PATH_MAX by relative steps (fs.rmSync does not).
afterAll(() => execFileSync("rm", ["-rf", root]));

describe("names too long", () => {
  it("a component over 255 bytes is absent", () => {
    expect(entryOf(path.join(root, "a".repeat(5000)))).toBeNull();
  });
  it("attack: an existing file past PATH_MAX is not read as absent", () => {
    // Build a chain of 22 directories of 200 characters by relative steps.
    const seg = "d".repeat(200);
    execFileSync("python3", [
      "-c",
      `import os\nos.chdir(${JSON.stringify(root)})\nfor _ in range(22):\n  os.mkdir("${seg}"); os.chdir("${seg}")\nopen("f.txt","w").write("hi")`,
    ]);
    const deep = path.join(root, ...Array(22).fill(seg), "f.txt");
    expect(deep.length).toBeGreaterThan(4096);
    expect(() => entryOf(deep)).toThrow();
  });
});
