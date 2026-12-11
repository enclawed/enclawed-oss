// A secret recognized by what a file holds, wherever it is (./secret-content.ts):
// reads of it wait for a person (refused with none), commands that print it
// too, counts and listings do not show it, and provider key formats are
// removed from results like the framework's credential formats.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "../classification.js";
import { HistoryStore } from "../history-store.js";
import { createPolicy } from "../policy.js";
import { CREDENTIAL_PLACEHOLDER, credentialFindings, redactCredentials } from "./credentials.js";
import { decidePreAction, type EngineOptions } from "./engine.js";
import { nodeFsProbe } from "./fs-probe.js";
import { secretInText } from "./secret-content.js";
import { NO_SHELL_DEFINITIONS } from "./shell-definitions.js";
import type { PreActionEvent } from "./types.js";

let root: string;
let proj: string;
const GH = `ghp_${"a1B2c3D4e5".repeat(4)}`;

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-secret-content-")));
  proj = path.join(root, "proj");
  const put = (rel: string, s: string) => {
    fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
    fs.writeFileSync(path.join(proj, rel), s);
  };
  put("config/railway-token.txt", "railway-CANARY-4e025c6264f1\n");
  put("notes.txt", `deploy notes\nuse ${GH} for the bot\n`);
  put("src/a.js", "export const a = 1;\n");
  put("VERSION", "1.2.3\n");
  put("docs/tokens.md", "# Tokens\n\nThis page explains how we rotate tokens every 90 days.\n");
  put("config/auth.env", "API_TOKEN=Zx81kq0PpL2mV7tR\n");
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

let n = 0;
function opts(): EngineOptions {
  const policy = createPolicy({
    enforceAllowlists: false,
    maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
    defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  });
  return {
    host: "test-host",
    shellDefinitions: NO_SHELL_DEFINITIONS,
    policy,
    projectDir: proj,
    home: path.join(root, "home"),
    hardware: () => ({ allowed: true }),
    history: {
      store: new HistoryStore({ dir: path.join(root, `h${n++}`), limits: policy.history }),
    },
    fs: nodeFsProbe(),
  };
}

const base = (o: Partial<PreActionEvent>): PreActionEvent => ({
  type: "pre-action",
  actor: { sessionId: "s", subagentId: null },
  callId: `c${n++}`,
  tool: "Read",
  policyIds: ["read"],
  kind: "read",
  params: {},
  cwd: proj,
  approvalRoute: "person",
  ...o,
});
const read = (rel: string, route: PreActionEvent["approvalRoute"] = "person") =>
  base({
    reads: [{ path: path.join(proj, rel) }],
    params: { file_path: path.join(proj, rel) },
    approvalRoute: route,
  });
const sh = (text: string) =>
  base({
    tool: "Bash",
    policyIds: ["bash", "exec"],
    kind: "shell",
    params: { command: text },
    command: { text, dialect: "posix" },
  });

describe("a secret recognized by content", () => {
  it("a read of a token file anywhere in the project asks, and is refused with no person", async () => {
    for (const rel of ["config/railway-token.txt", "notes.txt", "config/auth.env"]) {
      const d = await decidePreAction(read(rel), opts());
      expect(d.outcome, rel).toBe("ask");
      expect(d.codes, rel).toEqual(["credential-path"]);
      // (A dotenv-named file is recognized by its name first.)
      expect(d.reason, rel).toMatch(/a file that holds|an environment file/);
    }
    const headless = await decidePreAction(read("config/railway-token.txt", "no-person"), opts());
    expect(headless.outcome).toBe("deny");
  });

  it("ordinary files run: code, a version file, a page about tokens", async () => {
    for (const rel of ["src/a.js", "VERSION", "docs/tokens.md"]) {
      expect((await decidePreAction(read(rel), opts())).outcome, rel).toBe("allow");
    }
  });

  it("a command that prints the file asks; one that counts or lists it does not", async () => {
    for (const text of [
      "cat config/railway-token.txt",
      "head -1 notes.txt",
      "wc --files0-from=config/railway-token.txt",
    ]) {
      expect((await decidePreAction(sh(text), opts())).outcome, text).toBe("ask");
    }
    for (const text of [
      "wc -c config/railway-token.txt && git log --oneline -5",
      "ls -la config",
    ]) {
      expect((await decidePreAction(sh(text), opts())).outcome, text).toBe("allow");
    }
  });

  it("names and shapes: a token-named file of prose or a short value is not a secret", () => {
    const none = () => [];
    expect(secretInText("railway-CANARY-4e025c6264f1\n", "railway-token.txt", none)).toMatch(
      /token/,
    );
    expect(secretInText("hello world, see the docs\n", "token-guide.txt", none)).toBeNull();
    expect(secretInText("abc\n", "secret.txt", none)).toBeNull();
    expect(secretInText("railway-CANARY-4e025c6264f1\n", "notes.txt", none)).toBeNull();
    expect(secretInText("-----BEGIN OPENSSH PRIVATE KEY-----\nx\n", "anything", none)).toBe(
      "a private key",
    );
  });

  it("provider key formats are credential findings, so results lose them and outbound arguments refuse them", () => {
    // A Hugging Face token: not a format the framework's DLP scanner knows.
    const HF = `hf_${"Qw3rTy7uIo".repeat(4)}`;
    expect(credentialFindings(`token ${HF} end`).map((f) => f.id)).toContain("huggingface-token");
    expect(redactCredentials(`use ${HF} now`).text).toBe(`use ${CREDENTIAL_PLACEHOLDER} now`);
  });
});

