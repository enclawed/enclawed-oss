// A key in the TPM, used with a PIN, as a second factor in the terminal alone
// (tpm.ts). Against a real TPM 2.0 implementation: swtpm, the software TPM
// (the reference implementation's libtpms), started for this file alone.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parseAuthConfig } from "./config.js";
import { TransportDouble } from "./fixtures.test-support.js";
import {
  type AuthAuditEvent,
  type AuthContext,
  SecondFactorError,
  assertSecondFactor,
  enrollTotp,
  enrollTpm,
  removeSecurityKey,
  secondFactorStatus,
  unlockForHeadlessStart,
} from "./gate.js";
import { base32Decode, stepOf, totpAt } from "./totp.js";
import {
  type TpmDriver,
  classifyTpmCode,
  createTpm2ToolsDriver,
  readTpmFactors,
  tpmChallenge,
  tpmFile,
  tpmPublicKey,
  tpmResponseCode,
  tpmSignatureValid,
} from "./tpm.js";
import { testPackedTrust } from "./vectors.test-support.js";

const have = (bin: string) => spawnSync("sh", ["-c", `command -v ${bin}`]).status === 0;
const support =
  process.platform !== "linux"
    ? "a TPM with a PIN is Linux-only"
    : !have("swtpm")
      ? "swtpm is not installed (apt install swtpm swtpm-tools)"
      : !have("tpm2_create")
        ? "tpm2-tools is not installed"
        : null;

const PIN = "482916";
const T0 = 1_765_000_000_000;

let swtpmDir: string;
let swtpm: ReturnType<typeof spawn> | null = null;
let driver: TpmDriver;
let stateDir: string;
let events: AuthAuditEvent[];
let lines: string[];
let codes: string[];

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const port = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(port));
    });
  });
}

