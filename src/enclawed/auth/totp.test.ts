import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseAuthConfig } from "./config.js";
import { TransportDouble } from "./fixtures.test-support.js";
import {
  type AuthAuditEvent,
  type AuthContext,
  SecondFactorError,
  assertSecondFactor,
  enrollSecurityKey,
  enrollTotp,
  removeSecurityKey,
  secondFactorStatus,
  unlockForHeadlessStart,
} from "./gate.js";
import { readAuthStore } from "./store.js";
import {
  base32Decode,
  base32Encode,
  matchTotp,
  otpauthUri,
  readTotpFactors,
  stepOf,
  terminalQr,
  totpAt,
  totpFile,
} from "./totp.js";
import { testPackedTrust } from "./vectors.test-support.js";

const T0 = 1_765_000_000_000; // a fixed "now"

let stateDir: string;
let events: AuthAuditEvent[];
let lines: string[];
let codes: string[];
let now: number;
let transport: TransportDouble;

function ctx(extra: Partial<AuthContext> = {}): AuthContext {
  return {
    stateDir,
    env: {},
    transport,
    audit: async (e) => {
      events.push(e);
    },
    interactive: true,
    config: parseAuthConfig(undefined),
    say: (l) => lines.push(l),
    deviceFactor: null,
    packedTrust: testPackedTrust(),
    now: () => now,
    readCode: async () => codes.shift() ?? "",
    ...extra,
  };
}

const ssh = { SSH_CONNECTION: "192.0.2.10 50000 192.0.2.20 22" };
const authDir = () => path.join(stateDir, "auth");

/** The key enrollment printed (as a person would type it into the app). */
function printedSecret(): string {
  const l = lines.find((x) => x.trim().startsWith("key:"));
  if (!l) {
    throw new Error("no key printed");
  }
  return l.replace(/^\s*key:\s*/, "").replace(/\s/g, "");
}

const codeAt = (secret: string, t: number) => totpAt(base32Decode(secret), stepOf(t));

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

/** Enroll an app; the person types the code their app shows at `now`. */
async function enrollApp(label = "phone", c: AuthContext = ctx()): Promise<string> {
  lines = [];
  const p = enrollTotp(
    {
      ...c,
      readCode: async () => codeAt(printedSecret(), now),
    },
    { label },
  );
  await p;
  return printedSecret();
}

beforeEach(() => {
  stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-totp-test-"));
  events = [];
  lines = [];
  codes = [];
  now = T0;
  transport = new TransportDouble();
});

afterEach(() => {
  fs.rmSync(stateDir, { recursive: true, force: true });
});

describe("TOTP codes (RFC 6238)", () => {
  it("matches the RFC's SHA-1 test vectors (last 6 digits)", () => {
    const key = new TextEncoder().encode("12345678901234567890");
    expect(totpAt(key, stepOf(59_000))).toBe("287082");
    expect(totpAt(key, stepOf(1_111_111_109_000))).toBe("081804");
    expect(totpAt(key, stepOf(1_234_567_890_000))).toBe("005924");
    expect(totpAt(key, stepOf(2_000_000_000_000))).toBe("279037");
  });

  it("draws the otpauth URI as a QR code for the terminal", async () => {
    const qr = await terminalQr(otpauthUri({ secret: "MZXW6YTBOI", account: "phone" }));
    expect(qr).not.toBeNull();
    expect((qr ?? "").split("\n").length).toBeGreaterThan(15);
  });

  it("base32 round-trips, and the otpauth URI names Enclawed and the account", () => {
    const b = Uint8Array.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 9]);
    expect(base32Decode(base32Encode(b))).toEqual(b);
    expect(base32Encode(new TextEncoder().encode("foobar"))).toBe("MZXW6YTBOI");
    const uri = otpauthUri({ secret: "MZXW6YTBOI", account: "phone" });
    expect(uri).toMatch(/^otpauth:\/\/totp\/Enclawed%3Aphone\?/);
    expect(uri).toContain("secret=MZXW6YTBOI");
    expect(uri).toContain("issuer=Enclawed");
  });

  it("accepts one step of drift either way, never a used step, never other input", () => {
    const secret = base32Encode(new TextEncoder().encode("12345678901234567890"));
    const s = stepOf(T0);
    const key = base32Decode(secret);
    expect(matchTotp(secret, totpAt(key, s), T0, null)).toBe(s);
    expect(matchTotp(secret, totpAt(key, s - 1), T0, null)).toBe(s - 1);
    expect(matchTotp(secret, totpAt(key, s + 1), T0, null)).toBe(s + 1);
    expect(matchTotp(secret, totpAt(key, s - 2), T0, null)).toBeNull();
    expect(matchTotp(secret, totpAt(key, s), T0, s)).toBeNull();
    expect(matchTotp(secret, totpAt(key, s + 1), T0, s)).toBe(s + 1);
    expect(matchTotp(secret, "12345", T0, null)).toBeNull();
    expect(matchTotp(secret, "abcdef", T0, null)).toBeNull();
    expect(
      matchTotp(secret, ` ${totpAt(key, s).slice(0, 3)} ${totpAt(key, s).slice(3)} `, T0, null),
    ).toBe(s);
  });
});

