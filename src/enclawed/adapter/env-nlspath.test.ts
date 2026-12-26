// NLSPATH (and LOCPATH) name the message catalogs and locale data every program parses at start:
// in the refused loader-injection class, next to LD_PRELOAD and GCONV_PATH.
import { expect, it } from "vitest";
import { classifyEnv, isRefusedEnvClass } from "./env-trust.js";

it("NLSPATH and LOCPATH are refused as what is loaded, like LD_PRELOAD", () => {
  for (const n of ["NLSPATH", "LOCPATH", "LD_PRELOAD", "GCONV_PATH"]) {
    const c = classifyEnv(n, "/tmp/x");
    expect(c.class, n).toBe("load");
    expect(isRefusedEnvClass(c.class), n).toBe(true);
  }
  // A plain locale choice is not.
  expect(isRefusedEnvClass(classifyEnv("LANG", "C.UTF-8").class)).toBe(false);
});