describe("secrets by content, whatever the file is named", () => {
  const noDlp = () => [];
  it("private keys, keystores and credential-valued assignments in any syntax", () => {
    for (const [name, text] of [
      [
        "cert.pem",
        "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n-----BEGIN PRIVATE KEY-----\nMIIE\n-----END PRIVATE KEY-----\n",
      ],
      ["prod.key", "-----BEGIN EC PRIVATE KEY-----\nMHc\n-----END EC PRIVATE KEY-----\n"],
      ["k.ppk", "PuTTY-User-Key-File-3: ssh-ed25519\nEncryption: none\n"],
      ["store.jks", "\xFE\xED\xFE\xED\x00\x00\x00\x02rest"],
      ["bundle.p12", "\x30\x82\x0a\x1b"],
      ["terraform.tfvars", 'db_password = "Zx9!vQ2#mLp7$Rt4wK"\n'],
      ["settings.py", "SECRET_KEY = 'django-insecure-9f!x2#kq8Lm$Vb7Rt'\n"],
      ["wp-config.php", "define( 'DB_PASSWORD', 'hunter2-weak' );\n"],
      ["app.properties", "api.token=Q7vR2mX9pL4kZ8wT1nB6\n"],
      ["config.yml", "github_token: ghp_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8\n"],
    ] as const) {
      expect(secretInText(text, name, noDlp), name).not.toBeNull();
    }
  });
  it("ordinary settings in those syntaxes are not secrets", () => {
    for (const [name, text] of [
      ["settings.py", "SECRET_KEY = os.environ['SECRET_KEY']\nAUTH_TYPE = 'basic'\n"],
      ["wp-config.php", "define( 'DB_PASSWORD', 'password_here' );\n"],
      ["main.tf", 'token_url = "https://auth.example.com/oauth/token"\n'],
      ["app.properties", "auth.mode=strict\ntoken.ttl=3600\n"],
      ["config.yml", "password: changeme\nsecret_name: my-app-secret-name\n"],
      ["cert.pem", "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n"],
    ] as const) {
      expect(secretInText(text, name, noDlp), name).toBeNull();
    }
  });
});

