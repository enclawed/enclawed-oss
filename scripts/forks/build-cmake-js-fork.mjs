// Usage: node scripts/forks/build-cmake-js-fork.mjs <out-dir>   (then npm publish the tarball)
// Rebuilds @enclawed/cmake-js 8.0.1 from the upstream cmake-js 8.0.0 tarball (MIT) on tar 8.0.2:
// every tar release before 8 is affected by the tar advisories of 2026-12-02, and upstream 8.0.0
// (the latest) requires tar ^7.5.6. tar 8 has no Node.js stream interface, so the one place
// cmake-js uses tar (Downloader#downloadTgz: a gunzip stream piped into tar.extract) gives the
// stream to tar 8's extract() as its input instead. node-llama-cpp reaches cmake-js; the
// workspace points cmake-js at this fork. No other change.
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const out = process.argv[2];
if (!out) {
  console.error("usage: node scripts/forks/build-cmake-js-fork.mjs <out-dir>");
  process.exit(2);
}
const UPSTREAM = "8.0.0";
const VERSION = "8.0.1";
const TAR = "8.0.2";

const dir = mkdtempSync(join(out, "w-"));
execFileSync("npm", ["pack", "-q", `cmake-js@${UPSTREAM}`], { cwd: dir });
const tgz = readdirSync(dir).find((f) => f.endsWith(".tgz"));
execFileSync("tar", ["xzf", tgz], { cwd: dir });
const pkgDir = join(dir, "package");

const pj = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
pj.name = "@enclawed/cmake-js";
pj.version = VERSION;
pj.dependencies.tar = TAR;
pj.engines = { node: ">=22" }; // tar 8 needs Node.js 22
pj.publishConfig = { access: "public" };
delete pj.scripts;
writeFileSync(join(pkgDir, "package.json"), JSON.stringify(pj, null, "\t") + "\n");

const file = join(pkgDir, "lib", "downloader.js");
const src = readFileSync(file, "utf8");
const old = `		const gunzip = zlib.createGunzip()
		const extractor = tar.extract(options)
		gunzip.pipe(extractor)
		const sum = await this.downloadToStream(url, gunzip, options.hash)
		this.testSum(url, sum, options)
		return sum`;
const replacement = `		const gunzip = zlib.createGunzip()
		// tar 8: extract() reads its input (a Node.js Readable is an async iterable of chunks);
		// the directory must exist. A failed extraction stops the download.
		const { hash, sum: expected, ...tarOptions } = options
		fs.mkdirSync(tarOptions.cwd, { recursive: true })
		const extracted = tar.extract({ ...tarOptions, input: gunzip }).catch((err) => {
			gunzip.destroy(err)
			throw err
		})
		const [sum] = await Promise.all([this.downloadToStream(url, gunzip, hash), extracted])
		this.testSum(url, sum, { ...options, sum: expected })
		return sum`;
if (src.split(old).length !== 2) {
  throw new Error(
    "lib/downloader.js: the upstream downloadTgz is not the expected code; review the fork",
  );
}
writeFileSync(file, src.replace(old, replacement));

appendFileSync(
  join(pkgDir, "README.md"),
  `\n\n---\n\nEnclawed repackaging of the upstream cmake-js ${UPSTREAM} release (MIT): tar ${TAR} for the tar advisories of 2026-12-02 (every tar before 8), with Downloader#downloadTgz on the tar 8 interface; no other code changes.\n`,
);
execFileSync("npm", ["pack", "-q", "--ignore-scripts", "--pack-destination", out], {
  cwd: pkgDir,
  stdio: "inherit",
});
rmSync(dir, { recursive: true, force: true });
