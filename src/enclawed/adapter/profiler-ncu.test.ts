// NVIDIA Nsight Compute (ncu) starts one program and profiles its kernels: read like perf, gdb
// and valgrind (contained-exec.ts profilerInner). Owner's openmc_gpu, 2026-12-02:
// `timeout 1200 /usr/local/cuda/bin/ncu --kernel-name regex:history_kernel ... transport_timing`.
import { describe, expect, it } from "vitest";
import { profilerInner } from "./contained-exec.js";

describe("ncu", () => {
  it("legit: the owner's profile of one kernel; a report file is a write of the line", () => {
    const r = profilerInner("ncu", [
      "--kernel-name",
      "regex:history_kernel",
      "--launch-count",
      "1",
      "--section",
      "SpeedOfLight",
      "--section",
      "WarpStateStats",
      "--section",
      "Occupancy",
      "../../../build-cuda-fma/bin/transport_timing",
      "1",
      "1",
      "20000",
    ]);
    expect(r).toEqual({
      ok: true,
      inner: ["../../../build-cuda-fma/bin/transport_timing", "1", "1", "20000"],
      writes: [],
      traces: false,
    });
    const o = profilerInner("ncu", ["-o", "prof/run1", "-f", "--set", "full", "--", "./a.out"]);
    expect(o).toEqual({
      ok: true,
      inner: ["./a.out"],
      writes: ["prof/run1.ncu-rep"],
      traces: false,
    });
    const eq = profilerInner("ncu", ["--export=r.ncu-rep", "--log-file=ncu.log", "./a.out"]);
    expect(eq && eq.ok && eq.writes).toEqual(["r.ncu-rep", "ncu.log"]);
  });

  it("attack: its own rule scripts, a configuration file, attaching, a remote host, or an option not read: refused", () => {
    for (const args of [
      ["--section-folder", "rules", "./a.out"],
      ["--section-folder-recursive", "rules", "./a.out"],
      ["--config-file", "on", "./a.out"],
      ["--config-file-path", "x", "./a.out"],
      ["--mode", "attach", "--hostname", "h"],
      ["--hostname", "h", "./a.out"],
      ["--port", "49152", "./a.out"],
      ["--unknown-option", "./a.out"],
      ["-o", "-", "./a.out"],
      ["--launch-count"],
      ["--kernel-name", "k"],
    ]) {
      const r = profilerInner("ncu", args);
      expect([args.join(" "), r?.ok]).toEqual([args.join(" "), false]);
    }
  });
});
