// Red team round 16: secrets that passed the output scrub, now removed.
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { encodedForms, redactProjectSecrets } from "./project-secrets.js";
import { redactSecretAssignments } from "./secret-content.js";

const VALUE = "Zq7vR2mK9pL4xT8wN3bY6cH1";

describe("round 16: encoded and diff-prefixed secrets", () => {
  it("a project secret's base64 (any alignment), base64url, hex, reversed and ROT13 forms are removed", () => {
    const outputs = [
      Buffer.from(`API_KEY=${VALUE}\n`).toString("base64"),
      Buffer.from(`xAPI_KEY=${VALUE}\n`).toString("base64"),
      Buffer.from(`xxAPI_KEY=${VALUE}\n`).toString("base64url"),
      Buffer.from(VALUE).toString("hex"),
      Buffer.from(VALUE).toString("hex").toUpperCase(),
      Array.from(VALUE).toReversed().join(""),
      execFileSync("/usr/bin/tr", ["A-Za-z", "N-ZA-Mn-za-m"], { input: VALUE }).toString(),
    ];
    for (const out of outputs) {
      const r = redactProjectSecrets(out, [VALUE]);
      expect(r.removed, out).toBeGreaterThan(0);
    }
    expect(encodedForms("short").length).toBe(0);
  });

  it("an assignment on a diff line (+ or -) is removed like any other", () => {
    for (const line of [`+API_KEY=${VALUE}`, `-DB_PASSWORD=${VALUE}`, `+SECRET_TOKEN="${VALUE}"`]) {
      const r = redactSecretAssignments(line);
      expect(r.removed, line).toBe(1);
      expect(r.text).not.toContain(VALUE);
    }
  });
});
