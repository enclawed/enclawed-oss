// hardwareRoot.operatorKeyOnHost: a policy setting ("refuse" by default). The admin policy is
// authoritative; the user's file only tightens it (and is the policy in the open flavor without
// an admin policy). With "allow", reissue-recovery takes operator key files and signs the live
// challenge itself, and a key found on the host is a warning; with "refuse", a key file is
// refused and a key on the host refuses the command.
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, expect, it } from "vitest";
import { canonicalPolicy } from "../adapter/call-commitment.js";
import { resolveBootPolicy } from "../boot-posture.js";
import { LEVEL, makeLabel } from "../classification.js";
import { parsePolicyJson } from "../policy-loader.js";
import { createPolicy } from "../policy.js";
import { operatorAuthorizationOnThisHost } from "./operator-keys.js";
import { hardwareRootReissueRecoveryCli, type ReissueAuditEvent } from "./reissue-cli.js";

const base = fs.mkdtempSync(path.join(os.tmpdir(), "operator-key-setting-"));
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const labels = {
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
};
const admin = (policy: unknown) =>
  ({ source: { kind: "root-file", path: "/etc/x" }, doc: { v: 1, policy } }) as never;

it("the setting: default refuse; the user's file sets it in the open flavor; over an admin policy it only tightens", () => {
  expect(createPolicy(labels).hardwareRoot.operatorKeyOnHost).toBe("refuse");
  const user = { hardwareRoot: { operatorKeyOnHost: "allow" } };
  expect(
    resolveBootPolicy({ flavor: "open", admin: null, userBlock: user }).policy.hardwareRoot
      .operatorKeyOnHost,
  ).toBe("allow");
  const over = resolveBootPolicy({ flavor: "open", admin: admin({}), userBlock: user });
  expect(over.policy.hardwareRoot.operatorKeyOnHost).toBe("refuse");
  expect(over.refused.map((r) => r.setting).join(" ")).toMatch(/operatorKeyOnHost="allow"/);
  const pinned = resolveBootPolicy({
    flavor: "enclaved",
    admin: admin({ hardwareRoot: { operatorKeyOnHost: "allow" } }),
    userBlock: undefined,
  });
  expect(pinned.policy.hardwareRoot.operatorKeyOnHost).toBe("allow");
  const tighter = resolveBootPolicy({
    flavor: "enclaved",
    admin: admin({ hardwareRoot: { operatorKeyOnHost: "allow" } }),
    userBlock: { hardwareRoot: { operatorKeyOnHost: "refuse" } },
  });
  expect(tighter.policy.hardwareRoot.operatorKeyOnHost).toBe("refuse");
  expect(() => parsePolicyJson({ hardwareRoot: { operatorKeyOnHost: "yes" } }, labels)).toThrow();
  expect(() => parsePolicyJson({ hardwareRoot: { other: 1 } }, labels)).toThrow();
});

it("a policy at the default keeps the digest it had; another value is committed", () => {
  expect(canonicalPolicy(createPolicy(labels)).policy).not.toHaveProperty("hardwareRoot");
  expect(
    canonicalPolicy(createPolicy({ ...labels, hardwareRoot: { operatorKeyOnHost: "allow" } }))
      .policy,
  ).toHaveProperty("hardwareRoot");
});

const tty = () => {
  const stdin = Object.assign(new PassThrough(), { isTTY: true });
  const out = new PassThrough();
  const err = new PassThrough();
  let text = "";
  out.on("data", (d) => (text += String(d)));
  err.on("data", (d) => (text += String(d)));
  return { io: { out, err, stdin, stdoutIsTTY: true }, text: () => text };
};
const keyIn = (dir: string) => {
  const k = generateKeyPairSync("ed25519");
  const der = k.privateKey.export({ format: "der", type: "pkcs8" });
  const f = path.join(dir, "root_ed25519.key");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(f, der.subarray(der.length - 32), { mode: 0o600 });
  return f;
};

it("refuse: a key file given to reissue is refused before any device is touched", async () => {
  const home = fs.mkdtempSync(path.join(base, "home-"));
  const f = keyIn(path.join(home, "media"));
  const events: ReissueAuditEvent[] = [];
  const t = tty();
  const code = await hardwareRootReissueRecoveryCli(
    {
      operatorKeys: [f],
      operatorKeyOnHost: "refuse",
      hidraw: "/nonexistent",
      env: { HOME: home },
      cwd: home,
      audit: (e) => void events.push(e),
    },
    t.io as never,
  );
  expect(code).toBe(1);
  expect(events.map((e) => e.code)).toEqual(["operator-key-file"]);
});

it("allow: a key on the host is a warning naming it, never the refusal", async () => {
  const home = fs.mkdtempSync(path.join(base, "home-"));
  const f = keyIn(path.join(home, ".enclawed", "operator"));
  const events: ReissueAuditEvent[] = [];
  const t = tty();
  await hardwareRootReissueRecoveryCli(
    {
      operatorKeys: [f],
      operatorKeyOnHost: "allow",
      hidraw: "/nonexistent",
      env: { HOME: home },
      cwd: home,
      audit: (e) => void events.push(e),
    },
    t.io as never,
  );
  expect(t.text()).toContain(`warning: an operator private key is on this host (${f})`);
  expect(events.map((e) => e.code)).not.toContain("operator-key-file");
  expect(events.map((e) => e.code)).not.toContain("operator-key-on-host");
});

it("the owner's provisioning station tree is not an operator key location", () => {
  const home = fs.mkdtempSync(path.join(base, "home-"));
  const prov = path.join(home, "enclaweder", "provisioning");
  keyIn(path.join(prov, "secrets"));
  const pro = path.join(prov, "pro", "secrets", "root_ed25519_pro.key");
  fs.mkdirSync(path.dirname(pro), { recursive: true });
  fs.copyFileSync(path.join(prov, "secrets", "root_ed25519.key"), pro);
  for (const cwd of [home, path.join(prov, "secrets"), path.join(prov, "pro", "secrets"), prov]) {
    const a = operatorAuthorizationOnThisHost("reissue-recovery", { env: { HOME: home }, cwd });
    expect(a.ok, cwd).toBe(true);
    expect(a.found).toEqual([]);
  }
});