describe("enrolling an authenticator app in the terminal", () => {
  it("shows the key, checks one code, keeps the secret apart (0600) and audits without it", async () => {
    const secret = await enrollApp();
    expect(lines.join("\n")).toContain("Enclawed:phone");
    const factors = readTotpFactors(authDir());
    expect(factors).toHaveLength(1);
    expect(factors[0].secret).toBe(secret);
    expect(factors[0].lastStep).toBe(stepOf(T0));
    if (process.platform !== "win32") {
      expect(fs.statSync(totpFile(authDir())).mode & 0o777).toBe(0o600);
    }
    // The factor store holds no secret, and nothing audited carries it.
    expect(readAuthStore(authDir(), "enclawed.local").credentials).toHaveLength(0);
    expect(JSON.stringify(events)).not.toContain(secret);
    expect(events.at(-1)?.payload).toMatchObject({
      outcome: "enrolled",
      kind: "totp",
      label: "phone",
      total: 1,
    });
  });

  it("refuses after three wrong codes, and when no code is entered; nothing is stored", async () => {
    codes = ["000000", "111111", "222222"];
    expect(await codeOf(enrollTotp(ctx(), { label: "phone" }))).toBe("verification-failed");
    expect(events.at(-1)?.payload).toMatchObject({ outcome: "refused", code: "wrong-code" });
    codes = [];
    expect(await codeOf(enrollTotp(ctx(), { label: "phone" }))).toBe("verification-failed");
    expect(events.at(-1)?.payload).toMatchObject({ outcome: "refused", code: "cancelled" });
    expect(readTotpFactors(authDir())).toHaveLength(0);
  });

  it("refuses headless, and where the administrator lists authenticator models", async () => {
    expect(await codeOf(enrollTotp(ctx({ interactive: false }), { label: "phone" }))).toBe(
      "headless",
    );
    const config = parseAuthConfig({
      allowedAuthenticators: [
        {
          aaguid: "6d44ba9b-f6ec-2e49-b930-0c8fe920cb73",
          attestationCas: ["-----BEGIN CERTIFICATE-----\nx\n-----END CERTIFICATE-----"],
        },
      ],
    });
    expect(await codeOf(enrollTotp(ctx({ config }), { label: "phone" }))).toBe("config-invalid");
  });

  it("a second factor needs the first: the enrolled app's code authorizes it", async () => {
    const first = await enrollApp("phone");
    now += 30_000;
    const c = ctx();
    lines = [];
    let asked = 0;
    await enrollTotp(
      {
        ...c,
        readCode: async () => {
          asked++;
          // First the existing factor's code, then the new app's.
          return asked === 1 ? codeAt(first, now) : codeAt(printedSecret(), now);
        },
      },
      { label: "tablet" },
    );
    expect(readTotpFactors(authDir()).map((f) => f.label)).toEqual(["phone", "tablet"]);
    expect(
      events.some(
        (e) =>
          e.payload.purpose === "auth-change" &&
          e.payload.outcome === "verified" &&
          e.payload.via === "totp",
      ),
    ).toBe(true);
  });
});

