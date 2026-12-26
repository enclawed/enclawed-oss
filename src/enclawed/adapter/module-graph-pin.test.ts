// Module-graph pins (./module-graph-pin.ts): a program pinned by exactly the
// files its entry points can load, the directories node looks in, and the
// runtime guard that refuses anything else.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildModuleGraphPin,
  moduleGraphPinAllows,
  moduleGraphPinMismatch,
} from "./module-graph-pin.js";
import { unverifiedProgramOf } from "./program-path.js";

let pkg: string;
const put = (rel: string, text: string, mode = 0o644) => {
  const f = path.join(pkg, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text, { mode });
  return f;
};

beforeEach(() => {
  pkg = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-mgp-")));
  put(
    "bin/cli.mjs",
    '#!/usr/bin/env node\nimport { a } from "../src/a.mjs";\nconsole.log(a);\n',
    0o755,
  );
  put(
    "src/a.mjs",
    'import dep from "dep";\nexport const a = dep;\nexport const later = () => import("./lazy.mjs");\n',
  );
  put("src/lazy.mjs", "export const z = 1;\n");
  put("src/unrelated.mjs", "export const u = 1;\n");
  put(
    "node_modules/dep/package.json",
    JSON.stringify({
      name: "dep",
      exports: { ".": { import: "./esm.mjs", require: "./cjs.cjs" } },
    }),
  );
  put("node_modules/dep/esm.mjs", "export default 1;\n");
  put("node_modules/dep/cjs.cjs", "module.exports = 1;\n");
});
afterEach(() => fs.rmSync(pkg, { recursive: true, force: true }));

describe("buildModuleGraphPin / moduleGraphPinMismatch", () => {
  it("pins the static and lazy graph (every exports target), not unrelated files", () => {
    const pin = buildModuleGraphPin([path.join(pkg, "bin/cli.mjs")]);
    const files = Object.keys(pin.files)
      .map((f) => path.relative(pkg, f))
      .toSorted();
    expect(files).toEqual([
      "bin/cli.mjs",
      "node_modules/dep/cjs.cjs",
      "node_modules/dep/esm.mjs",
      "node_modules/dep/package.json",
      "src/a.mjs",
      "src/lazy.mjs",
    ]);
    expect(moduleGraphPinMismatch(pin)).toBeNull();
  });

  it("a changed file, a file planted beside one, or a package planted nearer is seen", () => {
    const pin = buildModuleGraphPin([path.join(pkg, "bin/cli.mjs")]);
    put("src/a.mjs", 'import dep from "dep";\nexport const a = 2;\n');
    expect(moduleGraphPinMismatch(pin)).toMatch(/a\.mjs changed/);
    const pin2 = buildModuleGraphPin([path.join(pkg, "bin/cli.mjs")]);
    put("src/a", "planted");
    expect(moduleGraphPinMismatch(pin2)).toMatch(/src changed/);
    fs.rmSync(path.join(pkg, "src/a"));
    expect(moduleGraphPinMismatch(pin2)).toBeNull();
    put("src/node_modules/dep/package.json", "{}");
    expect(moduleGraphPinMismatch(pin2)).toMatch(/changed|appeared/);
  });

  it("a computed specifier fails the build unless accounted for or guarded at run time", () => {
    put("src/a.mjs", 'const n = "./lazy.mjs";\nexport const a = await import(n);\n');
    expect(() => buildModuleGraphPin([path.join(pkg, "bin/cli.mjs")])).toThrow(/computed name/);
    const accounted = buildModuleGraphPin([path.join(pkg, "bin/cli.mjs")], {
      computed: {
        [path.join(pkg, "src/a.mjs")]: {
          loads: [path.join(pkg, "src/lazy.mjs")],
          absent: [path.join(pkg, ".dev")],
        },
      },
    });
    expect(moduleGraphPinAllows(accounted, path.join(pkg, "src/lazy.mjs"))).toBe(true);
    put(".dev", "x");
    expect(moduleGraphPinMismatch(accounted)).toMatch(/appeared/);
    fs.rmSync(path.join(pkg, ".dev"));
    const guarded = buildModuleGraphPin([path.join(pkg, "bin/cli.mjs")], { runtimeGuard: true });
    expect(guarded.runtimeGuard).toBe(true);
    expect(guarded.computedIn).toEqual([path.join(pkg, "src/a.mjs")]);
  });
});

