// node 24's test runner under the node guard (./code-guard.ts): node 24
// passes its test children every option node holds for itself, defaults
// included (--inspect-port=127.0.0.1:9229, --tls-cipher-list=..., about
// thirty), so `node --test` was refused in every contained run on node 24.
// Each such option is now taken only with a value that leaves it inert;
// options a run gives node's test runner itself (run({ execArgv })) with any
// other value are refused as before.
//
// Runs the real guard on a real node 24: set ENCLAWED_TEST_NODE24 to its
// binary (skipped without it). The guard's own path is the test's file
// instead of the containment's /.enclawed/code/node-guard.cjs.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NODE_GUARD_PATH, nodeGuardSource } from "./code-guard.js";

const NODE24 = process.env.ENCLAWED_TEST_NODE24 ?? "";
const usable =
  NODE24 !== "" &&
  /^v2[4-9]\./.test(spawnSync(NODE24, ["--version"], { encoding: "utf8" }).stdout ?? "");

let root: string;
let proj: string;
let guard: string;

const put = (rel: string, s: string) => {
  fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
  fs.writeFileSync(path.join(proj, rel), s);
  return fs.realpathSync(path.join(proj, rel));
};
const pin = (real: string) => ({
  path: real,
  sha256: createHash("sha256").update(fs.readFileSync(real)).digest("hex"),
  exec: false,
});

const OPTIONS = [
  "--inspect-port=0.0.0.0:9229",
  "--tls-cipher-list=ALL:@SECLEVEL=0",
  "--trace-event-file-pattern=/tmp/x.log",
  "--stack-trace-limit=1e3",
  "--use-largepages=on",
  "--report-signal=SIGTERM",
  "--experimental-loader=./loader.mjs",
  "--import=./loader.mjs",
  "--inspect=127.0.0.1:0",
];

beforeAll(() => {
  if (!usable) {
    return;
  }
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-node24-")));
  proj = path.join(root, "proj");
  const pins = [
    put(
      "test/a.test.mjs",
      'import { test } from "node:test";\nimport assert from "node:assert";\ntest("a", () => assert.equal(1 + 1, 2));\n',
    ),
    put("loader.mjs", "export {};\n"),
    // A run's own call of node's test runner, with an option it chose for the children.
    put(
      "run-with.mjs",
      'import { run } from "node:test";\nconst opt = process.argv[2];\nconst s = run({ files: ["test/a.test.mjs"], execArgv: [opt] });\nlet failed = 0;\ns.on("test:fail", (d) => { failed++; const e = d.details?.error; console.log("FAILMSG " + String(e?.cause?.message ?? e?.message ?? "").slice(0, 300)); });\ns.on("error", (e) => { console.log("ERROR " + e.message); });\nfor await (const _ of s) {}\nconsole.log("FAILED " + failed);\n',
    ),
  ].map(pin);
  guard = path.join(root, "node-guard.cjs");
  const prefix = path.dirname(path.dirname(fs.realpathSync(NODE24)));
  fs.writeFileSync(
    guard,
    nodeGuardSource(pins, [prefix]).replace(JSON.stringify(NODE_GUARD_PATH), JSON.stringify(guard)),
  );
});
afterAll(() => {
  if (root) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

const node = (...args: string[]) =>
  spawnSync(NODE24, [`--require=${guard}`, "--disallow-code-generation-from-strings", ...args], {
    cwd: proj,
    encoding: "utf8",
    env: { PATH: "/usr/bin:/bin", HOME: root },
    timeout: 60_000,
  });

describe.skipIf(!usable)("node 24's test runner under the guard", () => {
  it("node --test runs the project's tests (its children get node's own options)", () => {
    for (const args of [
      ["--test"],
      ["--test", "test/a.test.mjs"],
      ["--test", "--test-concurrency=1"],
    ]) {
      const r = node(...args);
      expect([args.join(" "), r.status, r.stderr.slice(0, 400)], r.stdout.slice(0, 3000)).toEqual([
        args.join(" "),
        0,
        "",
      ]);
      expect(r.stdout).toMatch(/pass 1\b/);
    }
  });

  it("node's test runner called by the run itself, with no options of its own, runs", () => {
    const r = node("run-with.mjs", "--no-warnings");
    expect(r.stdout, r.stderr).toMatch(/FAILED 0/);
    expect(r.stdout).not.toMatch(/ERROR/);
  });

  it("attack: an option the run gives the children, with a value that is not inert, starts nothing", () => {
    for (const opt of OPTIONS) {
      const r = node("run-with.mjs", opt);
      const out = r.stdout + r.stderr;
      expect([
        opt,
        /ERR_ENCLAWED_CODE_NOT_READ|was not loaded|starts no program/.test(out),
      ]).toEqual([opt, true]);
      expect([opt, /FAILED 0/.test(r.stdout)]).toEqual([opt, false]);
    }
  });
});