describe("the gate with an authenticator app", () => {
  it("verifies a code once: the same code again is refused and counted", async () => {
    const secret = await enrollApp();
    now += 30_000;
    const code = codeAt(secret, now);
    codes = [code];
    const r = await assertSecondFactor(ctx(), { purpose: "session-start", allowTicket: false });
    expect(r.via).toBe("totp");
    expect(events.at(-1)?.payload).toMatchObject({
      outcome: "verified",
      via: "totp",
      kind: "totp",
    });
    codes = [code];
    expect(await codeOf(assertSecondFactor(ctx(), { purpose: "policy-change" }))).toBe(
      "verification-failed",
    );
    expect(events.at(-1)?.payload).toMatchObject({
      outcome: "refused",
      via: "totp",
      code: "wrong-code",
      failures: 1,
    });
  });

  it("the code typed at enrollment cannot pass the gate", async () => {
    const secret = await enrollApp();
    codes = [codeAt(secret, now)];
    expect(await codeOf(assertSecondFactor(ctx(), { purpose: "admin" }))).toBe(
      "verification-failed",
    );
  });

  it("wrong codes count toward the lockout; an empty prompt does not", async () => {
    await enrollApp();
    for (let i = 0; i < 5; i++) {
      codes = ["000000"];
      await codeOf(assertSecondFactor(ctx(), { purpose: "admin" }));
    }
    codes = [];
    expect(await codeOf(assertSecondFactor(ctx(), { purpose: "admin" }))).toBe("backoff");
    const s = readAuthStore(authDir(), "enclawed.local");
    expect(s.failures).toBe(5);
    expect(s.lockedUntil).toBeGreaterThan(now);
  });

  it("an empty prompt is not a failed attempt", async () => {
    await enrollApp();
    codes = [];
    expect(await codeOf(assertSecondFactor(ctx(), { purpose: "admin" }))).toBe(
      "verification-failed",
    );
    expect(events.at(-1)?.payload).toMatchObject({ code: "cancelled", failures: null });
    expect(readAuthStore(authDir(), "enclawed.local").failures).toBe(0);
  });

  it("does not count where the administrator lists authenticator models", async () => {
    const secret = await enrollApp();
    now += 30_000;
    const config = parseAuthConfig({
      allowedAuthenticators: [
        {
          aaguid: "6d44ba9b-f6ec-2e49-b930-0c8fe920cb73",
          attestationCas: ["-----BEGIN CERTIFICATE-----\nx\n-----END CERTIFICATE-----"],
        },
      ],
    });
    codes = [codeAt(secret, now)];
    expect(await codeOf(assertSecondFactor(ctx({ config }), { purpose: "admin" }))).toBe(
      "not-enrolled",
    );
    const st = await secondFactorStatus(ctx({ config }));
    expect(st.totp[0]).toMatchObject({ label: "phone", counted: false });
    expect(st.warnings.join("\n")).toMatch(/allowedAuthenticators/);
  });

  it("cannot sign an unlock ticket (headless starts need a key or a passkey)", async () => {
    const secret = await enrollApp();
    now += 30_000;
    codes = [codeAt(secret, now)];
    expect(await codeOf(unlockForHeadlessStart(ctx(), {}))).not.toBe("no-error");
  });

  it("over SSH the app's code comes first, even with a security key enrolled", async () => {
    now = Date.now(); // the test key's attestation certificate is checked against the clock
    await enrollSecurityKey(ctx(), { label: "primary" });
    // The key authorizes enrolling the app.
    lines = [];
    await enrollTotp(
      { ...ctx(), readCode: async () => codeAt(printedSecret(), now) },
      { label: "phone" },
    );
    const secret = printedSecret();
    now += 30_000;
    codes = [codeAt(secret, now)];
    const r = await assertSecondFactor(ctx({ env: ssh }), { purpose: "admin" });
    expect(r.via).toBe("totp");
    // Not on SSH: the plugged-in key is used.
    const k = await assertSecondFactor(ctx(), { purpose: "admin" });
    expect(k.via).toBe("fido2");
  });

  it("status lists the app without its secret and says it is weaker", async () => {
    const secret = await enrollApp();
    const st = await secondFactorStatus(ctx());
    expect(st.totp).toHaveLength(1);
    expect(JSON.stringify(st)).not.toContain(secret);
    expect(st.warnings.join("\n")).toMatch(/weaker/);
    expect(st.warnings.join("\n")).toMatch(/only one second factor/);
  });

  it("removing: the last factor is refused; with two, one goes after a check", async () => {
    const first = await enrollApp("phone");
    const id1 = readTotpFactors(authDir())[0].id;
    expect(await codeOf(removeSecurityKey(ctx(), { id: id1 }))).toBe("last-factor");
    now += 30_000;
    lines = [];
    let asked = 0;
    await enrollTotp(
      {
        ...ctx(),
        readCode: async () => (++asked === 1 ? codeAt(first, now) : codeAt(printedSecret(), now)),
      },
      { label: "tablet" },
    );
    now += 30_000;
    codes = [codeAt(first, now)];
    const r = await removeSecurityKey(ctx(), { id: id1 });
    expect(r.remaining).toBe(1);
    expect(readTotpFactors(authDir()).map((f) => f.label)).toEqual(["tablet"]);
    expect(events.at(-1)?.payload).toMatchObject({ outcome: "removed", kind: "totp" });
  });

  it("refuses a secret file other users can read", async () => {
    if (process.platform === "win32") {
      return;
    }
    await enrollApp();
    fs.chmodSync(totpFile(authDir()), 0o644);
    codes = ["123456"];
    expect(await codeOf(assertSecondFactor(ctx(), { purpose: "admin" }))).toBe("store-invalid");
  });
});