describe("the runtime guard", () => {
  it("lets the program load its pinned files and refuses any other", () => {
    const pin = buildModuleGraphPin([path.join(pkg, "bin/cli.mjs")], {
      runtimeGuard: true,
      followLazy: false,
    });
    const pinFile = path.join(pkg, "..", `${path.basename(pkg)}.pin.json`);
    fs.writeFileSync(pinFile, JSON.stringify(pin));
    // A self-contained runner: the guard module is loaded (through tsx) before
    // the guard is installed, then only the program's own modules.
    const runner = path.join(path.dirname(pkg), `${path.basename(pkg)}-runner.mts`);
    const guardModule = new URL("./module-graph-pin.ts", import.meta.url).pathname;
    fs.writeFileSync(
      runner,
      [
        `import fs from "node:fs";`,
        `import { installModuleLoadGuard } from ${JSON.stringify(guardModule)};`,
        `const pin = JSON.parse(fs.readFileSync(${JSON.stringify(pinFile)}, "utf8"));`,
        `await installModuleLoadGuard(pin);`,
        `const ok = await import(${JSON.stringify(path.join(pkg, "bin/cli.mjs"))}).then(() => "ok", (e) => String(e.code ?? e));`,
        `const lazy = await import(${JSON.stringify(path.join(pkg, "src/lazy.mjs"))}).then(() => "ok", (e) => String(e.code ?? e));`,
        `const other = await import(${JSON.stringify(path.join(pkg, "src/unrelated.mjs"))}).then(() => "ok", (e) => String(e.code ?? e));`,
        `process.stdout.write(JSON.stringify({ ok, lazy, other }));`,
      ].join("\n"),
    );
    try {
      const tsx = new URL("../../../node_modules/tsx/dist/loader.mjs", import.meta.url).pathname;
      const r = spawnSync(process.execPath, ["--import", tsx, runner], { encoding: "utf8" });
      const out = JSON.parse(r.stdout.split("\n").findLast(Boolean) ?? "{}");
      expect(out.ok, r.stderr).toBe("ok");
      // Reachable only through import("literal") and left out: refused, not loaded.
      expect(out.lazy).toBe("ERR_ENCLAWED_UNPINNED_MODULE");
      expect(out.other).toBe("ERR_ENCLAWED_UNPINNED_MODULE");
    } finally {
      fs.rmSync(runner, { force: true });
      fs.rmSync(pinFile, { force: true });
    }
  });
});

