// SIGTERM to the process that owns the device session always ends the session cleanly (no
// hidraw: the closers record what they were asked to do).
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it } from "vitest";

const HERE = new URL("./session-exit.ts", import.meta.url).pathname;
const base = fs.mkdtempSync(path.join(os.tmpdir(), "session-exit-"));
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

/** Start an owner stand-in, SIGTERM it once ready; what its closers saw, and how it ended. */
async function termOwner(opts: { closeMs: number; appHandler: boolean }) {
  const log = path.join(base, `log-${Math.random()}`);
  const code = `
    const fs = await import("node:fs");
    const { installSessionExit } = await import(${JSON.stringify(HERE)});
    const note = (s) => fs.appendFileSync(${JSON.stringify(log)}, s + "\\n");
    let closed = false;
    installSessionExit({
      closeAsync: () => new Promise((r) => setTimeout(() => { closed = true; note("async-acknowledged"); r(); }, ${opts.closeMs})),
      closeSync: () => { if (!closed) { closed = true; note("sync-sent"); } },
    }, 300);
    ${opts.appHandler ? `process.on("SIGTERM", () => { note("app-handler"); setTimeout(() => process.exit(3), 100); });` : ""}
    setInterval(() => {}, 1000);
    process.stdout.write("ready\\n");
  `;
  const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise<void>((r) => child.stdout.once("data", () => r()));
  const t0 = Date.now();
  child.kill("SIGTERM");
  const end = await new Promise<{ code: number | null; signal: string | null }>((r) =>
    child.once("exit", (code, signal) => r({ code, signal })),
  );
  const lines = fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n") : [];
  return { ...end, lines, ms: Date.now() - t0 };
}

it("SIGTERM, no handler of the app's: the close is acknowledged, then the process ends by SIGTERM", async () => {
  const r = await termOwner({ closeMs: 50, appHandler: false });
  expect(r.lines).toEqual(["async-acknowledged"]);
  expect(r.signal).toBe("SIGTERM");
}, 60_000);

it("SIGTERM with the app's own handler (which exits at once): the session is still closed", async () => {
  const r = await termOwner({ closeMs: 50, appHandler: true });
  expect(r.lines).toContain("async-acknowledged");
  expect(r.lines).toContain("app-handler");
  expect(r.code).toBe(3);
}, 60_000);

it("a device that does not acknowledge: the close is sent without waiting at the deadline, and the process still ends", async () => {
  const r = await termOwner({ closeMs: 60_000, appHandler: false });
  expect(r.lines).toEqual(["sync-sent"]);
  expect(r.signal).toBe("SIGTERM");
  expect(r.ms).toBeLessThan(10_000);
}, 60_000);
