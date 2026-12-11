/** Every exec-config name, as data (lower case, NFC). */
const EXEC_CONFIG_NAMES = {
	segments: [
		".git",
		".hg",
		".sl",
		".jj",
		".github",
		".husky",
		".githooks",
		".lefthook",
		".lefthook-local",
		".devcontainer",
		".idx",
		".direnv",
		".mise",
		".claude",
		".codex",
		".gemini",
		".cursor",
		".kiro",
		".opencode",
		".amp",
		".clinerules",
		".roo",
		".windsurf",
		".amazonq",
		".continue",
		".kilocode",
		".junie",
		".trae",
		".qwen",
		".crush",
		".factory",
		".augment",
		".claude-plugin",
		".vscode",
		".idea",
		".fleet",
		".zed",
		".theia"
	],
	files: [
		".mcp.json",
		".lsp.json",
		".worktreeinclude",
		"mcp.json",
		"mcp_config.json",
		"mcp_settings.json",
		"cline_mcp_settings.json",
		"opencode.json",
		"opencode.jsonc",
		"crush.json",
		".crush.json",
		".aider.conf.yml",
		".aider.conf.yaml",
		".envrc",
		".autoenv.zsh",
		".autoenv_leave.zsh",
		".env.leave",
		"mise.toml",
		".mise.toml",
		"rtx.toml",
		".rtx.toml",
		".gitmodules",
		".gitattributes",
		".npmrc",
		".yarnrc",
		".yarnrc.yml",
		".pnpmfile.cjs",
		"package.json",
		"bunfig.toml",
		".bunfig.toml",
		".pre-commit-config.yaml",
		".pre-commit-config.yml",
		".overcommit.yml",
		...["", "."].flatMap((dot) => ["lefthook", "lefthook-local"].flatMap((n) => [
			"yml",
			"yaml",
			"toml",
			"json",
			"jsonc"
		].map((ext) => `${dot}${n}.${ext}`))),
		".lintstagedrc",
		".lintstagedrc.json",
		".lintstagedrc.yaml",
		".lintstagedrc.yml",
		".lintstagedrc.js",
		".lintstagedrc.mjs",
		".lintstagedrc.cjs",
		"lint-staged.config.js",
		"lint-staged.config.mjs",
		"lint-staged.config.cjs",
		".devcontainer.json",
		".gitpod.yml",
		".gitpod.yaml",
		".replit",
		"replit.nix",
		".exrc",
		".nvimrc",
		".nvim.lua",
		".vimrc",
		".gvimrc",
		".lvimrc",
		".lazy.lua",
		"sitecustomize.py",
		"usercustomize.py",
		"rust-toolchain",
		"rust-toolchain.toml",
		".tool-versions",
		".python-version",
		".ruby-version",
		".node-version",
		".nvmrc",
		".java-version",
		".sdkmanrc",
		"pnpm-workspace.yaml",
		".pnp.js",
		"gradle.properties",
		".sbtopts",
		".jvmopts",
		"global.json",
		"directory.build.props",
		"directory.build.targets",
		"directory.packages.props",
		"nuget.config",
		"go.work",
		".irbrc",
		".pryrc",
		".pdbrc",
		".user.ini",
		".rprofile",
		".renviron",
		"rprofile.site",
		".octaverc",
		"startup.m",
		".ghci",
		".erlang",
		".iex.exs",
		".gdbinit",
		".lldbinit"
	],
	suffixes: [
		".mcp.json",
		".code-workspace",
		".theia-workspace"
	],
	suffixesBelow: [["site-packages", ".pth"], ["dist-packages", ".pth"]],
	affixes: [
		["mise.", ".toml"],
		[".mise.", ".toml"],
		["rtx.", ".toml"],
		[".rtx.", ".toml"]
	],
	sequences: [
		[".cargo", "config"],
		[".cargo", "config.toml"],
		[".config", "mise"],
		[".config", "mise.toml"],
		["mise", "config.toml"],
		[".config", "gh"],
		[
			".local",
			"share",
			"gh"
		],
		["github cli"]
	]
};
/** The plain names of EXEC_CONFIG_NAMES (kept for callers of the older lists). */
const EXEC_CONFIG_SEGMENTS = EXEC_CONFIG_NAMES.segments;
const EXEC_CONFIG_FILES = EXEC_CONFIG_NAMES.files;
const HOST_PLATFORM = process.platform === "win32" ? "win32" : "posix";
const SHORT_NAME = /~\d/;
const DRIVE = /^[a-z]:$/;
/**
* The components of `absPath` as the names a file system compares (lower
* case, NFC), or null when a component cannot be named with certainty (the
* caller then treats the path as exec-config). On every platform each
* component is matched without its trailing dots and spaces: Windows, and a
* Windows file system mounted elsewhere (WSL's /mnt/c, SMB, vfat, exFAT,
* NTFS), opens `.mcp.json.` and `.github ` as `.mcp.json` and `.github`; on
* another file system such a name is only an odd name, and asking for it
* costs nothing. A name made only of dots and spaces (not `.` or `..`)
* refuses. A `:` after the drive (an alternate data stream such as
* `.mcp.json::$DATA`) refuses on Windows; elsewhere the name is matched as
* what comes before its first `:` too. With Windows rules (`platform:
* "win32"`, also for a path on a Windows file system), an unresolved short
* name (`CLAUDE~1`) refuses.
*/
function execConfigParts(absPath, how = {}) {
	const parts = absPath.normalize("NFC").toLowerCase().split(/[\\/]+/);
	const win = (how.platform ?? HOST_PLATFORM) === "win32";
	const out = [];
	let prefix = true;
	for (const raw of parts) {
		if (prefix && (raw === "" || win && (raw === "?" || raw === "."))) {
			out.push(raw);
			continue;
		}
		if (prefix && win && DRIVE.test(raw)) {
			prefix = false;
			out.push(raw);
			continue;
		}
		prefix = false;
		if (raw === "" || raw === "." || raw === "..") {
			out.push(raw);
			continue;
		}
		if (win && raw.includes(":")) return null;
		const name = raw.replace(/[. ]+$/, "");
		if (name === "") return null;
		if (win && !how.resolved && SHORT_NAME.test(name)) return null;
		const colon = name.indexOf(":");
		if (colon >= 0) {
			const stem = name.slice(0, colon).replace(/[. ]+$/, "");
			if (stem === "") return null;
			out.push(stem);
		}
		out.push(name);
	}
	return out;
}
function nameIsExecConfig(base, extraFiles) {
	return EXEC_CONFIG_FILES.includes(base) || extraFiles.includes(base) || EXEC_CONFIG_NAMES.suffixes.some((x) => base.endsWith(x) && base !== x) || EXEC_CONFIG_NAMES.affixes.some(([a, z]) => base.startsWith(a) && base.endsWith(z) && base.length >= a.length + z.length);
}
function isExecConfigPath(absPath, extra = {}, how = {}) {
	const parts = execConfigParts(absPath, how);
	if (parts === null) return true;
	if (parts.length >= 3 && parts.at(-1) === "exclude" && parts.at(-2) === "info" && parts.at(-3) === ".git" && !parts.slice(0, -3).some((p) => EXEC_CONFIG_NAMES.segments.includes(p))) return false;
	const segs = new Set([...EXEC_CONFIG_SEGMENTS, ...(extra?.segments ?? []).map((s) => s.toLowerCase())]);
	const ci = ciDefinitionAt(parts);
	if (parts.some((p, i) => segs.has(p) && !(ci >= 0 && i === ci && p === ".github"))) return true;
	if (EXEC_CONFIG_NAMES.sequences.some((seq) => parts.some((_, i) => seq.every((s, k) => parts[i + k] === s)))) return true;
	const last = parts.findLast(Boolean) ?? "";
	const colon = last.indexOf(":");
	const bases = colon < 0 ? [last] : [last, last.slice(0, colon).replace(/[. ]+$/, "")];
	const extraFiles = (extra?.files ?? []).map((s) => s.toLowerCase());
	return bases.some((base) => EXEC_CONFIG_NAMES.suffixesBelow.some(([d, x]) => base.endsWith(x) && base !== x && parts.slice(0, -1).includes(d)) || nameIsExecConfig(base, extraFiles));
}
/**
* A write target given as the agent named it (`abs`) and as the file system
* resolves it (`real`, realpathNearest: the final path of its existing part).
* Either form naming exec-config makes it exec-config. A short name in `abs`
* is left to `real`, which resolved it when it names an existing file (a new
* component is created under its literal name).
*/
function isExecConfigTarget(abs, real, extra = {}, platform, windowsFs = false) {
	if (windowsFs) return isExecConfigPath(abs, extra, { platform: "win32" }) || real !== null && real !== "" && isExecConfigPath(real, extra, { platform: "win32" });
	const resolved = real !== null && real !== "";
	return isExecConfigPath(abs, extra, {
		platform,
		resolved
	}) || resolved && isExecConfigPath(real, extra, {
		platform,
		resolved: true
	});
}
/**
* A directory whose files configure what runs later: one named by an
* exec-config segment (.git, .claude, ...), one inside it, or a directory on
* the way to an exec-config sequence (.cargo, .config). Removing it removes
* that configuration.
*/
function isExecConfigDir(absDir, extra = {}) {
	const parts = execConfigParts(absDir);
	if (parts === null) return true;
	const base = parts.findLast(Boolean) ?? "";
	return isExecConfigPath(absDir, extra) || isExecConfigPath(`${absDir}/x`, extra) || EXEC_CONFIG_NAMES.sequences.some((seq) => seq.length > 1 && seq[0] === base);
}
const BUILD_FILES = new Set([
	"makefile",
	"gnumakefile",
	"makefile.am",
	"makefile.in",
	"cmakelists.txt",
	"cmakepresets.json",
	"cmakeuserpresets.json",
	"meson.build",
	"meson_options.txt",
	"meson.options",
	"build.gradle",
	"build.gradle.kts",
	"settings.gradle",
	"settings.gradle.kts",
	"pom.xml",
	"setup.py",
	"setup.cfg",
	"pyproject.toml",
	"build.rs",
	"cargo.toml",
	"configure.ac",
	"configure.in",
	"sconstruct",
	"sconscript",
	"build",
	"build.bazel",
	"workspace",
	"workspace.bazel",
	"module.bazel",
	"justfile",
	".justfile",
	"taskfile.yml",
	"taskfile.yaml",
	"configure",
	"rakefile",
	"gruntfile.js",
	"gruntfile.cjs",
	"gruntfile.coffee",
	"gruntfile.ts",
	"gulpfile.js",
	"gulpfile.cjs",
	"gulpfile.mjs",
	"gulpfile.ts",
	"gulpfile.babel.js",
	"noxfile.py",
	"tox.ini",
	"gemfile",
	"guardfile",
	"capfile",
	"podfile",
	"fastfile",
	"berksfile",
	"vagrantfile",
	"brewfile",
	"jenkinsfile",
	"procfile",
	"dangerfile"
]);
const BUILD_EXTENSIONS = [
	".mk",
	".cmake",
	".bzl"
];
const AGENT_HOSTS = EXEC_CONFIG_NAMES.segments.slice(EXEC_CONFIG_NAMES.segments.indexOf(".claude"), EXEC_CONFIG_NAMES.segments.indexOf(".augment") + 1);
/**
* An agent instruction file: text an agent CLI loads into its context on its
* own at the start of every session in the project (CLAUDE.md, AGENTS.md,
* GEMINI.md, .cursorrules, .windsurfrules, ...), at any depth. Derived from
* the agent hosts' own names: `<HOST>.md` and `<HOST>.local.md` for each,
* AGENTS.md (read by several), and `.<host>rules`. An agent's edit of one is
* kept in history and named for review like a build file: it changes what a
* future session is told, not what runs.
*/
function isAgentInstructionPath(p) {
	const base = p.normalize("NFC").toLowerCase().split(/[\\/]+/).findLast(Boolean) ?? "";
	return ["agents", ...AGENT_HOSTS.map((h) => h.slice(1))].some((n) => base === `${n}.md` || base === `${n}.local.md` || base === `.${n}rules`) || base === "copilot-instructions.md";
}
/** A build file: what a build reads to know what to run (Makefile, CMakeLists.txt, pyproject.toml, ...). */
function isBuildFilePath(p) {
	const parts = p.normalize("NFC").toLowerCase().split(/[\\/]+/);
	const base = parts.findLast(Boolean) ?? "";
	return BUILD_FILES.has(base) || BUILD_EXTENSIONS.some((x) => base.endsWith(x) && base !== x) || ciDefinitionAt((execConfigParts(p) ?? parts).filter(Boolean)) >= 0;
}
/**
* Where a path's `.github` is when the path is a CI definition below it
* (`.github/workflows/...`, `.github/actions/...`, a file, not the directory
* itself), or -1. Path parts in lower case.
*/
function ciDefinitionAt(parts) {
	for (let i = 0; i + 2 < parts.length; i++) if (parts[i] === ".github" && (parts[i + 1] === "workflows" || parts[i + 1] === "actions")) return i;
	return -1;
}
//#endregion
export { isExecConfigPath as a, isExecConfigDir as i, isAgentInstructionPath as n, isExecConfigTarget as o, isBuildFilePath as r, EXEC_CONFIG_NAMES as t };
