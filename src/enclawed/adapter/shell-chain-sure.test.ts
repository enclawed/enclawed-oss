// A variable set in an && chain after items that cannot fail (an assignment
// alone, `export NAME=VALUE`) is always set: its value holds after the chain
// ends, so `export X=... && S=<dir> && run > $S/log; grep ... $S/log` reads
// $S as that directory. After an item that can fail (cd, a program, a
// redirection), its value after the chain stays unknown.
import { describe, expect, it } from "vitest";
import { parseCompound, type SimpleCommand } from "./shell-compound.js";

const S = "/run/user/1000/enclawed-code-tmp-x/claude-1000/-home-u-openmc-gpu/sess/scratchpad";
const parse = (l: string) =>
  parseCompound(
    l,
    { cwd: "/home/u/openmc_gpu", home: "/home/u", env: { PATH: "/usr/bin:/bin" } },
    { fileRedirects: true },
  );
const args = (cs: readonly SimpleCommand[]) => cs.flatMap((c) => c.argv);

describe("a variable an && chain always sets", () => {
  it("the owner's lines read $S as the scratchpad after the chain", () => {
    for (const l of [
      `export OPENMC_CROSS_SECTIONS=~/nuclear_data/nndc_hdf5/cross_sections.xml && S=${S} && timeout 1500 ~/venvs/openmc-gpu/bin/python tools/bench/transport_check.py --n 10 2>&1 | grep -v "WARNING\\|k-effective\\|Leakage" > $S/m2_full2.txt; grep -E "^===|^CPU|^GPU|max \\|z\\||analog" $S/m2_full2.txt; grep -B30 "max |z|" $S/m2_full2.txt | awk '$NF+0>2.0 || $NF+0<-2.0' | grep -v "^GPU"`,
      `S=${S} && timeout 2400 ~/venvs/openmc-gpu/bin/python tools/bench/scatter_diag.py --nuclide H1 > $S/scatter2.txt; tail -1 $S/scatter2.txt; grep -- "<--" $S/scatter2.txt; awk 'NF>=9 && $2+0>0 {n++; e+=$(NF-4)} END {print n, e}' $S/scatter2.txt`,
    ]) {
      const p = parse(l);
      expect(p.ok, p.ok ? "" : `${p.code}: ${p.detail}`).toBe(true);
      if (p.ok) {
        expect(args(p.commands).filter((a) => a.startsWith(S)).length).toBeGreaterThanOrEqual(2);
      }
    }
  });
  it("attack: after an item that can fail, the value after the chain is not known", () => {
    for (const l of [
      "cd /nonexistent && S=/etc; cat $S/passwd",
      "false && S=/etc; cat $S/passwd",
      "export X=1 && test -d /x && S=/etc; cat $S/passwd",
      "export X=$(id) && S=/etc; cat $S/passwd",
      "export X=1 > /tmp/f && S=/etc; cat $S/passwd",
      "true || S=/etc; cat $S/passwd",
    ]) {
      const p = parse(l);
      expect(p.ok && args(p.commands).includes("/etc/passwd"), l).toBe(false);
    }
  });
});
