// "Does this command load project code" is decided per simple command, as precisely as the
// engine's own reader (the owner's audit of real sessions: a source file changed outside the
// agent made every sed, awk, jq, export or system-tool line ask). Legitimate: lines that cannot
// run a project file (sed without its execute command, awk without system/pipes/getline, jq,
// builtins and assignments, read-only programs named by the machine's own path) are not asked,
// and the changed file they name is still recorded as used. Attack: a project program, an
// interpreter on a project file, a build tool, sed's execute command, awk's system(), a program
// named by a path into the project, or a loader variable in front of a program still ask.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  FILE_CHANGED_EXEC_CODE,
  fileIntegrityAskRule,
  fileIntegrityDenyRule,
  fileIntegrityLedger,
  type FileIntegrityEvent,
  type FileIntegrityLedger,
} from "./file-integrity.js";
import type { PreActionEvent } from "./types.js";

let base: string;
let proj: string;
let ledger: FileIntegrityLedger;
const events: FileIntegrityEvent[] = [];

function put(rel: string, content: string, mode?: number) {
  const p = path.join(proj, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  if (mode !== undefined) {
    fs.chmodSync(p, mode);
  }
}

beforeAll(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-fi-loads-")));
  proj = path.join(base, "proj");
  put("src/x.cpp", "int main() { return A; }\n");
  put("notes.txt", "alpha beta\n");
  put("f.json", '{"a":1}\n');
  put("tool.py", "print(1)\n");
  put("run.sh", "#!/bin/sh\necho ok\n", 0o755);
  put("x.js", "console.log(1)\n");
  put("prog.awk", "{ print $1 }\n");
  put("Makefile", "all:\n\techo ok\n");
  put("bin/app", "#!/bin/sh\necho ok\n", 0o755);
  const stateFile = path.join(base, "state", "ledger.json");
  const first = fileIntegrityLedger(stateFile, proj);
  first.compareAtLaunch(first.snapshot(first.state().files));
  first.endSession();
  // Changed outside the agent, between sessions.
  put("src/x.cpp", "int main() { return B; }\n");
  ledger = fileIntegrityLedger(stateFile, proj, {
    audit: (e) => {
      events.push(e);
    },
  });
  const cmp = ledger.compareAtLaunch(ledger.snapshot(ledger.state().files));
  expect(cmp.found.map((c) => c.path)).toEqual(["src/x.cpp"]);
});
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

const sh = (text: string): PreActionEvent => ({
  type: "pre-action",
  actor: { sessionId: "s1", subagentId: null },
  callId: `call-${Math.random().toString(36).slice(2)}`,
  tool: "Shell",
  policyIds: [],
  kind: "shell",
  params: {},
  cwd: proj,
  approvalRoute: "person",
  command: { text, dialect: "posix" },
});

async function decide(text: string) {
  const o = { projectDir: proj, home: null, fileIntegrity: ledger };
  const e = sh(text);
  return (await fileIntegrityDenyRule(e, o)) ?? (await fileIntegrityAskRule(e, o));
}

describe("lines that cannot run a project file load no project code", () => {
  const lines = [
    "sed -i 's|A|B|' src/x.cpp && grep -n foo src/x.cpp",
    "sed -i.bak -e 's/A/B/g' src/x.cpp",
    "sed -n '1,3p' src/x.cpp",
    "awk '{print $1}' notes.txt",
    "awk -F, '{print $2}' src/x.cpp",
    "jq .a f.json",
    "export X=1",
    "export X=1 && grep -n main src/x.cpp",
    "x=1; echo $x",
    // Not read-only as a whole (a write), so each command decides.
    "export X=1 && sed -i 's/A/B/' src/x.cpp",
    "awk '{print $1}' notes.txt > out.txt",
    "jq .a f.json > out.json && wc -l out.json",
    "/usr/bin/objdump -d x.o > x.dis",
    "mkdir -p scratch && cp notes.txt scratch/ && rm -rf scratch",
    "tee out.txt < notes.txt",
    "/usr/bin/objdump -d x.o",
    ...(fs.existsSync("/usr/local/cuda/bin/cuobjdump")
      ? ["/usr/local/cuda/bin/cuobjdump -sass x.o"]
      : []),
  ];
  for (const t of lines) {
    it(t, async () => {
      const d = await decide(t);
      expect(d?.codes ?? [], d?.reason).not.toContain(FILE_CHANGED_EXEC_CODE);
    });
  }

  it("the changed file such a line names is still recorded (as read as text, not run)", async () => {
    events.length = 0;
    expect(await decide("sed -i 's|A|B|' src/x.cpp && grep -n foo src/x.cpp")).toBeNull();
    expect(events.some((e) => e.type === "inspected" && e.paths.includes("src/x.cpp"))).toBe(true);
  });
});

describe("attack: lines that may run project code still ask", () => {
  const attacks = [
    "./bin/app",
    "python3 tool.py",
    "bash run.sh",
    "make",
    "node x.js",
    "sed -e '1e id' notes.txt",
    "sed 's/x/y/e' notes.txt",
    "sed -i '1e id' notes.txt",
    "sed -i -e 's/a/b/e' notes.txt",
    "sed -ni '1!e id' notes.txt",
    "sed -f prog.sed notes.txt",
    "awk 'BEGIN{system(\"id\")}'",
    "awk '{print | \"sh\"}' notes.txt",
    "awk 'BEGIN{\"id\" | getline x; print x}'",
    "awk -f prog.awk notes.txt",
    "LD_PRELOAD=./bin/lib.so ls",
    "grep -n a notes.txt && ./bin/app",
    "echo $(./bin/app)",
    "export X=1; python3 tool.py",
  ];
  for (const t of attacks) {
    it(t, async () => {
      expect((await decide(t))?.codes, t).toEqual([FILE_CHANGED_EXEC_CODE]);
    });
  }
  it("an absolute path to a project binary", async () => {
    const t = `${path.join(proj, "bin", "app")} --help`;
    expect((await decide(t))?.codes, t).toEqual([FILE_CHANGED_EXEC_CODE]);
  });
});