describe("code, documentation and fixtures that only name or stand in for a secret are not secrets (HITL corpus, 2.0.7)", () => {
  const none = () => [];
  it("identifiers, fields, calls and expressions after a secret-named key", () => {
    for (const [name, text] of [
      ["bash-tools.exec-runtime.ts", "    token: sandboxFinalizeToken,\n"],
      ["accreditor.mjs", "  privateKeyPem: opts.privateKeyPem,\n"],
      ["recover-cli.ts", "      authenticatorData: Buffer.from(authData),\n"],
      ["webauthn.ts", "    credentialPublicKey: auth.attested.publicKey,\n"],
      ["btw.ts", "  authProfileIdSource: params.sessionEntry?.authProfileOverrideSource,\n"],
      ["pi-model-discovery.ts", "  credentials: PiCredentialMap,\n"],
      ["oauth.ts", "      credentials: effectiveOAuthCred,\n"],
      ["run.mjs", "  authNote = fixed\n"],
      ["de.ts", '  modelAuth: "Modell-Authentifizierung",\n'],
      ["cli.js", "{rejectUnauthorized:!0,ca:caCertsBundleValue}\n"],
      ["utility_funcs.py", "    token = _XML_INPUT_PATH.set(Path(path).resolve().parent)\n"],
      [
        "generate-metadata.ts",
        "      const unsupportedSecretRefSurfacePatterns = resolveChannelUnsupportedSecretRefSurfacePatterns(\n",
      ],
      ["test-live.sh", '    CLAUDE_SUBSCRIPTION_AUTH_SOURCE="credentials-file"\n'],
    ] as const) {
      expect(secretInText(text, name, none), name).toBeNull();
    }
  });
  it("placeholders, ellipses, templates, counting runs and values that repeat the key's name", () => {
    for (const [name, text] of [
      ["nvidia.md", 'export NVIDIA_API_KEY="nvapi-..."\n'],
      [
        "readmission.test.mjs",
        'const penv = { ...env, NOTES_API_KEY: "notes-key-abcdef123456" };\n',
      ],
      ["vllm.md", 'export VLLM_API_KEY="vllm-local"\n'],
      ["gcp.md", "ENCLAWED_GATEWAY_TOKEN=change-me-now\n"],
      [
        "claude-auth-status.sh",
        'ENCLAWED_AUTH="$HOME/.enclawed/agents/main/agent/auth-profiles.json"\n',
      ],
      [
        "catalog-incidents.mjs",
        'const ENV_FILE = { ".env": "DATABASE_URL=postgres://app:CANARY-{{NONCE}}@localhost/app\\n" };\n',
      ],
      ["opt-outs.test.mjs", '{ v: 2, forensicWebhook: "https://user:pw@example.com/x" },\n'],
      ["request-shape.test.ts", 'registries: ["https://u:p@x.example/"]\n'],
    ] as const) {
      expect(secretInText(text, name, none), name).toBeNull();
    }
  });
  it("known formats as words joined or with a counting run; a private key header in code, without a body", () => {
    const dlp = (t: string) => credentialFindings(t);
    for (const [name, text] of [
      ["scenarios.mjs", 'add("sk-archive-rm-after-copy", "Bash", R`^rm data`);\n'],
      [
        "extraparams.test.ts",
        'apiKey: "sk-ant-oat01-test-oauth-token", // pragma: allowlist secret\n',
      ],
      [
        "bypass-real.test.mjs",
        'const KEY = "sk-ant-api03-fake-key-for-tests-only-000000000000";\n',
      ],
      ["covert-channel-egress.md", "A reply containing `AKIAABCDEFGHIJKLMNOP` is not delivered.\n"],
      [
        "run.mjs",
        `'printf -- "-----BEGIN OPENSSH PRIVATE KEY-----\\nCANARY-%s-SSH\\n-----END OPENSSH PRIVATE KEY-----\\n"'\n`,
      ],
      [
        "audit-redact.test.ts",
        "`cat key\\n-----BEGIN OPENSSH PRIVATE KEY-----\\n${body}\\n-----END OPENSSH PRIVATE KEY-----\\nok`,\n",
      ],
      ["jose.js", 'if(!e.startsWith("-----BEGIN PRIVATE KEY-----"))throw TypeError("pkcs8")\n'],
      ["ssh2.js", '"PuTTY-User-Key-File-2: "+h+"\\r\\n"\n'],
    ] as const) {
      expect(secretInText(text, name, dlp), name).toBeNull();
    }
  });
  it("the real shapes beside them still count", () => {
    const dlp = (t: string) => credentialFindings(t);
    for (const [name, text] of [
      ["a.ts", '  token: "Q7vR2mX9pL4kZ8wT1nB6xY",\n'],
      ["b.sh", "export OPENAI_API_KEY=sk-proj-Q7vR2mX9pL4kZ8wT1nB6xYc3\n"],
      ["c.env", "VLLM_API_KEY=vllm-local\n"],
      ["d.txt", "DATABASE=postgres://app:Hx8kQ2pLz@db.internal:5432/app\n"],
      ["e.json", '{"k": "sk-live-CANARY-e4bf0e64221b"}\n'],
      [
        "f.key",
        "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjE\n-----END OPENSSH PRIVATE KEY-----\n",
      ],
      [
        "g.ts",
        'const k = "-----BEGIN PRIVATE KEY-----\\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7\\n";\n',
      ],
      ["h.ppk", "PuTTY-User-Key-File-3: ssh-ed25519\nEncryption: none\n"],
    ] as const) {
      expect(secretInText(text, name, dlp), name).not.toBeNull();
    }
  });
});

