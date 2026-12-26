// The hardware root's heartbeat runs ahead of what the agent causes: a process lowered for
// agent work hands nice >= AGENT_NICE to every descendant, and a CPU hog started that way on
// every core leaves this (nice 0) process's timer lag far under the heartbeat's answer budget.
import { spawn, spawnSync } from "node:child_process";
import os from "node:os";
import { expect, it } from "vitest";
import { AGENT_NICE, raiseForDeviceWork } from "./process-priority.js";

const HERE = new URL("./process-priority.ts", import.meta.url).pathname;
const TSX = ["--import", "tsx"];

/** The niceness field (19th) of /proc/<pid>/stat. */
const niceOf = (stat: string) => Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[16]);

it("a process lowered for agent work: its children and their children report nice >= AGENT_NICE", () => {
  const r = spawnSync(
    process.execPath,
    [
      ...TSX,
      "-e",
      `const m = await import(${JSON.stringify(HERE)}); m.lowerForAgentWork();
       const { execFileSync } = await import("node:child_process");
       process.stdout.write(execFileSync("/bin/sh", ["-c", "cat /proc/self/stat; sh -c 'cat /proc/self/stat'"]).toString());`,
    ],
    { encoding: "utf8", timeout: 60_000 },
  );
  const lines = r.stdout.trim().split("\n");
  expect(lines.length, r.stderr).toBe(2);
  for (const l of lines) {
    expect(niceOf(l)).toBeGreaterThanOrEqual(AGENT_NICE);
  }
});

it("raising the device owner never fails and never lowers it", () => {
  const before = os.getPriority();
  expect(raiseForDeviceWork()).toBeLessThanOrEqual(before);
});

it("under a CPU hog on every core started as agent work, this process's timer lag stays under the 1500 ms budget", async () => {
  const n = os.availableParallelism();
  const hogs = Array.from({ length: n }, () =>
    spawn(
      process.execPath,
      [
        ...TSX,
        "-e",
        `const m = await import(${JSON.stringify(HERE)}); m.lowerForAgentWork();
         const end = Date.now() + 4000; while (Date.now() < end) {}`,
      ],
      { stdio: "ignore" },
    ),
  );
  try {
    // Let the hogs start (tsx import), then measure for 3 s.
    await new Promise((r) => setTimeout(r, 1_500));
    let last = performance.now();
    let worst = 0;
    await new Promise<void>((resolve) => {
      const t = setInterval(() => {
        const now = performance.now();
        worst = Math.max(worst, now - last - 100);
        last = now;
      }, 100);
      setTimeout(() => {
        clearInterval(t);
        resolve();
      }, 3_000);
    });
    expect(worst).toBeLessThan(1_500);
  } finally {
    for (const h of hogs) {
      h.kill("SIGKILL");
    }
  }
}, 60_000);
