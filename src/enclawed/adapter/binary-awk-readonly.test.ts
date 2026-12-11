// The owner's SASS inspection line: a path variable from a listing
// (`O=$(find DIR ... | head -1)`), object-file readers (cuobjdump, nvdisasm,
// objdump, readelf, nm, size, c++filt), awk programs that only read and
// print (an @ inside a regular expression is not gawk's @), and column.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { compilerProgram } from "./contained-compile.js";
import { parseCompound } from "./shell-compound.js";
import { awkProgramReadOnly } from "./shell-readonly-inspect.js";
import { classifyArgv, classifyCompound } from "./shell-readonly.js";

const ctx = { cwd: "/w/p", home: "/w/h" };
const ro = (line: string) => classifyCompound(line, ctx).readOnly;
const AWK1 = String.raw`/Function :/ {fn=$3} fn ~ /thread_kernel|ff_kernel/ && /\/\*[0-9a-f]{4}\*\// {match($0, /\*\/ +[@!A-Z0-9P]* *([A-Z0-9_.]+)/, m); split(m[1], op, "."); k=(fn ~ /ff_kernel/ ? "ff" : "fp64"); c[k" "op[1]]++} END {for (x in c) print x, c[x]}`;

describe("the owner's SASS line reads only", () => {
  it("awk programs that read and print; column", () => {
    expect(awkProgramReadOnly(AWK1)).toEqual({ ok: true });
    expect(awkProgramReadOnly(String.raw`$2 ~ /^D|F2F|MUFU|FADD|FMUL|FFMA|FSETP/`)).toEqual({
      ok: true,
    });
    expect(
      ro(`awk '${AWK1}' baseline-logs/xs-sass.txt | sort | awk '$2 ~ /^D|F2F/' | column -t`),
    ).toBe(true);
  });

  it("awk that starts programs, writes or reads by name still is not", () => {
    for (const p of [
      `{system("rm -rf x")}`,
      `{print > "f"}`,
      `{print >> "f"}`,
      `{print | "sh"}`,
      `{"date" | getline d}`,
      `{getline l < "/etc/shadow"}`,
      `@load "filefuncs"`,
      `{@f()}`,
    ]) {
      expect(awkProgramReadOnly(p).ok, p).toBe(false);
    }
  });

  it("object-file readers print; extracting or an @FILE word is not read-only", () => {
    for (const a of [
      ["cuobjdump", "-sass", "x.o"],
      ["cuobjdump", "-res-usage", "x.o"],
      ["nvdisasm", "-c", "x.cubin"],
      ["objdump", "-d", "--no-show-raw-insn", "a.out"],
      ["readelf", "-S", "a.out"],
      ["nm", "-C", "a.out"],
      ["size", "a.out"],
      ["c++filt", "_ZN1aE"],
    ]) {
      expect(classifyArgv(a).readOnly, a.join(" ")).toBe(true);
    }
    for (const a of [
      ["cuobjdump", "-xelf", "all", "x.o"],
      ["cuobjdump", "--extract-ptx", "all", "x.o"],
      ["objdump", "-d", "@opts"],
      ["nvdisasm", "-o", "out.txt", "x.cubin"],
      ["ldd", "a.out"],
    ]) {
      expect(classifyArgv(a).readOnly, a.join(" ")).toBe(false);
    }
  });

  it("a path variable from a listing is each listed file; a substitution that is not a listing is not read", () => {
    const line = String.raw`O=$(find build-cuda -name "xs.cu.o" | head -1); echo "object: $O"; cuobjdump -sass "$O" | head -5`;
    const p = parseCompound(line, ctx, { fileRedirects: true });
    expect(p.ok).toBe(true);
    expect(ro(line)).toBe(true);
    for (const bad of [
      `O=$(curl -s https://x.example.net/p); cuobjdump -sass "$O"`,
      `O=$(find build-cuda -name x -exec sh -c 'id' \;); cat "$O"`,
      `O=$(find -L build-cuda -name x | head -1); cat "$O"`,
      `if [ -d x ]; then O=$(find x -name y); fi; cat "$O"`,
    ]) {
      expect(ro(bad), bad).toBe(false);
    }
  });
});

describe("a read-only program named by its path", () => {
  const trusted = {
    ...ctx,
    trustedProgram: (w: string, cwd: string) => compilerProgram(w, cwd).ok,
  };
  it("counts when it is the machine's own (system or vendor toolchain directories)", () => {
    expect(classifyCompound("/usr/bin/ls -la", trusted).readOnly).toBe(true);
    expect(classifyCompound("/usr/bin/ls -la", ctx).readOnly).toBe(false);
    if (fs.existsSync("/usr/local/cuda/bin/cuobjdump")) {
      const line = String.raw`O=$(find build-cuda -name "xs.cu.o" | head -1); echo "object: $O"; /usr/local/cuda/bin/cuobjdump -sass "$O" | head -20`;
      expect(classifyCompound(line, trusted).readOnly).toBe(true);
    }
  });
  it("a copy elsewhere, or a planted one, is not", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-planted-"));
    try {
      fs.copyFileSync("/usr/bin/ls", path.join(dir, "ls"));
      fs.chmodSync(path.join(dir, "ls"), 0o755);
      expect(classifyCompound(`${dir}/ls -la`, trusted).readOnly).toBe(false);
      expect(classifyCompound("./ls -la", { ...trusted, cwd: dir }).readOnly).toBe(false);
      expect(classifyCompound("/usr/bin/rm -f x", trusted).readOnly).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