beforeAll(async () => {
  if (support) {
    return;
  }
  swtpmDir = fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-swtpm-"));
  // Two consecutive free ports: the TPM's and its control channel.
  let port = await freePort();
  if (port > 65000) {
    port = 40000 + (port % 20000);
  }
  swtpm = spawn(
    "swtpm",
    [
      "socket",
      "--tpm2",
      "--tpmstate",
      `dir=${swtpmDir}`,
      "--server",
      `type=tcp,port=${port},bindaddr=127.0.0.1`,
      "--ctrl",
      `type=tcp,port=${port + 1},bindaddr=127.0.0.1`,
      "--flags",
      "not-need-init,startup-clear",
    ],
    { stdio: "ignore" },
  );
  for (let i = 0; i < 50; i++) {
    const up = await new Promise<boolean>((resolve) => {
      const c = net.connect(port, "127.0.0.1", () => {
        c.destroy();
        resolve(true);
      });
      c.on("error", () => resolve(false));
    });
    if (up) {
      break;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  driver = createTpm2ToolsDriver({ tcti: `swtpm:port=${port},host=127.0.0.1` });
  // A generous lockout for the file (a real TPM's own settings are the owner's).
  spawnSync("tpm2_dictionarylockout", ["-s", "-n", "32", "-t", "1", "-l", "1", "-c", "-Q"], {
    env: { ...process.env, TPM2TOOLS_TCTI: `swtpm:port=${port},host=127.0.0.1` },
  });
}, 30_000);

afterAll(() => {
  swtpm?.kill("SIGTERM");
  if (swtpmDir) {
    fs.rmSync(swtpmDir, { recursive: true, force: true });
  }
});

beforeEach(() => {
  stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-tpm-test-"));
  events = [];
  lines = [];
  codes = [];
});

afterEach(() => {
  fs.rmSync(stateDir, { recursive: true, force: true });
});

function ctx(extra: Partial<AuthContext> = {}): AuthContext {
  return {
    stateDir,
    env: {},
    transport: new TransportDouble(),
    audit: async (e) => {
      events.push(e);
    },
    interactive: true,
    config: parseAuthConfig(undefined),
    say: (l) => lines.push(l),
    deviceFactor: null,
    packedTrust: testPackedTrust(),
    now: () => T0,
    readCode: async () => codes.shift() ?? "",
    tpm: driver,
    ...extra,
  };
}

const authDir = () => path.join(stateDir, "auth");
const ssh = { SSH_CONNECTION: "192.0.2.10 50000 192.0.2.20 22" };

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (err) {
    if (err instanceof SecondFactorError) {
      return err.code;
    }
    throw err;
  }
  return "no-error";
}

async function enrollKey(label = "tpm", c: AuthContext = ctx()) {
  codes = [PIN, PIN];
  return enrollTpm(c, { label });
}

describe("TPM response codes", () => {
  it("reads the code tpm2-tools prints and tells a wrong PIN from a lockout", () => {
    expect(
      tpmResponseCode(
        "ERROR: Esys_Sign(0x98E) - tpm:session(1):the authorization HMAC check failed",
      ),
    ).toBe(0x98e);
    expect(classifyTpmCode(0x98e)).toBe("wrong-pin");
    expect(classifyTpmCode(0x9a2)).toBe("wrong-pin");
    expect(classifyTpmCode(0x921)).toBe("lockout");
    expect(classifyTpmCode(0x902)).toBe("tpm-error");
    expect(classifyTpmCode(null)).toBe("tpm-error");
  });

  it("refuses a public area that is not a PIN-protected, TPM-fixed P-256 signing key", () => {
    expect("error" in tpmPublicKey(Buffer.from("00", "hex"))).toBe(true);
    expect("error" in tpmPublicKey(Buffer.alloc(90))).toBe(true);
  });

  it("names why no TPM is reachable through the kernel's device on this computer, or none", () => {
    const why = createTpm2ToolsDriver().unavailable();
    if (fs.existsSync("/dev/tpmrm0")) {
      expect(why === null || /usermod|tpm2-tools/.test(why)).toBe(true);
    } else {
      expect(why ?? "").toMatch(/no TPM|tpm2-tools|Linux/);
    }
  });
});

describe.skipIf(support)(`the TPM with a PIN (swtpm)${support ? `: ${support}` : ""}`, () => {
  it("creates a key fixed to the TPM, signs a challenge with the PIN, and nothing else verifies", () => {
    const key = driver.createKey(PIN);
    const shape = tpmPublicKey(key.pub);
    expect("error" in shape).toBe(false);
    const m = tpmChallenge("session-start");
    const s = driver.sign(key, PIN, m);
    expect(s.ok).toBe(true);
    if (!s.ok) {
      return;
    }
    expect(tpmSignatureValid(key.pub, m, s.signature)).toBe(true);
    expect(tpmSignatureValid(key.pub, tpmChallenge("session-start"), s.signature)).toBe(false);
    const other = driver.createKey(PIN);
    expect(tpmSignatureValid(other.pub, m, s.signature)).toBe(false);
  }, 60_000);

  it("a wrong PIN is refused by the TPM as a wrong PIN", () => {
    const key = driver.createKey(PIN);
    const s = driver.sign(key, "000000", tpmChallenge("x"));
    expect(s).toMatchObject({ ok: false, code: "wrong-pin" });
  }, 60_000);

  it("a key's private part with a changed byte does not load", () => {
    const key = driver.createKey(PIN);
    const priv = Buffer.from(key.priv);
    priv[priv.length - 1] ^= 1;
    const s = driver.sign({ pub: key.pub, priv }, PIN, tpmChallenge("x"));
    expect(s).toMatchObject({ ok: false, code: "tpm-error" });
  }, 60_000);

  it("enrolls: the PIN twice, a signed check, a private store (0600) holding no PIN, audited", async () => {
    const r = await enrollKey();
    expect(r.total).toBe(1);
    const f = readTpmFactors(authDir());
    expect(f).toHaveLength(1);
    expect(fs.statSync(tpmFile(authDir())).mode & 0o777).toBe(0o600);
    expect(fs.readFileSync(tpmFile(authDir()), "utf8")).not.toContain(PIN);
    expect(JSON.stringify(events)).not.toContain(PIN);
    expect(events.at(-1)?.payload).toMatchObject({ outcome: "enrolled", kind: "tpm", total: 1 });
  }, 60_000);

  it("refuses at enrollment: PINs that differ, a short PIN, no PIN, headless, an allowlist", async () => {
    codes = [PIN, "999999"];
    expect(await codeOf(enrollTpm(ctx(), { label: "tpm" }))).toBe("verification-failed");
    expect(events.at(-1)?.payload).toMatchObject({ code: "pin-mismatch" });
    codes = ["12345", "12345"];
    expect(await codeOf(enrollTpm(ctx(), { label: "tpm" }))).toBe("verification-failed");
    expect(events.at(-1)?.payload).toMatchObject({ code: "weak-pin" });
    codes = [];
    expect(await codeOf(enrollTpm(ctx(), { label: "tpm" }))).toBe("verification-failed");
    expect(await codeOf(enrollTpm(ctx({ interactive: false }), { label: "tpm" }))).toBe("headless");
    const config = parseAuthConfig({
      allowedAuthenticators: [
        {
          aaguid: "6d44ba9b-f6ec-2e49-b930-0c8fe920cb73",
          attestationCas: ["-----BEGIN CERTIFICATE-----\nx\n-----END CERTIFICATE-----"],
        },
      ],
    });
    expect(await codeOf(enrollTpm(ctx({ config }), { label: "tpm" }))).toBe("config-invalid");
    expect(readTpmFactors(authDir())).toHaveLength(0);
  }, 60_000);

  it("passes the gate with the PIN; a wrong PIN is refused and counted; an empty prompt is not", async () => {
    await enrollKey();
    codes = [PIN];
    await expect(assertSecondFactor(ctx(), { purpose: "session-start" })).resolves.toMatchObject({
      via: "tpm",
    });
    expect(events.at(-1)?.payload).toMatchObject({ outcome: "verified", via: "tpm" });
    expect(readTpmFactors(authDir())[0].lastUsedAt).toBe(T0);
    codes = ["000000"];
    expect(await codeOf(assertSecondFactor(ctx(), { purpose: "session-start" }))).toBe(
      "verification-failed",
    );
    expect(events.at(-1)?.payload).toMatchObject({
      outcome: "refused",
      code: "wrong-pin",
      failures: 1,
    });
    codes = [];
    expect(await codeOf(assertSecondFactor(ctx(), { purpose: "session-start" }))).toBe(
      "verification-failed",
    );
    expect(events.at(-1)?.payload).toMatchObject({ code: "cancelled", failures: null });
    // A success clears the count.
    codes = [PIN];
    await assertSecondFactor(ctx(), { purpose: "session-start" });
    expect((await secondFactorStatus(ctx())).failures).toBe(0);
  }, 120_000);

  it("a TPM that cannot be reached is not a failed attempt, and the app's code is used when enrolled", async () => {
    await enrollKey();
    const gone: TpmDriver = {
      ...driver,
      unavailable: () => "this computer has no TPM that Linux exposes (test)",
    };
    expect(await codeOf(assertSecondFactor(ctx({ tpm: gone }), { purpose: "session-start" }))).toBe(
      "no-device",
    );
    expect(events.at(-1)?.payload).toMatchObject({ code: "tpm-unavailable", failures: null });
    // With an authenticator app enrolled too, the gate falls back to it.
    lines = [];
    codes = [PIN];
    await enrollTotp(
      {
        ...ctx(),
        readCode: async (prompt) => {
          if (/TPM PIN/.test(prompt)) {
            return PIN;
          }
          const l = lines.find((x) => x.trim().startsWith("key:")) ?? "";
          return totpAt(base32Decode(l.replace(/^\s*key:\s*/, "").replace(/\s/g, "")), stepOf(T0));
        },
      },
      { label: "phone" },
    );
    const secret = (lines.find((x) => x.trim().startsWith("key:")) ?? "")
      .replace(/^\s*key:\s*/, "")
      .replace(/\s/g, "");
    codes = [totpAt(base32Decode(secret), stepOf(T0) + 1)];
    await expect(
      assertSecondFactor(ctx({ tpm: gone, now: () => T0 + 30_000 }), { purpose: "session-start" }),
    ).resolves.toMatchObject({ via: "totp" });
  }, 120_000);

  it("over SSH the TPM's PIN is asked first; it cannot sign an unlock ticket", async () => {
    await enrollKey();
    const prompts: string[] = [];
    await assertSecondFactor(
      ctx({
        env: ssh,
        readCode: async (p) => {
          prompts.push(p);
          return PIN;
        },
      }),
      { purpose: "session-start" },
    );
    expect(prompts[0]).toMatch(/^TPM PIN/);
    codes = [PIN];
    expect(await codeOf(unlockForHeadlessStart(ctx(), { minutes: 5 }))).not.toBe("no-error");
  }, 120_000);

  it("does not count where the administrator lists authenticator models", async () => {
    await enrollKey();
    const config = parseAuthConfig({
      allowedAuthenticators: [
        {
          aaguid: "6d44ba9b-f6ec-2e49-b930-0c8fe920cb73",
          attestationCas: ["-----BEGIN CERTIFICATE-----\nx\n-----END CERTIFICATE-----"],
        },
      ],
    });
    codes = [PIN];
    expect(await codeOf(assertSecondFactor(ctx({ config }), { purpose: "session-start" }))).toBe(
      "not-enrolled",
    );
    const s = await secondFactorStatus(ctx({ config }));
    expect(s.tpm[0]?.counted).toBe(false);
  }, 120_000);

  it("status lists the key without its blobs; removing the last factor is refused, one of two goes after a check", async () => {
    const first = await enrollKey("tpm");
    const s = await secondFactorStatus(ctx());
    expect(s.tpm).toHaveLength(1);
    expect(JSON.stringify(s.tpm)).not.toMatch(/"pub"|"priv"/);
    expect(s.warnings.join("\n")).toMatch(/only one second factor/);
    expect(await codeOf(removeSecurityKey(ctx(), { id: first.factor.id }))).toBe("last-factor");
    // A second key needs the first's PIN to enroll.
    codes = [PIN, PIN, PIN];
    const second = await enrollTpm(ctx(), { label: "tpm2" });
    expect(second.total).toBe(2);
    codes = [PIN];
    await expect(removeSecurityKey(ctx(), { id: first.factor.id })).resolves.toMatchObject({
      remaining: 1,
    });
    expect(readTpmFactors(authDir()).map((f) => f.id)).toEqual([second.factor.id]);
  }, 180_000);

  it("refuses a store other users can read", async () => {
    await enrollKey();
    fs.chmodSync(tpmFile(authDir()), 0o644);
    codes = [PIN];
    expect(await codeOf(assertSecondFactor(ctx(), { purpose: "session-start" }))).toBe(
      "store-invalid",
    );
  }, 60_000);

  it("attack: a store edited to another key (made in the same TPM without the PIN known to the attacker) does not pass with the person's PIN", async () => {
    await enrollKey();
    const f = readTpmFactors(authDir());
    const attacker = driver.createKey("attacker-pin");
    // Public area swapped, private part kept: the TPM refuses to load the mismatched pair.
    fs.writeFileSync(
      tpmFile(authDir()),
      JSON.stringify({ v: 1, factors: [{ ...f[0], pub: attacker.pub.toString("base64") }] }),
      { mode: 0o600 },
    );
    codes = [PIN];
    expect(await codeOf(assertSecondFactor(ctx(), { purpose: "session-start" }))).toBe(
      "verification-failed",
    );
  }, 120_000);
});
