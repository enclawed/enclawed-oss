//#region src/enclawed/containment/exec-caches.ts
/**
* Implicit execution caches: what a later tool of the person runs, or prefers
* to its source, without any decision. Python's bytecode (a __pycache__
* entry, any .pyc or .pyo, a PEP 582 __pypackages__ tree: python imports a
* .pyc whose header matches the source's size and mtime), and the caches of
* transpilers and bundlers whose contents a dev server executes
* (node_modules/.cache: babel-loader, webpack, terser; node_modules/.vite;
* .parcel-cache; .turbo, whose outputs are restored in place). Never written
* by a contained run but an install (pip compiles its packages' bytecode).
* Data-only caches (.pytest_cache, .mypy_cache, .eslintcache) are not listed.
*/
const IMPLICIT_EXEC_CACHES = {
	dirs: [
		"__pycache__",
		"__pypackages__",
		".parcel-cache",
		".turbo",
		"venv",
		".venv",
		"conda-meta"
	],
	suffixes: [".pyc", ".pyo"],
	pairs: [
		["node_modules", ".cache"],
		["node_modules", ".vite"],
		[".venv", "bin"],
		[".venv", "Scripts"],
		["venv", "bin"],
		["venv", "Scripts"],
		["conda", "activate.d"],
		["conda", "deactivate.d"],
		["conda", "env_vars.d"],
		[".yarn", "releases"],
		[".yarn", "plugins"],
		[".yarn", "sdks"],
		[".angular", "cache"],
		[".next", "cache"],
		[".nx", "cache"]
	],
	under: [["node_modules", ".bin"]],
	files: [
		".clangd",
		".pnp.cjs",
		".pnp.loader.mjs",
		".pnp.data.json"
	]
};
/**
* Package-manager state: what the next run of any tool loads as installed
* code, structurally (not cache by cache). Written only by an install (or a
* person): never by a build, a test, a script a person approved or an MCP
* server.
*
*   node_modules/**: every installed package, a native addon's build
*     outputs included (node-gyp and cmake-js rebuild through an install);
*   dirs: yarn's state (.yarn: its cache zips PnP loads code from, unplugged,
*     releases, plugins, sdks, patches, install-state), pnpm's store, Ruby's
*     Bundler settings (.bundle), Maven's wrapper (.mvn), Cargo's
*     configuration directory (.cargo);
*   pairs: Bundler's installed gems (vendor/bundle), Gradle's wrapper
*     (gradle/wrapper);
*   prefixes: yarn's PnP loaders by any name (.pnp.js, .pnp.cjs, ...), pnpm's
*     hooks (.pnpmfile.cjs, pnpmfile.js);
*   files: JavaScript lockfiles (which package code an install fetches);
*   a Composer project's vendor directory (vendor/autoload.php: every php run
*     of the project loads it), found by its autoloader.
*
* Go's vendor/ (source an explicit go build reads) and Elixir's deps/ are not
* listed: their contents are built by the explicit command, not loaded.
*/
const PACKAGE_STATE = {
	nodeModules: true,
	dirs: [
		".yarn",
		".pnpm-store",
		".bundle",
		".mvn",
		".cargo",
		".terraform"
	],
	pairs: [
		["vendor", "bundle"],
		["gradle", "wrapper"],
		["vendor", "autoload.php"],
		["vendor", "composer"]
	],
	prefixes: [
		".pnp.",
		".pnpmfile.",
		"pnpmfile."
	],
	files: [
		"package-lock.json",
		"npm-shrinkwrap.json",
		"yarn.lock",
		"pnpm-lock.yaml",
		"bun.lock",
		"bun.lockb",
		".terraform.lock.hcl"
	]
};
/** A write inside node_modules: installed packages, native addon outputs included, change only through an install. */
function nodeModulesWrite(abs) {
	return abs.split("/").some((c) => c.toLowerCase() === "node_modules");
}
/**
* Is writing `abs` writing package-manager state (PACKAGE_STATE)? `isComposerVendor`:
* whether a directory named vendor holds Composer's autoloader.
*/
function packageStateTarget(abs, isComposerVendor = () => false) {
	const ps = parts(abs);
	if (ps.length === 0) return false;
	if (nodeModulesWrite(abs)) return true;
	const dirs = lower(PACKAGE_STATE.dirs);
	for (let i = 0; i < ps.length; i++) {
		if (dirs.includes(ps[i])) return true;
		if (i > 0 && PACKAGE_STATE.pairs.some(([a, b]) => ps[i - 1] === a && ps[i] === b)) return true;
	}
	const last = ps[ps.length - 1];
	if (lower(PACKAGE_STATE.prefixes).some((p) => last.startsWith(p)) || lower(PACKAGE_STATE.files).includes(last)) return true;
	const comps = abs.split("/").filter((c) => c !== "" && c !== ".");
	for (let i = 1; i <= comps.length; i++) if (comps[i - 1].toLowerCase() === "vendor" && isComposerVendor(`/${comps.slice(0, i).join("/")}`)) return true;
	return false;
}
/**
* The files a protected yarn configuration names to run: .yarnrc.yml's
* yarnPath (berry) and .yarnrc's yarn-path (classic), each resolved against
* its file's directory, from the configurations in `dirs`. yarn runs that
* file in place of itself.
*/
function yarnPathTargets(dirs, read) {
	const out = /* @__PURE__ */ new Set();
	for (const d of new Set(dirs)) for (const [name, re] of [
		[".yarnrc.yml", /^\s*["']?yarnPath["']?\s*:\s*(.+?)\s*$/gm],
		[".yarnrc", /^\s*["']?yarn-path["']?\s+(.+?)\s*$/gm],
		["pnpm-workspace.yaml", /^\s*["']?(?:pnpmfile|globalPnpmfile)["']?\s*:\s*(.+?)\s*$/gm],
		[".npmrc", /^\s*(?:pnpmfile|global-pnpmfile)\s*=\s*(.+?)\s*$/gm]
	]) {
		const text = read(`${d}/${name}`);
		if (text === null) continue;
		for (const m of text.matchAll(re)) {
			const v = m[1].replace(/\s+#.*$/, "").replace(/^(["'])(.*)\1$/, "$2");
			if (v) out.add(v.startsWith("/") ? normalizeAbs(v) : normalizeAbs(`${d}/${v}`));
		}
	}
	return [...out].toSorted();
}
/** An absolute path with `.` and `..` taken as written (the configuration's own text). */
function normalizeAbs(p) {
	const out = [];
	for (const c of p.split("/")) {
		if (c === "" || c === ".") continue;
		if (c === "..") out.pop();
		else out.push(c);
	}
	return `/${out.join("/")}`;
}
/**
* A virtual environment's packages (lib/pythonX.Y/site-packages; Lib on
* Windows), by name: a contained run of the environment's Python trusts them
* as toolchain code, so no contained run but an install writes them (builds
* and runs a person approved included). Every environment found at the start
* (a directory holding pyvenv.cfg) is covered by path too (./name-guard.c).
*/
const VENV_PACKAGE_PAIRS = [
	[".venv", "lib"],
	[".venv", "lib64"],
	[".venv", "Lib"],
	["venv", "lib"],
	["venv", "lib64"],
	["venv", "Lib"]
];
/** The components of an absolute path, as the name guard compares them (case-insensitive). */
function parts(abs) {
	return abs.split("/").filter((c) => c !== "" && c !== ".").map((c) => c.toLowerCase());
}
const lower = (xs) => xs.map((x) => x.toLowerCase());
/**
* Is writing `abs` (a file or directory to create or change) writing an
* implicit execution cache or a virtual environment's entry points or
* packages (the name guard's rules, ./name-guard.c)? `isVenv`: whether a
* directory is a virtual environment found on disk (holding pyvenv.cfg or
* conda-meta), for environments not named .venv or venv.
*/
function implicitExecTarget(abs, isVenv = () => false) {
	const ps = parts(abs);
	if (ps.length === 0) return false;
	const dirs = lower(IMPLICIT_EXEC_CACHES.dirs);
	const pairs = [...IMPLICIT_EXEC_CACHES.pairs, ...VENV_PACKAGE_PAIRS].map(([a, b]) => [a.toLowerCase(), b.toLowerCase()]);
	const under = IMPLICIT_EXEC_CACHES.under.map(([a, b]) => [a.toLowerCase(), b.toLowerCase()]);
	for (let i = 0; i < ps.length; i++) {
		if (dirs.includes(ps[i])) return true;
		if (i > 0 && pairs.some(([a, b]) => ps[i - 1] === a && ps[i] === b)) return true;
		if (under.some(([a, b]) => ps[i] === b && ps.slice(0, i).includes(a))) return true;
	}
	const last = ps[ps.length - 1];
	if (lower(IMPLICIT_EXEC_CACHES.files).includes(last)) return true;
	if (lower(IMPLICIT_EXEC_CACHES.suffixes).some((x) => last.length > x.length && last.endsWith(x))) return true;
	if (last === "pyvenv.cfg") return true;
	const comps = abs.split("/").filter((c) => c !== "" && c !== ".");
	for (let i = comps.length; i >= 1; i--) if (isVenv(`/${comps.slice(0, i).join("/")}`)) return true;
	return false;
}
//#endregion
//#region src/enclawed/containment/write-invariant.ts
/** Hidden names that are data only: ignore lists, placeholders, editor formatting. */
const HIDDEN_DATA_NAMES = [
	".gitignore",
	".dockerignore",
	".prettierignore",
	".eslintignore",
	".npmignore",
	".gitkeep",
	".keep",
	".editorconfig",
	".env.example",
	".env.sample",
	".env.template"
];
/** Build tools' own state inside their output directories (ninja's logs, cmake's API, cargo's fingerprints). */
const OUTPUT_HIDDEN_NAMES = [
	".deps",
	".ninja_log",
	".ninja_deps",
	".ninja_lock",
	".cmake",
	".fingerprint",
	".cargo-lock",
	".rustc_info.json",
	".package-cache",
	".gitignore",
	".hgignore"
];
const isHidden = (c) => c.startsWith(".") && c !== "." && c !== "..";
/**
* Why a write without a person of `rel` (its components below the project)
* breaks rule B, or null. `inGitDir`: the path lies inside a git directory
* (decided by the git-directory rules). `inOutput`: inside a contained build's
* declared output directory.
*/
function ruleBViolation(rel, o = {}) {
	if (rel.length === 0 || o.inGitDir) return null;
	for (let i = 0; i < rel.length; i++) {
		const c = rel[i];
		if (!isHidden(c)) continue;
		if (i === rel.length - 1 && HIDDEN_DATA_NAMES.includes(c)) continue;
		if (o.inOutput && OUTPUT_HIDDEN_NAMES.includes(c)) continue;
		if (c.toLowerCase() === ".github" && i + 2 < rel.length && /^(?:workflows|actions)$/i.test(rel[i + 1]) && !rel.slice(i + 1).some(isHidden)) return null;
		return `its path has the hidden name ${c}, which tools may read by themselves`;
	}
	return null;
}
//#endregion
export { PACKAGE_STATE as a, packageStateTarget as c, IMPLICIT_EXEC_CACHES as i, yarnPathTargets as l, OUTPUT_HIDDEN_NAMES as n, VENV_PACKAGE_PAIRS as o, ruleBViolation as r, implicitExecTarget as s, HIDDEN_DATA_NAMES as t };
