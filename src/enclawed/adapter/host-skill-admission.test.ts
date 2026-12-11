// A skill the host itself ships (Enclawed Code's session-only `enclawed`
// self-help skill) is admitted into the session's verified set by its declared
// content digest, with no capability and no network, from the host's own
// installed tree only; the drift watch covers it. A skill directory the agent
// wrote, with the same name and content, never takes this path.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contentDigest } from "./skill-digest.js";
import { admitHostSkill, skillDrift, type SessionSkills } from "./skills.js";

let root: string, proj: string, host: string, skillDir: string, digest: string;
const empty: SessionSkills = { verified: [], excluded: [], roots: [] };
const SKILL = "---\nname: enclawed\ndescription: how to use Enclawed Code\n---\nRead the docs.\n";

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "host-skill-")));
  proj = path.join(root, "proj");
  host = path.join(root, "host-install");
  skillDir = path.join(host, "skills", "enclawed");
  fs.mkdirSync(proj, { recursive: true });
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, "SKILL.md"), SKILL);
  digest = contentDigest(skillDir).digest;
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const decl = (over: Record<string, unknown> = {}) =>
  ({ name: "enclawed", dir: skillDir, contentDigest: digest, capabilities: [], ...over }) as never;

describe("a skill the host ships", () => {
  it("is admitted by its declared digest with no capability, recorded, and watched for drift", () => {
    const r = admitHostSkill(empty, decl(), { projectDir: proj, hostRoots: [host] });
    expect(r.ok, r.ok ? "" : r.why).toBe(true);
    if (!r.ok) {
      return;
    }
    expect(
      r.session.verified.map((v) => [v.name, (v as { scope?: string }).scope, v.caps, v.egress]),
    ).toEqual([["enclawed", "host", [], []]]);
    expect(r.record).toMatchObject({ type: "skill-admitted-host", name: "enclawed" });
    expect(skillDrift(r.session, () => ({ skills: [], roots: [] }) as never)).toBeNull();
    fs.appendFileSync(path.join(skillDir, "SKILL.md"), "changed\n");
    try {
      expect(skillDrift(r.session, () => ({ skills: [], roots: [] }) as never)).toMatch(/changed/);
    } finally {
      fs.writeFileSync(path.join(skillDir, "SKILL.md"), SKILL);
    }
  });
  it("attack: the same skill written by the agent (in the project, outside the host's tree, or writable by it) is refused", () => {
    const planted = path.join(proj, ".claude", "skills", "enclawed");
    fs.mkdirSync(planted, { recursive: true });
    fs.writeFileSync(path.join(planted, "SKILL.md"), SKILL);
    const elsewhere = path.join(root, "elsewhere", "enclawed");
    fs.mkdirSync(elsewhere, { recursive: true });
    fs.writeFileSync(path.join(elsewhere, "SKILL.md"), SKILL);
    for (const [d, o] of [
      [planted, { projectDir: proj, hostRoots: [host, proj] }],
      [elsewhere, { projectDir: proj, hostRoots: [host] }],
      [skillDir, { projectDir: proj, hostRoots: [host], agentWritable: () => true }],
    ] as const) {
      const r = admitHostSkill(empty, decl({ dir: d }), o);
      expect(r.ok, String(d)).toBe(false);
    }
  });
  it("a plugin's namespaced name (plugin:skill) is admitted as it is", () => {
    const r = admitHostSkill(empty, decl({ name: "enclawed-code-help:enclawed" }), {
      projectDir: proj,
      hostRoots: [host],
    });
    expect(r.ok, r.ok ? "" : r.why).toBe(true);
    if (r.ok) {
      expect(r.session.verified.map((v) => v.name)).toEqual(["enclawed-code-help:enclawed"]);
    }
  });
  it("attack: two colons, an empty part or path characters in the name are refused", () => {
    for (const name of ["a:b:c", ":enclawed", "enclawed:", "a:../b", "a/b:c", "a:b/c", "a: b"]) {
      expect(
        admitHostSkill(empty, decl({ name }), { projectDir: proj, hostRoots: [host] }).ok,
        name,
      ).toBe(false);
    }
  });
  it("attack: a capability, another digest, or a name already verified is refused", () => {
    for (const over of [
      { capabilities: ["net.egress"] },
      { contentDigest: "00".repeat(32) },
      { name: "../x" },
    ]) {
      expect(admitHostSkill(empty, decl(over), { projectDir: proj, hostRoots: [host] }).ok).toBe(
        false,
      );
    }
    const first = admitHostSkill(empty, decl(), { projectDir: proj, hostRoots: [host] });
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(
        admitHostSkill(first.session, decl(), { projectDir: proj, hostRoots: [host] }).ok,
      ).toBe(false);
    }
  });
});
