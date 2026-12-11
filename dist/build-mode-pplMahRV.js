import fs from "node:fs";
import path from "node:path";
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
//#region src/enclawed/containment/build-mode.ts
/** Directories the containment finds programs in (./plan.ts PROGRAM_DIRS). */
const BUILD_PROGRAM_DIRS = [
	"/usr/local/bin",
	"/usr/bin",
	"/bin",
	"/usr/sbin",
	"/sbin"
];
/**
* The toolchain a build may run besides the project-script tools: build
* systems, compilers, binutils and what build scripts commonly call. A name
* this host does not have is left out; a build that needs something missing
* fails, which changes nothing.
*/
const BUILD_TOOLCHAIN_PROGRAMS = [
	"cmake",
	"ctest",
	"cpack",
	"make",
	"gmake",
	"ninja",
	"ninja-build",
	"samu",
	"meson",
	"cargo",
	"rustc",
	"rustdoc",
	"cargo-clippy",
	"clippy-driver",
	"rustfmt",
	"cargo-fmt",
	"go",
	"gofmt",
	"cc",
	"c++",
	"cpp",
	"gcc",
	"g++",
	"clang",
	"clang++",
	"gfortran",
	"f95",
	"ld",
	"ld.bfd",
	"ld.gold",
	"ld.lld",
	"lld",
	"as",
	"ar",
	"ranlib",
	"nm",
	"objcopy",
	"objdump",
	"strip",
	"readelf",
	"size",
	"strings",
	"c++filt",
	"addr2line",
	"gcc-ar",
	"gcc-nm",
	"gcc-ranlib",
	"pkg-config",
	"pkgconf",
	"python3",
	"perl",
	"install",
	"m4",
	"bison",
	"flex",
	"patch",
	"file",
	"nproc",
	"getconf",
	"hostname",
	"git",
	"ccache"
];
/**
* The read-only system trees a toolchain loads besides its programs' own
* libraries: headers, compiler internals (cc1, collect2, crt files, libgcc),
* static and shared libraries, CMake's modules and package files.
*/
const BUILD_TOOLCHAIN_DIRS = [
	"/usr/bin",
	"/usr/sbin",
	"/usr/include",
	"/usr/lib",
	"/usr/lib32",
	"/usr/lib64",
	"/usr/libexec",
	"/usr/share"
];
/**
* Where vendor toolchains install themselves (CUDA in /usr/local/cuda-*,
* MPICH or Open MPI in /usr/local/<name>, /opt/rocm, /opt/intel,
* /opt/nvidia/hpc_sdk): each entry of these directories is offered to a
* build read-only, a link (/usr/local/cuda -> /etc/alternatives/cuda ->
* /usr/local/cuda-13.1) with the links it goes through, unless it holds a
* file that may hold a credential (buildToolchainTrees). /usr/local/etc and
* /usr/local/src are configuration and sources, not toolchains: never.
*/
const BUILD_TOOLCHAIN_PARENTS = ["/usr/local", "/opt"];
const NOT_TOOLCHAIN = new Set([
	"etc",
	"src",
	"games"
]);
/** Environment of every contained build: the tools that could reach the network told they cannot. */
const BUILD_ENV = {
	CARGO_NET_OFFLINE: "true",
	GOPROXY: "off",
	GOTOOLCHAIN: "local",
	GOFLAGS: "-mod=readonly"
};
/** Mount points of this host (from /proc/self/mountinfo), or null when they cannot be read. */
function hostMountPoints() {
	try {
		return fs.readFileSync("/proc/self/mountinfo", "utf8").split("\n").map((l) => l.split(" ")[4]).filter((p) => typeof p === "string" && p.startsWith("/")).map((p) => p.replace(/\\040/g, " "));
	} catch {
		return null;
	}
}
/**
* The toolchain trees of this host as directories to bind read-only. A tree
* with another file system mounted below it (WSL mounts its GPU drivers under
* /usr/lib) cannot be bound whole from a user namespace (the kernel refuses
* a bind that would uncover what the inner mount hides): its subdirectories
* are bound instead, each one holding a mount point split again, and the
* mount points themselves are left out. Files directly in such a tree are
* left out too (a build that needs one fails, which changes nothing).
*/
function buildToolchainDirs(dirs = BUILD_TOOLCHAIN_DIRS) {
	const mounts = hostMountPoints() ?? [];
	const isDir = (p) => {
		try {
			return fs.lstatSync(p).isDirectory();
		} catch {
			return false;
		}
	};
	const out = [];
	const add = (d, depth) => {
		if (!isDir(d) || mounts.includes(d)) return;
		if (!mounts.some((m) => m.startsWith(`${d}/`))) {
			out.push(d);
			return;
		}
		if (depth > 4) return;
		let names = [];
		try {
			names = fs.readdirSync(d).toSorted();
		} catch {
			return;
		}
		for (const n of names) add(path.join(d, n), depth + 1);
	};
	for (const d of dirs) add(d, 0);
	return out;
}
/**
* A file name that may hold a credential (private keys, key stores, token
* files, environment files): a tree holding one is not offered to a build.
* A .pem or .key file only when it holds a private key (toolchains ship CA
* bundles and public certificates).
*/
const CREDENTIAL_NAME = /^(?:\.env(?:\..+)?|id_(?:rsa|dsa|ecdsa|ed25519|xmss)(?:_sk)?|\.netrc|\.pgpass|\.git-credentials|\.npmrc|\.pypirc|\.htpasswd|credentials(?:\.json|\.toml|\.yml|\.yaml)?|.*\.(?:p12|pfx|jks|keystore|kdbx|ppk|ovpn|gpg))$/i;
const KEY_FILE = /\.(?:pem|key)$/i;
/** Whether `p` (a file) may hold a credential, by its name (and, for .pem/.key, a private key in it). */
function credentialFile(p) {
	const base = path.basename(p);
	if (/\.env\.(?:example|sample|template|dist|defaults)$/i.test(base)) return false;
	if (CREDENTIAL_NAME.test(base)) return true;
	if (KEY_FILE.test(base)) try {
		const fd = fs.openSync(p, "r");
		try {
			const buf = Buffer.alloc(64 * 1024);
			const n = fs.readSync(fd, buf, 0, buf.length, 0);
			return /PRIVATE KEY/.test(buf.subarray(0, n).toString("latin1"));
		} finally {
			fs.closeSync(fd);
		}
	} catch {
		return true;
	}
	return false;
}
/** A tree that holds no credential file (bounded walk, links not followed); false when too large to tell. */
function credentialFree(root, maxEntries = 4e5) {
	let left = maxEntries;
	const stack = [root];
	while (stack.length) {
		const d = stack.pop();
		let ents;
		try {
			ents = fs.readdirSync(d, { withFileTypes: true });
		} catch {
			continue;
		}
		for (const e of ents) {
			if (--left < 0) return false;
			const p = path.join(d, e.name);
			if (e.isDirectory()) stack.push(p);
			else if (e.isFile() && credentialFile(p)) return false;
		}
	}
	return true;
}
const treeVerdicts = /* @__PURE__ */ new Map();
/**
* The vendor toolchain trees offered to a build (BUILD_TOOLCHAIN_PARENTS):
* each directory entry (bound read-only as it is) and each link to a
* directory (shown with its chain of links), when the tree it leads to holds
* no credential file. Walked once per process.
*/
function buildToolchainTrees(parents = BUILD_TOOLCHAIN_PARENTS) {
	const out = [];
	for (const parent of parents) {
		let names = [];
		try {
			names = fs.readdirSync(parent).toSorted();
		} catch {
			continue;
		}
		for (const n of names) {
			const p = path.join(parent, n);
			if (NOT_TOOLCHAIN.has(n)) continue;
			let real;
			try {
				real = fs.realpathSync(p);
				if (!fs.statSync(real).isDirectory()) continue;
			} catch {
				continue;
			}
			if (![...parents, "/usr"].some((x) => real.startsWith(`${x}/`)) || [
				"/usr/local/etc",
				"/usr/local/src",
				...parents.map((x) => path.join(x, "etc"))
			].some((x) => real === x || real.startsWith(`${x}/`))) continue;
			let ok = treeVerdicts.get(real);
			if (ok === void 0) {
				ok = credentialFree(real);
				treeVerdicts.set(real, ok);
			}
			if (ok) out.push(p);
		}
	}
	return out;
}
/** The program directories of the vendor trees a build sees (each tree's bin), for its PATH. */
function buildToolchainPath(trees) {
	const dirs = trees.flatMap((t) => /\/s?bin$/.test(t) ? [t] : [path.join(t, "bin")]);
	return [...new Set(dirs)].filter((b) => {
		try {
			return fs.statSync(b).isDirectory();
		} catch {
			return false;
		}
	});
}
/**
* The device nodes a GPU grant may show a contained build, and the driver
* directories (read-only) the user-space driver loads from:
*
*   WSL:            /dev/dxg (the Windows GPU paravirtualization device),
*                   /usr/lib/wsl/lib (libcuda, libdxcore, libd3d12) and
*                   /usr/lib/wsl/drivers (the driver store);
*   NVIDIA (Linux): /dev/nvidia[0-9]*, /dev/nvidiactl, /dev/nvidia-uvm,
*                   /dev/nvidia-uvm-tools, /dev/nvidia-modeset,
*                   /dev/nvidia-caps/*;
*   DRM:            render nodes only (/dev/dri/renderD*), never the
*                   display (card*) nodes.
*
* Device nodes give no file and no network access, but they reach the GPU
* kernel driver (on WSL, through the hypervisor to the Windows host's
* graphics driver): code in the build can use the GPU and the driver's full
* request surface. So they are shown only to a contained build of a project
* the person granted GPU use (never to a run with code pins, never by an
* environment variable or a project file).
*/
const GPU_DEVICE = /^\/dev\/(?:dxg|nvidia\d+|nvidiactl|nvidia-uvm|nvidia-uvm-tools|nvidia-modeset|nvidia-caps\/nvidia-cap\d+|dri\/renderD\d+)$/;
const GPU_DRIVER_DIRS = ["/usr/lib/wsl/lib", "/usr/lib/wsl/drivers"];
/** The GPU device nodes and driver directories this host has (empty when it has none). */
function hostGpu() {
	const devices = [];
	const add = (p) => {
		try {
			if (GPU_DEVICE.test(p) && fs.statSync(p).isCharacterDevice()) devices.push(p);
		} catch {}
	};
	add("/dev/dxg");
	for (const [dir, prefix] of [
		["/dev", "/dev/"],
		["/dev/nvidia-caps", "/dev/nvidia-caps/"],
		["/dev/dri", "/dev/dri/"]
	]) {
		let names = [];
		try {
			names = fs.readdirSync(dir).toSorted();
		} catch {
			continue;
		}
		for (const n of names) if (prefix + n !== "/dev/dxg") add(prefix + n);
	}
	const dirs = GPU_DRIVER_DIRS.filter((d) => {
		try {
			return fs.statSync(d).isDirectory();
		} catch {
			return false;
		}
	});
	return {
		devices,
		dirs: devices.length ? dirs : []
	};
}
/** What a contained build without the GPU grant says when it fails on a host that has a GPU. */
const NO_GPU_NOTICE = "this build ran without the GPU: the contained build shows no GPU device unless the person granted GPU use for this project";
//#endregion
export { implicitExecTarget as _, GPU_DRIVER_DIRS as a, buildToolchainPath as c, HIDDEN_DATA_NAMES as d, OUTPUT_HIDDEN_NAMES as f, VENV_PACKAGE_PAIRS as g, PACKAGE_STATE as h, GPU_DEVICE as i, buildToolchainTrees as l, IMPLICIT_EXEC_CACHES as m, BUILD_PROGRAM_DIRS as n, NO_GPU_NOTICE as o, ruleBViolation as p, BUILD_TOOLCHAIN_PROGRAMS as r, buildToolchainDirs as s, BUILD_ENV as t, hostGpu as u, packageStateTarget as v, yarnPathTargets as y };
