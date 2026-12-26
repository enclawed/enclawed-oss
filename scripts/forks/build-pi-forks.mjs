// Usage: node scripts/forks/build-pi-forks.mjs <out-dir>   (then npm publish each tarball, pi-mcp first)
// Rebuilds @enclawed/pi-mcp (1.6.0) and @enclawed/pi-coding-agent (1.6.2) from the upstream 1.6.0
// tarballs: cross-spawn 7.0.6 -> 7.1.2 (GHSA-ghv9-86vm-4v8m); pi-coding-agent's minimatch 11.0.3 ->
// 11.0.10 (GHSA-hqmv-qgp3-jx75, GHSA-3924-r96c-gp9w; upstream 1.7.0 still pins 11.0.3); pi-coding-agent's self-contained dist/bundle
// (pi's own standalone CLI, never loaded by Enclawed, carries an inlined cross-spawn 7.0.6) and its
// `pi` bin removed. No other change.
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
  appendFileSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
const out = process.argv[2];
const VER = "1.6.0";
const NOTE = (extra) =>
  `\n\n---\n\nEnclawed repackaging of the upstream ${VER} release (MIT): cross-spawn pinned to 7.1.2 for GHSA-ghv9-86vm-4v8m${extra}; no other code changes.\n`;
function fork(upstream, name, edit, { version = VER, note = "" } = {}) {
  const dir = mkdtempSync(join(out, "w-"));
  execFileSync("npm", ["pack", "-q", `${upstream}@${VER}`], { cwd: dir });
  const tgz = readdirSync(dir).find((f) => f.endsWith(".tgz"));
  execFileSync("tar", ["xzf", tgz], { cwd: dir });
  const pkgDir = join(dir, "package");
  const pj = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
  pj.name = name;
  pj.version = version;
  pj.dependencies["cross-spawn"] = "7.1.2";
  pj.publishConfig = { access: "public" };
  delete pj.scripts;
  edit?.(pj, pkgDir);
  writeFileSync(join(pkgDir, "package.json"), JSON.stringify(pj, null, "\t") + "\n");
  appendFileSync(join(pkgDir, "README.md"), NOTE(note));
  execFileSync("npm", ["pack", "-q", "--ignore-scripts", "--pack-destination", out], {
    cwd: pkgDir,
    stdio: "inherit",
  });
  rmSync(dir, { recursive: true, force: true });
}
fork("@earendil-works/pi-mcp", "@enclawed/pi-mcp");
fork(
  "@earendil-works/pi-coding-agent",
  "@enclawed/pi-coding-agent",
  (pj, d) => {
    pj.dependencies["@earendil-works/pi-mcp"] = `npm:@enclawed/pi-mcp@${VER}`;
    delete pj.bin;
    delete pj.exports["./rpc-entry"];
    rmSync(join(d, "dist/bundle"), { recursive: true, force: true });
    if (Array.isArray(pj.files)) {
      pj.files = pj.files.filter((f) => !String(f).includes("bundle"));
    }
    pj.dependencies.minimatch = "11.0.10";
  },
  { version: "1.6.2", note: ", minimatch pinned to 11.0.10 for GHSA-hqmv-qgp3-jx75 and GHSA-3924-r96c-gp9w" },
);
