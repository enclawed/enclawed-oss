// A git configuration listing cut short by its time limit (a loaded machine)
// is read again with a longer limit before it fails closed: a slow git is not
// a configuration that starts programs (the bash replay's lone false
// positive, git-config-runs-programs on `git ls-files`, under load).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { gitConfigEntriesOf } from "./fs-probe.js";

let root: string;
beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-git-slow-")));
  spawnSync("git", ["init", "-q", path.join(root, "r")]);
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

it("a git that answers late the first time is read again; one that never answers fails closed", () => {
  const real = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
  const mark = path.join(root, "first");
  const slow = path.join(root, "slow-git");
  fs.writeFileSync(
    slow,
    `#!/bin/sh\nif [ ! -e '${mark}' ]; then : > '${mark}'; sleep 7; fi\nexec '${real}' "$@"\n`,
    { mode: 0o755 },
  );
  const env = { HOME: root, PATH: "/usr/bin:/bin" };
  const gitDir = path.join(root, "r", ".git");
  const e = gitConfigEntriesOf(gitDir, env, { gitBin: slow });
  expect(e).not.toBeNull();
  expect(e?.some((x) => x.key === "core.bare")).toBe(true);
  const never = path.join(root, "never-git");
  fs.writeFileSync(never, "#!/bin/sh\nexit 3\n", { mode: 0o755 });
  expect(gitConfigEntriesOf(gitDir, env, { gitBin: never })).toBeNull();
}, 60_000);
