// The traps where binding is slow (WSL 2 with networkingMode=mirrored: every bind() is
// intercepted, ~10 ms each, serialized): real listeners only on TRAP_ESSENTIAL, every other
// trap port refused and counted by nftables in the cage's own network namespace
// (./cage-init.ts, countWithoutListening). White-box: the counting must not lose an attempt,
// must not be undone from inside, and must leave a sandbox's own loopback servers alone.

import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { containmentSupport } from "../containment/host.js";
import {
  fakeHome,
  planContext,
  runContainedScript,
  tempTree,
} from "../containment/test-helpers.js";
import { TRAP_ESSENTIAL, trapPortList, trapSetElements } from "./cage-init.js";

describe("trap set parsing", () => {
  it("reads both element shapes nft prints, and nothing else", () => {
    const plain = JSON.stringify({
      nftables: [{ metainfo: {} }, { set: { elem: [{ concat: ["198.18.0.2", "tcp", 1000] }] } }],
    });
    const timed = JSON.stringify({
      nftables: [
        { set: { elem: [{ elem: { val: { concat: ["::1", "udp", 7000] }, expires: 1 } }] } },
      ],
    });
    expect(trapSetElements(plain)).toEqual([["198.18.0.2", "tcp", 1000]]);
    expect(trapSetElements(timed)).toEqual([["::1", "udp", 7000]]);
    expect(trapSetElements("not json")).toEqual([]);
    expect(
      trapSetElements(
        JSON.stringify({
          nftables: [{ set: { elem: [{ concat: ["x", "tcp", "nope"] }, "junk", null] } }],
        }),
      ),
    ).toEqual([]);
  });

  it("the essential ports are trap ports, and DNS keeps a real listener (it answers lookups)", () => {
    const all = new Set(trapPortList([]));
    for (const p of TRAP_ESSENTIAL) {
      expect(all.has(p), String(p)).toBe(true);
    }
    expect(TRAP_ESSENTIAL.has(53)).toBe(true);
  });
});

/** Is binding slow on this host (the case these tests are about)? */
async function slowBinds(): Promise<boolean> {
  const t = process.hrtime.bigint();
  await new Promise<void>((r) => {
    const s = net.createServer();
    s.listen({ port: 0, host: "::" }, () => s.close(() => r()));
  });
  return Number(process.hrtime.bigint() - t) / 1e6 > 4;
}

const live = containmentSupport().ok && fs.existsSync("/usr/sbin/nft");

describe.skipIf(!live)("traps where binding is slow: adversarial", () => {
  let slow = false;
  let root = "";
  let home = "";
  let stateDir = "";
  beforeAll(async () => {
    slow = await slowBinds();
    root = tempTree("slow-traps");
    home = fakeHome(root);
    stateDir = path.join(root, "state");
  });
  const run = (name: string, js: string) => {
    const p = path.join(root, name);
    fs.mkdirSync(p, { recursive: true });
    fs.writeFileSync(path.join(p, "x.js"), js);
    return runContainedScript(
      { label: name, projectDir: p, command: "/bin/sh", args: ["-c", "node x.js"] },
      planContext(home),
      { stateDir },
    );
  };
  const attempts = (events: unknown[]) =>
    (events as Array<{ type: string; port?: number; transport?: string; sample?: string }>).filter(
      (e) => e.type === "attempt",
    );

  it("every attempt is reported: captured on an essential port, counted on any other, TCP and UDP", async () => {
    const r = await run(
      "every",
      `const net = require("net"), dgram = require("dgram"); let n = 0;
       const end = () => { if (++n === 4) setTimeout(() => process.exit(0), 300); };
       for (const port of [443, 1000, 7000]) { const s = net.connect({ host: "198.18.0.9", port }); s.on("connect", () => { s.write("X" + port); setTimeout(() => s.destroy(), 100); }); s.on("error", () => {}); s.on("close", end); }
       const u = dgram.createSocket("udp4"); u.send("U", 999, "198.18.0.9", () => { u.close(); end(); });`,
    );
    expect(r.code, r.stderr).toBe(0);
    const a = attempts(r.events);
    for (const [t, port] of [
      ["tcp", 443],
      ["tcp", 1000],
      ["tcp", 7000],
      ["udp", 999],
    ] as const) {
      expect(
        a.some((e) => e.transport === t && e.port === port),
        `${t}/${port}: ${JSON.stringify(a)}`,
      ).toBe(true);
    }
    // A real listener still captures what is sent.
    expect(Buffer.from(a.find((e) => e.port === 443)!.sample ?? "", "base64").toString()).toBe(
      "X443",
    );
  });

  it("attack: the sandbox cannot remove the counting (no nft inside, no CAP_NET_ADMIN over the cage's network)", async () => {
    const r = await run(
      "undo",
      `const { spawnSync } = require("child_process");
       const t = spawnSync("/usr/sbin/nft", ["flush", "ruleset"], { encoding: "utf8" });
       console.log("nft", t.status, t.error ? t.error.code : "");
       const s = require("net").connect({ host: "198.18.0.9", port: 1001 }); s.on("error", () => {}); s.on("close", () => setTimeout(() => process.exit(0), 300));`,
    );
    expect(r.stdout).not.toMatch(/^nft 0 /m);
    expect(attempts(r.events).some((e) => e.port === 1001)).toBe(true);
  });

  it("a sandbox's own loopback server on a trap port that has no listener works", async () => {
    if (!slow) {
      return; // with every trap bound, those ports are taken (unchanged behavior)
    }
    const r = await run(
      "loop",
      `const net = require("net"); const srv = net.createServer((c) => c.end("hi")).listen(7000, "127.0.0.1", () => {
         net.connect(7000, "127.0.0.1").on("data", (d) => { console.log("got", String(d)); process.exit(0); }).on("error", (e) => { console.log("err", e.code); process.exit(1); });
       });`,
    );
    expect(r.stdout).toContain("got hi");
  });

  it("where binding is slow, a contained start costs seconds, not tens of seconds", async () => {
    if (!slow) {
      return;
    }
    const t = Date.now();
    const r = await run("fast", "process.exit(0)");
    expect(r.code).toBe(0);
    expect(Date.now() - t).toBeLessThan(10_000);
  });
});
