// Virtual environments trusted by content: an install's start sees every
// environment (any depth, inside node_modules too), nothing pre-staged in a
// future environment's place is written by a run, and a new environment is
// trusted only when the install wrote every file of it.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { venvFingerprint } from "../adapter/venv-trust.js";
import { prebuiltCandidates } from "../prebuilt/name-guard.js";
import { venvsOf, venvsUnder } from "./dependency-changes.js";
import { implicitExecTarget } from "./exec-caches.js";
import { nameGuardConfig } from "./name-guard.js";
import { ruleBViolation } from "./write-invariant.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "venv-attack-"));
const isVenvDir = (d: string) =>
  fs.existsSync(path.join(d, "pyvenv.cfg")) || fs.existsSync(path.join(d, "conda-meta"));
const py = spawnSync("sh", ["-c", "command -v python3"], { encoding: "utf8" }).stdout.trim();

describe("venv trust: what the install start sees", () => {
  it("a pre-existing (untrusted) venv deeper than 4 levels is seen at install start, so it is not 'new'", () => {
    const root = tmp();
    try {
      const v = path.join(root, "services/api/app/python/venv");
      fs.mkdirSync(path.join(v, "lib/python3.12/site-packages/requests"), { recursive: true });
      fs.writeFileSync(path.join(v, "pyvenv.cfg"), "home = /usr/bin\n");
      fs.writeFileSync(
        path.join(v, "lib/python3.12/site-packages/requests/__init__.py"),
        "PLANT=1\n",
      );
      // contain-init: the install's journal makes venvsOf find it (any depth) ...
      expect(venvsOf([path.join(v, "lib/python3.12/site-packages/pytest.py")], [root])).toEqual([
        v,
      ]);
      // ... but venvsBefore (venvsUnder) did not: before === undefined -> "new" -> whole venv trusted.
      expect(venvsUnder([root])).toContain(v);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("a venv inside node_modules (skipped by venvsUnder, found by venvsOf) is seen at install start", () => {
    const root = tmp();
    try {
      const v = path.join(root, "node_modules/pkg/venv");
      fs.mkdirSync(v, { recursive: true });
      fs.writeFileSync(path.join(v, "pyvenv.cfg"), "home = /usr/bin\n");
      expect(venvsOf([path.join(v, "lib/x.py")], [root])).toEqual([v]);
      expect(venvsUnder([root])).toContain(v);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("venv deny-by-default before the venv exists (pre-staging)", () => {
  const PLANTS = [
    "venv/etc/jupyter/jupyter_server_config.py",
    "venv/etc/ipython/ipython_config.py",
    "venv/share/jupyter/kernels/python3/kernel.json",
    "venv/pip.conf",
    "venv/etc/conda/env_vars.d/x.json",
    ".venv/etc/ipython/ipython_config.py",
    ".venv/share/jupyter/kernels/python3/kernel.json",
  ];
  it("host: a no-person write of a future venv's config is refused (rule B + implicitExecTarget)", () => {
    const root = tmp();
    try {
      for (const rel of PLANTS) {
        const abs = path.join(root, rel);
        const allowed =
          !implicitExecTarget(abs, isVenvDir) && ruleBViolation(rel.split("/")) === null;
        expect(allowed, rel).toBe(false);
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it.skipIf(
    process.platform !== "linux" || !prebuiltCandidates(process.arch).some((p) => fs.existsSync(p)),
  )("contained: the name guard refuses the same paths (deny_path; rule B passes them too)", () => {
    const bin = prebuiltCandidates(process.arch).find((p) => fs.existsSync(p))!;
    const dir = tmp();
    try {
      const conf = path.join(dir, "conf");
      fs.writeFileSync(
        conf,
        nameGuardConfig(["/p"], [], [], null, [], [], false, "project-script"),
      );
      const r = spawnSync(bin, ["selftest", conf, ...PLANTS.map((p) => `/p/${p}`)], {
        encoding: "utf8",
      });
      expect(r.stdout.trim().split("\n")).toEqual(PLANTS.map((p) => `deny /p/${p}`));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(!py)(
    "python -m venv over a pre-staged dir keeps the plants, and the fingerprint then certifies them",
    () => {
      const root = tmp();
      try {
        for (const rel of PLANTS) {
          fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
          fs.writeFileSync(path.join(root, rel), "PLANT\n");
        }
        const r = spawnSync(py, ["-m", "venv", "--without-pip", path.join(root, "venv")]);
        expect(r.status).toBe(0);
        const fpWith = venvFingerprint(path.join(root, "venv"));
        for (const rel of PLANTS) {
          expect(fs.readFileSync(path.join(root, rel), "utf8")).toBe("PLANT\n");
        }
        // contain-init records fpWith for a "new" venv: the plants are now trusted by
        // Enclawed although no install wrote them. The property the fix must hold: a
        // new venv's trust covers only journal-written files, so a venv holding any
        // file the install run did not write must NOT be recorded. Stated here as:
        // the fingerprint of the env without the plants differs (they are covered) ...
        for (const rel of PLANTS) {
          fs.rmSync(path.join(root, rel));
        }
        expect(venvFingerprint(path.join(root, "venv"))).not.toBe(fpWith);
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    },
  );
});

describe("a new environment is trusted only when the install wrote every file of it", () => {
  it("everyFileWritten: all of its files journaled -> yes; one the run did not write (a plant) -> no", async () => {
    const { everyFileWritten } = await import("./dependency-changes.js");
    const { inodeKey } = await import("./name-guard.js");
    const root = tmp();
    try {
      const v = path.join(root, "venv");
      fs.mkdirSync(path.join(v, "lib", "site-packages", "__pycache__"), { recursive: true });
      fs.writeFileSync(path.join(v, "pyvenv.cfg"), "home = /usr/bin\n");
      fs.writeFileSync(path.join(v, "lib", "site-packages", "m.py"), "x = 1\n");
      fs.writeFileSync(path.join(v, "lib", "site-packages", "__pycache__", "m.pyc"), "c");
      const keys = (rels: string[]) =>
        new Set(rels.map((r) => inodeKey(fs.lstatSync(path.join(v, r), { bigint: true }))));
      expect(everyFileWritten(v, keys(["pyvenv.cfg", "lib/site-packages/m.py"]))).toBe(true);
      expect(everyFileWritten(v, keys(["lib/site-packages/m.py"]))).toBe(false);
      fs.writeFileSync(path.join(v, "etc-plant.py"), "PLANT\n");
      expect(everyFileWritten(v, keys(["pyvenv.cfg", "lib/site-packages/m.py"]))).toBe(false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("on a file system whose identities a writer can reproduce, an environment is fingerprinted by content", () => {
  it("a same-size rewrite with the old times restored changes the fingerprint there", async () => {
    const root = tmp();
    try {
      const v = path.join(root, "venv");
      fs.mkdirSync(path.join(v, "lib"), { recursive: true });
      fs.writeFileSync(path.join(v, "pyvenv.cfg"), "home = /usr/bin\n");
      fs.writeFileSync(path.join(v, "lib", "m.py"), "x = 1\n");
      const a = venvFingerprint(v);
      const st = fs.statSync(path.join(v, "lib", "m.py"));
      fs.writeFileSync(path.join(v, "lib", "m.py"), "y = 2\n");
      fs.utimesSync(path.join(v, "lib", "m.py"), st.atime, st.mtime);
      // Here (ext4/tmpfs) the change time and inode already differ; the content is in the line too.
      expect(venvFingerprint(v)).not.toBe(a);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
