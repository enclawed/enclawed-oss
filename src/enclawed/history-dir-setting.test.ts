// history.dir: where the history store is kept is part of the settings (owner,
// 2026-12-10: "the undo might be on a second SSD/HDD, but not necessarily. it
// just needs to be part of the settings").
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LEVEL, makeLabel } from "./classification.js";
import { HistoryStore, resolveHistoryDir } from "./history-store.js";
import { parsePolicyJson as parseWith } from "./policy-loader.js";
import { tightenPolicy } from "./policy-tighten.js";

const DEFAULTS = {
  maxOutputClearance: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  defaultDataLabel: makeLabel({ level: LEVEL.UNCLASSIFIED }),
  enforceAllowlists: true,
};
const parsePolicyJson = (block: unknown) => parseWith(block, DEFAULTS);
const dir = path.join(os.tmpdir(), "second-disk", "enclawed-history");

describe("history.dir", () => {
  it("is read from the policy, absolute and normalized", () => {
    const p = parsePolicyJson({ history: { dir: `${dir}/` } });
    expect(p.history.dir).toBe(dir);
    expect(parsePolicyJson({}).history.dir).toBeUndefined();
  });

  it("refuses a relative folder, a wildcard, .. and a non-string", () => {
    for (const bad of ["history", "~/history", "/mnt/*/history", "/mnt/ssd/../etc", "", 7]) {
      expect(() => parsePolicyJson({ history: { dir: bad } })).toThrow(/history\.dir/);
    }
  });

  it("decides where the store is: ENCLAWED_HISTORY_DIR at launch, then the setting, then the state folder", () => {
    const env = { ENCLAWED_STATE_DIR: path.join(os.tmpdir(), "state") };
    expect(resolveHistoryDir(env, { dir })).toBe(dir);
    expect(resolveHistoryDir(env, {})).toBe(path.join(os.tmpdir(), "state", "history"));
    expect(resolveHistoryDir({ ...env, ENCLAWED_HISTORY_DIR: "/srv/h" }, { dir })).toBe("/srv/h");
    const limits = parsePolicyJson({ history: { dir } }).history;
    expect((new HistoryStore({ limits }) as unknown as { dir: string }).dir).toBe(
      process.env.ENCLAWED_HISTORY_DIR?.trim()
        ? path.resolve(process.env.ENCLAWED_HISTORY_DIR.trim())
        : dir,
    );
  });

  it("over an administrator's base: the base's folder stays; with none there, the user's is used", () => {
    const base = parsePolicyJson({ history: { dir: "/srv/admin-history" } });
    expect(tightenPolicy(base, { history: { dir } }).policy.history.dir).toBe("/srv/admin-history");
    const open = parsePolicyJson({});
    expect(tightenPolicy(open, { history: { dir } }).policy.history.dir).toBe(dir);
  });
});

describe("history.agentUndo", () => {
  it("is off unless set, takes only true or false, and a user policy may turn it on", () => {
    expect(parsePolicyJson({}).history.agentUndo).toBeUndefined();
    expect(parsePolicyJson({ history: { agentUndo: true } }).history.agentUndo).toBe(true);
    expect(parsePolicyJson({ history: { agentUndo: false } }).history.agentUndo).toBeUndefined();
    expect(() => parsePolicyJson({ history: { agentUndo: "yes" } })).toThrow(/agentUndo/);
    expect(
      tightenPolicy(parsePolicyJson({}), { history: { agentUndo: true } }).policy.history.agentUndo,
    ).toBe(true);
    expect(tightenPolicy(parsePolicyJson({}), {}).policy.history.agentUndo).toBeUndefined();
  });
});