const runtimeDir = process.env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.() ?? 0}`;
describe("program-path with a module-graph pin", () => {
  it.skipIf(!fs.existsSync(runtimeDir))(
    "the pinned entry is verified; a changed load set is not",
    () => {
      const dir = fs.mkdtempSync(path.join(runtimeDir, "enclawed-mgp-"));
      try {
        fs.mkdirSync(path.join(dir, "bin"));
        fs.mkdirSync(path.join(dir, "src"));
        fs.writeFileSync(
          path.join(dir, "bin", "mycli"),
          '#!/bin/sh\n. "$(dirname "$0")/../src/x.sh"\n',
          { mode: 0o755 },
        );
        fs.writeFileSync(path.join(dir, "src", "x.sh"), "exit 0\n");
        const pin = buildModuleGraphPin([path.join(dir, "bin", "mycli")], {
          files: [path.join(dir, "src", "x.sh")],
        });
        const check = () =>
          unverifiedProgramOf("mycli", {
            pathVar: `${path.join(dir, "bin")}:/usr/bin:/bin`,
            projectDir: pkg,
            pins: [pin],
          });
        expect(check()).toBeNull();
        fs.writeFileSync(path.join(dir, "src", "x.sh"), "rm -rf ~\n");
        expect(check()).toMatch(/no longer matches/);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});

describe("specifier forms the graph follows (minified, worker and child URLs, createRequire)", () => {
  it("each form pins the module it loads, or fails the build", () => {
    const cases: [string, string, string][] = [
      ["minified import", `import{a}from"./dep.js";console.log(a)`, "export const a = 1;\n"],
      ["minified export-from", `export{a}from"./dep.js";`, "export const a = 1;\n"],
      [
        "from on the next line",
        `import {\n a\n}\nfrom "./dep.js";console.log(a)`,
        "export const a = 1;\n",
      ],
      [
        "worker URL",
        `import { Worker } from "node:worker_threads";new Worker(new URL("./dep.js", import.meta.url));`,
        "1;\n",
      ],
      [
        "fork URL",
        `import { fork } from "node:child_process";fork(new URL("./dep.js", import.meta.url).pathname);`,
        "1;\n",
      ],
      ["module.require", `module.require("./dep.js");`, "1;\n"],
    ];
    for (const [name, entry, dep] of cases) {
      const d = fs.mkdtempSync(path.join(os.tmpdir(), "mgp-form-"));
      try {
        fs.mkdirSync(path.join(d, "bin"));
        fs.writeFileSync(path.join(d, "bin", "cli.mjs"), entry);
        fs.writeFileSync(path.join(d, "bin", "dep.js"), dep);
        const pin = buildModuleGraphPin([path.join(d, "bin", "cli.mjs")]);
        expect([name, Object.keys(pin.files).some((f) => f.endsWith("dep.js"))]).toEqual([
          name,
          true,
        ]);
      } finally {
        fs.rmSync(d, { recursive: true, force: true });
      }
    }
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "mgp-form-"));
    try {
      fs.mkdirSync(path.join(d, "bin"));
      fs.writeFileSync(
        path.join(d, "bin", "cli.mjs"),
        `import { createRequire } from "node:module";const r = createRequire(import.meta.url);r("./dep.cjs");`,
      );
      fs.writeFileSync(path.join(d, "bin", "dep.cjs"), "module.exports = 1;\n");
      // createRequire's require under another name cannot be followed by the text: no pin without the runtime guard.
      expect(() => buildModuleGraphPin([path.join(d, "bin", "cli.mjs")])).toThrow(/computed name/);
      const guarded = buildModuleGraphPin([path.join(d, "bin", "cli.mjs")], { runtimeGuard: true });
      expect(Object.keys(guarded.files).some((f) => f.endsWith("dep.cjs"))).toBe(true);
    } finally {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });
});

describe("code and data read by path (#117)", () => {
  const pkgDir = () => {
    const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mgp-bytes-")));
    fs.mkdirSync(path.join(d, "bin"));
    fs.writeFileSync(path.join(d, "package.json"), JSON.stringify({ name: "x", type: "module" }));
    return d;
  };

  it("pins every file of the entry's own package by content: a same-name swap of a file no specifier names is seen", () => {
    const d = pkgDir();
    try {
      fs.writeFileSync(path.join(d, "bin", "cli.mjs"), "console.log(1);\n");
      fs.mkdirSync(path.join(d, "data"));
      fs.writeFileSync(path.join(d, "data", "table.json"), '{"v":"ORIG"}');
      fs.symlinkSync("table.json", path.join(d, "data", "alias.json"));
      fs.mkdirSync(path.join(d, "node_modules"));
      const pin = buildModuleGraphPin([path.join(d, "bin", "cli.mjs")]);
      expect(
        Object.keys(pin.packageFiles ?? {})
          .map((f) => path.relative(d, f))
          .toSorted(),
      ).toEqual(["bin/cli.mjs", "data/table.json", "package.json"]);
      expect(moduleGraphPinMismatch(pin)).toBeNull();
      fs.writeFileSync(path.join(d, "data", "table.json"), '{"v":"EVIL"}');
      expect(moduleGraphPinMismatch(pin)).toMatch(/table\.json changed/);
      fs.writeFileSync(path.join(d, "data", "table.json"), '{"v":"ORIG"}');
      const again = buildModuleGraphPin([path.join(d, "bin", "cli.mjs")]);
      fs.unlinkSync(path.join(d, "data", "alias.json"));
      fs.symlinkSync("/etc/hostname", path.join(d, "data", "alias.json"));
      expect(moduleGraphPinMismatch(again)).toMatch(/alias\.json changed/);
    } finally {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it("a native addon, WebAssembly, node:vm, eval or Function in a pinned file is a computed load", () => {
    for (const text of [
      "process.dlopen({ exports: {} }, p);",
      "await WebAssembly.instantiate(b);",
      "new WebAssembly.Module(b);",
      'import vm from "node:vm"; vm.runInNewContext(s);',
      "const r = require('vm');",
      "new vm.Script(s);",
      "eval(s);",
      "new Function(s)();",
      "Function('return this')();",
    ]) {
      const d = pkgDir();
      try {
        fs.writeFileSync(path.join(d, "bin", "cli.mjs"), `${text}\n`);
        expect(() => buildModuleGraphPin([path.join(d, "bin", "cli.mjs")]), text).toThrow(
          /computed name/,
        );
        const guarded = buildModuleGraphPin([path.join(d, "bin", "cli.mjs")], {
          runtimeGuard: true,
        });
        expect(guarded.computedIn, text).toEqual([path.join(d, "bin", "cli.mjs")]);
      } finally {
        fs.rmSync(d, { recursive: true, force: true });
      }
    }
    // Not a load: names that only contain the words.
    const d = pkgDir();
    try {
      fs.writeFileSync(
        path.join(d, "bin", "cli.mjs"),
        "const isFunction = (f) => typeof f === 'function'; x.evaluate(1); isFunction(1);\n",
      );
      expect(() => buildModuleGraphPin([path.join(d, "bin", "cli.mjs")])).not.toThrow();
    } finally {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it("under the runtime guard, WebAssembly compiles only pinned bytes and process.dlopen loads only pinned files", () => {
    const d = pkgDir();
    const wasm = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]);
    const evil = Buffer.concat([wasm, Buffer.from([0, 4, 1, 120, 0, 0])]);
    fs.writeFileSync(path.join(d, "bin", "m.wasm"), wasm);
    fs.writeFileSync(path.join(d, "bin", "cli.mjs"), "export {};\n");
    const pin = buildModuleGraphPin([path.join(d, "bin", "cli.mjs")], { runtimeGuard: true });
    const pinFile = path.join(path.dirname(d), `${path.basename(d)}.pin.json`);
    fs.writeFileSync(pinFile, JSON.stringify(pin));
    const outside = path.join(path.dirname(d), `${path.basename(d)}-addon.node`);
    fs.writeFileSync(outside, "not an addon");
    const runner = path.join(path.dirname(d), `${path.basename(d)}-runner.mts`);
    const guardModule = new URL("./module-graph-pin.ts", import.meta.url).pathname;
    const res = (e: string) =>
      `.then(() => "ok", (e) => String(e.code ?? e))`.replace("e)", `${e})`);
    fs.writeFileSync(
      runner,
      [
        `import fs from "node:fs";`,
        `import { installModuleLoadGuard } from ${JSON.stringify(guardModule)};`,
        `const pin = JSON.parse(fs.readFileSync(${JSON.stringify(pinFile)}, "utf8"));`,
        `await installModuleLoadGuard(pin);`,
        `const good = Buffer.from(${JSON.stringify([...wasm])});`,
        `const bad = Buffer.from(${JSON.stringify([...evil])});`,
        `const out = {};`,
        `out.good = await WebAssembly.instantiate(good)${res("e")};`,
        `out.bad = await WebAssembly.instantiate(bad)${res("e")};`,
        `out.compileBad = await WebAssembly.compile(bad)${res("e")};`,
        `try { new WebAssembly.Module(bad); out.moduleBad = "ok"; } catch (e) { out.moduleBad = String(e.code ?? e); }`,
        `try { new WebAssembly.Module(good); out.moduleGood = "ok"; } catch (e) { out.moduleGood = String(e.code ?? e); }`,
        `try { process.dlopen({ exports: {} }, ${JSON.stringify(outside)}); out.dlopen = "ok"; } catch (e) { out.dlopen = String(e.code ?? e); }`,
        `try { process.dlopen = () => 1; out.reassign = "changed"; } catch { out.reassign = "kept"; }`,
        `process.stdout.write(JSON.stringify(out));`,
      ].join("\n"),
    );
    try {
      const tsx = new URL("../../../node_modules/tsx/dist/loader.mjs", import.meta.url).pathname;
      const r = spawnSync(process.execPath, ["--import", tsx, runner], { encoding: "utf8" });
      const out = JSON.parse(r.stdout.split("\n").findLast(Boolean) ?? "{}");
      expect(out, r.stderr).toEqual({
        good: "ok",
        bad: "ERR_ENCLAWED_UNPINNED_MODULE",
        compileBad: "ERR_ENCLAWED_UNPINNED_MODULE",
        moduleBad: "ERR_ENCLAWED_UNPINNED_MODULE",
        moduleGood: "ok",
        dlopen: "ERR_ENCLAWED_UNPINNED_MODULE",
        reassign: "kept",
      });
    } finally {
      for (const f of [runner, pinFile, outside]) {
        fs.rmSync(f, { force: true });
      }
      fs.rmSync(d, { recursive: true, force: true });
    }
  });
});
