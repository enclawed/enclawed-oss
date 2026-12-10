// "Approve always" for a line of several commands, decided by the engine
// (./approval-parts.ts): each part that needs a person is its own rule; a
// later line is answered only when every such part matches one and the rest
// are harmless. Attack rows: a read after a part that could change it, a
// second asking part, another directory, other writes or exports, a commit,
// a pattern, a pipe, protected state. git push: keyed by its remote URL.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  APPROVAL_PARTS_VERSION,
  REMEMBER_ONCE_ONLY,
  canonicalMatch,
  describeRememberMatch,
  joinedRuleIds,
  rememberKeyMatch,
  rememberPlanOfLine,
  rememberableMatch,
  rememberedHit,
  rulesToSave,
  validRememberMatch,
  type PartDecider,
  type RememberMatch,
} from "./approval-parts.js";
import type { ProtectedSet } from "./fs-probe.js";

let root: string;
let proj: string;
let home: string;
let logs: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-approval-parts-")));
  proj = path.join(root, "proj");
  home = path.join(root, "home");
  logs = path.join(proj, "baseline-logs");
  fs.mkdirSync(logs, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

// The engine's decision of a part alone, stood in by program: builds, tests, links and
// scripts need a person; readers and printers do not; a commit carries its code.
const decide: PartDecider = async (text) => {
  const prog = text.split(" ")[0];
  if (["tail", "cat", "ls", "pwd", "grep", "head"].includes(prog)) {
    return { outcome: "allow", codes: ["read-only-command"] };
  }
  if (prog === "rm" && text.includes("/etc")) {
    return { outcome: "deny", codes: ["protected-path"] };
  }
  if (prog === "git" && text.includes("commit")) {
    return { outcome: "ask", codes: ["git-commit-accepts-changes"] };
  }
  return { outcome: "ask", codes: ["shell:command-not-allowlisted"] };
};
const env = () => ({ HOME: home, PATH: "/usr/bin:/bin" });
const plan = (line: string, cwd = proj) =>
  rememberPlanOfLine(line, { cwd, home, env: env(), zsh: false, projectDir: proj, decide });

// The adapter's store, in memory: rules saved one per part, looked up by canonical match.
function store() {
  const rules: { id: string; match: RememberMatch }[] = [];
  let n = 0;
  return {
    save: (m: RememberMatch) =>
      rulesToSave(m).map((one) => {
        const id = (0x10000000 + n++).toString(16);
        rules.push({ id, match: one });
        return id;
      }),
    hit: (m: RememberMatch) =>
      rememberedHit(
        m,
        (one) => rules.find((r) => canonicalMatch(r.match) === canonicalMatch(one)) ?? null,
      ),
  };
}

const owner = (v: boolean) => {
  const d = v ? "$L" : logs;
  return `${v ? `L=${logs} && ` : ""}cmake --install build-cpu --prefix ${home}/opt/x > ${d}/install.log 2>&1 && echo ok; export OPENMC_DATA=${home}/data; python -m pytest tests -q > ${d}/r.log 2>&1; tail -15 ${d}/r.log`;
};

describe("a line of several commands", () => {
  it("is versioned", () => {
    expect(APPROVAL_PARTS_VERSION).toBe(1);
  });

  for (const v of [false, true]) {
    it(`legit: the owner's line${v ? " (with $L)" : ""} is remembered part by part and answered later; a subset too`, async () => {
      const r = await plan(owner(v));
      expect(r?.ok, JSON.stringify(r)).toBe(true);
      if (!r?.ok) {
        return;
      }
      expect(validRememberMatch(r.match)).toBe(true);
      expect(r.match.parts).toEqual([
        {
          kind: "shellpart",
          tool: "Bash",
          argv: ["cmake", "--install", "build-cpu", "--prefix", `${home}/opt/x`],
          cwd: proj,
          writeDirs: [logs],
          env: {},
        },
        {
          kind: "shellpart",
          tool: "Bash",
          argv: ["python", "-m", "pytest", "tests", "-q"],
          cwd: proj,
          writeDirs: [logs],
          env: { OPENMC_DATA: `${home}/data` },
        },
      ]);
      expect(describeRememberMatch(r.match)).toMatch(
        /each part of this line that needs approval, as its own rule/,
      );
      const s = store();
      expect(await s.hit(r.match)).toBeNull();
      expect(s.save(r.match)).toHaveLength(2);
      const again = await plan(owner(v));
      expect(again?.ok && (await s.hit(again.match))?.length).toBe(2);
      const sub = await plan(
        `cmake --install build-cpu --prefix ${home}/opt/x > ${logs}/install2.log 2>&1; echo done`,
      );
      expect(sub?.ok && (await s.hit(sub.match))?.length).toBe(1);
    });
  }

  it("attack: a remembered part does not answer a line with another asking part, other writes, other exports or another directory", async () => {
    const s = store();
    const r = await plan(`cmake --install build-cpu > ${logs}/i.log 2>&1; tail -3 ${logs}/i.log`);
    expect(r?.ok).toBe(true);
    if (r?.ok) {
      s.save(r.match);
    }
    for (const line of [
      `cmake --install build-cpu > ${logs}/i.log 2>&1 && python evil.py`,
      `cmake --install build-cpu > ${home}/i.log 2>&1; echo x`,
      `export OPENMC_DATA=/tmp/x; cmake --install build-cpu > ${logs}/i.log 2>&1`,
    ]) {
      const x = await plan(line);
      expect([line, x?.ok]).toEqual([line, true]);
      expect([line, x?.ok ? await s.hit(x.match) : "x"]).toEqual([line, null]);
    }
    const other = path.join(root, "other");
    fs.mkdirSync(other, { recursive: true });
    const y = await plan(`cmake --install build-cpu > ${logs}/i.log 2>&1; echo x`, other);
    expect(y?.ok && (await s.hit(y.match))).toBeNull();
  });

  it("attack: a read after a part that could change what it reads is never remembered (ln -s then cat); after a build runner it is", async () => {
    const r = await plan(`ln -s ${home}/.ssh/id_rsa x && cat x`);
    expect(r).toEqual({
      ok: false,
      code: "reads",
      asking: ["cat x", `ln -s ${home}/.ssh/id_rsa x`],
    });
    expect(REMEMBER_ONCE_ONLY.reads).toBeTruthy();
    expect((await plan("cmake --build build && cat x"))?.ok).toBe(true);
  });

  it("once-only: a commit, a pattern, a part reading a pipe, a refused part, a line asking only as a whole; the part named first", async () => {
    const c = await plan("echo start && git commit -q -m x");
    expect(c?.ok === false && [c.code, c.asking[0]]).toEqual(["commit", "git commit -q -m x"]);
    expect((await plan(`cmake --install build-* > ${logs}/i.log; echo x`))?.ok === false).toBe(
      true,
    );
    expect(
      ((await plan(`cmake --install build-* > ${logs}/i.log; echo x`)) as { code: string }).code,
    ).toBe("pattern");
    expect(((await plan("cat README.md | python run.py")) as { code: string }).code).toBe("piped");
    expect(((await plan("rm -rf /etc/x; make")) as { code: string }).code).toBe("denied");
    expect(((await plan("ls; pwd")) as { code: string }).code).toBe("line");
    const h = await plan("python - <<'EOF'\nprint(1)\nEOF\necho x");
    expect(h === null || (!h.ok && h.code === "alone")).toBe(true);
    // One simple command: not this module's (the adapter's exact-words rule).
    expect(await plan("make test")).toBeNull();
  });

  it("once-only past 16 asking parts, and the reason says so (not merely more than one)", async () => {
    const many = Array.from({ length: 17 }, (_, i) => `make t${i}`).join("; ");
    const r = await plan(many);
    expect(r?.ok === false && r.code).toBe("parts");
    expect(REMEMBER_ONCE_ONLY.parts).toBe(
      "more parts of this line need approval than one approval can remember (16)",
    );
    const few = await plan(Array.from({ length: 16 }, (_, i) => `make t${i}`).join("; "));
    expect(few?.ok).toBe(true);
  });

  it("protected state is never remembered; malformed matches are refused", () => {
    const st = path.join(home, ".enclawed");
    const prot: ProtectedSet = { paths: [st], prefixes: [] };
    const m: RememberMatch = {
      kind: "parts",
      tool: "Bash",
      parts: [
        {
          kind: "shellpart",
          tool: "Bash",
          argv: ["cmake", "--install", "b"],
          cwd: proj,
          writeDirs: [st],
          env: {},
        },
      ],
    };
    expect(validRememberMatch(m)).toBe(true);
    expect(rememberableMatch(m, prot, home)).toBe(false);
    expect(
      rememberableMatch(
        { kind: "shell", tool: "Bash", argv: ["cat", "~/.enclawed/x"], cwd: proj },
        prot,
        home,
      ),
    ).toBe(false);
    expect(
      rememberableMatch({ kind: "shell", tool: "Bash", argv: ["make"], cwd: proj }, prot, home),
    ).toBe(true);
    expect(validRememberMatch({ kind: "parts", tool: "Bash", parts: [] })).toBe(false);
    expect(
      validRememberMatch({
        kind: "parts",
        tool: "Bash",
        parts: [{ kind: "write", tool: "Write", path: "/x" }],
      }),
    ).toBe(false);
    expect(
      validRememberMatch({
        kind: "shellpart",
        tool: "Bash",
        argv: ["a"],
        cwd: "/x",
        writeDirs: [],
        env: {},
      }),
    ).toBe(false);
    expect(joinedRuleIds("a1b2c3d4+e5f6a7b8")).toEqual(["a1b2c3d4", "e5f6a7b8"]);
    expect(joinedRuleIds("a1b2c3d4")).toBeNull();
  });
});

describe("git push", () => {
  it("a rule keyed by the remote URL; never for a call the engine did not key", async () => {
    const A = "https://git.example.invalid/owner/a.git";
    const m = rememberKeyMatch({ kind: "git-push", url: A });
    expect(m).toEqual({ kind: "git-push", url: A });
    expect(rememberKeyMatch(null)).toBeNull();
    expect(rememberKeyMatch({ kind: "other", url: A } as never)).toBeNull();
    expect(validRememberMatch({ kind: "git-push", url: A, extra: 1 })).toBe(false);
    expect(describeRememberMatch(m as RememberMatch)).toMatch(
      /keeps history .* to https:\/\/git\.example\.invalid/,
    );
    const s = store();
    s.save(m as RememberMatch);
    expect(await s.hit({ kind: "git-push", url: A })).toHaveLength(1);
    expect(
      await s.hit({ kind: "git-push", url: "https://git.example.invalid/owner/b.git" }),
    ).toBeNull();
  });
});

describe("a part repeated word for word is one rule", () => {
  it("the same asking part twice is saved and named once", async () => {
    const p = await plan("make -C build; echo ==; make -C build; make test");
    expect(p?.ok).toBe(true);
    if (p?.ok && p.match.kind === "parts") {
      expect(p.match.parts.map((x) => x.argv.join(" "))).toEqual(["make -C build", "make test"]);
      expect(p.asking).toEqual(["make -C build", "make test"]);
    }
  });
});