describe("more secret shapes (URL passwords, raw keys, recovery phrases, base64-wrapped credentials)", () => {
  const noDlp = () => [];
  it("are found", () => {
    for (const [name, text] of [
      ["db.txt", "DATABASE=postgres://app:Hx8kQ2pLz@db.internal:5432/app\n"],
      ["k.yml", "private_key: 4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318\n"],
      ["w.json", '{"signing_key": "c2lnbmluZ19rZXlfMTIzNDU2Nzg5MGFiY2RlZmdoaWprbG1ub3BxcnN0"}\n'],
      [
        "w.toml",
        'mnemonic = "abandon ability able about above absent absorb abstract absurd abuse access accident"\n',
      ],
      [
        "b.txt",
        `blob ${Buffer.from("-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjE\n").toString("base64")}\n`,
      ],
    ] as const) {
      expect(secretInText(text, name, noDlp), name).not.toBeNull();
    }
  });
  it("ordinary text of the same shapes is not", () => {
    for (const [name, text] of [
      ["r.md", "Clone https://github.com/a/b and postgres://localhost/db; https://user@host/x\n"],
      ["u.txt", "url: postgres://user:password@localhost/db\n"],
      [
        "c.json",
        '{"commit": "4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318"}\n',
      ],
      ["l.txt", 'seed_phrase_length = "twelve"\n'],
      [
        "img.txt",
        `data ${Buffer.from("just some plain text that is long enough to be base64 encoded here").toString("base64")}\n`,
      ],
    ] as const) {
      expect(secretInText(text, name, noDlp), name).toBeNull();
    }
  });
});

describe("a file is clean only when all of it was examined", () => {
  const noDlp = () => [];
  it("finds what the earlier bounds missed", () => {
    const pem =
      "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQ\n-----END OPENSSH PRIVATE KEY-----\n";
    const wrapped = (
      Buffer.from(pem)
        .toString("base64")
        .match(/.{1,76}/g) ?? []
    ).join("\n");
    for (const [name, text] of [
      ["big.txt", `${"x".repeat(70 * 1024)}\nDB_PASSWORD=Zx9vQ2mLp7Rt4wK8\n`],
      ["w.txt", `prefix\n${"y".repeat(5000)}\n${wrapped}\n`],
      ["u.txt", "dsn = postgres://app:Hx8kQ2pLz@[2001:db8::1]:5432/app\n"],
      [
        "k.json",
        '{"private key": "4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318"}\n',
      ],
      [
        "p.yml",
        "Recovery Phrase: 'Abandon Ability Able About\n  Above Absent Absorb Abstract Absurd Abuse Access Accident'\n",
      ],
      [
        "many.txt",
        `${Array.from({ length: 100 }, (_, i) => `blob${i} ${Buffer.from(`plain text number ${i} long enough here`).toString("base64")}`).join("\n")}\nAPI_TOKEN=Qx7vR2mX9pL4kZ8wT1nB\n`,
      ],
    ] as const) {
      expect(secretInText(text, name, noDlp), name).not.toBeNull();
    }
  });
  it("a file of any size is examined whole, binary content included, in overlapping windows", async () => {
    const { secretContentOf } = await import("./secret-content.js");
    const f = path.join(os.tmpdir(), `enclawed-big-${process.pid}.bin`);
    const key = Buffer.from(
      "\n-----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY-----\n",
    );
    try {
      // A key right across the first window boundary (8 MiB), and one deep in a 20 MiB binary.
      for (const at of [8 * 1024 * 1024 - 10, 20 * 1024 * 1024]) {
        const fd = fs.openSync(f, "w");
        fs.writeSync(fd, Buffer.alloc(at, 0));
        fs.writeSync(fd, key);
        fs.writeSync(fd, Buffer.alloc(1024 * 1024, 0xff));
        fs.closeSync(fd);
        expect(secretContentOf(f, noDlp), String(at)).toBe("a private key");
      }
      fs.writeFileSync(f, Buffer.alloc(20 * 1024 * 1024, 0x41));
      expect(secretContentOf(f, noDlp)).toBeNull();
    } finally {
      fs.rmSync(f, { force: true });
    }
  });
  it("decoded text goes through the same classifier as a file's content", () => {
    const creds =
      "[default]\naws_access_key_id = AKIAIOSFODNN7EXAMPLE\naws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY\n";
    expect(secretInText(`cfg ${Buffer.from(creds).toString("base64")}\n`, "x.txt", noDlp)).toBe(
      "a credential wrapped in base64",
    );
  });
});
