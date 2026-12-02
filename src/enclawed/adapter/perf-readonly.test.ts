// perf's analysis subcommands read a recorded profile and print: read-only.
// Recording, an output file, an interactive front end, a script run by perf
// script, a program named for annotate and outside symbol sources are not.
import { describe, expect, it } from "vitest";
import { classifyArgv, classifyCompound } from "./shell-readonly.js";

const ro = (s: string) =>
  classifyArgv(s.match(/"[^"]*"|\S+/g)!.map((w) => w.replace(/^"|"$/g, ""))).readOnly;

describe("perf analysis is read-only", () => {
  it("report, annotate, script, diff, evlist, buildid-list printing", () => {
    for (const s of [
      "perf report -i perf-v4.data --stdio --no-children --sort symbol",
      "perf report --stdio",
      "perf report --input=perf.data --stdio -n --percent-limit 1",
      'perf annotate -i perf-v4.data --stdio -s "openmc::Material::calculate_neutron_xs(openmc::Particle&) const"',
      "perf annotate --stdio -i perf.data main",
      "perf script -i perf.data -F comm,ip,sym",
      "perf diff perf.old perf.data",
      "perf evlist -i perf.data",
      "perf buildid-list -i perf.data",
    ]) {
      expect(ro(s), s).toBe(true);
    }
  });

  it("recording, output, a front end, scripts, named programs and symbol sources are not", () => {
    for (const s of [
      "perf record -a -o x.data",
      "perf record -p 1",
      "perf stat -- ./a.out",
      "perf top",
      "perf report",
      "perf report -i perf.data",
      "perf report --tui",
      "perf report --stdio -o out.txt",
      "perf report --stdio --output=out.txt",
      "perf annotate -i perf.data",
      "perf annotate --stdio --objdump=/tmp/x",
      "perf annotate --stdio --addr2line=/tmp/x",
      "perf report --stdio --symfs=/",
      "perf report --stdio -k /tmp/vmlinux",
      "perf script -s x.py",
      "perf script --gen-script python",
      "perf script -g python",
      "perf trace ls",
      "perf report --stdio extra",
    ]) {
      expect(ro(s), s).toBe(false);
    }
  });

  it("the owner's annotate line is read-only as a whole", () => {
    const line = `perf annotate -i perf-v4.data --stdio -s "openmc::Material::calculate_neutron_xs(openmc::Particle&) const" 2>/dev/null | grep -E "^ +[0-9]+\\.[0-9]+" | sort -rn | head -14; echo ====; perf annotate -i perf-v4.data --stdio -s "openmc::Material::calculate_neutron_xs(openmc::Particle&) const" 2>/dev/null | grep -B3 -A3 vdiv | head -20`;
    expect(classifyCompound(line, { cwd: "/w/p", home: "/w/h" }).readOnly).toBe(true);
  });
});
