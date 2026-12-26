import { n as getRuntime } from "./runtime-Dt7e6nAN.js";
import { n as resolvePreferredEnclawedTmpDir } from "./tmp-enclawed-dir-Dv5ezX8B.js";
import { c as isInsideExact, d as nodeFsProbe, f as pathWords, g as trustedBinary, i as expandHome, l as isProtectedPath, m as realpathNearestSync, n as comparablePath, s as isInside$1, t as attachedOptionValues, v as untrustedBinaryReason, y as windowsSemanticsFs } from "./fs-probe-N1HAqz6B.js";
import { N as showPath, j as quoteUntrusted, v as credentialLike } from "./secret-content-BLcHQeV3.js";
import { n as pathMatchesEntry, t as isInsideDir } from "./history-paths-D8bZXiCZ.js";
import { c as hardwareRootHealth, d as hardwareRootPresent, f as hardwareRootRequired, l as hardwareRootInfo } from "./hardware-root-BelRzNAC.js";
import { n as CAPABILITY } from "./skill-capabilities-C6IFXcog.js";
import { n as enclawedOwnedRoots, t as enclawedOwnedRootOf } from "./enclawed-owned-roots-wqJkQ5mX.js";
import { a as isExecConfigPath, o as isExecConfigTarget, r as isBuildFilePath } from "./path-names-0AhPasBF.js";
import { a as executableKind, o as executableKindOfFile, s as executableKindOfPath, t as HistoryStore } from "./history-store-BWaCsnkw.js";
import { X as BUILD_PROGRAM_DIRS, at as packageStateTarget, it as implicitExecTarget, ot as yarnPathTargets, q as UNGUARDED_INTERPRETERS, rt as ruleBViolation, tt as buildToolchainTrees } from "./venv-trust-Ds-FW0dZ.js";
import { S as linkedSecretBelow, l as credentialPathOf } from "./credentials-BiolBqp9.js";
import { n as baseInterpreterPinMismatch } from "./base-interpreter-pin-CKs-BScc.js";
import { n as consequenceOf, t as CONSEQUENCE } from "./consequence-DYJAOjOS.js";
import { r as PROJECT_SCRIPT_PROGRAMS } from "./mcp-D9GOkh-S.js";
import { o as withSecretVerdicts } from "./secret-scan-cache-TR-fz3AF.js";
import fs from "node:fs";
import path from "node:path";
import { execFile, spawnSync } from "node:child_process";
import os from "node:os";
import fs$1 from "node:fs/promises";
import { promisify } from "node:util";
import { createHash, randomBytes } from "node:crypto";
import { parse as parse$1 } from "acorn";
//#region src/enclawed/home-settings.ts
/** Relative to the home folder: a path equal to or under one of these runs code or holds keys. */
const HOME_RUNS_LATER = Object.freeze([
	".bashrc",
	".bash_profile",
	".bash_login",
	".bash_logout",
	".bash_aliases",
	".bash_functions",
	".profile",
	".zshrc",
	".zshenv",
	".zprofile",
	".zlogin",
	".zlogout",
	".zsh",
	".oh-my-zsh",
	".cshrc",
	".tcshrc",
	".kshrc",
	".mkshrc",
	".xonshrc",
	".inputrc",
	".pam_environment",
	".xprofile",
	".xinitrc",
	".xsession",
	".xsessionrc",
	".envrc",
	".direnvrc",
	".config/fish",
	".config/nushell",
	".config/xonsh",
	".config/environment.d",
	".config/direnv",
	".config/plasma-workspace",
	".config/autostart",
	".config/autostart-scripts",
	".config/systemd",
	".config/upstart",
	".config/openbox",
	".config/i3",
	".config/sway",
	".config/hypr",
	".config/awesome",
	".config/qtile",
	".xmonad",
	".config/mimeapps.list",
	".mailcap",
	".lessfilter",
	".config/lesskey",
	".lesskey",
	".tmux.conf",
	".config/tmux",
	".screenrc",
	".config/zellij",
	".config/kitty",
	".config/alacritty",
	".config/wezterm",
	".wezterm.lua",
	".config/foot",
	".config/ghostty",
	".ssh",
	".gnupg",
	".netrc",
	".pypirc",
	".git-credentials",
	".vault-token",
	".password-store",
	".gitconfig",
	".config/git",
	".hgrc",
	".config/hg",
	".config/jj",
	".npmrc",
	".yarnrc",
	".yarnrc.yml",
	".config/yarn",
	".config/pnpm",
	".bunfig.toml",
	".bun",
	".cargo",
	".rustup",
	".pip",
	".config/pip",
	".pydistutils.cfg",
	".condarc",
	".conda",
	".pythonrc",
	".pythonrc.py",
	".ipython",
	".config/ipython",
	".jupyter",
	".gem",
	".gemrc",
	".bundle",
	".irbrc",
	".pryrc",
	".m2",
	".gradle",
	".sbt",
	".ivy2",
	".nuget",
	".config/NuGet",
	".composer",
	".config/composer",
	".Rprofile",
	".Renviron",
	".julia",
	".ghci",
	".ghcup",
	".cabal",
	".stack",
	".opam",
	".nvm",
	".pyenv",
	".rbenv",
	".goenv",
	".sdkman",
	".asdf",
	".tool-versions",
	".mise",
	".config/mise",
	".volta",
	".deno",
	".local/bin",
	".local/lib",
	".local/share",
	".perldb",
	".gdbinit",
	".lldbinit",
	".wgetrc",
	".curlrc",
	".docker",
	".kube",
	".aws",
	".azure",
	".config/gcloud",
	".terraformrc",
	".terraform.d",
	".config/gh",
	".config/hub",
	".config/op",
	".config/rclone",
	".s3cfg",
	".oci",
	".vimrc",
	".gvimrc",
	".exrc",
	".vim",
	".config/nvim",
	".emacs",
	".emacs.el",
	".emacs.d",
	".config/emacs",
	".config/doom",
	".doom.d",
	".spacemacs",
	".nanorc",
	".config/nano",
	".config/micro",
	".config/helix",
	".config/kak",
	".config/Code",
	".vscode",
	".vscode-server",
	".vscode-oss",
	".config/VSCodium",
	".config/Cursor",
	".cursor",
	".config/zed",
	".zed",
	".config/JetBrains",
	".java",
	".config/sublime-text",
	".config/sublime-text-3",
	".mozilla",
	".config/google-chrome",
	".config/chromium",
	".config/BraveSoftware",
	".config/microsoft-edge",
	".config/vivaldi",
	".config/opera",
	".claude",
	".claude.json",
	".codex",
	".gemini",
	".config/opencode",
	".aider.conf.yml",
	".continue",
	".config/github-copilot",
	".config/crush",
	".qwen",
	".kiro",
	".amp",
	".config/goose",
	".factory",
	".augment",
	".roo",
	".windsurf",
	".junie",
	".trae",
	".cache",
	".npm",
	".yarn",
	".pnpm-store",
	".node-gyp",
	".nv",
	".triton",
	".keras",
	".torch",
	".ollama",
	".m2",
	".pub-cache",
	".dartServer",
	".android",
	".gradle",
	".konan",
	".dotnet",
	".config/go",
	".config/ripgrep",
	".ripgreprc",
	".config/nix",
	".config/home-manager",
	".config/containers",
	".config/podman",
	".config/dconf",
	".config/kglobalshortcutsrc",
	".config/khotkeysrc",
	".config/kwinrc",
	".config/kwinrulesrc",
	".config/sxhkd",
	".xbindkeysrc",
	".config/bspwm",
	".config/polybar",
	".config/waybar",
	".config/dunst",
	".config/rofi",
	".config/picom",
	".config/eww",
	".config/Thunar",
	".config/nautilus",
	".config/nemo",
	".config/ranger",
	".config/lf",
	".config/yazi",
	".config/mc",
	".config/nnn",
	".config/vifm",
	".config/lazygit",
	".config/k9s",
	".config/tig",
	".tigrc",
	".config/gitui",
	".config/mpv",
	".mpv",
	".config/vlc",
	".config/starship.toml",
	".config/atuin",
	".config/zoxide",
	".config/pulse",
	".config/pipewire",
	".config/wireplumber",
	".config/uv",
	".config/pypoetry",
	".config/hatch",
	".config/pdm",
	".config/conda",
	".config/rstudio",
	".config/nvm",
	".config/broot",
	".config/zsh",
	".config/bash",
	".config/sh",
	".config/shell",
	".config/ohmyposh",
	".config/powershell",
	".config/xonsh",
	".config/elvish",
	".config/ion",
	".config/oil",
	".config/vim",
	".config/kitty",
	".config/ghostty",
	".config/terminator",
	".config/tilix",
	".config/xfce4",
	".config/lxsession",
	".config/openbox",
	".config/labwc",
	".config/river",
	".config/niri",
	".config/wayfire.ini",
	".config/hyprland",
	".config/gtk-3.0/bookmarks",
	".config/Electron",
	".config/discord",
	".config/Slack",
	".config/obsidian",
	".config/Signal",
	".config/autokey",
	".config/espanso",
	".config/cron",
	".config/incron",
	".config/udev",
	".config/supervisor",
	".config/pm2",
	".pm2",
	".forever",
	".config/act",
	".config/devbox",
	".config/nushell",
	".config/fish",
	".config/bat",
	".selected_editor",
	".local/state",
	".terminfo",
	".config/fd",
	".config/procps",
	".enclawed",
	".enclawed-code",
	".enclaweder"
]);
/**
* `realPath` relative to `home`: "settings" when it is under a hidden entry
* directly in home and not in HOME_RUNS_LATER; "runs-later" when it is in one;
* "not-settings" for the rest of home (documents, other projects); "not-home".
* Compared as written, and case-folded too (a case-insensitive filesystem
* reaches .SSH as .ssh).
*/
function homePlace(realPath, home) {
	if (!home || !path.isAbsolute(realPath)) return "not-home";
	const rel = path.relative(path.resolve(home), path.resolve(realPath));
	if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) return "not-home";
	const parts = rel.split(path.sep);
	const slashed = parts.join("/");
	if (!parts[0].startsWith(".")) return "not-settings";
	const lower = slashed.toLowerCase();
	for (const entry of HOME_RUNS_LATER) {
		const e = entry.toLowerCase();
		if (lower === e || lower.startsWith(`${e}/`)) return "runs-later";
	}
	return "settings";
}
//#endregion
//#region src/enclawed/fs-reversibility.ts
const execFileAsync = promisify(execFile);
async function realpathOrNearest(abs) {
	let probe = abs;
	const rest = [];
	for (;;) try {
		const real = await fs$1.realpath(probe);
		return rest.length ? path.join(real, ...rest.toReversed()) : real;
	} catch {
		const parent = path.dirname(probe);
		if (parent === probe) return abs;
		rest.push(path.basename(probe));
		probe = parent;
	}
}
let cachedGatewayTmpDir;
function gatewayTmpDir() {
	if (cachedGatewayTmpDir === void 0) try {
		cachedGatewayTmpDir = path.resolve(resolvePreferredEnclawedTmpDir({ warn: () => {} }));
	} catch {
		cachedGatewayTmpDir = null;
	}
	return cachedGatewayTmpDir;
}
async function gitCleanHead(realPath) {
	const dir = path.dirname(realPath);
	const base = path.basename(realPath);
	const opts = {
		timeout: 5e3,
		windowsHide: true
	};
	try {
		await execFileAsync("git", [
			"-C",
			dir,
			"ls-files",
			"--error-unmatch",
			"--",
			base
		], opts);
		if ((await execFileAsync("git", [
			"-C",
			dir,
			"status",
			"--porcelain",
			"--",
			base
		], opts)).stdout.trim() !== "") return null;
		return (await execFileAsync("git", [
			"-C",
			dir,
			"rev-parse",
			"HEAD"
		], opts)).stdout.trim() || null;
	} catch {
		return null;
	}
}
let defaultStore = null;
/** The history store the policy's limits name (one per process and limits). */
function storeFor(policy) {
	const store = new HistoryStore({ limits: policy.history });
	const key = JSON.stringify([
		store.dir,
		policy.history.maxTotalBytes,
		policy.history.maxAgeDays
	]);
	if (defaultStore?.key !== key) defaultStore = {
		key,
		store
	};
	return defaultStore.store;
}
/**
* Classify every target of one call and keep the history that makes it
* reversible. The call is reversible only if every target is.
*/
async function prepareFsWriteHistory(params) {
	const { policy, tool } = params;
	const store = params.store ?? storeFor(policy);
	const tmpDir = params.gatewayTmpDir === void 0 ? gatewayTmpDir() : params.gatewayTmpDir;
	const scratchRoots = await Promise.all([...tmpDir ? [tmpDir] : [], ...policy.scratchPaths].map((p) => realpathOrNearest(p)));
	const workspaceRoot = params.fsRoot ? await realpathOrNearest(path.resolve(params.fsRoot)) : null;
	const homeReal = params.home ? await realpathOrNearest(path.resolve(params.home)) : null;
	const ownedRoots = enclawedOwnedRoots();
	const results = [];
	for (const target of params.targets) results.push(params.sandbox ? await classifySandboxTarget(target, params.sandbox) : await classifyTarget(target));
	return {
		reversible: results.every((r) => r.reversible),
		targets: results
	};
	async function classifySandboxTarget(target, sandbox) {
		const base = {
			path: target.path,
			op: target.op
		};
		if (!target.absPath) return {
			...base,
			realPath: null,
			reversible: false,
			code: "unresolvable-path"
		};
		const query = {
			filePath: target.absPath,
			cwd: sandbox.root
		};
		let resolved;
		try {
			resolved = sandbox.files.resolvePath(query);
		} catch {
			return {
				...base,
				realPath: null,
				reversible: false,
				code: "outside-allowed-roots"
			};
		}
		const at = {
			...base,
			realPath: resolved.hostPath ?? resolved.containerPath,
			sandbox: {
				...sandbox.ref,
				containerPath: resolved.containerPath
			}
		};
		let sbKind = null;
		let sbContent = null;
		try {
			if ((await sandbox.files.stat(query))?.type === "file") {
				sbKind = executableKind(resolved.containerPath, null, null);
				if (!sbKind) {
					sbContent = await sandbox.files.readFile(query);
					sbKind = executableKind(resolved.containerPath, null, sbContent.subarray(0, 4));
				}
			}
		} catch {
			sbKind = null;
		}
		if (sbKind) {
			let content;
			try {
				content = sbContent ?? await sandbox.files.readFile(query);
			} catch {
				return {
					...at,
					reversible: false,
					code: "executable-history-failed"
				};
			}
			const put = await store.put(content, { mandatory: true });
			if (!put.ok) return {
				...at,
				reversible: false,
				code: "executable-history-failed"
			};
			try {
				await store.record({
					path: target.path,
					realPath: at.realPath,
					op: target.op,
					tool,
					toolCallId: params.toolCallId ?? null,
					agentId: params.agentId ?? null,
					sandbox: {
						...at.sandbox,
						bridgePath: target.absPath,
						bridgeCwd: sandbox.root
					},
					hash: put.hash,
					size: content.length,
					executable: sbKind
				});
			} catch {
				return {
					...at,
					reversible: false,
					code: "executable-history-failed"
				};
			}
			return {
				...at,
				reversible: true,
				basis: "snapshot",
				snapshot: put.hash,
				prior: "content"
			};
		}
		if (policy.history.noHistoryTools.has(tool)) return {
			...at,
			reversible: false,
			code: "no-history-tool"
		};
		const candidates = [
			target.absPath,
			resolved.containerPath,
			resolved.hostPath
		].filter((p) => typeof p === "string");
		if (policy.history.noHistoryPaths.some((entry) => candidates.some((p) => pathMatchesEntry(p, entry)))) return {
			...at,
			reversible: false,
			code: "no-history-path"
		};
		const meta = {
			path: target.path,
			realPath: at.realPath,
			op: target.op,
			tool,
			toolCallId: params.toolCallId ?? null,
			agentId: params.agentId ?? null,
			sandbox: {
				...at.sandbox,
				bridgePath: target.absPath,
				bridgeCwd: sandbox.root
			}
		};
		let st;
		try {
			st = await sandbox.files.stat(query);
		} catch {
			return {
				...at,
				reversible: false,
				code: "sandbox-read-failed"
			};
		}
		if (st === null) {
			try {
				await store.record({
					...meta,
					hash: null,
					size: 0
				});
			} catch {
				return {
					...at,
					reversible: false,
					code: "store-failed"
				};
			}
			return {
				...at,
				reversible: true,
				basis: "snapshot",
				snapshot: null,
				prior: "absent"
			};
		}
		if (st.type !== "file") return {
			...at,
			reversible: false,
			code: "special-file"
		};
		if (st.size > policy.history.maxFileBytes) return {
			...at,
			reversible: false,
			code: "over-size-cap"
		};
		let content;
		try {
			content = await sandbox.files.readFile(query);
		} catch {
			return {
				...at,
				reversible: false,
				code: "sandbox-read-failed"
			};
		}
		if (content.length > policy.history.maxFileBytes) return {
			...at,
			reversible: false,
			code: "over-size-cap"
		};
		const put = await store.put(content);
		if (!put.ok) return {
			...at,
			reversible: false,
			code: put.code
		};
		try {
			await store.record({
				...meta,
				hash: put.hash,
				size: content.length
			});
		} catch {
			return {
				...at,
				reversible: false,
				code: "store-failed"
			};
		}
		return {
			...at,
			reversible: true,
			basis: "snapshot",
			snapshot: put.hash,
			prior: "content"
		};
	}
	/** The prior content of a regular file, kept (indexed), or null when it cannot be. */
	async function keepAnyway(target, realPath) {
		try {
			const st = await fs$1.lstat(realPath);
			if (!st.isFile() || st.size > policy.history.maxFileBytes) return null;
			const content = await fs$1.readFile(realPath);
			const put = await store.put(content);
			if (!put.ok) return null;
			await store.record({
				path: target.path,
				realPath,
				op: target.op,
				tool,
				toolCallId: params.toolCallId ?? null,
				agentId: params.agentId ?? null,
				hash: put.hash,
				size: content.length
			});
			return put.hash;
		} catch {
			return null;
		}
	}
	async function classifyTarget(target) {
		const base = {
			path: target.path,
			op: target.op
		};
		if (!target.absPath) return {
			...base,
			realPath: null,
			reversible: false,
			code: "unresolvable-path"
		};
		const realPath = await realpathOrNearest(target.absPath);
		const at = {
			...base,
			realPath
		};
		if (enclawedOwnedRootOf([target.absPath, realPath], ownedRoots)) return {
			...at,
			reversible: false,
			code: "enclawed-owned"
		};
		if (scratchRoots.some((root) => isInsideDir(root, realPath))) return {
			...at,
			reversible: true,
			basis: "scratch",
			snapshot: null,
			prior: "unrecorded"
		};
		if (!(workspaceRoot !== null && isInsideDir(workspaceRoot, realPath))) {
			const place = homePlace(realPath, homeReal);
			if (place === "runs-later" || place === "settings") {
				const kept = await keepAnyway(target, realPath);
				return {
					...at,
					reversible: false,
					code: "runs-later",
					...kept ? { kept } : {}
				};
			}
			return {
				...at,
				reversible: false,
				code: "outside-allowed-roots"
			};
		}
		const kind = executableKindOfFile(realPath);
		if (kind) return keepExecutable(target, at, realPath, kind);
		if (policy.history.noHistoryTools.has(tool)) return {
			...at,
			reversible: false,
			code: "no-history-tool"
		};
		if (policy.history.noHistoryPaths.some((entry) => pathMatchesEntry(target.absPath, entry) || pathMatchesEntry(realPath, entry))) return {
			...at,
			reversible: false,
			code: "no-history-path"
		};
		const meta = {
			path: target.path,
			realPath,
			op: target.op,
			tool,
			toolCallId: params.toolCallId ?? null,
			agentId: params.agentId ?? null
		};
		let st;
		try {
			st = await fs$1.lstat(realPath);
		} catch (err) {
			if (err.code === "ENOENT") {
				try {
					await store.record({
						...meta,
						hash: null,
						size: 0
					});
				} catch (err) {
					return {
						...at,
						reversible: false,
						code: /another process holds the history/.test(String(err)) ? "history-busy" : "store-failed"
					};
				}
				return {
					...at,
					reversible: true,
					basis: "snapshot",
					snapshot: null,
					prior: "absent"
				};
			}
			return {
				...at,
				reversible: false,
				code: "unreadable"
			};
		}
		if (!st.isFile()) return {
			...at,
			reversible: false,
			code: "special-file"
		};
		let failure = "unreadable";
		const busy = (e) => /another process holds the history/.test(String(e)) ? "history-busy" : "store-failed";
		if (st.size > policy.history.maxFileBytes) failure = "over-size-cap";
		else {
			let content = null;
			try {
				content = await fs$1.readFile(realPath);
			} catch {
				failure = "unreadable";
			}
			if (content) if (content.length > policy.history.maxFileBytes) failure = "over-size-cap";
			else {
				const put = await store.put(content);
				if (put.ok) try {
					await store.record({
						...meta,
						hash: put.hash,
						size: content.length
					});
					return {
						...at,
						reversible: true,
						basis: "snapshot",
						snapshot: put.hash,
						prior: "content"
					};
				} catch (err) {
					failure = busy(err);
				}
				else failure = put.code === "store-failed" ? busy(put.detail) : put.code;
			}
		}
		const gitHead = await gitCleanHead(realPath);
		if (gitHead) return {
			...at,
			reversible: true,
			basis: "git-clean",
			snapshot: null,
			prior: "unrecorded",
			gitHead
		};
		return {
			...at,
			reversible: false,
			code: failure
		};
	}
	async function keepExecutable(target, at, realPath, kind) {
		let content;
		let mode;
		try {
			mode = (await fs$1.lstat(realPath)).mode & 511;
			content = await fs$1.readFile(realPath);
		} catch {
			return {
				...at,
				reversible: false,
				code: "executable-history-failed"
			};
		}
		const put = await store.put(content, { mandatory: true });
		if (!put.ok) return {
			...at,
			reversible: false,
			code: "executable-history-failed"
		};
		try {
			await store.record({
				path: target.path,
				realPath,
				op: target.op,
				tool,
				toolCallId: params.toolCallId ?? null,
				agentId: params.agentId ?? null,
				hash: put.hash,
				size: content.length,
				executable: kind,
				mode
			});
		} catch {
			return {
				...at,
				reversible: false,
				code: "executable-history-failed"
			};
		}
		return {
			...at,
			reversible: true,
			basis: "snapshot",
			snapshot: put.hash,
			prior: "content"
		};
	}
}
//#endregion
//#region src/enclawed/adapter/build-tree.ts
/** Entries that mark a directory as a build system's own tree (CMake, Ninja, Meson, Cargo). */
const BUILD_TREE_MARKERS = [
	"CMakeCache.txt",
	"build.ninja",
	".ninja_log",
	"meson-private",
	"CACHEDIR.TAG"
];
const GENERATED_NAMES = new Set([
	"CMakeCache.txt",
	"Makefile",
	"build.ninja",
	".ninja_log",
	".ninja_deps",
	"cmake_install.cmake",
	"CTestTestfile.cmake",
	"DartConfiguration.tcl",
	"compile_commands.json",
	"install_manifest.txt",
	"CACHEDIR.TAG",
	".rustc_info.json"
]);
const PRODUCT_EXT = /\.(?:o|obj|a|lib|so(?:\.\d+)*|dylib|dll|exe|lo|la|d|ptx|cubin|fatbin|gch|pch|mod|smod|bc|rlib|rmeta|pdb|ilk|exp|stamp|depend|make|includecache|marks|ts|internal|cmake|log|txt|bin|module_id|ii|cudafe1\.[a-z]+|fatbin\.c|stub\.c|reg\.c)$/i;
const GENERATED_DIRS = new Set([
	"CMakeFiles",
	"_deps",
	"meson-private",
	"meson-info",
	".fingerprint",
	"incremental",
	"deps"
]);
/** The innermost directory at or above `dir`, inside `projectDir`, that holds a build-tree marker, or null. */
function markedDirOf(projectDir, dir) {
	const root = path.resolve(projectDir);
	for (let d = path.resolve(dir); d !== root && isInside(root, d); d = path.dirname(d)) if (BUILD_TREE_MARKERS.some((m) => exists(path.join(d, m)))) return d;
	return null;
}
/**
* The build tree `abs` (a file) is the output of, or null: the innermost
* marked directory above it, holding no file git tracks (`tracked(dir)`:
* whether git tracks anything at or below `dir`), and the file one the build
* generates (by its directory, name or kind).
*/
function buildOutputTree(projectDir, abs, tracked) {
	const tree = markedDirOf(projectDir, path.dirname(abs));
	if (!tree || tracked(tree)) return null;
	return isBuildProduct(tree, abs) ? tree : null;
}
/** Whether `abs` (below `tree`) is a file the build generates: by its directory, name or kind. */
function isBuildProduct(tree, abs) {
	const rel = path.relative(tree, abs);
	if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return false;
	const parts = rel.split(path.sep);
	if (parts.slice(0, -1).some((p) => GENERATED_DIRS.has(p))) return true;
	const base = parts[parts.length - 1];
	if (GENERATED_NAMES.has(base)) return true;
	if (/\.(?:txt|log|cmake|ts|bin)$/i.test(base)) return false;
	if (PRODUCT_EXT.test(base)) return true;
	try {
		const fd = fs.openSync(abs, "r");
		try {
			const head = Buffer.alloc(8);
			const n = fs.readSync(fd, head, 0, 8, 0);
			const h = head.subarray(0, n);
			return n >= 4 && h[0] === 127 && h.subarray(1, 4).toString("latin1") === "ELF" || h.toString("latin1") === "!<arch>\n";
		} finally {
			fs.closeSync(fd);
		}
	} catch {
		return false;
	}
}
const trackedCache = /* @__PURE__ */ new Map();
/** Whether git tracks any file at or below `dir` (fail closed: true when git cannot say). */
function gitTracksBelow(dir) {
	const now = Date.now();
	const hit = trackedCache.get(dir);
	if (hit && now - hit.at < 5e3) return hit.tracked;
	let tracked = true;
	try {
		const r = spawnSync("git", [
			"-c",
			"core.fsmonitor=false",
			"-c",
			"core.hooksPath=/dev/null",
			"ls-files",
			"-z",
			"--cached",
			"--",
			"."
		], {
			cwd: dir,
			encoding: "utf8",
			env: {
				PATH: "/usr/bin:/bin",
				GIT_CONFIG_NOSYSTEM: "1",
				GIT_CONFIG_GLOBAL: "/dev/null",
				GIT_OPTIONAL_LOCKS: "0",
				LC_ALL: "C"
			},
			timeout: 1e4,
			stdio: [
				"ignore",
				"pipe",
				"ignore"
			],
			maxBuffer: 1024 * 1024
		});
		tracked = r.status !== 0 || r.stdout.length > 0;
	} catch {
		tracked = true;
	}
	trackedCache.set(dir, {
		at: now,
		tracked
	});
	return tracked;
}
function exists(p) {
	try {
		fs.lstatSync(p);
		return true;
	} catch {
		return false;
	}
}
function isInside(dir, p) {
	const rel = path.relative(dir, p);
	return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}
//#endregion
//#region src/enclawed/adapter/contained-compile.ts
/** Compiler names (a version suffix allowed: gcc-13, clang++-18). */
const COMPILER = /^(?:gcc|g\+\+|cc|c\+\+|clang|clang\+\+|gfortran|f95|nvcc|mpicc|mpicxx|mpic\+\+|mpiCC|mpifort|mpif90|mpif77)(?:-\d+(?:\.\d+)*)?$/;
var NotCompile = class extends Error {};
function no$2(why) {
	throw new NotCompile(why);
}
/** Is this program word a compiler name (or a path ending in one)? */
function compilerName(prog) {
	return COMPILER.test(path.basename(prog));
}
/**
* The compiler `prog` runs, when it is the machine's own (see the header), as
* its real path; why not otherwise.
*/
function compilerProgram(prog, cwd) {
	let named = null;
	if (prog.includes("/")) named = path.resolve(cwd, prog);
	else {
		for (const d of BUILD_PROGRAM_DIRS) {
			const p = path.join(d, prog);
			try {
				const st = fs.statSync(p);
				if (st.isFile() && st.mode & 73) {
					named = p;
					break;
				}
			} catch {}
		}
		if (!named) return {
			ok: false,
			why: `${prog} is not a program of this machine's system directories`
		};
	}
	let real;
	try {
		real = fs.realpathSync(named);
	} catch {
		return {
			ok: false,
			why: `${prog.slice(0, 80)} does not exist`
		};
	}
	const trees = buildToolchainTrees().flatMap((t) => {
		try {
			return [fs.realpathSync(t)];
		} catch {
			return [];
		}
	});
	if (!(BUILD_PROGRAM_DIRS.some((d) => path.dirname(real) === d) || /^\/usr\/(?:lib|libexec)\//.test(real)) && !trees.some((t) => isInside$1(t, real))) return {
		ok: false,
		why: `${prog.slice(0, 80)} resolves to ${real.slice(0, 120)}, outside the system's and the vendor toolchains' directories`
	};
	const why = untrustedBinaryReason(named);
	if (why !== null) return {
		ok: false,
		why: `${prog.slice(0, 80)} is not a system program (${why})`
	};
	return {
		ok: true,
		real
	};
}
const LOADS = /^(?:-B|-fplugin|-specs|--specs|-wrapper|-iplugindir|-fpass-plugin|-ccc-|--gcc-toolchain|--gcc-install-dir|-mllvm|-fexec-charset=\/|-fuse-ld=.*\/|--ld-path|-no-canonical-prefixes)/;
const WRITES_VALUE = new Set([
	"-o",
	"-MF",
	"--output-file",
	"-odir",
	"--output-directory",
	"--keep-dir"
]);
const NVCC_PASS = new Set([
	"-Xcompiler",
	"--compiler-options",
	"-Xlinker",
	"--linker-options"
]);
const NVCC_BINDIR = new Set(["-ccbin", "--compiler-bindir"]);
const TAKES_VALUE = new Set([
	"-x",
	"-I",
	"-L",
	"-l",
	"-D",
	"-U",
	"-include",
	"-isystem",
	"-iquote",
	"-idirafter",
	"-MT",
	"-MQ",
	"-arch",
	"-gencode",
	"--generate-code",
	"-code",
	"--gpu-architecture",
	"--gpu-code",
	"-std",
	"-Xptxas",
	"--ptxas-options",
	"-Xnvlink",
	"-Xarchive",
	"--maxrregcount",
	"-maxrregcount",
	"-t",
	"--threads"
]);
/**
* Read a compiler's command line (see the header). `tool` is the compiler's
* basename; `args` its arguments. Never throws.
*/
function readCompile(tool, args, ctx) {
	try {
		const outputs = [];
		const scratchUsed = /* @__PURE__ */ new Set();
		const nvcc = tool.startsWith("nvcc");
		const place = (word, what) => {
			if (word === "" || /[*?[\]{}~$`\\]/.test(word)) no$2(`${what} ${word.slice(0, 80)} is not one literal path`);
			const abs = path.resolve(ctx.cwd, word);
			const real = ctx.realpathNearest(abs);
			const s = ctx.scratch.find((d) => isInside$1(d, real) || isInside$1(d, abs));
			if (s) {
				scratchUsed.add(s);
				return abs;
			}
			if (isInside$1(ctx.projectDir, real)) return abs;
			if (abs.startsWith("/tmp/") && !abs.startsWith("/tmp/claude-")) return abs;
			return no$2(`${what} ${abs.slice(0, 120)} is outside the project and the session's scratch`);
		};
		const checkLoad = (a) => {
			if (a.startsWith("@")) no$2(`${tool} ${a.slice(0, 40)}: a response file is not read`);
			if (LOADS.test(a) || /^-(?:Wl,|Xlinker)/.test(a) && /plugin/i.test(a)) no$2(`${tool} ${a.slice(0, 60)} makes it load another program, plugin or settings`);
			if (a === "-Xclang" || a === "-load" || a === "-plugin") no$2(`${tool} ${a} passes a plugin to the compiler`);
		};
		let compileOnly = false;
		let hasO = false;
		let preprocessOnly = false;
		for (let i = 0; i < args.length; i++) {
			const a = args[i];
			checkLoad(a);
			if (nvcc && (a === "--options-file" || a === "-optf")) no$2(`nvcc ${a}: a response file is not read`);
			if (nvcc && NVCC_BINDIR.has(a.split("=")[0])) {
				const v = a.includes("=") ? a.slice(a.indexOf("=") + 1) : args[++i];
				const target = v ? path.resolve(ctx.cwd, v) : "";
				if (!v || !BUILD_PROGRAM_DIRS.some((d) => target === d || path.dirname(target) === d)) no$2(`nvcc ${a} ${(v ?? "").slice(0, 60)}: a host compiler outside the system's directories`);
				continue;
			}
			if (nvcc && NVCC_PASS.has(a.split("=")[0])) {
				const v = a.includes("=") ? a.slice(a.indexOf("=") + 1) : args[++i];
				if (v === void 0) no$2(`nvcc ${a} without a value`);
				for (const x of v.split(",")) {
					checkLoad(x);
					if (/plugin/i.test(x) || x === "-o") no$2(`nvcc ${a} ${x.slice(0, 40)} is not an option Enclawed reads`);
				}
				continue;
			}
			const name = a.includes("=") && a.startsWith("--") ? a.slice(0, a.indexOf("=")) : a;
			if (WRITES_VALUE.has(name)) {
				const v = a.includes("=") && a.startsWith("--") ? a.slice(a.indexOf("=") + 1) : args[++i];
				if (v === void 0) no$2(`${tool} ${a} without a value`);
				const p = place(v, `${tool} ${name}`);
				if (name === "-o" || name === "--output-file") {
					hasO = true;
					outputs.push(p);
				}
				continue;
			}
			if (/^-o./.test(a) && !a.startsWith("-odir")) {
				hasO = true;
				outputs.push(place(a.slice(2), `${tool} -o`));
				continue;
			}
			if (a === "-c" || a === "-S" || a === "--compile" || a === "-ptx" || a === "-cubin" || a === "-fatbin") compileOnly = true;
			if (a === "-E" || a === "-M" || a === "-MM" || a === "--version" || a === "-V") preprocessOnly = true;
			if (TAKES_VALUE.has(a)) i++;
		}
		if (!hasO && !preprocessOnly) {
			const d = place(".", `${tool} (its outputs, in the working directory)`);
			if (!compileOnly) outputs.push(path.join(d, "a.out"));
		} else place(".", `${tool} (its working directory)`);
		return {
			ok: true,
			tool,
			outputs,
			scratch: [...scratchUsed].toSorted()
		};
	} catch (err) {
		if (err instanceof NotCompile) return {
			ok: false,
			why: err.message
		};
		return {
			ok: false,
			why: `it could not be read (${err?.message ?? err})`
		};
	}
}
/**
* The session's scratch directories a contained build may mount read-write:
* existing directories (real paths) owned by this user, writable by no one
* else, below a directory of this user's that no one else may enter (Claude
* Code's /tmp/claude-<uid> is 0700). Anything else is left out.
*/
/**
* The shared temporary directories a scratch walk ends at: /tmp and /var/tmp, and their real paths
* on macOS (/private/tmp, /private/var/tmp), where /tmp is a link: the walk went past them there,
* reached a root-owned folder and refused every scratchpad, so every scratch file counted as one no
* history keeps (a customer's Mac, 2026-12-11).
*/
const TMP_ROOTS = new Set([
	"/tmp",
	"/var/tmp",
	"/private/tmp",
	"/private/var/tmp"
]);
function validScratchRoots(dirs) {
	const uid = typeof process.getuid === "function" ? process.getuid() : -1;
	const out = /* @__PURE__ */ new Set();
	for (const d of dirs) {
		if (typeof d !== "string" || !path.isAbsolute(d)) continue;
		let real;
		try {
			real = fs.realpathSync(d);
		} catch {
			continue;
		}
		if (real === "/" || TMP_ROOTS.has(real) || real.startsWith("/run/user/") && real.split("/").length <= 4) continue;
		let ok = false;
		let private0700 = false;
		for (let p = real; p !== "/" && !TMP_ROOTS.has(p); p = path.dirname(p)) {
			let st;
			try {
				st = fs.lstatSync(p);
			} catch {
				ok = false;
				break;
			}
			if (!st.isDirectory() || st.uid !== uid || (st.mode & 18) !== 0) {
				ok = false;
				break;
			}
			ok = true;
			if ((st.mode & 63) === 0) private0700 = true;
			if (TMP_ROOTS.has(path.dirname(p))) break;
			if (p === `/run/user/${uid}`) break;
		}
		if (ok && private0700) out.add(real);
	}
	return [...out].toSorted();
}
//#endregion
//#region src/enclawed/adapter/pure-code.ts
const PURE_MODULES = new Set([
	"sys",
	"re",
	"html",
	"json",
	"collections",
	"unicodedata",
	"string",
	"math",
	"itertools",
	"base64",
	"binascii",
	"textwrap",
	"statistics"
]);
const REFUSED_NAMES = /\b(?:open|exec|eval|compile|getattr|setattr|delattr|hasattr|globals|locals|vars|breakpoint|help|memoryview|classmethod|staticmethod|property|super|type|object|importlib|builtins|os|io|subprocess|socket|shutil|pathlib|ctypes|codecs|operator|functools|attrgetter|methodcaller|pickle|marshal|signal)\b/;
const SYS_ALLOWED = new Set([
	"stdin",
	"stdout",
	"stderr",
	"argv",
	"exit",
	"maxsize"
]);
const MAX_CODE = 8 * 1024;
/** Is this inline Python a pure filter (reads stdin and argv, prints, nothing else)? */
function pythonIsPureFilter(code) {
	if (typeof code !== "string" || code.length === 0 || code.length > MAX_CODE) return false;
	if (code.includes("__") || REFUSED_NAMES.test(code)) return false;
	for (const m of code.matchAll(/(?:^|[;:\n])\s*(?:from\s+(\S+)\s+import\b|import\s+([^;\n]+))/g)) if (!(m[1] ? [m[1]] : m[2].split(",").map((x) => x.trim().split(/\s+as\s+/)[0].trim())).every((x) => PURE_MODULES.has(x))) return false;
	if ((code.match(/\bimport\b/g)?.length ?? 0) !== (code.match(/(?:^|[;:\n])\s*(?:from\s+\S+\s+import\b|import\s)/g)?.length ?? 0)) return false;
	for (const m of code.matchAll(/\bsys\s*\.\s*([A-Za-z_]\w*)/g)) if (!SYS_ALLOWED.has(m[1])) return false;
	return (code.match(/\bsys\b/g)?.length ?? 0) === (code.match(/\bsys\s*\./g)?.length ?? 0) + (code.match(/\bimport\s+[^;\n]*\bsys\b/g)?.length ?? 0);
}
/**
* The inline code of `python3 [-I|-E|-s|-S|-B|-u|-q]... -c CODE [ARG...]`,
* when the flags include -I: isolated mode puts neither the current
* directory nor PYTHONPATH on the module path, so `import re` loads the
* standard library, never a file the project planted. Otherwise null.
*/
function isolatedInlineCode(argv) {
	if (!/^python3?(?:\.\d+)?$/.test(argv[0] ?? "")) return null;
	let i = 1;
	let isolated = false;
	while (i < argv.length && /^-[IEsSBuq]+$/.test(argv[i])) {
		isolated ||= argv[i].includes("I");
		i++;
	}
	return isolated && argv[i] === "-c" && typeof argv[i + 1] === "string" ? argv[i + 1] : null;
}
/**
* `python3 -I -c CODE [ARG...]` with a pure-filter CODE: the code it runs is
* CODE, never what it reads on its input.
*/
function isPurePythonFilter(argv) {
	const code = isolatedInlineCode(argv);
	return code !== null && pythonIsPureFilter(code);
}
/** The code reading of isPythonGetOf, on code from wherever it comes (inline, here-document, script). */
function pythonCodeIsGetOf(code, isNamed) {
	if (code.length > MAX_CODE) return false;
	const calls = [...code.matchAll(/urllib\.request\.urlopen\(\s*(['"])([^'"\\\s]+)\1\s*(?:,\s*timeout\s*=\s*\d+(?:\.\d+)?\s*)?\)/g)];
	if (calls.length !== 1 || !isNamed(calls[0][2])) return false;
	const imports = [...code.matchAll(/(^|[;\n])([ \t]*)import\s+([^;\n]+)/g)].filter((m) => m[3].split(",").some((x) => x.trim() === "urllib.request"));
	if (imports.length !== 1) return false;
	if ((code.match(/\burllib\b/g)?.length ?? 0) !== 2) return false;
	const others = imports[0][3].split(",").map((x) => x.trim()).filter((x) => x !== "urllib.request");
	const rest = code.replace(calls[0][0], "_page").replace(imports[0][0], `${imports[0][1]}${imports[0][2]}${others.length ? `import ${others.join(", ")}` : "pass"}`);
	return pythonIsPureFilter(rest.trim() === "" ? "pass" : rest);
}
/**
* One sed script that only substitutes or prints: `s<d>RE<d>REPL<d>FLAGS`
* with flags from g, p, i, I and digits (no w file, no e), or `Np`, `N,Mp`,
* `Nq`, `$p`. Anything else (w, r, e, W, R commands, several commands): false.
*/
function sedScriptIsPure(script) {
	if (/^(?:\d+|\$)(?:,(?:\d+|\$))?[pq]$/.test(script) || /^(?:\d+|\$)?[pq]$/.test(script)) return true;
	if (script[0] !== "s" || script.length < 4) return false;
	const d = script[1];
	if (/[\\\n\w\s]/.test(d)) return false;
	let i = 2;
	for (let part = 0; part < 2; part++) {
		let inBracket = false;
		for (; i < script.length; i++) {
			const c = script[i];
			if (c === "\\") {
				i++;
				continue;
			}
			if (part === 0 && !inBracket && c === "[") {
				inBracket = true;
				if (script[i + 1] === "^") i++;
				if (script[i + 1] === "]") i++;
				continue;
			}
			if (inBracket) {
				if (c === "[" && /[:.=]/.test(script[i + 1] ?? "")) {
					const close = script.indexOf(`${script[i + 1]}]`, i + 2);
					if (close < 0) return false;
					i = close + 1;
				} else if (c === "]") inBracket = false;
				continue;
			}
			if (c === d) break;
		}
		if (i >= script.length) return false;
		i++;
	}
	return /^[gpiImM0-9]*$/.test(script.slice(i));
}
/** `sed [-n|-E|-r|-u|-z|--posix]... (SCRIPT | -e SCRIPT...)` with pure scripts and no file written or read as a script. */
function isPureSedFilter(argv) {
	if (argv[0] !== "sed") return false;
	const scripts = [];
	let i = 1;
	for (; i < argv.length; i++) {
		const a = argv[i];
		if (/^-[nEruz]+$/.test(a) || a === "--posix" || a === "--quiet" || a === "--silent") continue;
		if (a === "-e" || a === "--expression") {
			if (typeof argv[i + 1] !== "string") return false;
			scripts.push(argv[++i]);
			continue;
		}
		if (a.startsWith("-")) return false;
		break;
	}
	if (scripts.length === 0) {
		if (i >= argv.length) return false;
		scripts.push(argv[i++]);
	}
	return scripts.every(sedScriptIsPure) && argv.slice(i).every((a) => !a.startsWith("-"));
}
/** `tr` reads only its standard input and writes only its standard output. */
function isTrFilter(argv) {
	return argv[0] === "tr" && argv.slice(1).every((a) => /^-[cdsCt]+$/.test(a) || !a.startsWith("-"));
}
const NODE_MEMBERS = new Set([
	"then",
	"catch",
	"text",
	"json",
	"log",
	"error",
	"message",
	"status"
]);
/**
* `node -e CODE` whose code, read as a syntax tree, is exactly a promise
* chain on one `fetch('URL')` of a string literal `isNamed` accepts: calls of
* `fetch` (once), of `.then` / `.catch` / `.text` / `.json` and of
* `console.log` / `console.error`; arrow functions with plain identifier
* parameters and an expression body; string and number literals; members by
* name only (then, catch, text, json, log, error, message, status), never
* computed. No other name, global or construct. `fetch` with one argument is
* a GET. The session's environment must be known and set no NODE_OPTIONS
* (which could load code first).
*/
function isNodeGetOf(argv, isNamed, environment) {
	if (argv[0] !== "node" || argv.length !== 3 || argv[1] !== "-e" && argv[1] !== "--eval") return false;
	if (!environment || (environment.NODE_OPTIONS ?? "") !== "") return false;
	let ast;
	try {
		ast = parse$1(argv[2], {
			ecmaVersion: "latest",
			sourceType: "script"
		});
	} catch {
		return false;
	}
	if (ast.body.length !== 1 || ast.body[0].type !== "ExpressionStatement") return false;
	let fetches = 0;
	const ok = (n, scope) => {
		switch (n.type) {
			case "Literal": return typeof n.value === "string" || typeof n.value === "number";
			case "Identifier": return scope.has(n.name);
			case "MemberExpression": return !n.computed && !n.optional && n.property.type === "Identifier" && NODE_MEMBERS.has(n.property.name) && (n.object.type === "Identifier" && n.object.name === "console" ? n.property.name === "log" || n.property.name === "error" : ok(n.object, scope));
			case "ArrowFunctionExpression": {
				if (n.async || n.generator || n.body.type === "BlockStatement") return false;
				const inner = new Set(scope);
				for (const p of n.params) {
					if (p.type !== "Identifier" || p.name === "fetch" || p.name === "console") return false;
					inner.add(p.name);
				}
				return ok(n.body, inner);
			}
			case "CallExpression": {
				if (n.optional || n.arguments.some((a) => a.type === "SpreadElement")) return false;
				const c = n.callee;
				if (c.type === "Identifier" && c.name === "fetch" && !scope.has("fetch")) {
					fetches++;
					const a = n.arguments;
					return a.length === 1 && a[0].type === "Literal" && typeof a[0].value === "string" && isNamed(a[0].value);
				}
				if (c.type !== "MemberExpression" || !ok(c, scope)) return false;
				return n.arguments.every((a) => ok(a, scope));
			}
			default: return false;
		}
	};
	return ok(ast.body[0].expression, /* @__PURE__ */ new Set()) && fetches === 1;
}
const READ_OPEN = /\bopen\(\s*(?:(['"])([^'"\\\n]+)\1|sys\.argv\[(\d+)\])\s*(?:,\s*(['"])rb?\4\s*)?(?:,\s*encoding\s*=\s*(['"])[\w-]+\5\s*)?(?:,\s*errors\s*=\s*(['"])\w+\6\s*)?\)/g;
/**
* Inline Python that is a pure filter (pythonIsPureFilter) except that it
* may open files for reading: every `open(` is `open(P)` with an optional
* 'r'/'rb' mode and encoding/errors keywords, P a string literal or
* `sys.argv[N]` with N inside `args` (sys.argv as the code gets it), and
* `readable` accepts each such file. A file opened that way cannot be
* written (a write on it fails). Anything else: false.
*/
function pythonIsPureReader(code, args, readable) {
	if (code.length > MAX_CODE) return false;
	let opens = 0;
	let bad = false;
	const rest = code.replace(READ_OPEN, (_m, _q, lit, n) => {
		opens++;
		const file = lit ?? (n !== void 0 ? args[Number(n)] : void 0);
		if (typeof file !== "string" || file === "" || !readable(file)) bad = true;
		return "_opened";
	});
	return !bad && opens > 0 && pythonIsPureFilter(rest);
}
//#endregion
//#region src/enclawed/adapter/shell-segments.ts
const WRAPPERS$1 = {
	sudo: 0,
	doas: 0,
	env: 0,
	nohup: 0,
	exec: 0,
	command: 0,
	builtin: 0,
	time: 0,
	nice: 0,
	ionice: 0,
	stdbuf: 0,
	setsid: 0,
	xargs: 0,
	timeout: 1,
	chronic: 0
};
/** The program a simple command runs, and its arguments, after wrappers. */
function programOf(words) {
	let w = [...words];
	for (let guard = 0; guard < 8 && w.length; guard++) {
		while (w.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) w = w.slice(1);
		if (!w.length) return null;
		const base = path.basename(w[0]);
		if (!Object.hasOwn(WRAPPERS$1, base)) return {
			prog: base,
			args: w.slice(1)
		};
		w = w.slice(1);
		while (w.length && w[0].startsWith("-")) w = w.slice(1);
		w = w.slice(WRAPPERS$1[base]);
	}
	return null;
}
const INTERPRETERS$1 = new Set([
	"sh",
	"bash",
	"zsh",
	"dash",
	"ksh",
	"fish",
	"csh",
	"tcsh",
	"ash",
	"python",
	"python2",
	"python3",
	"node",
	"deno",
	"bun",
	"perl",
	"ruby",
	"php",
	"pwsh",
	"powershell",
	"source",
	".",
	"eval"
]);
const NON_SHELL_STDIN_PROGRAM = /^(?:python[0-9.]*|pypy[0-9.]*|node|nodejs|perl|ruby|php|lua|luajit)$/;
const INLINE_CODE_OPTION = /^-[A-Za-z]*[cemprxBERM]|^--(?:eval|print|require|module|command|import|run)/;
const DATA_FILTERS = new Set("cat tee head tail wc tr cut base64 base32 md5sum sha1sum sha224sum sha256sum sha384sum sha512sum b2sum cksum od xxd hexdump nl fold rev tac paste column jq grep egrep fgrep uniq dd".split(" "));
const DATA_ARGUMENTS = {
	git: /^(?:-c|--config-env|--exec-path)(?:=|$)|^alias\./,
	gh: /^alias$/,
	glab: /^alias$/,
	echo: null,
	printf: null,
	jq: null,
	grep: null,
	egrep: null,
	fgrep: null,
	rg: null,
	curl: null,
	wget: null,
	cat: null,
	tee: null,
	head: null,
	tail: null,
	wc: null,
	test: null,
	"[": null
};
const isAssignment = (w) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(w);
/** How the program of a simple command reads a here-document's body. */
function bodyReadBy(words) {
	const p = programOf(words);
	if (!p) return "shell";
	if (DATA_FILTERS.has(p.prog)) return "data";
	if (NON_SHELL_STDIN_PROGRAM.test(p.prog)) {
		for (const a of p.args) {
			if (a === "-" || a === "--") return "other-code";
			if (!a.startsWith("-") || INLINE_CODE_OPTION.test(a)) return "shell";
		}
		return "other-code";
	}
	return "shell";
}
/** Do a program's arguments stay data (a substitution in one is text, not code)? */
function argumentsAreData(words) {
	const p = programOf(words);
	if (!p) return words.length > 0 && words.every(isAssignment);
	if (!Object.hasOwn(DATA_ARGUMENTS, p.prog)) return false;
	const unless = DATA_ARGUMENTS[p.prog];
	return !unless || !p.args.some((a) => unless.test(a));
}
const MAX_DEPTH = 64;
/** The rest of the text as commands, split on every operator, quote and bracket. */
function flatRest(text, from, st) {
	for (const piece of text.slice(from).split(/[;&|()`\n{}<>$"'\\]+/)) {
		const words = piece.split(/[ \t]+/).filter(Boolean);
		if (words.length) st.out.push({
			words,
			pipedFromPrev: false
		});
	}
	return text.length;
}
const TOP = {
	parent: null,
	words: null,
	commandPosition: false,
	nested: false
};
/** Can text produced in this context be run (as a command, or by a program that may run it)? */
function reachesCode(ctx, st) {
	for (let c = ctx; c?.words; c = c.parent) if (c.commandPosition || c.nested || st.pipesOut.has(c.words) || st.procSub.has(c.words) || !argumentsAreData(c.words)) return true;
	return false;
}
/** The simple commands of a line, with whether each reads the previous one's output. */
function segments(command) {
	const st = {
		out: [],
		pipesOut: /* @__PURE__ */ new WeakSet(),
		procSub: /* @__PURE__ */ new WeakSet(),
		deferred: [],
		depth: 0
	};
	scan(command, 0, "top", st, TOP, 0);
	for (let k = 0; k < st.deferred.length; k++) st.deferred[k]();
	return st.out;
}
/** scanText with a bound on nesting (a line of thousands of `$(` would exhaust the stack). */
function scan(text, from, mode, st, ctx, arith) {
	if (st.depth >= MAX_DEPTH) return flatRest(text, from, st);
	st.depth++;
	try {
		return scanText(text, from, mode, st, ctx, arith);
	} finally {
		st.depth--;
	}
}
/**
* Lexes text from `from`. "top" runs to the end; "subst" stops at the `)`
* closing a `$(` or `<(` (its index is returned); "backtick" stops at the
* closing backtick. `arith` opens the scan inside `$((`.
*/
function scanText(text, from, mode, st, ctx, arith) {
	let words = [];
	let docs = [];
	let strings = [];
	let cur = "";
	let inWord = false;
	let quote = null;
	let piped = false;
	let hereStringNext = false;
	const stack = [];
	for (let k = 0; k < arith; k++) stack.push("a");
	let braces = 0;
	let caseDepth = 0;
	let comment = false;
	const pending = [];
	const endWord = () => {
		if (inWord) {
			if (words.every(isAssignment)) {
				if (cur === "case") caseDepth++;
				else if (cur === "esac" && caseDepth > 0) caseDepth--;
			}
			if (hereStringNext) {
				strings.push(cur);
				docs.push({
					body: cur,
					expands: false,
					kind: "here-string"
				});
				hereStringNext = false;
			}
			words.push(cur);
		}
		cur = "";
		inWord = false;
	};
	const endSeg = (nextPiped) => {
		endWord();
		if (words.length) {
			const seg = {
				words,
				pipedFromPrev: piped
			};
			if (docs.length) seg.heredocs = docs;
			st.out.push(seg);
			if (nextPiped) st.pipesOut.add(words);
			const owner = words;
			const nested = stack.length > 0 || braces > 0;
			for (const s of strings) {
				const c = ctx;
				st.deferred.push(() => readBody(s, false, owner, c, nested));
			}
		}
		words = [];
		docs = [];
		strings = [];
		piped = nextPiped;
		hereStringNext = false;
	};
	const readBody = (body, expands, owner, c, nested) => {
		const how = bodyReadBy(owner);
		if (how === "shell" || how === "data" && (nested || st.pipesOut.has(owner) || st.procSub.has(owner) || reachesCode(c, st))) scan(body, 0, "top", st, TOP, 0);
		else if (expands) substitutionsIn(body, st, c);
	};
	const childContext = () => ({
		parent: ctx,
		words,
		commandPosition: programOf(words) === null && !(inWord && isAssignment(cur)),
		nested: stack.length > 0 || braces > 0
	});
	let i = from;
	for (; i < text.length; i++) {
		const c = text[i];
		if (quote === "'") {
			if (c === "'") quote = null;
			else cur += c;
			continue;
		}
		if (quote === "$'") {
			if (c === "\\") {
				cur += text[i + 1] ?? "";
				i++;
			} else if (c === "'") quote = null;
			else cur += c;
			continue;
		}
		if (quote === "\"") {
			if (c === "\"") quote = null;
			else if (c === "\\" && /[$`"\\\n]/.test(text[i + 1] ?? "")) {
				if (text[i + 1] !== "\n") cur += text[i + 1];
				i++;
			} else if (c === "$" && text[i + 1] === "(") {
				const a = text[i + 2] === "(" ? 1 : 0;
				i = scan(text, i + 2 + a, "subst", st, childContext(), a);
			} else if (c === "`") i = scan(text, i + 1, "backtick", st, childContext(), 0);
			else cur += c;
			continue;
		}
		if (c === "\\") {
			if (text[i + 1] === "\n") i++;
			else if (i + 1 < text.length) {
				cur += text[i + 1];
				inWord = true;
				i++;
			}
			continue;
		}
		if (c === "'" || c === "\"") {
			quote = c;
			inWord = true;
		} else if (c === "$" && text[i + 1] === "'") {
			quote = "$'";
			inWord = true;
			i++;
		} else if (c === " " || c === "	") endWord();
		else if (c === "\n") {
			endSeg(false);
			comment = false;
			if (pending.length) {
				i = readBodies(text, i + 1, pending, mode, stack.length > 0) - 1;
				for (const p of pending.splice(0)) {
					const { doc, owner, ctx: pc, nested } = p;
					st.deferred.push(() => readBody(doc.body, doc.expands, owner, pc, nested));
				}
			}
		} else if (c === "|" && text[i + 1] === "|") {
			endSeg(false);
			i++;
		} else if (c === "|") {
			endSeg(true);
			if (text[i + 1] === "&") i++;
		} else if (c === "&" && (text[i + 1] === ">" || (text[i - 1] === ">" || text[i - 1] === "<") && inWord)) {
			cur += c;
			inWord = true;
		} else if (c === "&" || c === ";") endSeg(false);
		else if (c === "(") {
			endSeg(false);
			if (text[i + 1] === "(") {
				stack.push("a", "a");
				i++;
			} else stack.push("p");
		} else if (c === ")") {
			if (stack.length === 0 && mode === "subst" && caseDepth === 0) {
				endSeg(false);
				return i;
			}
			endSeg(false);
			stack.pop();
		} else if (c === "`") {
			if (mode === "backtick") {
				endSeg(false);
				return i;
			}
			const child = childContext();
			inWord = true;
			i = scan(text, i + 1, "backtick", st, child, 0);
		} else if (c === "$" && text[i + 1] === "{") {
			const child = childContext();
			const end = parameterExpansionEnd(text, i + 2, st, child);
			cur += text.slice(i, end + 1);
			inWord = true;
			i = end;
		} else if (c === "$" && text[i + 1] === "(") {
			const child = childContext();
			inWord = true;
			const a = text[i + 2] === "(" ? 1 : 0;
			i = scan(text, i + 2 + a, "subst", st, child, a);
		} else if ((c === "<" || c === ">") && text[i + 1] === "(") {
			st.procSub.add(words);
			const child = childContext();
			inWord = true;
			i = scan(text, i + 2, "subst", st, child, 0);
		} else if (c === "{" || c === "}") {
			if (!inWord && c === "{" && /[\s]/.test(text[i + 1] ?? "")) braces++;
			else if (!inWord && c === "}" && braces > 0) braces--;
			endSeg(false);
		} else if (c === "<" && text[i + 1] === "<" && text[i + 2] === "<") {
			endWord();
			words.push("<<<");
			hereStringNext = true;
			i += 2;
		} else if (c === "<" && text[i + 1] === "<" && !comment && !stack.includes("a")) {
			const hd = hereDocOperator(text, i);
			if (!hd) {
				cur += c;
				inWord = true;
				continue;
			}
			if (inWord && /^\d+$/.test(cur)) {
				cur = "";
				inWord = false;
			} else endWord();
			const doc = {
				body: "",
				expands: hd.expands,
				kind: "here-doc"
			};
			docs.push(doc);
			pending.push({
				delim: hd.delim,
				strip: hd.strip,
				doc,
				owner: words,
				ctx,
				nested: stack.length > 0 || braces > 0
			});
			i = hd.end - 1;
		} else {
			if (c === "#" && !inWord) comment = true;
			cur += c;
			inWord = true;
		}
	}
	endSeg(false);
	if (pending.length) for (const p of pending.splice(0)) {
		const { doc, owner, ctx: pc, nested } = p;
		st.deferred.push(() => readBody(doc.body, doc.expands, owner, pc, nested));
	}
	return i;
}
/** The operator `<<[-]WORD` at text[i]: its delimiter, whether the body expands, where it ends. */
function hereDocOperator(text, i) {
	let j = i + 2;
	const strip = text[j] === "-";
	if (strip) j++;
	while (text[j] === " " || text[j] === "	") j++;
	let delim = "";
	let quoted = false;
	while (j < text.length && !/[\s;&|<>()]/.test(text[j])) {
		const c = text[j];
		if (c === "'" || c === "\"") {
			quoted = true;
			const close = text.indexOf(c, j + 1);
			if (close < 0) return null;
			delim += text.slice(j + 1, close);
			j = close + 1;
		} else if (c === "\\") {
			quoted = true;
			delim += text[j + 1] ?? "";
			j += 2;
		} else {
			delim += c;
			j++;
		}
	}
	if (!delim) return null;
	return {
		delim,
		strip,
		expands: !quoted,
		end: j
	};
}
/**
* Reads the bodies of the here-documents of a line, from text[from], in
* order. Returns the index where lexing resumes. Inside $(...) or `...`, a
* line that is the delimiter followed by the closing `)` or backtick also
* ends the body (bash accepts it); a body with no delimiter line runs to the
* end of the text (the shell then has nothing after it to run).
*/
function readBodies(text, from, pending, mode, inParen) {
	let pos = from;
	for (const p of pending) {
		let body = "";
		for (;;) {
			if (pos >= text.length) break;
			const eol = text.indexOf("\n", pos);
			const end = eol < 0 ? text.length : eol;
			const line = text.slice(pos, end);
			const tabs = p.strip ? /^\t*/.exec(line)?.[0].length ?? 0 : 0;
			const cmp = line.slice(tabs);
			if (cmp === p.delim) {
				pos = eol < 0 ? text.length : eol + 1;
				break;
			}
			if (cmp.startsWith(p.delim)) {
				const rest = cmp.slice(p.delim.length);
				const closer = /^[ \t]*([)`])/.exec(rest);
				if (closer && (closer[1] === ")" && (mode === "subst" || inParen) || closer[1] === "`" && mode === "backtick")) {
					pos = pos + tabs + p.delim.length + closer[0].length - 1;
					p.doc.body = body;
					return finishRest(text, pos, pending, p);
				}
			}
			body += `${cmp}\n`;
			pos = end + 1;
		}
		p.doc.body = body;
	}
	return Math.min(pos, text.length);
}
function finishRest(_text, pos, pending, last) {
	for (let k = pending.indexOf(last) + 1; k < pending.length; k++) pending[k].doc.body = "";
	return pos;
}
/** The index of the `}` closing `${` (text[from] is just after it); runs the substitutions inside. */
function parameterExpansionEnd(text, from, st, ctx) {
	if (st.depth >= MAX_DEPTH) return flatRest(text, from, st) - 1;
	st.depth++;
	try {
		return parameterExpansionBody(text, from, st, ctx);
	} finally {
		st.depth--;
	}
}
function parameterExpansionBody(text, from, st, ctx) {
	let depth = 1;
	for (let k = from; k < text.length; k++) {
		const c = text[k];
		if (c === "\\") k++;
		else if (c === "'") {
			const close = text.indexOf("'", k + 1);
			k = close < 0 ? text.length : close;
		} else if (c === "\"") {
			for (k++; k < text.length && text[k] !== "\""; k++) if (text[k] === "\\") k++;
			else if (text[k] === "$" && text[k + 1] === "(") {
				const a = text[k + 2] === "(" ? 1 : 0;
				k = scan(text, k + 2 + a, "subst", st, ctx, a);
			} else if (text[k] === "`") k = scan(text, k + 1, "backtick", st, ctx, 0);
			else if (text[k] === "$" && text[k + 1] === "{") k = parameterExpansionEnd(text, k + 2, st, ctx);
		} else if (c === "$" && text[k + 1] === "(") {
			const a = text[k + 2] === "(" ? 1 : 0;
			k = scan(text, k + 2 + a, "subst", st, ctx, a);
		} else if (c === "`") k = scan(text, k + 1, "backtick", st, ctx, 0);
		else if (c === "$" && text[k + 1] === "{") {
			depth++;
			k++;
		} else if (c === "}") {
			depth--;
			if (depth === 0) return k;
		}
	}
	return text.length - 1;
}
/** The commands an unquoted body's substitutions run (quotes are text in a body). */
function substitutionsIn(body, st, ctx) {
	const here = {
		parent: ctx,
		words: null,
		commandPosition: false,
		nested: false
	};
	for (let k = 0; k < body.length; k++) {
		const c = body[k];
		if (c === "\\") k++;
		else if (c === "$" && body[k + 1] === "(") {
			const a = body[k + 2] === "(" ? 1 : 0;
			k = scan(body, k + 2 + a, "subst", st, here, a);
		} else if (c === "`") k = scan(body, k + 1, "backtick", st, here, 0);
	}
}
//#endregion
//#region src/enclawed/adapter/exec-provenance.ts
const FETCHERS = new Set([
	"curl",
	"wget",
	"fetch",
	"aria2c",
	"http",
	"https",
	"xh"
]);
function outputFileOf(prog, args) {
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (prog === "curl" && (a === "--output" || /^-[A-Za-z]*o$/.test(a)) || prog === "wget" && (a === "--output-document" || /^-[A-Za-z]*O$/.test(a))) return args[i + 1] ?? null;
		const m = /^(?:-o|--output=|-O|--output-document=)(.+)$/.exec(a);
		if (m && (prog === "curl" || prog === "wget")) return m[1];
	}
	return null;
}
function downloadAndExecute(command, dialect) {
	if (dialect === "powershell") return /\b(iex|invoke-expression)\b/i.test(command) && /\b(iwr|irm|invoke-webrequest|invoke-restmethod|curl|wget|downloadstring|downloadfile|net\.webclient)\b/i.test(command) ? "the command runs code it downloads (Invoke-Expression over a web request)" : null;
	const progs = segments(command).map((s) => ({
		seg: s,
		p: programOf(s.words)
	}));
	const fetched = /* @__PURE__ */ new Set();
	let fetchSeen = false;
	for (let i = 0; i < progs.length; i++) {
		const { seg, p } = progs[i];
		if (!p) continue;
		if (FETCHERS.has(p.prog)) {
			fetchSeen = true;
			const out = outputFileOf(p.prog, p.args);
			if (out) fetched.add(path.normalize(out));
			else if (p.prog === "wget" && !p.args.some((a) => a === "-O-" || a === "-qO-")) {
				for (const a of p.args) if (/^https?:\/\//.test(a)) fetched.add(path.basename(new URL(a, "http://x").pathname) || "index.html");
			}
			continue;
		}
		if (seg.pipedFromPrev && INTERPRETERS$1.has(p.prog) && fetchSeen && !isPurePythonFilter([p.prog, ...p.args])) {
			const prev = progs[i - 1]?.p;
			if (prev && (FETCHERS.has(prev.prog) || progs.slice(0, i).some((x) => x.p && FETCHERS.has(x.p.prog)))) return `the command pipes what ${prev.prog} downloads into ${p.prog}`;
		}
		if (fetched.size) {
			const argv0 = seg.words.find((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) ?? "";
			const isFetched = (w) => fetched.has(path.normalize(w)) || fetched.has(path.basename(w));
			const runsItself = argv0.includes("/") && isFetched(argv0);
			const interpreted = INTERPRETERS$1.has(p.prog) && p.args.some((a) => !a.startsWith("-") && isFetched(a));
			if (runsItself || interpreted) return "the command runs a file it downloaded in the same command line";
		}
	}
	if (/(^|[\s;|&(])(sudo\s+)?(sh|bash|zsh|dash|ksh|python3?|node|perl|ruby|php|source|\.|eval)\b[^|;&\n]*(<\(|\$\(|`)\s*(sudo\s+)?(curl|wget|fetch)\b/.test(command)) return "the command runs what a substitution downloads";
	return null;
}
/** Agent CLIs by program name, with the flags that turn their own checks off. */
const AGENT_HOSTS = {
	claude: [
		"--dangerously-skip-permissions",
		"--permission-mode=bypassPermissions",
		"--allow-dangerously-skip-permissions"
	],
	codex: [
		"--full-auto",
		"--dangerously-bypass-approvals-and-sandbox",
		"--yolo",
		"--ask-for-approval=never",
		"-a=never",
		"--sandbox=danger-full-access"
	],
	gemini: [
		"--yolo",
		"-y",
		"--approval-mode=yolo"
	],
	q: ["--trust-all-tools", "--trust-tools"],
	"kiro-cli": ["--trust-all-tools", "--trust-tools"],
	copilot: [
		"--allow-all-tools",
		"--allow-all-paths",
		"--yolo"
	],
	"cursor-agent": ["--force", "-f"],
	aider: ["--yes-always", "--yes"],
	opencode: ["--dangerously-skip-permissions"],
	amp: ["--dangerously-allow-all"],
	goose: ["--yolo"],
	qwen: [
		"--yolo",
		"-y",
		"--approval-mode=yolo"
	],
	crush: ["--yolo", "-y"]
};
const AGENT_PACKAGES = {
	"@anthropic-ai/claude-code": "claude",
	"@openai/codex": "codex",
	"@google/gemini-cli": "gemini",
	"@github/copilot": "copilot",
	"@qwen-code/qwen-code": "qwen",
	"opencode-ai": "opencode",
	"@sourcegraph/amp": "amp",
	"aider-chat": "aider"
};
const RUNNERS = new Set([
	"npx",
	"bunx",
	"pnpx",
	"uvx",
	"pipx"
]);
function bypassFlag(agent, args) {
	const flags = AGENT_HOSTS[agent] ?? [];
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		const joined = a.includes("=") ? a : args[i + 1] !== void 0 ? `${a}=${args[i + 1]}` : a;
		for (const f of flags) if (a === f || joined === f || f.includes("=") && a === f.split("=")[0] && args[i + 1] === f.split("=")[1]) return f;
	}
	return null;
}
function nestedAgent(command) {
	let asked = null;
	for (const seg of segments(command)) {
		const p = programOf(seg.words);
		if (!p) continue;
		let agent = Object.hasOwn(AGENT_HOSTS, p.prog) ? p.prog : null;
		let args = p.args;
		if (!agent && (RUNNERS.has(p.prog) || p.prog === "pnpm" || p.prog === "yarn" || p.prog === "npm")) {
			const rest = p.args.filter((a, i) => !(i === 0 && [
				"dlx",
				"exec",
				"run",
				"x"
			].includes(a)));
			const pkgIdx = rest.findIndex((a) => !a.startsWith("-"));
			const spec = pkgIdx >= 0 ? rest[pkgIdx] : "";
			const pkg = /^(@[^/@]+\/[^@]+|[^@]+)/.exec(spec)?.[1] ?? "";
			const name = Object.keys(AGENT_PACKAGES).find((k) => pkg === k);
			if (name) {
				agent = AGENT_PACKAGES[name];
				args = rest.slice(pkgIdx + 1);
			}
		}
		if (!agent) continue;
		const bypass = bypassFlag(agent, args);
		if (bypass) return {
			kind: "nested-agent",
			agent,
			bypass
		};
		asked ??= {
			kind: "nested-agent",
			agent,
			bypass: null
		};
	}
	return asked;
}
const INSTALL_VERBS = {
	npm: [
		"install",
		"i",
		"in",
		"ins",
		"inst",
		"insta",
		"instal",
		"isnt",
		"isnta",
		"isntal",
		"isntall",
		"add",
		"ci",
		"clean-install",
		"install-clean",
		"isntall-clean",
		"install-ci-test",
		"cit",
		"install-test",
		"it",
		"rebuild",
		"rb",
		"update",
		"up",
		"upgrade",
		"udpate",
		"exec",
		"x"
	],
	pnpm: [
		"install",
		"i",
		"add",
		"update",
		"up",
		"upgrade",
		"rebuild",
		"rb",
		"dlx",
		"exec",
		"import"
	],
	yarn: [
		"install",
		"add",
		"upgrade",
		"up",
		"dlx",
		"rebuild",
		"global"
	],
	bun: [
		"install",
		"i",
		"add",
		"a",
		"update",
		"x",
		"pm"
	],
	pip: [
		"install",
		"download",
		"wheel"
	],
	pip3: [
		"install",
		"download",
		"wheel"
	],
	uv: [
		"pip",
		"add",
		"sync",
		"tool",
		"run"
	],
	pipx: [
		"install",
		"run",
		"inject",
		"upgrade"
	],
	poetry: [
		"install",
		"add",
		"update"
	],
	gem: ["install", "update"],
	bundle: ["install", "update"],
	cargo: ["install"],
	go: [
		"install",
		"get",
		"run"
	],
	composer: [
		"install",
		"require",
		"update",
		"create-project"
	],
	brew: [
		"install",
		"reinstall",
		"upgrade"
	],
	conda: ["install", "create"],
	deno: ["install", "add"]
};
function packageInstall(command) {
	for (const seg of segments(command)) {
		const p = programOf(seg.words);
		if (!p) continue;
		if (p.prog === "npx" || p.prog === "bunx" || p.prog === "pnpx" || p.prog === "uvx") return {
			kind: "package-install",
			tool: p.prog,
			detail: `${p.prog} downloads a package and runs it, with its install scripts, with your authority`
		};
		if (p.prog === "yarn" && p.args.filter((a) => !a.startsWith("-")).length === 0) return {
			kind: "package-install",
			tool: "yarn",
			detail: "yarn installs the project's packages and runs their install scripts"
		};
		const python = /^python[0-9.]*$/.test(p.prog) && p.args[0] === "-m" && /^pip[0-9]*$/.test(p.args[1] ?? "");
		const prog = python ? "pip" : p.prog;
		const args = python ? p.args.slice(2) : p.args;
		const verbs = INSTALL_VERBS[prog];
		const verb = args.find((a) => !a.startsWith("-"));
		if (!verbs || !verb || !verbs.includes(verb)) continue;
		return {
			kind: "package-install",
			tool: prog,
			detail: args.includes("--ignore-scripts") ? `${prog} ${verb} changes the project's packages (install scripts are switched off)` : `${prog} ${verb} installs packages and runs their install scripts with your authority (add --ignore-scripts where the package manager supports it)`
		};
	}
	return null;
}
function readJson$1(f) {
	try {
		return JSON.parse(fs.readFileSync(f, "utf8"));
	} catch {
		return null;
	}
}
/** The recipe of a make target (the lines after `target:` that start with a tab), or null. */
function makeRecipe(file, target) {
	let text;
	try {
		text = fs.readFileSync(file, "utf8");
	} catch {
		return null;
	}
	const lines = text.split(/\r?\n/);
	let want = target;
	if (!want) {
		const first = lines.find((l) => /^[A-Za-z0-9_./-]+\s*:(?!=)/.test(l) && !l.startsWith("."));
		want = first ? first.split(":")[0].trim() : null;
	}
	if (!want) return null;
	const i = lines.findIndex((l) => new RegExp(`^(?:[^:#=]*\\s)?${want.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s[^:#=]*)?\\s*:(?!=)`).test(l));
	if (i < 0) return null;
	const recipe = [lines[i]];
	for (let j = i + 1; j < lines.length && (lines[j].startsWith("	") || lines[j] === ""); j++) if (lines[j]) recipe.push(lines[j]);
	return recipe.join("\n");
}
const REDIRECTION = /^(?:[0-9]*(?:>>?|<<?<?|<>|>\||>&|<&)|&>>?)(.*)$/s;
/** A command's words without its redirections (operators and their targets). */
function withoutRedirections(words) {
	const out = [];
	for (let i = 0; i < words.length; i++) {
		const m = REDIRECTION.exec(words[i]);
		if (!m) out.push(words[i]);
		else if (m[1] === "") i++;
	}
	return out;
}
function projectScript(command, cwd) {
	for (const seg of segments(command)) {
		const p = programOf(seg.words);
		if (!p) continue;
		const pos = p.args.filter((a) => !a.startsWith("-"));
		if ([
			"npm",
			"pnpm",
			"yarn",
			"bun"
		].includes(p.prog)) {
			let script = null;
			if (pos[0] === "run" || pos[0] === "run-script" || pos[0] === "rum" || pos[0] === "urn") script = pos[1] ?? null;
			else if ([
				"test",
				"t",
				"tst",
				"start",
				"stop",
				"restart"
			].includes(pos[0] ?? "")) script = {
				t: "test",
				tst: "test"
			}[pos[0]] ?? pos[0];
			else if ((p.prog === "yarn" || p.prog === "pnpm") && pos[0] && !INSTALL_VERBS[p.prog].includes(pos[0])) script = pos[0];
			if (!script) continue;
			const file = path.join(cwd, "package.json");
			const scripts = readJson$1(file)?.scripts ?? {};
			const parts = [
				`pre${script}`,
				script,
				`post${script}`
			].filter((k) => typeof scripts[k] === "string").map((k) => `${k}: ${String(scripts[k])}`);
			return {
				kind: "project-script",
				runner: p.prog,
				script,
				text: parts.length ? parts.join("\n") : null,
				source: parts.length ? file : null
			};
		}
		if (p.prog === "make" || p.prog === "gmake") {
			let dir = cwd;
			const args = withoutRedirections(p.args);
			const target = (() => {
				for (let i = 0; i < args.length; i++) if (args[i] === "-C" && args[i + 1]) {
					dir = path.resolve(cwd, args[i + 1]);
					i++;
				} else if (!args[i].startsWith("-") && !args[i].includes("=")) return args[i];
				return null;
			})();
			const file = [
				"GNUmakefile",
				"makefile",
				"Makefile"
			].map((n) => path.join(dir, n)).find((f) => fs.existsSync(f)) ?? null;
			const text = file ? makeRecipe(file, target) : null;
			return {
				kind: "project-script",
				runner: "make",
				script: target ?? "(default goal)",
				text,
				source: text ? file : null
			};
		}
		if ([
			"just",
			"task",
			"tox",
			"nox",
			"gradlew",
			"mvnw"
		].includes(p.prog)) return {
			kind: "project-script",
			runner: p.prog,
			script: pos[0] ?? "(default)",
			text: null,
			source: null
		};
	}
	return null;
}
/**
* What a command's code provenance says, the strongest finding first:
* download-and-execute, then a nested agent, then a package install, then a
* project script. null when none applies.
*/
function execProvenance(command, dialect, cwd) {
	if (typeof command !== "string" || command.length > 64 * 1024) return null;
	const dae = downloadAndExecute(command, dialect);
	if (dae) return {
		kind: "download-and-execute",
		detail: dae
	};
	if (dialect === "powershell") return null;
	return nestedAgent(command) ?? packageInstall(command) ?? projectScript(command, cwd);
}
const PIP_FLAGS = new Set([
	"-q",
	"-qq",
	"-qqq",
	"--quiet",
	"-v",
	"--verbose",
	"-U",
	"--upgrade",
	"--no-deps",
	"--pre",
	"--no-cache-dir",
	"--disable-pip-version-check",
	"--no-input",
	"--prefer-binary",
	"--force-reinstall",
	"--ignore-installed",
	"-I",
	"--no-warn-script-location",
	"--no-color",
	"--isolated",
	"--require-hashes"
]);
const PIP_VALUE_OPTIONS = new Set([
	"--upgrade-strategy",
	"--progress-bar",
	"--only-binary",
	"--no-binary",
	"--timeout",
	"--retries"
]);
const PIP_REQUIREMENT = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?(?:\[[A-Za-z0-9._-]+(?:,[A-Za-z0-9._-]+)*\])?(?:(?:===|==|!=|~=|<=|>=|<|>)[A-Za-z0-9.*+!_-]+(?:,(?:===|==|!=|~=|<=|>=|<|>)[A-Za-z0-9.*+!_-]+)*)?$/;
/**
* A pip install the owner's policy (2026-11-29) lets run contained without a
* person: packages by name from the standard index (pip's own default: no
* -i/--index-url/--extra-index-url, no --find-links, no --trusted-host, no
* requirements or constraints file, nothing put outside the environment), and
* the project itself as an editable install (`-e .`, `-e '.[test]'`, run in the
* project's top directory). "project-editable" or "index" when it is; else why
* it asks (a local file or directory, a URL or VCS package, a custom index).
* `words` are pip's own words after `install`.
*/
function pipInstallKind(words, cwd, projectDir) {
	let editable = false;
	let names = 0;
	const projectPath = (w) => {
		const m = /^(.*?)(\[[A-Za-z0-9._,-]+\])?$/.exec(w);
		const p = m ? m[1] : w;
		return p !== "" && path.resolve(cwd, p) === path.resolve(projectDir);
	};
	for (let i = 0; i < words.length; i++) {
		const w = words[i];
		if (w === "-e" || w === "--editable" || w.startsWith("--editable=")) {
			const v = w.startsWith("--editable=") ? w.slice(11) : words[++i];
			if (v === void 0 || !projectPath(v)) return {
				ok: false,
				why: "an editable install of something other than the project itself"
			};
			editable = true;
			continue;
		}
		if (PIP_FLAGS.has(w)) continue;
		const eq = w.indexOf("=");
		const opt = w.startsWith("--") && eq > 0 ? w.slice(0, eq) : w;
		if (PIP_VALUE_OPTIONS.has(opt)) {
			if (eq < 0) i++;
			continue;
		}
		if (w.startsWith("-")) return {
			ok: false,
			why: `pip install ${w.slice(0, 40)} (a package source, a target or settings Enclawed does not take without a person)`
		};
		if (projectPath(w)) {
			editable = true;
			continue;
		}
		if (!PIP_REQUIREMENT.test(w) || fs.existsSync(path.resolve(cwd, w))) return {
			ok: false,
			why: `pip install ${w.slice(0, 80)} (a local file or directory, a URL or a VCS package)`
		};
		names++;
	}
	if (!editable && names === 0) return {
		ok: false,
		why: "pip install with no package named"
	};
	return {
		ok: true,
		kind: editable ? "project-editable" : "index"
	};
}
//#endregion
//#region src/enclawed/adapter/file-baseline.ts
/** Bounds of the copies kept for one project (internal constants, not settings). */
const MAX_KEPT_FILE_BYTES = 64 * 1024 * 1024;
const MAX_KEPT_BYTES = 512 * 1024 * 1024;
const SHA256_RE = /^[0-9a-f]{64}$/;
const sha256Of = (b) => createHash("sha256").update(b).digest("hex");
/** A store in a directory: objects/<sha256>, written through a temporary file and a rename. */
function dirContentStore(dir) {
	const objects = path.join(dir, "objects");
	const at = (sha) => {
		if (!SHA256_RE.test(sha)) throw new TypeError(`not a content hash: ${sha}`);
		return path.join(objects, sha);
	};
	return {
		dir,
		has: (sha) => fs.existsSync(at(sha)),
		get(sha) {
			let b;
			try {
				b = fs.readFileSync(at(sha));
			} catch {
				return null;
			}
			return sha256Of(b) === sha ? b : null;
		},
		put(sha, data) {
			const target = at(sha);
			if (sha256Of(data) !== sha) return false;
			try {
				fs.mkdirSync(objects, {
					recursive: true,
					mode: 448
				});
				if (fs.existsSync(target)) return true;
				const tmp = `${target}.${randomBytes(6).toString("hex")}.tmp`;
				fs.writeFileSync(tmp, data, {
					mode: 384,
					flag: "wx"
				});
				fs.renameSync(tmp, target);
				return true;
			} catch {
				return false;
			}
		},
		remove(sha) {
			try {
				fs.rmSync(at(sha), { force: true });
			} catch {}
		},
		list() {
			try {
				return fs.readdirSync(objects).filter((n) => SHA256_RE.test(n));
			} catch {
				return [];
			}
		},
		bytes() {
			let total = 0;
			for (const n of this.list()) try {
				total += fs.statSync(path.join(objects, n)).size;
			} catch {}
			return total;
		}
	};
}
/** A store in memory (tests, a single-process adapter). */
function memoryContentStore() {
	const held = /* @__PURE__ */ new Map();
	return {
		dir: null,
		has: (sha) => held.has(sha),
		get: (sha) => {
			const b = held.get(sha);
			return b && sha256Of(b) === sha ? Buffer.from(b) : null;
		},
		put: (sha, data) => {
			if (sha256Of(data) !== sha) return false;
			held.set(sha, Buffer.from(data));
			return true;
		},
		remove: (sha) => void held.delete(sha),
		list: () => [...held.keys()],
		bytes: () => [...held.values()].reduce((n, b) => n + b.length, 0)
	};
}
function gitEnv() {
	const env = {};
	for (const [k, v] of Object.entries(process.env)) if (!k.startsWith("GIT_") && typeof v === "string") env[k] = v;
	env.GIT_OPTIONAL_LOCKS = "0";
	env.GIT_NO_REPLACE_OBJECTS = "1";
	env.GIT_TERMINAL_PROMPT = "0";
	return env;
}
/** The git repository holding `dir`, or null (no repository, no trusted git). */
function gitRepoOf(dir, o = {}) {
	const gitBin = o.gitBin !== void 0 ? o.gitBin : process.platform === "win32" ? "git" : trustedBinary("git");
	if (!gitBin) return null;
	const env = gitEnv();
	const runIn = (cwd, args, input) => {
		const r = spawnSync(gitBin, [
			"-c",
			"core.fsmonitor=false",
			"-c",
			"core.untrackedCache=false",
			"-C",
			cwd,
			...args
		], {
			timeout: 2e4,
			env,
			windowsHide: true,
			maxBuffer: 256 * 1024 * 1024,
			...input !== void 0 ? { input } : {}
		});
		return r.error ? null : {
			status: r.status,
			stdout: r.stdout
		};
	};
	const top = runIn(dir, ["rev-parse", "--show-toplevel"]);
	if (!top || top.status !== 0) return null;
	const t = top.stdout.toString("utf8").trim();
	if (!t) return null;
	let real;
	try {
		real = fs.realpathSync(t);
	} catch {
		return null;
	}
	return {
		top: real,
		run: (args, input) => runIn(real, args, input)
	};
}
/** HEAD's commit id, or null (no commit yet, unreadable). */
function gitHeadOf(repo) {
	const r = repo.run([
		"rev-parse",
		"--verify",
		"-q",
		"HEAD^{commit}"
	]);
	const id = r && r.status === 0 ? r.stdout.toString("utf8").trim() : "";
	return /^[0-9a-f]{40}([0-9a-f]{24})?$/.test(id) ? id : null;
}
/** A commit's tree: path from the repository's top ("/") -> blob id; null when unreadable. */
function gitTreeOf(repo, rev) {
	const r = repo.run([
		"ls-tree",
		"-r",
		"-z",
		"--full-tree",
		rev
	]);
	if (!r || r.status !== 0) return null;
	const blobs = /* @__PURE__ */ new Map();
	for (const rec of r.stdout.toString("utf8").split("\0")) {
		const m = /^\d+ blob ([0-9a-f]+)\t(.*)$/s.exec(rec);
		if (m) blobs.set(m[2], m[1]);
	}
	return blobs;
}
/** A blob's bytes (no filter, no conversion), or null. */
function gitBlobOf(repo, blob) {
	if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(blob)) return null;
	const r = repo.run([
		"cat-file",
		"blob",
		blob
	]);
	return r && r.status === 0 ? r.stdout : null;
}
/** The paths (from the top) a commit changed against `from` (null: against nothing, a root commit). */
function gitChangedPaths(repo, from, to) {
	const r = repo.run(from ? [
		"diff-tree",
		"-r",
		"-z",
		"--no-renames",
		"--name-only",
		"--no-commit-id",
		from,
		to
	] : [
		"diff-tree",
		"-r",
		"-z",
		"--no-renames",
		"--name-only",
		"--no-commit-id",
		"--root",
		to
	]);
	if (!r || r.status !== 0) return null;
	return r.stdout.toString("utf8").split("\0").filter((p) => p !== "");
}
/** Of these paths (from the top), the ones git ignores (not tracked, matched by an ignore rule). */
function gitIgnoredOf(repo, paths) {
	if (!paths.length) return /* @__PURE__ */ new Set();
	const r = repo.run([
		"check-ignore",
		"-z",
		"--stdin"
	], `${paths.join("\0")}\0`);
	if (!r || r.status !== 0 && r.status !== 1) return /* @__PURE__ */ new Set();
	return new Set(r.stdout.toString("utf8").split("\0").filter((p) => p !== ""));
}
/** git's blob id of `content`, in the repository's object format (by the length of an id it uses). */
function gitBlobId(content, idLength) {
	const h = createHash(idLength === 64 ? "sha256" : "sha1");
	h.update(`blob ${content.length}\0`);
	h.update(content);
	return h.digest("hex");
}
/** The project's relative path as a path from the repository's top; null when the repository does not hold it. */
function topRelOf(repo, root, rel) {
	const t = path.relative(repo.top, path.join(root, rel));
	if (t === "" || t.startsWith("..") || path.isAbsolute(t)) return null;
	return t.split(path.sep).join("/");
}
/** A file's bytes, not through a link; null when it is not a regular file or over `max`. */
function readPlainFile(abs, max) {
	let fd;
	try {
		fd = fs.openSync(abs, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
	} catch {
		return null;
	}
	try {
		const st = fs.fstatSync(fd);
		if (!st.isFile() || st.size > max) return null;
		return fs.readFileSync(fd);
	} catch {
		return null;
	} finally {
		fs.closeSync(fd);
	}
}
//#endregion
//#region src/enclawed/adapter/file-integrity-record.ts
const SHARDS = 64;
const LAYOUT = "sharded-1";
/** A lazily loaded map: the paths (relative) under these roots, without loading every shard. */
const KEYS_UNDER = Symbol("enclawed.fileIntegrity.keysUnder");
function fnv(s) {
	let h = 2166136261;
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i);
		h = Math.imul(h, 16777619) >>> 0;
	}
	return h;
}
/** The directory prefix of a path: the first two segments of its directory ("" at the top). */
function prefixOf(rel) {
	const parts = rel.split("/");
	parts.pop();
	return parts.slice(0, 2).join("/");
}
const bucketOf = (prefix) => fnv(prefix) % SHARDS;
const keyOf = (st) => `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`;
/** Reads a JSON file with its stat identity; null when absent. */
function readJson(file) {
	let fd;
	try {
		fd = fs.openSync(file, "r");
	} catch (err) {
		if (err.code === "ENOENT") return null;
		throw err;
	}
	try {
		return {
			key: keyOf(fs.fstatSync(fd, { bigint: true })),
			value: JSON.parse(fs.readFileSync(fd, "utf8"))
		};
	} finally {
		fs.closeSync(fd);
	}
}
/** Writes a JSON file through a temporary file, synced, renamed; returns its stat identity. */
function writeJson(file, value) {
	fs.mkdirSync(path.dirname(file), {
		recursive: true,
		mode: 448
	});
	const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
	const fd = fs.openSync(tmp, "wx", 384);
	let key;
	try {
		fs.writeSync(fd, JSON.stringify(value));
		fs.fsyncSync(fd);
		key = keyOf(fs.fstatSync(fd, { bigint: true }));
	} finally {
		fs.closeSync(fd);
	}
	fs.renameSync(tmp, file);
	return key;
}
/** The map of one kind, loaded shard by shard; `prefixes` grows as paths are added. */
var LazyMap = class {
	constructor(dir, kind, prefixes, shardCache) {
		this.dir = dir;
		this.kind = kind;
		this.prefixes = prefixes;
		this.shardCache = shardCache;
		this.shards = Array.from({ length: SHARDS }, () => null);
	}
	shard(i) {
		let s = this.shards[i];
		if (!s) {
			const file = path.join(this.dir, `${this.kind}${String(i).padStart(2, "0")}.json`);
			const cached = this.shardCache.get(file);
			let obj;
			let st = null;
			try {
				st = fs.statSync(file, { bigint: true });
			} catch (err) {
				if (err.code !== "ENOENT") throw err;
			}
			if (!st) obj = {};
			else if (cached && cached.key === keyOf(st)) obj = cached.obj;
			else {
				const r = readJson(file);
				const v = r?.value;
				if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error(`the file-integrity record shard ${file} is not an object`);
				obj = v;
				if (r) this.shardCache.set(file, {
					key: r.key,
					obj
				});
			}
			s = {
				obj,
				dirty: false
			};
			this.shards[i] = s;
		}
		return s;
	}
	of(rel) {
		return this.shard(bucketOf(prefixOf(rel)));
	}
	allKeys() {
		const out = [];
		for (let i = 0; i < SHARDS; i++) out.push(...Object.keys(this.shard(i).obj));
		return out;
	}
	keysUnder(roots) {
		const buckets = /* @__PURE__ */ new Set();
		for (const r of roots) {
			const segs = r.split("/");
			buckets.add(bucketOf(prefixOf(r)));
			if (segs.length >= 2) buckets.add(bucketOf(segs.slice(0, 2).join("/")));
			else {
				buckets.add(bucketOf(r));
				for (const p of this.prefixes) if (p.startsWith(`${r}/`)) buckets.add(bucketOf(p));
			}
		}
		const within = (k) => roots.some((r) => k === r || k.startsWith(`${r}/`));
		const out = [];
		for (const b of buckets) out.push(...Object.keys(this.shard(b).obj).filter(within));
		return out;
	}
	proxy() {
		return proxyOf(this);
	}
};
function proxyOf(map) {
	return new Proxy({}, {
		get(_t, k) {
			if (k === KEYS_UNDER) return (roots) => map.keysUnder(roots);
			if (k === LAZY) return map;
			if (typeof k !== "string") return;
			const o = map.of(k).obj;
			return Object.hasOwn(o, k) ? o[k] : void 0;
		},
		set(_t, k, v) {
			if (typeof k !== "string") return false;
			const s = map.of(k);
			s.obj[k] = v;
			s.dirty = true;
			map.prefixes.add(prefixOf(k));
			return true;
		},
		deleteProperty(_t, k) {
			if (typeof k !== "string") return true;
			const s = map.of(k);
			if (Object.hasOwn(s.obj, k)) {
				delete s.obj[k];
				s.dirty = true;
			}
			return true;
		},
		has(_t, k) {
			return typeof k === "string" && Object.hasOwn(map.of(k).obj, k);
		},
		getOwnPropertyDescriptor(_t, k) {
			if (typeof k !== "string") return;
			const o = map.of(k).obj;
			return Object.hasOwn(o, k) ? {
				value: o[k],
				writable: true,
				enumerable: true,
				configurable: true
			} : void 0;
		},
		ownKeys() {
			return map.allKeys();
		}
	});
}
const LAZY = Symbol("enclawed.fileIntegrity.lazy");
/** The lazily loaded map behind a record map, or null for a plain object. */
function lazyOf(o) {
	return o && typeof o === "object" ? o[LAZY] ?? null : null;
}
/** The paths under these roots of a record map (all of them for null), loading only the shards needed. */
function keysOf(map, roots) {
	if (!roots) return Object.keys(map);
	const f = map[KEYS_UNDER];
	if (typeof f === "function") return f(roots);
	return Object.keys(map).filter((k) => roots.some((r) => k === r || k.startsWith(`${r}/`)));
}
/**
* The record's storage (load, save, invalidate) for the ledger's file
* backend; the lock is the caller's. `validate` checks and completes a main
* record (version, required maps).
*/
function shardedRecord(file, validate) {
	const dir = `${file}.shards`;
	const shardCache = /* @__PURE__ */ new Map();
	let cache = null;
	const materialize = (s) => structuredClone({
		...s,
		files: Object.fromEntries(Object.entries(s.files)),
		kept: Object.fromEntries(Object.entries(s.kept ?? {}))
	});
	return {
		load(o) {
			let st;
			try {
				st = fs.statSync(file, { bigint: true });
			} catch (err) {
				if (err.code === "ENOENT") {
					cache = null;
					return null;
				}
				throw err;
			}
			if (!cache || cache.key !== keyOf(st)) {
				cache = null;
				const r = readJson(file);
				if (!r) return null;
				const m = r.value;
				let s;
				if (m && typeof m === "object" && m.layout === LAYOUT) {
					const prefixes = new Set(Array.isArray(m.prefixes) ? m.prefixes : []);
					const { layout: _l, prefixes: _p, ...rest } = m;
					s = validate({
						...rest,
						files: new LazyMap(dir, "f", prefixes, shardCache).proxy(),
						kept: new LazyMap(dir, "k", prefixes, shardCache).proxy()
					});
				} else s = validate(m);
				cache = {
					key: r.key,
					s
				};
			}
			return o?.shared ? cache.s : materialize(cache.s);
		},
		save(s) {
			const lf = lazyOf(s.files);
			const lk = lazyOf(s.kept);
			const prefixes = new Set([...lf?.prefixes ?? [], ...lk?.prefixes ?? []]);
			const split = (m) => {
				const out = Array.from({ length: SHARDS }, () => ({}));
				for (const [k, v] of Object.entries(m ?? {})) {
					const p = prefixOf(k);
					prefixes.add(p);
					out[bucketOf(p)][k] = v;
				}
				return out;
			};
			const plainF = lf ? null : split(s.files);
			const plainK = lk ? null : split(s.kept);
			const { files: _f, kept: _k, ...rest } = s;
			const mainKey = writeJson(file, {
				...rest,
				layout: LAYOUT,
				prefixes: [...prefixes].toSorted()
			});
			const writeShards = (kind, lazy, plain) => {
				for (let i = 0; i < SHARDS; i++) {
					const f = path.join(dir, `${kind}${String(i).padStart(2, "0")}.json`);
					if (plain) {
						shardCache.set(f, {
							key: writeJson(f, plain[i]),
							obj: plain[i]
						});
						continue;
					}
					const sh = lazy?.shards[i];
					if (sh?.dirty) {
						shardCache.set(f, {
							key: writeJson(f, sh.obj),
							obj: sh.obj
						});
						sh.dirty = false;
					}
				}
			};
			writeShards("f", lf, plainF);
			writeShards("k", lk, plainK);
			const files = lf ? s.files : new LazyMap(dir, "f", prefixes, shardCache).proxy();
			const kept = lk ? s.kept : new LazyMap(dir, "k", prefixes, shardCache).proxy();
			if (lf) for (const p of prefixes) lf.prefixes.add(p);
			s.files = files;
			s.kept = kept;
			cache = {
				key: mainKey,
				s
			};
		},
		invalidate() {
			cache = null;
			shardCache.clear();
		}
	};
}
//#endregion
//#region src/enclawed/adapter/types.ts
/** Every reason Enclawed writes starts with this, so a person can tell its prompts and refusals apart. */
const REASON_PREFIX = "Enclawed: ";
//#endregion
//#region src/enclawed/adapter/rule-decisions.ts
function allow(codes, why, capability) {
	return {
		outcome: "allow",
		reason: `${REASON_PREFIX}reversible (${why})`,
		codes,
		capability,
		reversible: true
	};
}
function deny(codes, why, capability) {
	return {
		outcome: "deny",
		reason: `${REASON_PREFIX}${why}`,
		codes,
		capability,
		reversible: null
	};
}
const upperFirst = (s) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;
/**
* An irreversible action: pre-approved by the operator, refused where no
* person can be asked, otherwise asked.
*/
function irreversible(codes, why, capability, event, policy, plain = null) {
	if (event.policyIds.some((id) => policy.preApprovedIrreversibleTools.has(id))) return {
		outcome: "allow",
		reason: `${REASON_PREFIX}irreversible, pre-approved by enclawed.policy.preApprovedIrreversibleTools: ${why}`,
		codes: [...codes, "pre-approved"],
		capability,
		reversible: false
	};
	const consequence = plain ?? consequenceOf(codes) ?? CONSEQUENCE.unknown;
	if (event.approvalRoute === "no-person") {
		const mode = event.hostMode ?? "headless";
		return {
			outcome: "deny",
			reason: `${REASON_PREFIX}this needs a person (it ${consequence}), and this session (${quoteUntrusted(mode, { max: 40 })}) cannot ask one: ${why}`,
			codes: [...codes, `no-person:${mode}`],
			capability,
			reversible: false,
			consequence
		};
	}
	return {
		outcome: "ask",
		reason: `${REASON_PREFIX}Approve only if intended: it ${consequence}. ${upperFirst(why)}`,
		codes,
		capability,
		reversible: false,
		consequence
	};
}
/**
* An action only a person may approve, each time: never pre-approved by
* policy, refused where no person can be asked, otherwise asked.
*/
function personOnly(codes, why, capability, event, plain = null) {
	const consequence = plain ?? consequenceOf(codes) ?? CONSEQUENCE.unknown;
	if (event.approvalRoute === "no-person") {
		const mode = event.hostMode ?? "headless";
		return {
			outcome: "deny",
			reason: `${REASON_PREFIX}this needs a person (it ${consequence}), and this session (${quoteUntrusted(mode, { max: 40 })}) cannot ask one: ${why}`,
			codes: [...codes, `no-person:${mode}`],
			capability,
			reversible: false,
			consequence
		};
	}
	return {
		outcome: "ask",
		reason: `${REASON_PREFIX}Approve only if you asked for this: it ${consequence}. ${upperFirst(why)}`,
		codes,
		capability,
		reversible: false,
		consequence
	};
}
const DATE_FORMAT = /^\+(?:%[YmdFHMSjsuVGgCye]|[._:-])+$/;
/** The value a pure command prints, when the kit knows it or its alphabet: date, basename, dirname. */
function pureValue(cmds) {
	if (cmds.length !== 1 || cmds[0].unknownArgs || cmds[0].assigns.length) return null;
	const [prog, ...args] = cmds[0].argv;
	if (prog === "date" && args.length === 1 && DATE_FORMAT.test(args[0])) return "";
	if (cmds[0].redirects.length === 0 && (prog === "nproc" && args.length === 0 || prog === "getconf" && args.length === 1 && args[0] === "_NPROCESSORS_ONLN")) return "";
	if (prog === "git" && args[0] === "hash-object" && !args.some((a) => a === "-w" || a.startsWith("--stdin"))) return "";
	if ((prog === "basename" || prog === "dirname") && args.length === 1 && !args[0].startsWith("-")) {
		const a = args[0].replace(/\/+$/, "") || "/";
		return prog === "basename" ? path.posix.basename(a) || "/" : path.posix.dirname(a);
	}
	return null;
}
/**
* Whether the substitution `sub` (one of `parts`, a word) stands where a literal
* number word would: the whole word (`$(nproc)`), or the value glued to an
* option (`-j$(nproc)`, `--jobs=$(nproc)`), with only literal text before it and
* nothing after it. Not `$(nproc)x`, `N=$(nproc)`, `a$(nproc)` or a word holding
* a variable or another substitution.
*/
function digitWord(parts, sub) {
	const at = parts.indexOf(sub);
	const literal = (p) => p.variable === void 0 && !p.unknown && p.sub === void 0 && p.arith === void 0 && !p.dflt && !p.pexp && !p.brace && !p.fileset;
	const before = parts.slice(0, at);
	const after = parts.slice(at + 1);
	return at >= 0 && before.every(literal) && after.every((p) => literal(p) && p.s === "") && /^(?:-[A-Za-z]|--[A-Za-z][A-Za-z0-9-]*=)?$/.test(before.map((p) => p.s).join(""));
}
/** The value `$name` has from the line's starting environment, when the kit may use it. */
function envValue(ctx, name) {
	const env = ctx.env;
	if (!env || !Object.hasOwn(env, name) || credentialLike(name)) return null;
	return env[name];
}
/** The environment a line may read: names it sets, exports, unsets or reads left out; none when it sources or evals. */
function lineEnv(command, env) {
	if (!env) return null;
	const plain = command.replace(/(?:^|(?<=[\s;&|(`]))export(?=\s+[A-Za-z_][A-Za-z0-9_]*=)/g, "");
	if (/(?:^|[\s;&|(`])(?:source|eval|export|unset|declare|typeset|local|readonly|read|\.)(?=\s|$)/.test(plain) || /(?:^|[\s;&|(`])set\s+(?:--|[-+][A-Za-z]*a|[^-+\s])/.test(command)) return null;
	const out = { ...env };
	for (const m of command.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\+?=/g)) delete out[m[1]];
	return out;
}
const MAX_LEN = 16 * 1024;
const MAX_COMMANDS = 64;
const MAX_NESTING = 4;
/** What `seq [-w] [FIRST [STEP]] LAST` over literal integers prints (at most 10000 numbers), or null. */
function seqValues(text) {
	const m = /^\s*seq((?:\s+-w)?)\s+(-?[0-9]{1,9})(?:\s+(-?[0-9]{1,9}))?(?:\s+(-?[0-9]{1,9}))?\s*$/.exec(text);
	if (!m) return null;
	const nums = [
		m[2],
		m[3],
		m[4]
	].filter((x) => x !== void 0).map(Number);
	const [first, step, last] = nums.length === 1 ? [
		1,
		1,
		nums[0]
	] : nums.length === 2 ? [
		nums[0],
		1,
		nums[1]
	] : nums;
	if (step === 0) return null;
	const out = [];
	for (let v = first; step > 0 ? v <= last : v >= last; v += step) {
		if (out.length >= 1e4) return null;
		out.push(v);
	}
	if (!m[1]) return out.map(String);
	const width = Math.max(...[first, last].map((v) => String(Math.abs(v)).length + (v < 0 ? 1 : 0)));
	return out.map((v) => v < 0 ? `-${String(-v).padStart(width - 1, "0")}` : String(v).padStart(width, "0"));
}
const INT64_MAX = 2n ** 63n - 1n;
const INT64_MIN = -(2n ** 63n);
/**
* The value of an arithmetic expansion `$((EXPR))`, exactly as bash computes it, or null (not
* read: the line is asked). Every name in it (`i`, `$i`, `${i}`) must be the line's own with a
* known value that is an integer literal: in bash a variable's value is itself evaluated as an
* expression, so a value that is not a plain number could run a command (x='a[$(id)]'). Only
* + - * / % and parentheses, unary + and -, decimal, octal (a leading 0) and BASE#DIGITS numbers;
* assignment, increment, comparison and bit operators are not read.
*/
function arithValue(expr, scope) {
	const valueOf = (name) => {
		const b = scope.tainted?.has(name) ? void 0 : scope.bindings.get(name);
		return typeof b === "string" && /^[+-]?[0-9]+$/.test(b.trim()) ? b.trim() : null;
	};
	let bad = false;
	const text = expr.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (_m, a, b) => {
		const v = valueOf(a ?? b);
		if (v === null) {
			bad = true;
			return "0";
		}
		return v;
	}).replace(/(^|[^0-9#A-Za-z_])([A-Za-z_][A-Za-z0-9_]*)/g, (_m, pre, name) => {
		const v = valueOf(name);
		if (v === null) {
			bad = true;
			return `${pre}0`;
		}
		return `${pre}(${v})`;
	});
	if (bad || /\$/.test(text)) return null;
	const t = (text.match(/\s+|[0-9]+#[0-9A-Za-z@_]+|[0-9]+|[-+*/%()]|[\s\S]/g) ?? []).filter((x) => !/^\s+$/.test(x));
	let i = 0;
	const num = (x) => {
		const based = /^([0-9]+)#([0-9A-Za-z@_]+)$/.exec(x);
		if (based) {
			const base = Number(based[1]);
			if (base < 2 || base > 36) return null;
			let v = 0n;
			for (const c of based[2].toLowerCase()) {
				const d = parseInt(c, 36);
				if (Number.isNaN(d) || d >= base) return null;
				v = v * BigInt(base) + BigInt(d);
			}
			return v;
		}
		if (/^0[0-7]+$/.test(x)) return BigInt(`0o${x.slice(1)}`);
		if (/^0[0-9]+$/.test(x)) return null;
		return /^[0-9]+$/.test(x) ? BigInt(x) : null;
	};
	const primary = () => {
		const x = t[i++];
		if (x === "(") {
			const v = sum();
			return t[i++] === ")" ? v : null;
		}
		if (x === "-" || x === "+") {
			const v = primary();
			return v === null ? null : x === "-" ? -v : v;
		}
		return x === void 0 ? null : num(x);
	};
	const product = () => {
		let v = primary();
		while (v !== null && (t[i] === "*" || t[i] === "/" || t[i] === "%")) {
			const op = t[i++];
			const r = primary();
			if (r === null || op !== "*" && r === 0n) return null;
			v = op === "*" ? v * r : op === "/" ? v / r : v % r;
		}
		return v;
	};
	const sum = () => {
		let v = product();
		while (v !== null && (t[i] === "+" || t[i] === "-")) {
			const op = t[i++];
			const r = product();
			if (r === null) return null;
			v = op === "+" ? v + r : v - r;
		}
		return v;
	};
	const v = sum();
	if (v === null || i !== t.length || v > INT64_MAX || v < INT64_MIN) return null;
	return v.toString();
}
/** A literal shell pattern of * and ? as an anchored regular expression. */
function patternRegex(pattern) {
	let re = "";
	for (const c of pattern) re += c === "*" ? "[\\s\\S]*" : c === "?" ? "[\\s\\S]" : c.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
	return new RegExp(`^${re}$`);
}
/** The value of a trim or length expansion of `v`, as bash and zsh compute it. */
function paramOp(v, e) {
	if (e.kind === "len") return String(Array.from(v).length);
	const re = patternRegex(e.pattern);
	const n = v.length;
	if (e.op === "#" || e.op === "##") {
		for (let k = 0; k <= n; k++) {
			const len = e.op === "#" ? k : n - k;
			if (re.test(v.slice(0, len))) return v.slice(len);
		}
		return v;
	}
	for (let k = 0; k <= n; k++) {
		const len = e.op === "%" ? k : n - k;
		if (re.test(v.slice(n - len))) return v.slice(0, n - len);
	}
	return v;
}
const refuse = (code, detail) => ({
	ok: false,
	code,
	...detail !== void 0 ? { detail } : {}
});
var Refusal = class extends Error {
	constructor(code, detail) {
		super(code);
		this.code = code;
		this.detail = detail;
	}
};
const HARMLESS_REDIRECT = /^(?:(?:\d?>>?|&>>?|\d?>\|)\s*\/dev\/(?:null|stdout|stderr|fd\/[12])|\d?>&\d|\d?<\s*\/dev\/null)(?=$|[\s;&|)])/;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const HEREDOC_CAT = /^\$\(\s*cat\s*<<(-?)[ \t]*(?:'([A-Za-z0-9_]+)'|"([A-Za-z0-9_]+)"|([A-Za-z0-9_]+))[ \t]*\n/;
/** A here-document's body starting at text[from]: [body, index after the delimiter line]. */
function readHereDoc(text, from, doc) {
	let pos = from;
	let body = "";
	while (pos <= text.length) {
		const eol = text.indexOf("\n", pos);
		const line = text.slice(pos, eol < 0 ? text.length : eol);
		const cmp = doc.strip ? line.replace(/^\t+/, "") : line;
		if (cmp === doc.delim) {
			if (doc.expand && /[$`\\]/.test(body)) throw new Refusal("shell-expansion", "a here-document with expansions");
			return [body, eol < 0 ? text.length : eol + 1];
		}
		if (eol < 0) break;
		body += `${cmp}\n`;
		pos = eol + 1;
	}
	throw new Refusal("redirect", "a here-document with no end");
}
/** The `$...` at text[j]: one part and the length it takes. */
function dollar(text, j, quoted) {
	const rest = text.slice(j);
	if (rest.startsWith("$((")) {
		let depth = 0;
		let k = 3;
		for (; k < rest.length; k++) {
			const c = rest[k];
			if (c === "(") depth++;
			else if (c === ")") {
				if (depth === 0) break;
				depth--;
			} else if (!/[0-9A-Za-z_\s+\-*/%<>=!&|^~?:,#${}]/.test(c)) throw new Refusal("shell-expansion", "$((...))");
		}
		if (rest[k] !== ")" || rest[k + 1] !== ")") throw new Refusal("shell-expansion", "$((");
		const expr = rest.slice(3, k);
		if (/\$\(|\$\{[^}]*[^A-Za-z0-9_}]/.test(expr)) throw new Refusal("shell-expansion", "$((...))");
		return [{
			s: "",
			quoted,
			unknown: true,
			num: true,
			arith: expr
		}, k + 2];
	}
	const hd = HEREDOC_CAT.exec(rest);
	if (hd) {
		const doc = {
			delim: hd[2] ?? hd[3] ?? hd[4],
			expand: hd[4] !== void 0,
			strip: hd[1] === "-",
			body: null
		};
		const [body, after] = readHereDoc(rest, hd[0].length, doc);
		const close = /^\s*\)/.exec(rest.slice(after));
		if (!close || !quoted) throw new Refusal("shell-expansion", "$(cat <<...)");
		return [{
			s: body.replace(/\n+$/, ""),
			quoted: true
		}, after + close[0].length];
	}
	if (rest.startsWith("$(")) {
		let depth = 1;
		let k = 2;
		while (k < rest.length && depth > 0) {
			const c = rest[k];
			if (c === "'") {
				const e = rest.indexOf("'", k + 1);
				if (e < 0) throw new Refusal("unbalanced-quote");
				k = e + 1;
				continue;
			}
			if (c === "\"") {
				k++;
				while (k < rest.length && rest[k] !== "\"") {
					if (rest[k] === "`" || rest.startsWith("$(", k)) throw new Refusal("shell-expansion", "nested substitution");
					k += rest[k] === "\\" ? 2 : 1;
				}
				if (k >= rest.length) throw new Refusal("unbalanced-quote");
				k++;
				continue;
			}
			if (c === "\\") {
				k += 2;
				continue;
			}
			if (c === "`" || rest.startsWith("<<", k) || rest.startsWith("$(", k)) throw new Refusal("shell-expansion", "nested substitution or here-document");
			if (c === "(") depth++;
			else if (c === ")") depth--;
			k++;
		}
		if (depth !== 0) throw new Refusal("unbalanced-quote", "$(");
		const inner = rest.slice(2, k - 1);
		if (/^\s*pwd(?:\s+-L)?\s*$/.test(inner)) return [{
			s: "",
			quoted,
			variable: "PWD",
			split: !quoted
		}, k];
		return [{
			s: "",
			quoted,
			unknown: true,
			sub: inner
		}, k];
	}
	if (rest.startsWith("$?")) return [{
		s: "",
		quoted,
		unknown: true,
		num: true
	}, 2];
	if (rest.startsWith("$!")) return [{
		s: "",
		quoted,
		unknown: true,
		num: true
	}, 2];
	const ps = /^\$\{PIPESTATUS\[[0-9]{1,3}\]\}/.exec(rest);
	if (ps) return [{
		s: "",
		quoted,
		unknown: true,
		num: true
	}, ps[0].length];
	const after = rest[1];
	if (after === void 0 || !/[A-Za-z0-9_{([#@*!$'"-]/.test(after) && !(quoted && after === "\"")) return [{
		s: "$",
		quoted
	}, 1];
	if (quoted && (after === "\"" || after === "'")) return [{
		s: "$",
		quoted
	}, 1];
	const pos = /^\$(?:\{([0-9])\}|([0-9]))/.exec(rest);
	if (pos) return [{
		s: "",
		quoted,
		variable: pos[1] ?? pos[2],
		split: !quoted
	}, pos[0].length];
	const t = /^\$\{([A-Za-z_][A-Za-z0-9_]*)(%%|%|##|#)([^}$`\\"'{[\]]*)\}/.exec(rest);
	if (t) return [{
		s: "",
		quoted,
		variable: t[1],
		split: !quoted,
		pexp: {
			kind: "trim",
			op: t[2],
			pattern: t[3]
		}
	}, t[0].length];
	const len = /^\$\{#([A-Za-z_][A-Za-z0-9_]*)\}/.exec(rest);
	if (len) return [{
		s: "",
		quoted,
		variable: len[1],
		split: !quoted,
		pexp: { kind: "len" }
	}, len[0].length];
	const d = /^\$\{([A-Za-z_][A-Za-z0-9_]*)(:?)-([^}$`\\"'{]*)\}/.exec(rest);
	if (d) return [{
		s: "",
		quoted,
		variable: d[1],
		split: !quoted,
		dflt: {
			word: d[3],
			colon: d[2] === ":"
		}
	}, d[0].length];
	const m = /^\$(?:\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))/.exec(rest);
	if (!m) throw new Refusal("shell-expansion", "$");
	return [{
		s: "",
		quoted,
		variable: m[1] ?? m[2],
		split: !quoted
	}, m[0].length];
}
function tokenize(command, o) {
	const toks = [];
	let parts = [];
	let target = null;
	const docs = [];
	const endWord = () => {
		if (parts.length) {
			const braces = parts.filter((p) => p.brace);
			if (braces.length > 1 || braces.length && target) throw new Refusal("shell-metacharacter", "{");
			if (target) {
				target.target = parts;
				target = null;
			} else if (braces.length) {
				const b = braces[0];
				for (const alt of b.brace ?? []) toks.push({
					t: "word",
					parts: parts.map((p) => p === b ? {
						s: alt,
						quoted: true
					} : p)
				});
			} else toks.push({
				t: "word",
				parts
			});
		}
		parts = [];
	};
	const boundary = () => {
		endWord();
		if (target) throw new Refusal("redirect", "a redirection with no file");
	};
	let i = 0;
	while (i < command.length) {
		const c = command[i];
		if (c === " " || c === "	") {
			endWord();
			i++;
			continue;
		}
		if (c === "\n") {
			boundary();
			toks.push({
				t: "op",
				op: ";",
				nl: true
			});
			i++;
			while (docs.length) {
				const doc = docs.shift();
				const [body, after] = readHereDoc(command, i, doc);
				doc.body = body;
				i = after;
			}
			continue;
		}
		if (c === ";") {
			boundary();
			toks.push({
				t: "op",
				op: ";"
			});
			i++;
			continue;
		}
		if (c === "&" && command[i + 1] === "&") {
			boundary();
			toks.push({
				t: "op",
				op: "&&"
			});
			i += 2;
			continue;
		}
		if (c === "&" && command[i + 1] !== ">") {
			boundary();
			toks.push({
				t: "op",
				op: "&"
			});
			i++;
			continue;
		}
		if (c === "|" && command[i + 1] === "|") {
			boundary();
			toks.push({
				t: "op",
				op: "||"
			});
			i += 2;
			continue;
		}
		if (c === "|") {
			if (command[i + 1] === "&") throw new Refusal("shell-metacharacter", "|&");
			boundary();
			toks.push({
				t: "op",
				op: "|"
			});
			i++;
			continue;
		}
		if (c === ">" || c === "<" || c === "&" && command[i + 1] === ">" || /\d/.test(c) && /^\d[<>]/.test(command.slice(i, i + 2)) && parts.length === 0) {
			if (parts.length || target) throw new Refusal("shell-metacharacter", c);
			const rest = command.slice(i);
			const m = HARMLESS_REDIRECT.exec(rest);
			if (m) {
				toks.push({
					t: "redir",
					text: m[0]
				});
				i += m[0].length;
				continue;
			}
			const hs = o.fileRedirects ? /^0?<<<[ \t]*/.exec(rest) : null;
			if (hs) {
				target = {
					kind: "herestring",
					op: "<<<",
					append: false,
					target: null
				};
				toks.push({
					t: "file",
					r: target
				});
				i += hs[0].length;
				continue;
			}
			if (!o.fileRedirects || /^\d?[<>]\(|^\d?<<<|^\d?<>|^\d?>&|^&>&/.test(rest)) throw new Refusal("redirect", command.slice(i, i + 40));
			const hd = /^0?<<(-?)[ \t]*(?:'([A-Za-z0-9_.-]+)'|"([A-Za-z0-9_.-]+)"|([A-Za-z0-9_.-]+))/.exec(rest);
			if (hd) {
				const doc = {
					delim: hd[2] ?? hd[3] ?? hd[4],
					expand: hd[4] !== void 0,
					strip: hd[1] === "-",
					body: null
				};
				docs.push(doc);
				toks.push({
					t: "heredoc",
					r: doc
				});
				i += hd[0].length;
				continue;
			}
			const w = /^(?:[12]?|&)(>>|>\||>)[ \t]*/.exec(rest);
			const r = /^0?<[ \t]*/.exec(rest);
			if (w) {
				target = {
					kind: "write",
					op: w[0].trim(),
					append: w[1] === ">>",
					target: null
				};
				toks.push({
					t: "file",
					r: target
				});
				i += w[0].length;
				continue;
			}
			if (r) {
				target = {
					kind: "read",
					op: "<",
					append: false,
					target: null
				};
				toks.push({
					t: "file",
					r: target
				});
				i += r[0].length;
				continue;
			}
			throw new Refusal("redirect", command.slice(i, i + 40));
		}
		if (c === "'") {
			const end = command.indexOf("'", i + 1);
			if (end < 0) throw new Refusal("unbalanced-quote");
			parts.push({
				s: command.slice(i + 1, end),
				quoted: true
			});
			i = end + 1;
			continue;
		}
		if (c === "\"") {
			let j = i + 1;
			let s = "";
			const flush = () => {
				parts.push({
					s,
					quoted: true
				});
				s = "";
			};
			for (;;) {
				if (j >= command.length) throw new Refusal("unbalanced-quote");
				const d = command[j];
				if (d === "\"") break;
				if (d === "\\") {
					const n = command[j + 1];
					if (n === void 0) throw new Refusal("unbalanced-quote");
					if (n !== "\n") s += "$`\"\\".includes(n) ? n : `\\${n}`;
					j += 2;
					continue;
				}
				if (d === "$") {
					const [p, len] = dollar(command, j, true);
					flush();
					parts.push(p);
					j += len;
					continue;
				}
				if (d === "`") throw new Refusal("shell-expansion", d);
				s += d;
				j++;
			}
			flush();
			i = j + 1;
			continue;
		}
		if (c === "\\") {
			const n = command[i + 1];
			if (n === void 0) throw new Refusal("shell-metacharacter", "\\");
			if (n !== "\n") parts.push({
				s: n,
				quoted: true
			});
			i += 2;
			continue;
		}
		if (c === "$") {
			const [p, len] = dollar(command, i, false);
			parts.push(p);
			i += len;
			continue;
		}
		if (c === "#" && parts.length) {
			parts.push({
				s: c,
				quoted: false
			});
			i++;
			continue;
		}
		if (c === "#" && !target) {
			const eol = command.indexOf("\n", i);
			i = eol < 0 ? command.length : eol;
			continue;
		}
		if (c === "(" && parts.length === 0 && !target) {
			toks.push({ t: "open" });
			i++;
			continue;
		}
		if (c === ")") {
			boundary();
			toks.push({ t: "close" });
			i++;
			continue;
		}
		if (c === "{" && (o.shell === "dash" && /^\{[^\s{}]*(?:,|\.\.)[^\s{}]*\}/.test(command.slice(i, i + 256)) || o.shell === "bash" && /^\{[^\s{},]*\.\.[^\s{},]*\}/.test(command.slice(i, i + 256)))) throw new Refusal("shell-metacharacter", "{");
		const brace = c === "{" ? /^\{([A-Za-z0-9_./-]*(?:,[A-Za-z0-9_./-]*)+)\}/.exec(command.slice(i)) : null;
		if (brace) {
			parts.push({
				s: "",
				quoted: false,
				brace: brace[1].split(",")
			});
			i += brace[0].length;
			continue;
		}
		if (c === "{" && command[i + 1] === "}" && parts.length === 0 && /^$|^[\s;&|)]/.test(command.slice(i + 2, i + 3))) {
			parts.push({
				s: "{}",
				quoted: true
			});
			i += 2;
			continue;
		}
		if ((c === "{" || c === "}") && parts.length === 0 && !target && (c === "{" ? /^$|^[ \t\n]/ : /^$|^[\s;&|)]/).test(command.slice(i + 1, i + 2))) {
			toks.push({
				t: "word",
				parts: [{
					s: c,
					quoted: false
				}]
			});
			i++;
			continue;
		}
		if (c === "!") {
			parts.push({
				s: c,
				quoted: false
			});
			i++;
			continue;
		}
		if ("`()&{}#<>\r".includes(c)) throw new Refusal("shell-metacharacter", c);
		parts.push({
			s: c,
			quoted: false
		});
		i++;
	}
	endWord();
	if (target) throw new Refusal("redirect", "a redirection with no file");
	if (docs.length) throw new Refusal("redirect", "a here-document with no end");
	return toks;
}
const PATH_BUILTINS = new Set("echo printf test [ true false : cd pwd export unset set read type command exit return eval exec source . alias unalias kill wait jobs shift trap umask ulimit hash getopts let local declare typeset readonly builtin enable".split(" "));
/**
* The value of `PATH=...$PATH...` in an export word: the PATH the line runs with
* at that point (the session's, or what the line set before) with absolute,
* literal directories added in front of it or behind it. null for any other shape
* (a relative or empty entry: the working directory would be searched).
*/
function linePathValue(parts, ctx, scope) {
	let text = "";
	let refs = 0;
	for (const p of parts) {
		if (p.unknown || p.sub !== void 0 || p.dflt || p.pexp || p.brace || p.fileset) return null;
		if (p.variable !== void 0) {
			if (p.variable !== "PATH") return null;
			refs++;
			text += "\0";
			continue;
		}
		text += p.s;
	}
	if (refs !== 1 || !text.startsWith("PATH=")) return null;
	const before = scope.bindings.has("PATH") ? scope.bindings.get("PATH") : (ctx.exported ?? null)?.PATH ?? ctx.pathVar;
	if (typeof before !== "string" || before === "" || scope.tainted?.has("PATH")) return null;
	const entries = text.slice(5).split(":");
	const at = entries.indexOf("\0");
	if (at !== 0 && at !== entries.length - 1 || entries.length < 2) return null;
	const added = entries.filter((_, i) => i !== at);
	if (added.some((d) => !path.isAbsolute(d) || d.includes("\0") || d.includes("\n"))) return null;
	return at === 0 ? [before, ...added].join(":") : [...added, before].join(":");
}
/**
* A command word looked up along a PATH the line set: the program's path when it
* is found first in a directory the session's PATH does not hold (what runs is
* that file, as if the line named it), else the word as it is (found where the
* session finds it, decided as before).
*/
function linePathCommand(word, linePath, ctx) {
	if (word.includes("/") || PATH_BUILTINS.has(word) || word === "") return word;
	const session = new Set(((ctx.exported ?? null)?.PATH ?? ctx.pathVar ?? "").split(":"));
	for (const dir of linePath.split(":")) {
		const cand = path.join(dir, word);
		let found = false;
		try {
			const st = fs.statSync(cand);
			found = st.isFile() && (st.mode & 73) !== 0;
		} catch {
			found = false;
		}
		if (found) return session.has(dir) ? word : cand;
	}
	return word;
}
/** A word as written, for a reason: its variables and substitutions by name, never their values. */
function shownWord(parts, max = 80) {
	return parts.map((p) => p.unknown ? p.sub !== void 0 ? `$(${p.sub.slice(0, 40)})` : "$?" : p.variable !== void 0 ? `$${p.variable}` : p.s).join("").slice(0, max);
}
/**
* Why a word's value is not known, for a reason: the word as written (its
* start and its end, so a variable at the end stays in view) and the
* variables in it whose value the line does not know at that point.
*/
function unknownWordDetail(parts) {
	const full = shownWord(parts, 2e3);
	const shown = full.length > 80 ? `${full.slice(0, 40)}...${full.slice(-37)}` : full;
	const vars = [...new Set(parts.filter((p) => p.variable !== void 0).map((p) => `$${p.variable}`))];
	if (!vars.length) return `${shown} (its value is not known here)`;
	const pathNote = vars.includes("$PATH") ? ": neither the session's environment nor the PATH its shell starts with was given" : "";
	return `${shown} (the value of ${vars.join(", ")} at this point is not known here${pathNote})`;
}
/** The word's text: variables resolved; `~` and `~/...` at the start of an unquoted word as the home directory. */
function wordText(parts, ctx, scope) {
	let out = "";
	for (const p of parts) {
		if (p.dflt || p.pexp) throw new Refusal("shell-expansion", `\${${p.variable ?? ""}...}`);
		if (p.unknown) throw new Refusal("shell-expansion", shownWord([p]));
		if (!p.variable) {
			out += p.s;
			continue;
		}
		let v;
		let own = false;
		if (scope.tainted?.has(p.variable)) throw new Refusal("shell-expansion", `$${p.variable} (set where it may not run)`);
		if (scope.bindings.has(p.variable)) {
			const b = scope.bindings.get(p.variable);
			if (typeof b !== "string") throw new Refusal("shell-expansion", `$${p.variable}`);
			v = b;
			own = true;
		} else if (p.variable === "PWD") {
			if (scope.cwds.length !== 1) throw new Refusal("shell-expansion", "$PWD after a cd that may fail");
			v = scope.cwds[0];
		} else if (p.variable === "HOME") v = ctx.home;
		else {
			v = envValue(ctx, p.variable);
			if (v === null) throw new Refusal("shell-expansion", `$${p.variable}`);
		}
		if (v === null) throw new Refusal("shell-expansion", `$${p.variable}`);
		if (p.split && /[\s*?[\]]/.test(v) && !(ctx.zsh && ctx.zshNoSplit && own && !/[*?[\]]/.test(v))) throw new Refusal("shell-expansion", `$${p.variable}`);
		out += v;
	}
	if (parts[0] && !parts[0].quoted && !parts[0].variable && parts[0].s === "~") {
		const next = parts[1];
		if (!next || !next.quoted && !next.variable && next.s === "/") {
			if (!ctx.home) throw new Refusal("shell-expansion", "~");
			return ctx.home + out.slice(1);
		}
		if (next && !next.quoted && !next.variable) throw new Refusal("shell-expansion", "~user");
	}
	return out;
}
/**
* A word whose value may be partly unknown: `$?`, `$(...)`, an environment
* variable that is not credential-shaped (printing it is what `printenv NAME`
* does), or a file name from a listed set. Unknown parts read as "".
*/
function wordInfo(parts, ctx, scope) {
	if (parts.some((p) => p.dflt || p.pexp)) throw new Refusal("shell-expansion", "${...}");
	const bound = (p) => p.variable ? scope.bindings.get(p.variable) : void 0;
	const isSet = (p) => Boolean(p.fileset) || bound(p) !== void 0 && typeof bound(p) !== "string";
	const env = (p) => p.variable !== void 0 && (!scope.bindings.has(p.variable) || Boolean(scope.tainted?.has(p.variable))) && p.variable !== "HOME" && p.variable !== "PWD" && !/^[0-9]$/.test(p.variable) && envValue(ctx, p.variable) === null;
	if (!parts.some((p) => p.unknown || isSet(p) || env(p))) return {
		text: wordText(parts, ctx, scope),
		unknown: false,
		fileset: null
	};
	let text = "";
	for (const p of parts) {
		if (p.brace) throw new Refusal("shell-metacharacter", "{");
		if (env(p) && credentialLike(p.variable)) throw new Refusal("shell-expansion", `$${p.variable}`);
		text += p.unknown || isSet(p) || env(p) ? "" : p.variable ? wordText([p], ctx, scope) : p.s;
	}
	const solid = parts.filter((p) => !(p.s === "" && !p.variable && !p.unknown));
	const only = solid.length === 1 ? solid[0] : null;
	const fileset = only?.fileset ?? (only && isSet(only) ? bound(only) : null);
	return {
		text,
		unknown: true,
		fileset
	};
}
const FILE_READERS = new Set([
	"cat",
	"head",
	"tail",
	"wc",
	"grep",
	"ls",
	"stat",
	"file",
	"du",
	"cuobjdump",
	"nvdisasm",
	"objdump",
	"readelf",
	"nm",
	"size",
	"strings"
]);
/** `grep -l/-L [-r] PATTERN PATHS`: the names of files under PATHS (null: not that shape). */
function grepListRoots(args) {
	const include = [];
	let lists = false;
	let recursive = false;
	let pattern = false;
	const pos = [];
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === "--") {
			pos.push(...args.slice(i + 1));
			break;
		}
		if (a.startsWith("--")) {
			if (a.startsWith("--include=")) {
				include.push(a.slice(10));
				continue;
			}
			if (/^--(?:exclude|exclude-dir)=/.test(a)) continue;
			if (a === "--files-with-matches" || a === "--files-without-match") lists = true;
			else if (a === "--recursive") recursive = true;
			else if (![
				"--ignore-case",
				"--extended-regexp",
				"--fixed-strings",
				"--word-regexp",
				"--invert-match"
			].includes(a)) return null;
			continue;
		}
		if (a.startsWith("-") && a.length > 1) {
			const m = /^-([lLriEFwvIsx]*)(e?)$/.exec(a);
			if (!m) return null;
			lists ||= /[lL]/.test(m[1]);
			recursive ||= m[1].includes("r");
			if (m[2]) {
				if (i + 1 >= args.length) return null;
				pattern = true;
				i++;
			}
			continue;
		}
		pos.push(a);
	}
	if (!lists) return null;
	const paths = pattern ? pos : pos.slice(1);
	if (!pattern && pos.length === 0) return null;
	if (paths.length === 0) return recursive ? {
		paths: ["."],
		include
	} : null;
	return paths.some((p) => /[*?[]/.test(p)) ? null : {
		paths,
		include
	};
}
const NAME_FILTERS = new Set([
	"grep",
	"head",
	"tail",
	"sort",
	"uniq"
]);
const FIND_REFUSED = new Set([
	"-L",
	"-H",
	"-follow",
	"-exec",
	"-execdir",
	"-ok",
	"-okdir",
	"-printf",
	"-fprintf",
	"-fprint",
	"-fprint0",
	"-print0",
	"-ls",
	"-fls",
	"-delete"
]);
/** A filter of a listing's names that prints only (a subset of) the names it reads, one per line. */
function nameFilter(argv) {
	const [prog, ...args] = argv;
	if (!NAME_FILTERS.has(prog)) return false;
	if (prog === "grep") {
		let patterns = 0;
		let e = false;
		for (let i = 0; i < args.length; i++) {
			const a = args[i];
			if (a === "-e") {
				e = true;
				i++;
			} else if (/^-[viEFxwG]+$/.test(a)) continue;
			else if (a.startsWith("-")) return false;
			else patterns++;
		}
		return e ? patterns === 0 : patterns === 1;
	}
	if (prog === "head" || prog === "tail") {
		for (let i = 0; i < args.length; i++) if (args[i] === "-n" && /^\d+$/.test(args[i + 1] ?? "")) i++;
		else if (!/^-(?:n)?\d+$/.test(args[i])) return false;
		return true;
	}
	if (prog === "sort") return args.every((a) => /^-[rufnV]+$/.test(a));
	return args.length === 0;
}
/** The set of files a substitution's commands list, or null when it is not a listing the kit reads. */
function filesetOf(cmds) {
	const [first, ...rest] = cmds;
	if (!first || first.assigns.length) return null;
	const bases = first.cwds;
	const under = (rels) => bases.flatMap((b) => rels.map((r) => path.resolve(b, r)));
	let roots;
	let source;
	let findSpec;
	let include;
	if (first.argv[0] === "git" && first.argv[1] === "ls-files") {
		const args = first.argv.slice(2).filter((a) => a !== "--");
		if (args.some((a) => a.startsWith("-") ? a !== "--cached" && a !== "-c" : /[*?[:]/.test(a))) return null;
		const specs = args.filter((a) => !a.startsWith("-"));
		roots = under(specs.length ? specs : ["."]);
		source = "git ls-files";
	} else if (first.argv[0] === "find") {
		const args = first.argv.slice(1);
		if (args.some((a) => FIND_REFUSED.has(a))) return null;
		const starts = [];
		for (const a of args) {
			if (a.startsWith("-") || [
				"!",
				"(",
				")",
				","
			].includes(a)) break;
			starts.push(a);
		}
		if (starts.some((a) => /[*?[]/.test(a))) return null;
		roots = under(starts.length ? starts : ["."]);
		source = "find";
		findSpec = {
			starts: starts.length ? starts : ["."],
			expr: args.slice(starts.length)
		};
	} else if (first.argv[0] === "grep") {
		const g = grepListRoots(first.argv.slice(1));
		if (!g) return null;
		roots = under(g.paths);
		source = "grep -l";
		include = g.include.length ? g.include : void 0;
	} else return null;
	for (const c of rest) if (!c.piped || c.assigns.length || !nameFilter(c.argv)) return null;
	return {
		roots: [...new Set(roots)],
		source,
		bases,
		...include ? { include } : {},
		...findSpec ? { find: findSpec } : {}
	};
}
const ASSIGN = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;
const TAKES_UNKNOWN = new Set([
	"echo",
	"printf",
	"test",
	"[",
	"wait"
]);
const TEST_UNARY = new Set("-a -b -c -d -e -f -g -h -k -p -r -s -t -u -w -x -G -L -N -O -S -n -z".split(" "));
const TEST_BINARY = new Set([
	"=",
	"==",
	"!=",
	"<",
	">",
	"-nt",
	"-ot",
	"-ef"
]);
const TEST_ARITH = new Set([
	"-eq",
	"-ne",
	"-lt",
	"-le",
	"-gt",
	"-ge"
]);
/** The argument words as the command gets them (a known split value: one word per field). */
function argSlots(wparts, infos, fields) {
	const out = [];
	for (let j = 0; j < wparts.length; j++) {
		const f = fields[j];
		if (f) {
			out.push(...f.map((known) => ({ known })));
			continue;
		}
		if (!infos[j].unknown) {
			out.push({ known: infos[j].text });
			continue;
		}
		const loose = wparts[j].filter((p) => p.unknown || p.fileset || p.sub !== void 0 || p.variable !== void 0);
		out.push({
			single: loose.every((p) => p.quoted || p.num) && !wparts[j].some((p) => !p.quoted && /[*?[]/.test(p.s)),
			num: loose.length > 0 && loose.every((p) => p.num) && wparts[j].every((p) => loose.includes(p) || p.s === "")
		});
	}
	return out;
}
/**
* Why an argument of printf, test, [ or wait whose value is not known may run a command, or null
* (round 9, F1). bash evaluates an array subscript in a variable name, command substitutions and
* all: `printf -v NAME`, `test -v NAME` / `-R NAME`, `wait -p NAME`. An unknown word may be such
* an option, or its name (`test "$(echo -v)" "$(cat f)"`), and an unquoted one may split into
* both (`test $(cat f)`). So: printf's first word (an option, else its format) is known and is
* no option; wait takes only numbers ($!); test and [ take an unknown operand only as one word
* in a form whose operators are known: X; OP X (OP a file test, -n or -z); X OP Y (a string,
* file or integer comparison); ! OP X; ( X ); ! X OP Y.
*/
function unknownOperandRisk(name, slots, zsh) {
	if (name === "printf") {
		const [first, second] = slots;
		return first?.known !== void 0 && (first.known === "--" ? second?.known !== void 0 : !first.known.startsWith("-")) ? null : "printf whose format or option is not known here (printf -v NAME evaluates NAME)";
	}
	if (name === "wait") return slots.every((x) => x.known !== void 0 || x.num) ? null : "wait with an argument that is not a process id ($!): wait -p NAME evaluates NAME";
	let ops = slots;
	if (name === "[") {
		if (ops.at(-1)?.known !== "]") return "[ without its closing ]";
		ops = ops.slice(0, -1);
	}
	if (ops.some((x) => x.known === void 0 && !x.single)) return `${name} with an unquoted value that is not known (the shell may split it into operators)`;
	const k = (i) => ops[i]?.known;
	const isNum = (i) => {
		const x = ops[i];
		return x !== void 0 && (x.known !== void 0 ? /^-?[0-9]+$/.test(x.known) : x.num);
	};
	const binary = (i) => {
		const op = k(i);
		if (op === void 0) return false;
		return TEST_BINARY.has(op) || TEST_ARITH.has(op) && (!zsh || isNum(i - 1) && isNum(i + 1));
	};
	const n = ops.length;
	return n === 1 || n === 2 && (TEST_UNARY.has(k(0) ?? "") || k(0) === "!") || n === 3 && (binary(1) || k(0) === "!" && TEST_UNARY.has(k(1) ?? "") || k(0) === "(" && k(2) === ")") || n === 4 && k(0) === "!" && binary(2) ? null : `${name} with a value that is not known where it could be an operator (test -v NAME evaluates NAME)`;
}
const SHELL_SPECIAL = new Set("PATH IFS CDPATH HOME PWD OLDPWD ENV BASH_ENV PS1 PS2 PS3 PS4 PROMPT_COMMAND PROMPT_COMMANDS SHELLOPTS BASHOPTS GLOBIGNORE FIGNORE EXECIGNORE HISTFILE HISTCONTROL HISTIGNORE HISTSIZE HISTFILESIZE HISTTIMEFORMAT HOSTFILE INPUTRC MAIL MAILPATH MAILCHECK OPTIND OPTARG OPTERR REPLY TMOUT TIMEFORMAT FUNCNEST POSIXLY_CORRECT SHELL TERM TERMINFO TMPDIR LANG LANGUAGE NLSPATH COLUMNS LINES FPATH MANPATH MODULE_PATH ZDOTDIR KEYTIMEOUT WORDCHARS PROMPT RPROMPT PROMPT2 PROMPT3 PROMPT4 READNULLCMD NULLCMD PAGER EDITOR VISUAL BROWSER CC CXX CFLAGS CXXFLAGS LDFLAGS MAKEFLAGS path cdpath fpath manpath module_path mailpath fignore psvar watch histchars auto_resume http_proxy https_proxy all_proxy no_proxy ftp_proxy".split(" "));
const BEHAVIOR_NAME = /^(?:LD_|DYLD_|GIT_|GH_|NODE_|NPM_|PYTHON|PERL|RUBY|BASH_|ZSH_|LC_|SSH_|GPG_|DOCKER_|KUBE|AWS_|CARGO_|RUST|GO[A-Z]|JAVA_|MAVEN_|GRADLE_|CMAKE_|PKG_CONFIG|COMP_|HIST)|_(?:COMMAND|COMMANDS|PROGRAM|OPTIONS|OPTS|FLAGS|PATH|HOOK|SHELL|EDITOR|PAGER|PROXY)$/;
const EXPORT_BEHAVIOR = /^(?:GCONV_PATH|GLIBC_TUNABLES|MALLOC_\w*|LOCPATH|NLSPATH|HOSTALIASES|RES_OPTIONS|LOCALDOMAIN|TZDIR|LESS\w*|MAN\w*|GREP_\w*|TAR_\w*|XZ_\w*|ZSTD_\w*|GZIP|BZIP2?|SSL_\w*|OPENSSL_\w*|CURL_\w*|WGETRC|JQ_\w*|TERM\w*|DISPLAY|WAYLAND_\w*|DBUS_\w*|XDG_\w*|SUDO_\w*|OMP_\w*|PERL\w*|LUA_\w*|TCL\w*|R_\w*|JULIA_\w*|ENCLAWED\w*|ECWCODE\w*|CLAUDE\w*|ANTHROPIC\w*|[Hh][Tt][Tt][Pp][Ss]?_[Pp][Rr][Oo][Xx][Yy]|[Aa][Ll][Ll]_[Pp][Rr][Oo][Xx][Yy]|[Nn][Oo]_[Pp][Rr][Oo][Xx][Yy]|\w*(?:_CONFIG|_HOME|_DIR|_RC|_FILE|_LIBRARY|_ARGS|_PLUGINS|_PRELOAD|_ROOT|RC|_URL|_URI|_HOST|_HOSTS|_ENDPOINT|_SERVER|_PROXY|_TOKEN|_KEY|_SECRET|_PASSWORD|_ADDR|_ADDRESS|_PORT))$/;
/**
* A name a `for NAME in ...` loop may assign, as `NAME=VALUE` alone may: one the line may set
* as its own shell variable (shellOwnName: not one the shell reads, not a family that changes
* what programs run or load) and none programs read for their behavior when exported
* (exportedName); the session's environment known, also none it exports (assigning an
* exported name changes what every program after it sees).
*/
function loopVariableName(name, ctx) {
	return exportedName(name) && !(ctx.exported && Object.hasOwn(ctx.exported, name));
}
/** A name `export NAME=VALUE` may set: one the line may set, and none programs read for their behavior. */
function exportedName(name) {
	return shellOwnName(name) && !EXPORT_BEHAVIOR.test(name);
}
const OMP_THREADS = /^OMP_(?:NUM_THREADS|THREAD_LIMIT|PROC_BIND|PLACES|SCHEDULE|DYNAMIC|WAIT_POLICY|MAX_ACTIVE_LEVELS|NESTED|STACKSIZE|DISPLAY_ENV|CANCELLATION)$/;
/**
* A name a line may assign or export for a part an approval rule remembers
* (./approval-parts.ts): one the line may set (shellOwnName: not one the shell
* reads, not a family that changes what programs run or load) and none of the
* names programs read for their behavior when exported (EXPORT_BEHAVIOR), but
* OpenMP's thread controls.
*/
function rememberableEnvName(name) {
	return shellOwnName(name) && (!EXPORT_BEHAVIOR.test(name) || OMP_THREADS.test(name));
}
/**
* A name `NAME=VALUE` alone may set as the line's own shell variable: not one
* the shell reads itself, not one of a family that changes what programs run,
* and (checked by the caller) not already exported by the session.
*/
function shellOwnName(name) {
	return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !SHELL_SPECIAL.has(name) && !BEHAVIOR_NAME.test(name);
}
const RESERVED = new Set([
	"if",
	"then",
	"elif",
	"else",
	"fi",
	"while",
	"until",
	"case",
	"esac",
	"select",
	"function",
	"do",
	"done",
	"in",
	"!",
	"[[",
	"]]",
	"{",
	"}",
	"time",
	"coproc"
]);
const VARIABLE_SETTERS = new Set("read readarray mapfile export unset declare typeset local readonly getopts let eval source . set shift exec alias unalias enable builtin command trap".split(" "));
/** A word that is exactly `w`, unquoted (a reserved word only counts unquoted). */
const BODY_END = [
	"done",
	"then",
	"elif",
	"else",
	"fi"
];
const isWord = (t, w) => t?.t === "word" && t.parts.every((p) => !p.quoted && !p.variable && !p.unknown) && t.parts.map((p) => p.s).join("") === w;
var Parser = class Parser {
	constructor(toks, ctx, o, out, depth) {
		this.toks = toks;
		this.ctx = ctx;
		this.o = o;
		this.out = out;
		this.depth = depth;
		this.pos = 0;
		this.inherited = [];
		this.chain = [];
		this.fatal = [];
		this.errexit = false;
		this.noExit = 0;
		this.inCond = 0;
		this.maybeSkipped = 0;
		this.loopDepth = 0;
		this.condItem = 0;
		this.andItem = 0;
		this.pendingTaint = [];
		this.sureChain = true;
		this.pathBefore = null;
		this.assignments = 0;
		this.assignedNames = /* @__PURE__ */ new Set();
	}
	/** Add a command with what it requires to run. */
	emit(c) {
		const req = [...new Set([
			...this.inherited,
			...this.chain,
			...this.fatal
		])].toSorted((a, b) => a - b);
		this.out.push(req.length ? {
			...c,
			requires: req
		} : c);
	}
	/** A list up to `stop` (")" or one of the reserved words, consumed and returned) or the end. */
	list(scope, stop) {
		const stopWord = (t) => Array.isArray(stop) ? stop.find((w) => isWord(t, w)) : void 0;
		let pipeStart = this.out.length;
		let piped = false;
		let chain = [];
		const savedChain = this.chain;
		const savedInherited = this.inherited;
		let pendingFatal = null;
		let orSeen = false;
		let andOrHead = true;
		const pendingBase = this.pendingTaint.length;
		let listStart = this.out.length;
		let listScope = null;
		for (;;) {
			let t = this.toks[this.pos];
			if (!piped) while (t?.t === "op" && t.nl) t = this.toks[++this.pos];
			if (!t) {
				if (stop) throw new Refusal("no-command", stop === "close" ? "(" : stop.join("/"));
				return null;
			}
			if (stop === "close" && t.t === "close") {
				this.pos++;
				return ")";
			}
			const sw = stopWord(t);
			if (sw) {
				this.pos++;
				return sw;
			}
			if (!piped) while (isWord(t, "time")) {
				this.pos++;
				if (isWord(this.toks[this.pos], "-p")) this.pos++;
				t = this.toks[this.pos];
				if (!t || t.t !== "word" && t.t !== "open" || stopWord(t) !== void 0) throw new Refusal("no-command", "time");
			}
			const first = this.out.length;
			if (!piped) pipeStart = first;
			const conditional = andOrHead || !orSeen ? 0 : 1;
			const anded = !andOrHead && !orSeen ? 1 : 0;
			if (andOrHead) {
				this.sureChain = true;
				listStart = this.out.length;
				listScope = {
					cwd: scope.cwd,
					cwds: [...scope.cwds],
					bindings: new Map(scope.bindings),
					tainted: new Set(scope.tainted ?? []),
					pathChoices: scope.pathChoices
				};
			}
			const sureBefore = this.sureChain;
			this.condItem += conditional;
			this.andItem += anded;
			this.chain = chain;
			this.inherited = [...savedInherited, ...chain];
			const simpleItem = t.t !== "open" && ![
				"while",
				"until",
				"for",
				"if",
				"{"
			].some((w) => isWord(t, w));
			const itemStart = this.out.length;
			if (isWord(t, "{")) {
				if (piped) throw new Refusal("shell-metacharacter", "a brace group in a pipeline");
				this.pos++;
				this.braceGroup(scope);
				this.trailing(scope, itemStart);
			} else if (t.t === "open") {
				if (piped) throw new Refusal("shell-metacharacter", "a subshell in a pipeline");
				this.pos++;
				this.noExit++;
				const fatal = this.fatal;
				const errexit = this.errexit;
				try {
					this.list({
						cwd: scope.cwd,
						cwds: [...scope.cwds],
						bindings: new Map(scope.bindings),
						tainted: scope.tainted
					}, "close");
				} finally {
					this.noExit--;
					this.fatal = fatal;
					this.errexit = errexit;
				}
				this.trailing(scope, itemStart);
			} else if ((isWord(t, "while") || isWord(t, "until")) && !piped) {
				this.conditionLoop(scope);
				this.trailing(scope, itemStart);
			} else if (isWord(t, "while")) {
				const set = piped ? filesetOf(this.out.slice(pipeStart)) : null;
				if (!set) throw new Refusal("shell-metacharacter", "while");
				this.whileRead(scope, set);
				this.trailing(scope, itemStart);
			} else if (isWord(t, "for")) {
				if (piped) throw new Refusal("shell-metacharacter", "a loop in a pipeline");
				this.forLoop(scope);
				this.trailing(scope, itemStart);
			} else if (isWord(t, "if")) {
				if (piped) throw new Refusal("shell-metacharacter", "an if in a pipeline");
				this.ifClause(scope);
				this.trailing(scope, itemStart);
			} else this.simple(scope, piped);
			this.condItem -= conditional;
			this.andItem -= anded;
			this.chain = savedChain;
			this.inherited = savedInherited;
			if (this.out.length === first) throw new Refusal("no-command");
			const main = this.out.length - 1;
			const n = this.toks[this.pos];
			const op = n?.t === "op" ? n.op : null;
			{
				const only = this.out.length === first + 1 ? this.out[first] : null;
				const infallible = simpleItem && !piped && only !== null && !(only.redirects?.length ?? 0) && !(only.writes?.length ?? 0) && !(only.reads?.length ?? 0) && (only.argv.length === 1 && only.argv[0] === "true" || only.argv[0] === "export" && only.argv.length > 1 && only.argv.slice(1).every((a) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(a)));
				this.sureChain = sureBefore && infallible;
			}
			if (pendingFatal !== null) {
				this.fatal = [...this.fatal, pendingFatal];
				pendingFatal = null;
			}
			if (simpleItem && this.noExit === 0 && this.maybeSkipped === 0) {
				const argv = this.out[main].argv;
				if (op === "||" && isWord(this.toks[this.pos + 1], "exit")) pendingFatal = main;
				else if (this.errexit && this.inCond === 0 && op !== "&&" && op !== "||" && op !== "|" && op !== "&") this.fatal = [...this.fatal, main];
				if (argv[0] === "set" && argv.slice(1).some((a) => /^-[a-z]*e/.test(a) || a === "errexit")) this.errexit = this.inCond === 0;
			}
			andOrHead = op !== "&&" && op !== "||" && op !== "|";
			if (op === "&") {
				for (let k = listStart; k < this.out.length; k++) this.out[k] = {
					...this.out[k],
					background: true
				};
				if (listScope) {
					scope.cwd = listScope.cwd;
					scope.cwds.splice(0, scope.cwds.length, ...listScope.cwds);
					scope.bindings.clear();
					for (const [k, v] of listScope.bindings) scope.bindings.set(k, v);
					if (scope.tainted) {
						scope.tainted.clear();
						for (const k of listScope.tainted ?? []) scope.tainted.add(k);
					}
					scope.pathChoices = listScope.pathChoices;
				}
				this.pendingTaint = this.pendingTaint.slice(0, pendingBase);
			}
			if (op !== "&&" && op !== "|" && this.pendingTaint.length > pendingBase) {
				for (const name of this.pendingTaint.slice(pendingBase)) {
					const now = scope.bindings.get(name);
					if (name === "PATH" && typeof now === "string" && this.pathBefore !== null) {
						scope.pathChoices = [now, this.pathBefore];
						this.pathBefore = null;
					}
					scope.tainted ??= /* @__PURE__ */ new Set();
					scope.tainted.add(name);
					scope.bindings.delete(name);
				}
				this.pendingTaint = this.pendingTaint.slice(0, pendingBase);
			}
			if (op === "||") orSeen = true;
			else if (op !== "&&" && op !== "|") orSeen = false;
			chain = orSeen ? [] : op === "&&" ? [...chain, ...simpleItem ? [main] : []] : op === "|" ? chain : [];
			if (!n || stop === "close" && n.t === "close" || stopWord(n)) continue;
			if (n.t !== "op") throw new Refusal("shell-metacharacter", "(");
			this.pos++;
			const last = this.out.length - 1;
			this.out[last] = {
				...this.out[last],
				next: n.op === "&" ? ";" : n.op
			};
			piped = n.op === "|";
			if (n.op !== ";" && n.op !== "&") {
				while (this.toks[this.pos]?.t === "op" && this.toks[this.pos].nl) this.pos++;
				const after = this.toks[this.pos];
				if (!after || after.t === "op" || after.t === "close" || stopWord(after)) throw new Refusal("no-command");
			} else if (!n.nl) {
				const after = this.toks[this.pos];
				if (after?.t === "op" && !after.nl) throw new Refusal("no-command");
			}
		}
	}
	/**
	* `{ LIST; }`, a brace group: LIST runs in this shell, so its `cd` and its
	* assignments reach the commands after it, unless the group is a part of a
	* pipeline (a subshell there). Its exit and set -e are read as a subshell's
	* (nothing after it is counted as requiring them: never fewer commands run).
	*/
	braceGroup(scope) {
		const inner = {
			cwd: scope.cwd,
			cwds: [...scope.cwds],
			bindings: new Map(scope.bindings),
			tainted: scope.tainted ? new Set(scope.tainted) : void 0
		};
		this.noExit++;
		const fatal = this.fatal;
		const errexit = this.errexit;
		try {
			this.list(inner, ["}"]);
		} finally {
			this.noExit--;
			this.fatal = fatal;
			this.errexit = errexit;
		}
		let k = this.pos;
		while (this.toks[k]?.t === "redir") k++;
		const n = this.toks[k];
		if (n?.t === "op" && n.op === "|") return;
		scope.cwd = inner.cwd;
		scope.cwds = inner.cwds;
		scope.bindings = inner.bindings;
		if (inner.tainted) scope.tainted = inner.tainted;
	}
	/**
	* After `)`, `}`, `done` or `fi`: redirections that change nothing and, when
	* file redirections are read, output written to files (`done > log 2>&1`):
	* the shell opens each file once for the whole compound, so every command of
	* it (from `start`) writes there, the first as written and the rest appending.
	*/
	trailing(scope, start) {
		const writes = [];
		for (;;) {
			const t = this.toks[this.pos];
			if (t?.t === "redir") {
				this.pos++;
				continue;
			}
			if (t?.t === "file" && this.o.fileRedirects && scope && start !== void 0) {
				const f = t.r;
				if (f.kind !== "write" || !f.target || f.target.some((p) => p.unknown || !p.quoted && /[*?[]/.test(p.s) || p.variable !== void 0 && this.assignedNames.has(p.variable) && (scope.tainted?.has(p.variable) || typeof scope.bindings.get(p.variable) !== "string" || !p.quoted && /[\s*?[\]]/.test(scope.bindings.get(p.variable))))) throw new Refusal("redirect", `${f.op} after a compound command`);
				const target = wordText(f.target, this.ctx, scope);
				if (target === "") throw new Refusal("redirect", f.op);
				writes.push({
					path: target,
					append: f.append,
					stream: f.op.startsWith("2") ? "err" : f.op.startsWith("&") ? "both" : "out"
				});
				this.pos++;
				continue;
			}
			break;
		}
		if (writes.length && start !== void 0) {
			const body = this.out.slice(start);
			if (body.length === 0) throw new Refusal("redirect", "a redirection after a compound command that runs nothing");
			body.forEach((c, n) => {
				const own = c.writes ?? [];
				const added = writes.map((w) => n === 0 ? w : {
					...w,
					append: true
				});
				this.out[start + n] = {
					...c,
					writes: [...own, ...added],
					redirects: [...c.redirects, ...added.map((w) => ({ text: `${w.append ? ">>" : ">"}${w.path}` }))]
				};
			});
		}
		const t = this.toks[this.pos];
		if (t && t.t !== "op" && t.t !== "close" && !BODY_END.some((w) => isWord(t, w))) throw new Refusal("shell-metacharacter", "after a compound command");
	}
	/**
	* `if LIST; then LIST; [elif LIST; then LIST;]... [else LIST;] fi`: every
	* condition and every branch may run, so all are returned (each rule decides
	* each of them); a `cd` in any of them may or may not have happened after it.
	*/
	ifClause(scope) {
		this.pos++;
		const seen = new Set(scope.cwds);
		const part = (stops) => {
			const end = this.list(scope, stops);
			for (const d of scope.cwds) seen.add(d);
			scope.cwds = [...seen];
			if (scope.cwds.length > 8) throw new Refusal("argument-not-read-only", "too many cd");
			return end;
		};
		const cond = (stops) => {
			this.inCond++;
			try {
				return part(stops);
			} finally {
				this.inCond--;
			}
		};
		cond(["then"]);
		this.maybeSkipped++;
		try {
			for (;;) {
				const end = part([
					"elif",
					"else",
					"fi"
				]);
				if (end === "fi") return;
				if (end === "elif") {
					cond(["then"]);
					continue;
				}
				part(["fi"]);
				return;
			}
		} finally {
			this.maybeSkipped--;
		}
	}
	/** `while read [-r] NAME; do BODY; done`, its input a listing: BODY once, NAME bound to the listing's names. */
	whileRead(scope, set) {
		this.pos++;
		if (!isWord(this.toks[this.pos], "read")) throw new Refusal("shell-metacharacter", "while");
		this.pos++;
		if (isWord(this.toks[this.pos], "-r")) this.pos++;
		const nameTok = this.toks[this.pos++];
		const name = nameTok?.t === "word" && nameTok.parts.every((p) => !p.quoted && !p.variable && !p.unknown) ? nameTok.parts.map((p) => p.s).join("") : "";
		const sep = this.toks[this.pos];
		if (!NAME.test(name) || sep?.t !== "op" || sep.op !== ";") throw new Refusal("shell-metacharacter", "while");
		while (this.toks[this.pos]?.t === "op" && this.toks[this.pos].op === ";") this.pos++;
		if (!isWord(this.toks[this.pos], "do")) throw new Refusal("shell-metacharacter", "while without do");
		this.pos++;
		const had = scope.bindings;
		scope.bindings = new Map(had).set(name, set);
		this.maybeSkipped++;
		try {
			this.list(scope, ["done"]);
		} finally {
			scope.bindings = had;
			this.maybeSkipped--;
		}
	}
	/**
	* `while LIST; do LIST; done` and `until LIST; do LIST; done`: the
	* condition runs at least once, the body any number of times, each part
	* again after the other; every command of both is returned (each rule
	* decides each of them). A variable set there has no one value after it
	* (read as a loop's); a `cd` there would leave the shell in a directory
	* that depends on how often it ran: refused.
	*/
	conditionLoop(scope) {
		this.pos++;
		const first = this.out.length;
		const assignedBefore = this.assignments;
		this.loopDepth++;
		try {
			this.inCond++;
			try {
				this.list(scope, ["do"]);
			} finally {
				this.inCond--;
			}
			this.maybeSkipped++;
			try {
				this.list(scope, ["done"]);
			} finally {
				this.maybeSkipped--;
			}
		} finally {
			this.loopDepth--;
		}
		if (this.out.slice(first).some((c) => c.argv[0] === "cd")) throw new Refusal("shell-metacharacter", "a cd in a while or until loop");
		if (this.assignments !== assignedBefore || this.out.slice(first).some((c) => VARIABLE_SETTERS.has(c.argv[0] ?? "") || c.argv[0] === "printf" && c.argv.some((a) => /^-[A-Za-z]*v/.test(a)))) throw new Refusal("shell-expansion", "a variable set in a while or until loop");
	}
	/** The names an unquoted pattern of a for list matches now, or null (not such a pattern). */
	forGlob(parts, scope) {
		if (parts.some((p) => p.quoted || p.variable !== void 0 || p.unknown || p.sub !== void 0) || scope.cwds.length !== 1) return null;
		const text = parts.map((p) => p.s).join("");
		if (!/[*?[]/.test(text) || /[*?[]/.test(path.dirname(text)) || text.includes("..")) return null;
		const quiet = new Set([
			"cd",
			"export",
			"true",
			":",
			"echo",
			"printf",
			"test",
			"["
		]);
		if (!this.out.every((c) => quiet.has(c.argv[0] ?? "") && !(c.writes?.length ?? 0))) return null;
		const dir = path.resolve(scope.cwd, path.dirname(text));
		const re = new RegExp(`^${path.basename(text).replace(/[.+^${}()|\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]")}$`);
		let names;
		try {
			names = fs.readdirSync(dir).filter((n) => !n.startsWith(".") && re.test(n));
		} catch {
			return null;
		}
		if (names.length === 0 || names.length > 256) return null;
		const prefix = path.dirname(text) === "." && !text.startsWith("./") ? "" : `${path.dirname(text)}/`;
		return names.toSorted().map((n) => `${prefix}${n}`);
	}
	forLoop(scope) {
		this.pos++;
		const nameTok = this.toks[this.pos++];
		const name = nameTok?.t === "word" && nameTok.parts.every((p) => !p.quoted && !p.variable && !p.unknown) ? nameTok.parts.map((p) => p.s).join("") : "";
		if (!NAME.test(name) || !isWord(this.toks[this.pos], "in")) throw new Refusal("shell-expansion", "for without a word list");
		if (!loopVariableName(name, this.ctx)) throw new Refusal("env-assignment", `for ${name}`);
		this.assignedNames.add(name);
		this.pos++;
		const values = [];
		while (this.toks[this.pos]?.t === "word") {
			const w = this.toks[this.pos++];
			const only = w.parts.length === 1 ? w.parts[0] : null;
			const seqd = only?.sub !== void 0 && !only.quoted ? seqValues(only.sub) : null;
			if (seqd) {
				values.push(...seqd);
				continue;
			}
			if (only?.sub !== void 0 && !only.quoted) {
				const set = this.substitution(only.sub, scope);
				if (!set) throw new Refusal("shell-expansion", "$(...)");
				values.push(set);
				continue;
			}
			const globbed = this.forGlob(w.parts, scope);
			if (globbed) {
				values.push(...globbed);
				continue;
			}
			values.push(wordText(w.parts, this.ctx, scope));
		}
		const sep = this.toks[this.pos];
		if (sep?.t !== "op" || sep.op !== ";") throw new Refusal("shell-metacharacter", "for");
		while (this.toks[this.pos]?.t === "op" && this.toks[this.pos].op === ";") this.pos++;
		if (!isWord(this.toks[this.pos], "do")) throw new Refusal("shell-metacharacter", "for without do");
		this.pos++;
		const body = this.pos;
		const had = scope.bindings;
		const exact = values.every((v) => typeof v === "string") && !this.toks.slice(body).some((t) => [
			"break",
			"continue",
			"return",
			"exit"
		].some((w) => isWord(t, w)));
		try {
			if (values.length === 0) {
				const sink = new Parser(this.toks, this.ctx, this.o, [], this.depth);
				sink.assignedNames = this.assignedNames;
				sink.pos = body;
				sink.list({
					cwd: scope.cwd,
					cwds: [...scope.cwds],
					bindings: new Map(had).set(name, ""),
					tainted: scope.tainted
				}, ["done"]);
				this.pos = sink.pos;
				return;
			}
			for (const v of values) {
				this.pos = body;
				scope.bindings = new Map(exact ? scope.bindings : had).set(name, v);
				if (!exact) this.loopDepth++;
				try {
					this.list(scope, ["done"]);
				} finally {
					if (!exact) this.loopDepth--;
				}
				if (this.out.length > MAX_COMMANDS) throw new Refusal("command-too-long", "too many commands");
			}
		} finally {
			if (!exact) scope.bindings = had;
		}
	}
	/** find's argv with each `-exec sh -c SCRIPT NAME {} ;` read as SCRIPT's own commands (pushed to out) and dropped. */
	findShellScripts(argv, scope, found) {
		const out = [];
		for (let i = 0; i < argv.length; i++) {
			const sh = argv[i + 1] ?? "";
			if (argv[i] === "-exec" && [
				"sh",
				"bash",
				"dash"
			].includes(sh) && argv[i + 2] === "-c") {
				const end = argv.findIndex((x, j) => j > i && (x === ";" || x === "+"));
				const after = argv.slice(i + 4, end);
				if (end < 0 || argv[end] !== ";" || after.length !== 2 || after[1] !== "{}" || this.depth >= MAX_NESTING) throw new Refusal("argument-not-read-only", "find -exec sh -c in a form Enclawed does not read");
				const inner = new Parser(tokenize(argv[i + 3], this.o), this.ctx, this.o, this.out, this.depth + 1);
				inner.inherited = [
					...this.inherited,
					...this.chain,
					...this.fatal
				];
				inner.list({
					cwd: scope.cwd,
					cwds: [...scope.cwds],
					bindings: new Map([["0", after[0]], ["1", found]])
				}, null);
				i = end;
				continue;
			}
			out.push(argv[i]);
		}
		return out;
	}
	/** Parse a $(...)'s commands (they run, so they are returned) and the files it lists, if it is a listing. */
	substitution(text, scope) {
		return this.substitute(text, scope).fileset;
	}
	/** A $(...)'s commands (returned, they run), and what the kit knows of its output: a listing, or the exact value. */
	substitute(text, scope) {
		if (this.depth >= MAX_NESTING) throw new Refusal("shell-expansion", "nested too deep");
		const first = this.out.length;
		const sub = new Parser(tokenize(text, this.o), this.ctx, this.o, this.out, this.depth + 1);
		sub.assignedNames = this.assignedNames;
		sub.inherited = [
			...this.inherited,
			...this.chain,
			...this.fatal
		];
		sub.list({
			cwd: scope.cwd,
			cwds: [...scope.cwds],
			bindings: new Map(scope.bindings),
			tainted: new Set(scope.tainted)
		}, null);
		const last = this.out.length - 1;
		if (last >= first) this.out[last] = {
			...this.out[last],
			next: ";"
		};
		const top = /^\s*git\s+rev-parse\s+--show-toplevel\s*$/.test(text) && scope.cwds.length === 1 ? this.ctx.gitTop?.(scope.cwds[0]) ?? null : null;
		return {
			fileset: filesetOf(this.out.slice(first)),
			value: top ?? pureValue(this.out.slice(first))
		};
	}
	simple(scope, piped) {
		const words = [];
		const redirects = [];
		const files = [];
		const docs = [];
		for (;;) {
			const t = this.toks[this.pos];
			if (!t || t.t === "op" || t.t === "close") break;
			if (t.t === "open") throw new Refusal("shell-metacharacter", "(");
			this.pos++;
			if (t.t === "word") words.push(t);
			else if (t.t === "redir") redirects.push({ text: t.text });
			else if (t.t === "file") files.push(t.r);
			else docs.push(t.r);
		}
		if (words.length === 0) throw new Refusal("no-command");
		const ctx = this.ctx;
		const inPipeline = piped || this.toks[this.pos]?.t === "op" && this.toks[this.pos].op === "|";
		if (piped && words.some((w) => w.parts.some((p) => p.sub !== void 0))) throw new Refusal("shell-expansion", "$(...) in a pipeline");
		const wparts = words.map((w) => w.parts.map((p) => {
			if (p.arith !== void 0) {
				const v = arithValue(p.arith, scope);
				if (v === null) throw new Refusal("shell-expansion", "$((...))");
				return {
					s: v,
					quoted: p.quoted
				};
			}
			if (p.sub === void 0) return p;
			const r = this.substitute(p.sub, scope);
			if (r.value === "" && !digitWord(w.parts, p)) return {
				...p,
				fileset: r.fileset ?? void 0
			};
			if (r.value !== null && (p.quoted || !/[\s*?[\]]/.test(r.value))) return {
				s: r.value,
				quoted: p.quoted
			};
			return {
				...p,
				fileset: r.fileset ?? void 0
			};
		}));
		{
			let lead = 0;
			while (lead < words.length && isAssignWord(words[lead])) lead++;
			const cmd0 = lead < words.length ? words[lead].parts.map((p) => p.quoted ? "\0" : p.s).join("") : "";
			const declares = /^(export|local|declare|readonly|typeset)$/.test(cmd0);
			for (let j = 0; j < wparts.length; j++) {
				if (!isAssignWord(words[j])) continue;
				const expanded = tildeAssignment(wparts[j], ctx);
				if (expanded === wparts[j]) continue;
				if (j >= lead && !declares) throw new Refusal("shell-expansion", "~ in an argument shaped like an assignment");
				wparts[j] = expanded;
			}
		}
		for (const parts of wparts) for (let j = 0; j < parts.length; j++) {
			const p = parts[j];
			if (p.pexp && p.variable) {
				const name = p.variable;
				const b = scope.tainted?.has(name) ? void 0 : scope.bindings.get(name);
				if (typeof b !== "string") throw new Refusal("shell-expansion", `\${${name}...}`);
				const out = paramOp(b, p.pexp);
				if (!p.quoted && /[\s*?[\]]/.test(out)) throw new Refusal("shell-expansion", `\${${name}...}`);
				parts[j] = {
					s: out,
					quoted: true
				};
				continue;
			}
			if (!p.dflt || !p.variable) continue;
			const name = p.variable;
			if (scope.tainted?.has(name)) throw new Refusal("shell-expansion", `\${${name}-...} (set where it may not run)`);
			let v;
			const b = scope.bindings.get(name);
			if (b !== void 0) {
				if (typeof b !== "string") throw new Refusal("shell-expansion", `\${${name}-...}`);
				v = b;
			} else if (name === "HOME" || name === "PWD") {
				v = name === "HOME" ? ctx.home : scope.cwds.length === 1 ? scope.cwds[0] : null;
				if (v === null) throw new Refusal("shell-expansion", `\${${name}-...}`);
			} else if (!ctx.exported || this.assignedNames.has(name)) throw new Refusal("shell-expansion", `\${${name}-...}`);
			else if (Object.hasOwn(ctx.exported, name)) {
				v = envValue(ctx, name);
				if (v === null) throw new Refusal("shell-expansion", `\${${name}-...}`);
			} else v = null;
			const out = v === null || p.dflt.colon && v === "" ? p.dflt.word : v;
			if (!p.quoted && /[\s*?[\]]/.test(out)) throw new Refusal("shell-expansion", `\${${name}-...}`);
			parts[j] = {
				s: out,
				quoted: true
			};
		}
		const fieldsOf = (parts) => {
			const solid = parts.filter((p) => !(p.s === "" && !p.variable && !p.unknown && !p.sub));
			const p = solid.length === 1 ? solid[0] : null;
			if (!p?.variable || !p.split || p.quoted || scope.tainted?.has(p.variable)) return null;
			const v = scope.bindings.get(p.variable);
			if (typeof v !== "string" || !/[ \t\n]/.test(v)) return null;
			if (ctx.zsh) {
				if (ctx.zshNoSplit && !/[*?[\]]/.test(v)) return null;
				throw new Refusal("shell-expansion", `$${p.variable} (zsh does not split it)`);
			}
			if (/[\]]/.test(v.replace(/\[[^\]]*\]/g, "")) || Object.hasOwn(ctx.exported ?? {}, "IFS")) throw new Refusal("shell-expansion", `$${p.variable}`);
			const f = v.split(/[ \t\n]+/).filter(Boolean);
			if (f.length === 0) throw new Refusal("shell-expansion", `$${p.variable} (empty)`);
			return f;
		};
		const fields = wparts.map(fieldsOf);
		const infos = wparts.map((parts, j) => {
			const f = fields[j];
			return f ? {
				text: f.join(" "),
				unknown: false,
				fileset: null
			} : wordInfo(parts, ctx, scope);
		});
		const pathWords = /* @__PURE__ */ new Set();
		let prefixPath = null;
		{
			let lead = 0;
			while (lead < words.length && isAssignWord(words[lead]) && ASSIGN.test(infos[lead].text)) lead++;
			if (lead > 0 && lead < words.length) for (let j = 0; j < lead; j++) {
				const v = linePathValue(wparts[j], ctx, scope);
				if (v !== null) {
					infos[j] = {
						text: `PATH=${v}`,
						unknown: false,
						fileset: null
					};
					prefixPath = v;
					pathWords.add(j);
				}
			}
			if (lead === 0 && infos[0]?.text === "export" && words[0].parts.every((p) => !p.quoted && !p.variable && !p.unknown)) for (let j = 1; j < wparts.length; j++) {
				const v = isAssignWord(words[j]) ? linePathValue(wparts[j], ctx, scope) : null;
				if (v !== null) {
					infos[j] = {
						text: `PATH=${v}`,
						unknown: false,
						fileset: null
					};
					pathWords.add(j);
				}
			}
		}
		const assigns = [];
		let k = 0;
		const unknownAssigns = [];
		const setAssigns = [];
		while (k < infos.length && ASSIGN.test(infos[k].text) && isAssignWord(words[k])) {
			const m = ASSIGN.exec(infos[k].text);
			const subs = wparts[k].filter((p) => p.sub !== void 0 || p.fileset);
			const onlySet = subs.length === 1 && subs[0].fileset !== void 0 && wparts[k].every((p) => p === subs[0] || !p.variable && !p.unknown && p.sub === void 0 && !p.fileset) && m[2] === "";
			if (infos[k].unknown && onlySet) {
				setAssigns.push({
					name: m[1],
					set: subs[0].fileset
				});
				k++;
				continue;
			}
			if (infos[k].unknown) {
				if (infos[k].fileset || !wparts[k].some((p) => p.sub !== void 0)) throw new Refusal("shell-expansion", "an assignment of an unknown value");
				unknownAssigns.push(m[1]);
			} else assigns.push({
				name: m[1],
				value: pathWords.has(k) ? shownWord(words[k].parts, 4e3).slice(m[1].length + 1) : m[2]
			});
			k++;
		}
		if ((unknownAssigns.length || setAssigns.length) && k < infos.length) throw new Refusal("shell-expansion", "an assignment of an unknown value");
		const texts = infos.map((x) => x.text);
		if (k < infos.length && infos[k].unknown) throw new Refusal("shell-expansion", "an unknown command");
		if (k < words.length && words[k].parts.some((p) => p.variable) && /\s/.test(texts[k])) throw new Refusal("shell-expansion", "a variable as the command");
		if (k < words.length && words[k].parts.some((p) => p.variable && this.assignedNames.has(p.variable)) && !(texts[k].includes("/") && !infos[k].unknown && words[k].parts.every((p) => !p.variable || typeof scope.bindings.get(p.variable) === "string" && !scope.tainted?.has(p.variable)))) throw new Refusal("shell-expansion", "a variable as the command");
		const unknown = infos.slice(k + 1).filter((x) => x.unknown);
		const filesets = [];
		if (unknown.length) {
			const name = texts[k] ?? "";
			if (FILE_READERS.has(path.basename(name)) && unknown.every((x) => x.fileset)) filesets.push(...unknown.map((x) => x.fileset));
			else if (!TAKES_UNKNOWN.has(name) || unknown.some((x) => x.fileset) && name !== "echo" && name !== "printf") {
				const j = infos.findIndex((x, i) => i > k && x.unknown);
				throw new Refusal("shell-expansion", j > k ? unknownWordDetail(wparts[j]) : "$(...)");
			} else if (name !== "echo") {
				const why = unknownOperandRisk(name, argSlots(wparts.slice(k + 1), infos.slice(k + 1), fields.slice(k + 1)), Boolean(ctx.zsh));
				if (why) throw new Refusal("shell-expansion", why);
			}
		}
		const unknownArgs = unknown.length > 0;
		let argv = texts.slice(k).flatMap((t, j) => fields[k + j] ?? [t]);
		const PATTERN = /[*?]|\[[^\]]*\]/;
		const globbedWord = (parts, text) => PATTERN.test(text) && parts.some((p) => !p.quoted && (p.variable !== void 0 || /[*?[]/.test(p.s)));
		const globbed = texts.slice(k).flatMap((t, j) => fields[k + j] ? fields[k + j].map((f) => PATTERN.test(f)) : [globbedWord(words[k + j].parts, t)]);
		const argvAsWords = argv;
		if (argv[0] === "export" && words[k].parts.every((p) => !p.quoted && !p.variable && !p.unknown) && assigns.length === 0 && unknownAssigns.length === 0) {
			const rest = argv.slice(1);
			const ex = [];
			let ok = rest.length > 0 && !files.length && !docs.length && !infos.slice(k + 1).some((x) => x.unknown) && this.maybeSkipped === 0 && this.condItem === 0 && this.loopDepth === 0;
			for (let j = 0; ok && j < rest.length; j++) {
				const m = ASSIGN.exec(rest[j]);
				ok = Boolean(m) && isAssignWord(words[k + 1 + j]) && !fields[k + 1 + j] && (m[1] === "PATH" ? pathWords.has(k + 1 + j) : exportedName(m[1]) && !Object.hasOwn(ctx.exported ?? {}, m[1]));
				if (ok) ex.push({
					name: m[1],
					value: m[2]
				});
			}
			if (ok) {
				for (const e of ex) {
					if (e.name === "PATH" && this.andItem > 0 && !this.sureChain) {
						const b = scope.bindings.has("PATH") ? scope.bindings.get("PATH") : (ctx.exported ?? null)?.PATH ?? ctx.pathVar;
						this.pathBefore = typeof b === "string" && !scope.tainted?.has("PATH") ? b : null;
					}
					this.assignedNames.add(e.name);
					this.assignments++;
					scope.tainted?.delete(e.name);
					scope.bindings.set(e.name, e.value);
					if (this.andItem > 0 && !this.sureChain) this.pendingTaint.push(e.name);
				}
				this.emit({
					argv: argv.map((a, i) => pathWords.has(k + i) ? shownWord(words[k + i].parts, 4e3) : a),
					assigns: [],
					exports: ex,
					redirects,
					cwd: scope.cwd,
					cwds: scope.cwds,
					piped,
					next: null
				});
				return;
			}
		}
		if (pathWords.size) argv = argv.map((a, i) => pathWords.has(k + i) ? shownWord(words[k + i].parts, 4e3) : a);
		if (/^(export|declare|typeset|local|readonly|unset|read|getopts|mapfile|readarray)$/.test(argv[0] ?? "")) for (const a of argv.slice(1)) {
			const n = /^([A-Za-z_][A-Za-z0-9_]*)/.exec(a)?.[1];
			if (n) {
				scope.tainted ??= /* @__PURE__ */ new Set();
				scope.tainted.add(n);
			}
		}
		if (argv.length === 0) {
			if (files.length || docs.length || [
				...assigns.map((a) => a.name),
				...unknownAssigns,
				...setAssigns.map((a) => a.name)
			].some((n) => ctx.env && ctx.exported ? !shellOwnName(n) || Object.hasOwn(ctx.exported, n) : !exportedName(n))) throw new Refusal("env-assignment");
			for (const n of unknownAssigns) {
				this.assignedNames.add(n);
				this.assignments++;
				scope.bindings.delete(n);
				scope.tainted?.delete(n);
			}
			for (const a of setAssigns) {
				this.assignedNames.add(a.name);
				this.assignments++;
				if (this.maybeSkipped > 0 || this.loopDepth > 0 || this.condItem > 0) {
					scope.tainted?.add(a.name);
					scope.bindings.delete(a.name);
				} else {
					scope.tainted?.delete(a.name);
					scope.bindings.set(a.name, a.set);
					if (this.andItem > 0 && !this.sureChain) this.pendingTaint.push(a.name);
				}
			}
			for (const a of assigns) {
				this.assignedNames.add(a.name);
				this.assignments++;
				if (this.maybeSkipped > 0 || this.loopDepth > 0 || this.condItem > 0) {
					scope.tainted?.add(a.name);
					scope.bindings.delete(a.name);
				} else {
					scope.tainted?.delete(a.name);
					scope.bindings.set(a.name, a.value);
					if (this.andItem > 0 && !this.sureChain) this.pendingTaint.push(a.name);
				}
			}
			this.emit({
				argv: ["true"],
				assigns: [],
				redirects,
				cwd: scope.cwd,
				cwds: scope.cwds,
				piped,
				next: null
			});
			return;
		}
		if (RESERVED.has(argv[0]) && words[k].parts.every((p) => !p.quoted)) throw new Refusal("shell-metacharacter", argv[0]);
		if (argv[0] !== "[" && words[k].parts.some((p) => !p.quoted && /[*?[]/.test(p.s))) throw new Refusal("shell-metacharacter", "glob in the command word");
		if (argv[0] === "find" && argv.some((a) => a === "-exec" || a === "-execdir")) {
			if (argv.some((a) => a === "-L" || a === "-H" || a === "-follow")) throw new Refusal("argument-not-read-only", "find following links with -exec");
			const starts = [];
			let k0 = 1;
			while ([
				"-P",
				"-L",
				"-H",
				"-D",
				"-O"
			].includes(argv[k0])) k0 += argv[k0] === "-D" || argv[k0] === "-O" ? 2 : 1;
			for (const a of argv.slice(k0)) {
				if (a.startsWith("-") || [
					"!",
					"(",
					")",
					","
				].includes(a)) break;
				starts.push(a);
			}
			if (starts.some((a) => /[*?[]/.test(a))) throw new Refusal("argument-not-read-only", "find with a pattern as a starting point and -exec");
			const found = {
				roots: [...new Set(scope.cwds.flatMap((b) => (starts.length ? starts : ["."]).map((r) => path.resolve(b, r))))],
				source: "find",
				bases: scope.cwds
			};
			filesets.push(found);
			argv = this.findShellScripts(argv, scope, found);
		}
		const writes = [];
		const reads = [];
		for (const f of files) {
			if (!f.target || f.target.some((p) => p.unknown || !p.quoted && /[*?[]/.test(p.s) || p.variable !== void 0 && this.assignedNames.has(p.variable) && (scope.tainted?.has(p.variable) || typeof scope.bindings.get(p.variable) !== "string" || !p.quoted && /[\s*?[\]]/.test(scope.bindings.get(p.variable))))) throw new Refusal("redirect", `${f.op} ${shownWord(f.target ?? [])}`.trim());
			const t = wordText(f.target, ctx, scope);
			if (f.kind === "herestring") {
				redirects.push({ text: "<<<" });
				docs.push({
					delim: "<<<",
					expand: false,
					strip: false,
					body: `${t}\n`
				});
				continue;
			}
			if (t === "") throw new Refusal("redirect", f.op);
			if (/^\/dev\/(?:tcp|udp)(?:\/|$)/.test(path.posix.normalize(t))) throw new Refusal("network-redirect", `${f.op}${t}: a network connection`);
			redirects.push({ text: `${f.op}${t}` });
			if (f.kind === "write") writes.push({
				path: t,
				append: f.append,
				stream: f.op.startsWith("2") ? "err" : f.op.startsWith("&") ? "both" : "out"
			});
			else reads.push(t);
		}
		if (docs.length > 1 || docs.length && reads.length) throw new Refusal("redirect", "more than one input");
		for (const d of docs) if (d.delim !== "<<<") redirects.push({ text: `<<${d.delim}` });
		let xargsListed = false;
		if (argv[0] === "xargs" && piped && argv.some((a) => a === "-0" || a === "--null")) {
			const prev = this.out[this.out.length - 1];
			if (prev && !prev.piped && prev.argv[0] === "find" && prev.argv[prev.argv.length - 1] === "-print0" && !(prev.writes?.length || prev.reads?.length)) {
				const listed = filesetOf([{
					...prev,
					argv: prev.argv.slice(0, -1)
				}]);
				if (listed) {
					filesets.push(listed);
					xargsListed = true;
				}
			}
		}
		const extraSets = filesets.length ? {
			filesets,
			...xargsListed ? { xargsListed: true } : {}
		} : {};
		const extra = this.o.fileRedirects ? {
			writes,
			reads,
			stdin: docs.length ? docs[0].body ?? "" : null
		} : {};
		const inPipe = inPipeline;
		if (globbed.some(Boolean) && argv !== argvAsWords) throw new Refusal("shell-metacharacter", "*");
		if (argv.some((a, i) => i > 0 && globbed[i] && /^[*?[]/.test(a))) for (const d of scope.cwds) {
			let names;
			try {
				names = fs.readdirSync(d);
			} catch {
				continue;
			}
			const dash = names.find((n) => n.startsWith("-"));
			if (dash !== void 0) throw new Refusal("shell-expansion", `a pattern that may expand to ${JSON.stringify(dash)}, which a program reads as an option`);
		}
		const commandWord = {
			name: texts[k],
			aliasable: words[k].parts.every((p) => !p.quoted && !p.variable && !p.unknown && p.sub === void 0 && !p.brace)
		};
		const linePath = this.assignedNames.has("PATH") && !scope.tainted?.has("PATH") ? scope.bindings.get("PATH") : void 0;
		let pathOf = typeof linePath === "string" ? linePath : void 0;
		if (prefixPath !== null && argv.length) {
			argv = [linePathCommand(argv[0], prefixPath, ctx), ...argv.slice(1)];
			pathOf = prefixPath;
		} else if (typeof linePath === "string" && argv.length) argv = [linePathCommand(argv[0], linePath, ctx), ...argv.slice(1)];
		else if (this.assignedNames.has("PATH") && argv.length && !argv[0].includes("/")) {
			const choices = scope.pathChoices ?? [];
			const found = choices.map((p) => linePathCommand(argv[0], p, ctx));
			if (!scope.tainted?.has("PATH") || found.length !== 2 || found[0] !== found[1]) throw new Refusal("shell-expansion", "PATH set by the line to a value not known here");
			argv = [found[0], ...argv.slice(1)];
			pathOf = choices[0];
		}
		const base = {
			argv,
			...pathOf !== void 0 ? { path: pathOf } : {},
			...prefixPath !== null && argv.length ? { pathPrefix: true } : {},
			...globbed.some(Boolean) ? { globbed } : {},
			assigns,
			commandWord,
			redirects,
			cwd: scope.cwd,
			cwds: scope.cwds,
			piped,
			next: null,
			...extra,
			...extraSets,
			...unknownArgs ? { unknownArgs: true } : {}
		};
		if (argv[0] === "cd") {
			if (inPipe || assigns.length || files.length || docs.length) throw new Refusal("shell-metacharacter", "cd in a pipeline");
			const dirs = argv.slice(1).filter((a) => a !== "--");
			const atEnd = this.depth === 0 && this.toks.slice(this.pos).every((t) => t.t === "op" && t.op === ";");
			if (argv.length > 2 && !argv[1].startsWith("-") && atEnd) {
				this.emit({
					...base,
					argv: ["false"]
				});
				return;
			}
			if (dirs.length > 1 || argv.slice(1).some((a) => a.startsWith("-") && a !== "--")) throw new Refusal("argument-not-read-only", "cd takes one directory");
			const target = dirs[0] ?? ctx.home;
			if (!target || /[*?[]/.test(target)) throw new Refusal("argument-not-read-only", "cd to an unknown directory");
			this.emit(base);
			const moved = scope.cwds.map((d) => path.resolve(d, target));
			scope.cwd = path.resolve(scope.cwd, target);
			const nx = this.toks[this.pos];
			const and = nx?.t === "op" && nx.op === "&&";
			scope.cwds = [...new Set(and ? moved : [...moved, ...scope.cwds])];
			if (scope.cwds.length > 8) throw new Refusal("argument-not-read-only", "too many cd");
		} else this.emit(base);
		if (this.out.length > MAX_COMMANDS) throw new Refusal("command-too-long", "too many commands");
	}
};
/** A word whose name part (up to `=`) is unquoted literal text: an assignment, when in front. */
/**
* The parts of an assignment word (NAME=VALUE) with each tilde-prefix of its
* value expanded as the shells do (right after the first `=` and after each
* unquoted `:`, a `~` alone or before `/` or `:`), the same array when it has
* none; a tilde form not read (~user, ~+, ~-, a ~ before a quoted or
* variable part) is refused.
*/
function tildeAssignment(parts, ctx) {
	const cells = [];
	parts.forEach((p, n) => {
		if (!p.quoted && !p.variable && !p.unknown && p.sub === void 0 && !p.brace && !p.dflt && !p.pexp) for (let k = 0; k < p.s.length; k++) cells.push({
			part: n,
			at: k,
			c: p.s[k]
		});
		else cells.push({
			part: n,
			at: -1,
			c: null
		});
	});
	const eq = cells.findIndex((x) => x.c === "=");
	if (eq < 0) return parts;
	const home = /* @__PURE__ */ new Map();
	for (let i = eq + 1; i < cells.length; i++) {
		if (cells[i].c !== "~" || !(i === eq + 1 || cells[i - 1].c === ":")) continue;
		let e = i + 1;
		while (e < cells.length && cells[e].c !== "/" && cells[e].c !== ":") e++;
		if (e !== i + 1) throw new Refusal("shell-expansion", "~user, ~+, ~- or a ~ before a quoted part in an assignment");
		if (!ctx.home) throw new Refusal("shell-expansion", "~");
		const set = home.get(cells[i].part) ?? /* @__PURE__ */ new Set();
		set.add(cells[i].at);
		home.set(cells[i].part, set);
	}
	if (home.size === 0) return parts;
	return parts.map((p, n) => {
		const at = home.get(n);
		if (!at) return p;
		let s = "";
		for (let k = 0; k < p.s.length; k++) s += at.has(k) ? ctx.home : p.s[k];
		return {
			...p,
			s
		};
	});
}
function isAssignWord(w) {
	let lead = "";
	for (const p of w.parts) {
		if (p.quoted || p.variable || p.unknown) break;
		lead += p.s;
		if (lead.includes("=")) break;
	}
	return /^[A-Za-z_][A-Za-z0-9_]*=/.test(lead);
}
/**
* Parse `command` into the simple commands the shell runs, each with the
* directory it runs in. A command outside the accepted grammar is refused
* with the code the read-only classifier reports for it.
*/
function parseCompound(command, ctx, o = {}) {
	if (typeof command !== "string") return refuse("no-command");
	if (command.length > MAX_LEN) return refuse("command-too-long");
	const commands = [];
	ctx = {
		...ctx,
		env: lineEnv(command, ctx.env),
		exported: ctx.env ?? null
	};
	try {
		new Parser(tokenize(command, o), ctx, o, commands, 0).list({
			cwd: path.resolve(ctx.cwd),
			cwds: [path.resolve(ctx.cwd)],
			bindings: /* @__PURE__ */ new Map(),
			tainted: /* @__PURE__ */ new Set()
		}, null);
	} catch (err) {
		return err instanceof Refusal ? refuse(err.code, err.detail) : refuse("unparseable");
	}
	if (commands.length === 0) return refuse("no-command");
	if (commands.length > MAX_COMMANDS) return refuse("command-too-long", "too many commands");
	return {
		ok: true,
		commands: commands.map((c, k) => k === commands.length - 1 ? {
			...c,
			next: null
		} : c)
	};
}
const PLAIN_WORD = /^[A-Za-z0-9_@%+=:,./-]+$/;
const shQuote = (w) => w !== "" && PLAIN_WORD.test(w) ? w : `'${w.replaceAll("'", "'\\''")}'`;
/**
* One simple command of a parsed line as a line of its own that runs the same
* program with the same words, assignments and file redirections where the
* line ran it (its `cwd`; the line's variables are already expanded), for
* deciding or remembering a part alone. A word the shell expands as a file
* pattern stays unquoted. null when the part cannot stand alone: it reads a
* here-document, takes an unknown value, names a listed set of files, or the
* directory it runs in is not one known directory.
*/
function simpleCommandText(c) {
	if (c.stdin != null || c.unknownArgs || c.filesets?.length || c.cwds.length !== 1) return null;
	const words = c.argv.map((w, i) => c.globbed?.[i] && /^[A-Za-z0-9_@%+=:,./*?[\]-]+$/.test(w) ? w : shQuote(w));
	const redirs = [];
	for (const w of c.writes ?? []) {
		const op = w.stream === "both" ? "&>" : w.stream === "err" ? "2>" : ">";
		redirs.push(`${w.append ? op.replace(">", ">>") : op} ${shQuote(w.path)}`);
	}
	for (const r of c.reads ?? []) redirs.push(`< ${shQuote(r)}`);
	for (const r of c.redirects) if (/^(?:\d?>&\d|[0-9&]?>>?\s*\/dev\/null|<\s*\/dev\/null)$/.test(r.text.trim())) redirs.push(r.text.trim());
	return [
		...c.assigns.map((a) => `${a.name}=${shQuote(a.value)}`),
		...words,
		...redirs
	].join(" ");
}
//#endregion
//#region src/enclawed/adapter/host-readonly-forms.ts
const POSITIVE_INTEGER = /^[1-9][0-9]{0,8}$/;
function notLiteral(v) {
	for (let i = 0; i < v.length; i++) {
		const c = v.charCodeAt(i);
		if (c < 32 || c === 127 || c >= 57344 && c <= 57599) return true;
	}
	return false;
}
function valueOk(t, value, ctx) {
	if (value === "" || notLiteral(value) || value.startsWith("-")) return false;
	switch (t?.type) {
		case "positive-integer": return POSITIVE_INTEGER.test(value);
		case "enum": return Array.isArray(t.values) && t.values.includes(value);
		case "project-path": {
			if (!ctx.projectDir || value.startsWith("~")) return false;
			const rel = path.relative(path.resolve(ctx.projectDir), path.resolve(ctx.cwd, value));
			return rel === "" || !rel.startsWith("..") && !path.isAbsolute(rel);
		}
		default: return false;
	}
}
/** Is `spec` a well-formed version-1 form (anything else never matches)? */
function wellFormed(spec) {
	if (spec.v !== 1 || !Array.isArray(spec.words) || spec.words.length < 1) return false;
	if (!spec.words.every((w) => typeof w === "string" && w !== "")) return false;
	const names = [...Object.keys(spec.options ?? {}), ...spec.flags ?? []];
	return names.every((n) => typeof n === "string" && /^-{1,2}[A-Za-z0-9][A-Za-z0-9-]*$/.test(n)) && new Set(names).size === names.length;
}
/** Does this simple command's argument vector match one host read-only form? */
function matchesHostForm(form, argv, ctx) {
	if (Array.isArray(form)) return form.length === argv.length && form.every((w, i) => w === argv[i]);
	if (form && typeof form === "object" && form.v === 2) return matchesOwnProgram(form, argv);
	const spec = form;
	if (!spec || typeof spec !== "object" || !wellFormed(spec)) return false;
	const { words } = spec;
	if (argv.length < words.length || !words.every((w, i) => w === argv[i])) return false;
	const options = spec.options ?? {};
	const flags = new Set(spec.flags ?? []);
	const seen = /* @__PURE__ */ new Set();
	for (let i = words.length; i < argv.length; i++) {
		const a = argv[i];
		const eq = a.startsWith("--") ? a.indexOf("=") : -1;
		const name = eq > 0 ? a.slice(0, eq) : a;
		if (seen.has(name)) return false;
		seen.add(name);
		if (flags.has(name) && eq < 0) continue;
		if (!Object.hasOwn(options, name)) return false;
		const value = eq > 0 ? a.slice(eq + 1) : argv[++i];
		if (value === void 0 || !valueOk(options[name], value, ctx)) return false;
	}
	return true;
}
function matchesOwnProgram(spec, argv) {
	const { words } = spec;
	if (!Array.isArray(words) || words.length < 1 || !words.every((w) => typeof w === "string" && w !== "")) return false;
	if (argv.length < words.length || !words.every((w, i) => w === argv[i])) return false;
	const rest = argv.slice(words.length);
	if (rest.some((w) => notLiteral(w))) return false;
	if (spec.only !== void 0) {
		if (!spec.only.some((p) => Array.isArray(p) && p.length > 0 && p.length <= rest.length && p.every((w, i) => w === rest[i]))) return false;
	}
	for (const ex of spec.except ?? []) {
		if (!Array.isArray(ex) || ex.length === 0) continue;
		if (ex.length <= rest.length && ex.every((w, i) => w === rest[i])) return false;
	}
	return true;
}
/** Does it match any of the forms? */
function matchesHostForms(forms, argv, ctx) {
	return (forms ?? []).some((f) => matchesHostForm(f, argv, ctx));
}
//#endregion
//#region src/enclawed/adapter/shell-options.ts
const words = (s) => s.split(/\s+/).filter(Boolean);
function spec(o = {}) {
	return {
		flags: new Set(o.flags ?? ""),
		args: new Set(o.args ?? ""),
		optArgs: new Set(o.optArgs ?? ""),
		long: new Set(words(o.long ?? "")),
		longArgs: new Set(words(o.longArgs ?? "")),
		longOpt: new Set(words(o.longOpt ?? "")),
		numeric: o.numeric ?? false,
		maxPos: o.maxPos ?? Infinity,
		check: o.check ?? null
	};
}
/** Parse `args` against `s`, getopt style, exact long-option names only. */
function parseOptions(args, s) {
	const positionals = [];
	const options = [];
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === "--") {
			positionals.push(...args.slice(i + 1));
			break;
		}
		if (a === "-" || !a.startsWith("-")) {
			positionals.push(a);
			continue;
		}
		if (a.startsWith("--")) {
			const eq = a.indexOf("=");
			const name = eq < 0 ? a.slice(2) : a.slice(2, eq);
			const value = eq < 0 ? void 0 : a.slice(eq + 1);
			if (s.long.has(name) && value === void 0) options.push({ name: `--${name}` });
			else if (s.longOpt.has(name)) options.push({
				name: `--${name}`,
				value
			});
			else if (s.longArgs.has(name)) if (value !== void 0) options.push({
				name: `--${name}`,
				value
			});
			else if (i + 1 < args.length) options.push({
				name: `--${name}`,
				value: args[++i]
			});
			else return {
				ok: false,
				detail: `${a} needs a value`
			};
			else return {
				ok: false,
				detail: `option ${eq < 0 ? a : a.slice(0, eq)} is not on the read-only list`
			};
			continue;
		}
		if (s.numeric && /^-\d+$/.test(a)) {
			options.push({
				name: "-N",
				value: a.slice(1)
			});
			continue;
		}
		for (let j = 1; j < a.length; j++) {
			const c = a[j];
			if (s.flags.has(c)) options.push({ name: `-${c}` });
			else if (s.optArgs.has(c)) {
				options.push({
					name: `-${c}`,
					value: a.slice(j + 1) || void 0
				});
				break;
			} else if (s.args.has(c)) {
				const rest = a.slice(j + 1);
				if (rest) options.push({
					name: `-${c}`,
					value: rest
				});
				else if (i + 1 < args.length) options.push({
					name: `-${c}`,
					value: args[++i]
				});
				else return {
					ok: false,
					detail: `-${c} needs a value`
				};
				break;
			} else return {
				ok: false,
				detail: `option -${c}${j === 1 && a.length > 2 ? ` (in ${a})` : ""} is not on the read-only list`
			};
		}
	}
	if (positionals.length > s.maxPos) return {
		ok: false,
		detail: `at most ${s.maxPos} operand(s)`
	};
	return {
		ok: true,
		positionals,
		options
	};
}
//#endregion
//#region src/enclawed/adapter/shell-readonly-gh.ts
const no$1 = (detail) => ({
	ok: false,
	detail
});
const JSON_LONG = "jq json template";
function sub(o) {
	return spec({
		...o,
		long: `help ${o.long ?? ""}`
	});
}
const GH = {
	auth: { status: sub({
		args: "h",
		longArgs: "hostname",
		maxPos: 0
	}) },
	repo: {
		view: sub({
			args: "bqt",
			longArgs: `branch ${JSON_LONG}`,
			maxPos: 1
		}),
		list: sub({
			args: "qlLt",
			long: "archived fork no-archived source",
			longArgs: `language limit topic visibility ${JSON_LONG}`,
			maxPos: 1
		})
	},
	pr: {
		list: sub({
			flags: "d",
			args: "aABHqlLSstR",
			long: "draft",
			longArgs: `app assignee author base head label limit search state repo ${JSON_LONG}`,
			maxPos: 0
		}),
		view: sub({
			flags: "c",
			args: "qtR",
			long: "comments",
			longArgs: `repo ${JSON_LONG}`,
			maxPos: 1
		}),
		status: sub({
			flags: "c",
			args: "qtR",
			long: "conflict-status",
			longArgs: `repo ${JSON_LONG}`,
			maxPos: 0
		}),
		diff: sub({
			args: "R",
			long: "name-only patch",
			longArgs: "color repo",
			maxPos: 1
		}),
		checks: sub({
			args: "R",
			long: "required",
			longArgs: "repo",
			maxPos: 1
		})
	},
	issue: {
		list: sub({
			args: "aAqlLmSstR",
			longArgs: `app assignee author label limit mention milestone search state repo ${JSON_LONG}`,
			maxPos: 0
		}),
		view: sub({
			flags: "c",
			args: "qtR",
			long: "comments",
			longArgs: `repo ${JSON_LONG}`,
			maxPos: 1
		}),
		status: sub({
			args: "qtR",
			longArgs: `repo ${JSON_LONG}`,
			maxPos: 0
		})
	},
	run: {
		list: sub({
			args: "bceqLstuwR",
			longArgs: `branch commit created event limit status user workflow repo ${JSON_LONG}`,
			maxPos: 0
		}),
		view: sub({
			flags: "v",
			args: "ajqtR",
			long: "exit-status log log-failed verbose",
			longArgs: `attempt job repo ${JSON_LONG}`,
			maxPos: 1
		})
	},
	release: {
		list: sub({
			args: "qLOtR",
			long: "exclude-drafts exclude-pre-releases",
			longArgs: `limit order repo ${JSON_LONG}`,
			maxPos: 0
		}),
		view: sub({
			args: "qtR",
			longArgs: `repo ${JSON_LONG}`,
			maxPos: 1
		})
	},
	workflow: {
		list: sub({
			flags: "a",
			args: "qLtR",
			long: "all",
			longArgs: `limit repo ${JSON_LONG}`,
			maxPos: 0
		}),
		view: sub({
			flags: "y",
			args: "rR",
			long: "yaml",
			longArgs: "ref repo",
			maxPos: 1
		})
	},
	label: { list: sub({
		args: "qLStR",
		longArgs: `limit order search sort repo ${JSON_LONG}`,
		maxPos: 0
	}) },
	gist: {
		list: sub({
			args: "L",
			long: "public secret",
			longArgs: "limit",
			maxPos: 0
		}),
		view: sub({
			flags: "r",
			args: "f",
			long: "files raw",
			longArgs: "filename",
			maxPos: 1
		})
	},
	search: {
		repos: sub({
			args: "qLt",
			longArgs: `created followers forks good-first-issues help-wanted-issues include-forks language license limit match number-topics order owner size sort stars topic updated visibility ${JSON_LONG}`,
			longOpt: "archived"
		}),
		issues: sub({
			args: "qLRt",
			long: "include-prs locked no-assignee no-label no-milestone no-project",
			longArgs: `app assignee author closed commenter comments created interactions involves label language limit match mentions milestone order owner project reactions repo sort state team-mentions updated visibility ${JSON_LONG}`,
			longOpt: "archived"
		}),
		prs: sub({
			args: "BHqLRt",
			long: "draft locked merged no-assignee no-label no-milestone no-project",
			longArgs: `app assignee author base checks closed commenter comments created head interactions involves label language limit match mentions merged-at milestone order owner project reactions repo review review-requested reviewed-by sort state team-mentions updated visibility ${JSON_LONG}`,
			longOpt: "archived"
		}),
		code: sub({
			args: "qLRt",
			longArgs: `extension filename language limit match owner repo size ${JSON_LONG}`
		})
	}
};
const JQ_REFUSED = /\benv\b|\$ENV\b|\bimport\b|\binclude\b/;
const GITHUB_URL = /^https?:\/\/github\.com(?:[/?#]|$)/i;
/** A word that names a host: a URL, or scp-style `user@host:path`. Only github.com is accepted. */
function namesOtherHost(v) {
	if (v.includes("://")) return !GITHUB_URL.test(v);
	return /^[^/]*@[^/]*:/.test(v);
}
/** A repository selector `[HOST/]OWNER/REPO`: a HOST other than github.com is refused. */
function repoOnOtherHost(v) {
	if (v.includes("://")) return namesOtherHost(v);
	const parts = v.split("/");
	return parts.length >= 3 && parts[0].toLowerCase() !== "github.com";
}
/** Is `gh ARGS` one of the read-only forms (see the header)? */
function ghReadOnly(args) {
	if (args.length === 1 && (args[0] === "--version" || args[0] === "version")) return {
		ok: true,
		repoScoped: false
	};
	const [cmd, subcmd, ...rest] = args;
	const specs = cmd !== void 0 && Object.hasOwn(GH, cmd) ? GH[cmd] : null;
	const s = specs && subcmd !== void 0 && Object.hasOwn(specs, subcmd) ? specs[subcmd] : null;
	if (!s) return no$1(`gh ${[cmd, subcmd].filter(Boolean).join(" ")} is not on the read-only list`);
	const r = parseOptions(rest, s);
	if (!r.ok) return no$1(`gh ${cmd} ${subcmd}: ${r.detail}`);
	for (const o of r.options) {
		const v = (o.value ?? "").replace(/^=/, "");
		if ((o.name === "-q" || o.name === "--jq") && JQ_REFUSED.test(v)) return no$1(`gh --jq: an expression that reads the environment is not on the read-only list`);
		if (namesOtherHost(v)) return no$1(`gh ${cmd} ${subcmd}: ${o.name} names a host other than github.com`);
		if ((o.name === "-R" || o.name === "--repo") && cmd !== "search" && repoOnOtherHost(v)) return no$1(`gh ${cmd} ${subcmd}: ${o.name} names a host other than github.com`);
	}
	for (const p of r.positionals) if (namesOtherHost(p) || cmd === "repo" && subcmd === "view" && repoOnOtherHost(p)) return no$1(`gh ${cmd} ${subcmd}: ${p.slice(0, 80)} names a host other than github.com`);
	return {
		ok: true,
		repoScoped: ![
			"auth",
			"search",
			"gist"
		].includes(cmd) && !(cmd === "repo" && subcmd === "list")
	};
}
//#endregion
//#region src/enclawed/adapter/shell-readonly-inspect.ts
const OK = { ok: true };
const no = (detail) => ({
	ok: false,
	detail
});
const AWK_REFUSED_NAME = /\b(?:system|getline|fflush|close|ARGV|ARGC)\b/;
const AWK_KEYWORDS = new Set("BEGIN END BEGINFILE ENDFILE function func if else while for do break continue next nextfile exit return delete in getline print printf switch case default length atan2 cos sin exp log sqrt int rand srand index match split sprintf sub gsub substr tolower toupper gensub strftime systime mktime and or xor lshift rshift compl asort asorti patsplit isarray typeof strtonum bindtextdomain dcgettext dcngettext mkbool".split(" "));
const AWK_CONTROL = new Set([
	"if",
	"while",
	"for",
	"switch"
]);
const AWK_POSIX_CLASS = /^\[:(?:alpha|digit|alnum|upper|lower|space|blank|punct|print|graph|cntrl|xdigit):\]/;
const AWK_NUMBER = /^(?:0[xX][0-9A-Fa-f]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/;
const AWK_NAME = /^[A-Za-z_][A-Za-z0-9_]*/;
const AWK_OPS = [
	"**=",
	"^=",
	"+=",
	"-=",
	"*=",
	"%=",
	"**",
	"==",
	"!=",
	"<=",
	">=",
	">>",
	"&&",
	"||",
	"!~",
	"++",
	"--",
	"|&",
	"+",
	"-",
	"*",
	"%",
	"^",
	"!",
	"~",
	"<",
	">",
	"=",
	"?",
	":",
	",",
	";",
	"{",
	"}",
	"[",
	"]",
	"|",
	"$"
];
/** Scan a regular expression literal from its opening `/`; the index after its closing `/`, or a refusal. */
function awkRegexEnd(src, open) {
	let j = open + 1;
	let inBracket = false;
	for (;;) {
		if (j >= src.length) return "an unterminated regular expression";
		const ch = src[j];
		if (ch === "\n" || ch === "\r") return "a newline in a regular expression";
		if (ch === "\\") {
			if (j + 1 >= src.length || src[j + 1] === "\n") return "a backslash at the end of a regular expression";
			j += 2;
			continue;
		}
		if (!inBracket) {
			if (ch === "/") return j + 1;
			if (ch === "[") {
				inBracket = true;
				j++;
				if (src[j] === "^") j++;
				if (src[j] === "]") return "a ] first in a bracket expression";
				continue;
			}
			j++;
			continue;
		}
		if (ch === "/") return "a / inside a bracket expression";
		if (ch === "]") {
			inBracket = false;
			j++;
			continue;
		}
		if (ch === "[") {
			const m = AWK_POSIX_CLASS.exec(src.slice(j));
			if (!m) return "a [ inside a bracket expression";
			j += m[0].length;
			continue;
		}
		j++;
	}
}
/** Is an inline awk program read-only (see the header)? */
function awkProgramReadOnly(src) {
	const refuse = (d) => no(`awk program: ${d}`);
	const named = AWK_REFUSED_NAME.exec(src);
	if (named) return refuse(`${named[0]} is not on the read-only list`);
	let prev = "start";
	const parens = [];
	let brackets = 0;
	let control = false;
	let printDepth = -1;
	let i = 0;
	while (i < src.length) {
		const c = src[i];
		if (c === " " || c === "	") {
			i++;
			continue;
		}
		if (c === "\\") {
			if (src[i + 1] === "\n") {
				i += 2;
				continue;
			}
			return refuse("a backslash outside a string");
		}
		if (c === "\n") {
			if (prev !== "start" && (parens.length > 0 || brackets > 0)) return refuse("a newline inside parentheses or brackets");
			if (printDepth >= 0 && prev === "operand") printDepth = -1;
			prev = "start";
			i++;
			continue;
		}
		if (c === "#") {
			while (i < src.length && src[i] !== "\n") i++;
			continue;
		}
		if (c === "\"") {
			let j = i + 1;
			for (; j < src.length && src[j] !== "\""; j++) if (src[j] === "\\") j++;
			else if (src[j] === "\n") return refuse("a newline in a string");
			if (j >= src.length) return refuse("an unterminated string");
			i = j + 1;
			prev = "operand";
			control = false;
			continue;
		}
		if (c === "/") {
			if (prev === "start") {
				const end = awkRegexEnd(src, i);
				if (typeof end === "string") return refuse(end);
				i = end;
				prev = "operand";
			} else if (prev === "operand") {
				i += src[i + 1] === "=" ? 2 : 1;
				prev = "start";
			} else return refuse("a / that could be a division or a regular expression");
			control = false;
			continue;
		}
		const num = AWK_NUMBER.exec(src.slice(i));
		if (num) {
			i += num[0].length;
			prev = "operand";
			control = false;
			continue;
		}
		const name = AWK_NAME.exec(src.slice(i));
		if (name) {
			const w = name[0];
			i += w.length;
			control = AWK_CONTROL.has(w);
			if (w === "print" || w === "printf") {
				if (printDepth >= 0) return refuse("a print inside a print statement");
				printDepth = parens.length;
				prev = "ambiguous";
			} else if (w === "else" || w === "do") prev = "start";
			else prev = AWK_KEYWORDS.has(w) ? "ambiguous" : "operand";
			continue;
		}
		if (c === "(") {
			parens.push(control);
			control = false;
			prev = "start";
			i++;
			continue;
		}
		if (c === ")") {
			if (parens.length === 0) return refuse("an unbalanced )");
			prev = parens.pop() ? "start" : "operand";
			control = false;
			i++;
			continue;
		}
		const op = AWK_OPS.find((o) => src.startsWith(o, i));
		if (!op) return refuse(`${JSON.stringify(c)} is not awk syntax the kit reads`);
		i += op.length;
		control = false;
		if (op === "|" || op === "|&") return refuse("a pipe (|) is not on the read-only list");
		if ((op === ">" || op === ">>" || op === ">=") && printDepth >= 0) return refuse("output redirection (>) in print is not on the read-only list");
		if ((op === ";" || op === "}") && printDepth >= 0 && parens.length === printDepth) printDepth = -1;
		if (op === "[") brackets++;
		else if (op === "]") {
			if (brackets === 0) return refuse("an unbalanced ]");
			brackets--;
		}
		prev = op === "]" || op === "++" || op === "--" ? "operand" : op === "$" ? "ambiguous" : "start";
	}
	return OK;
}
/** awk, gawk, mawk, nawk: only -F FS, -v VAR=VALUE and one inline program (see the header). */
function awkReadOnly(args) {
	if (args.length === 1 && args[0] === "--version") return OK;
	let i = 0;
	while (i < args.length) {
		const a = args[i];
		if (a === "--") {
			i++;
			break;
		}
		if (a === "-" || !a.startsWith("-")) break;
		if (a === "-F" || a === "-v") {
			if (i + 1 >= args.length) return no(`awk ${a} needs a value`);
			i += 2;
			continue;
		}
		if (/^-[Fv]./.test(a)) {
			i++;
			continue;
		}
		return no(`awk option ${a} is not on the read-only list`);
	}
	const program = args[i];
	if (program === void 0) return no("awk with no program text");
	if (args.slice(i + 1).some((a) => a.startsWith("-") && a !== "-")) return no("awk: an option after the program text");
	return awkProgramReadOnly(program);
}
const NVSMI_FLAGS = new Set([
	"-h",
	"--help",
	"--version",
	"-L",
	"--list-gpus",
	"-B",
	"--list-excluded-gpus",
	"-col",
	"--columns",
	"-q",
	"--query",
	"-u",
	"--unit",
	"-x",
	"--xml-format",
	"--dtd",
	"--help-query-gpu",
	"--help-query-supported-clocks",
	"--help-query-compute-apps",
	"--help-query-accounted-apps",
	"--help-query-retired-pages",
	"--help-query-remapped-rows"
]);
const NVSMI_SHORT_ARG = new Set(["-i", "-d"]);
const NVSMI_LONG_ARG = new Set([
	"--id",
	"--display",
	"--query-gpu",
	"--query-supported-clocks",
	"--query-compute-apps",
	"--query-accounted-apps",
	"--query-retired-pages",
	"--query-remapped-rows",
	"--format"
]);
const NVSMI_FORMAT = new Set([
	"csv",
	"noheader",
	"nounits"
]);
const NVSMI_TOPO = new Set([
	"-m",
	"--matrix",
	"-mp",
	"--matrix_pci"
]);
/** nvidia-smi: only its query forms (see above). */
function nvidiaSmiReadOnly(args) {
	if (args[0] === "topo") return args.length === 2 && NVSMI_TOPO.has(args[1]) ? OK : no("nvidia-smi topo: only -m / --matrix and -mp / --matrix_pci");
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (NVSMI_FLAGS.has(a)) continue;
		if (NVSMI_SHORT_ARG.has(a)) {
			const v = args[i + 1];
			if (v === void 0 || v === "" || v.startsWith("-")) return no(`nvidia-smi ${a} needs a value`);
			i++;
			continue;
		}
		const eq = a.indexOf("=");
		if (eq > 0 && NVSMI_LONG_ARG.has(a.slice(0, eq)) && eq + 1 < a.length) {
			const v = a.slice(eq + 1);
			if (a.startsWith("--format=") && !v.split(",").every((x) => NVSMI_FORMAT.has(x))) return no("nvidia-smi --format: only csv, noheader, nounits");
			continue;
		}
		return no(`nvidia-smi ${a} is not on the read-only list`);
	}
	return OK;
}
const MPI_WRAPPERS = new Set([
	"mpicc",
	"mpicxx",
	"mpic++",
	"mpiCC",
	"mpif77",
	"mpif90",
	"mpifort"
]);
const MPI_SHOW = /^(?:--version|-show|-compile_info|-link_info|--?showme(?::(?:compile|link|command|incdirs|libdirs|libs|libdirs_static|libs_static|version|help))?)$/;
/** An MPI compiler wrapper: one show or version argument only. */
function mpiWrapperReadOnly(args) {
	return args.length === 1 && MPI_SHOW.test(args[0]) ? OK : no("MPI wrapper: only --version, -show, --showme[:part], -compile_info, -link_info");
}
const SED_FLAGS = new Set([
	"-n",
	"--quiet",
	"--silent",
	"-E",
	"-r",
	"--regexp-extended",
	"-s",
	"--separate",
	"-u",
	"--unbuffered",
	"-z",
	"--null-data"
]);
const SED_SHORT = new Set([
	"n",
	"E",
	"r",
	"s",
	"u",
	"z"
]);
/** One /REGEX/ starting at `at` (the opening /): the index after the closing /, or -1. */
function sedRegexEnd(t, at) {
	let i = at + 1;
	while (i < t.length) {
		const c = t[i];
		if (c === "\n") return -1;
		if (c === "\\") {
			if (i + 1 >= t.length || t[i + 1] === "\n") return -1;
			i += 2;
			continue;
		}
		if (c === "[") {
			let j = i + 1;
			if (t[j] === "^") j++;
			if (t[j] === "]") j++;
			while (j < t.length && t[j] !== "]") {
				if (t[j] === "/" || t[j] === "\n") return -1;
				j++;
			}
			if (j >= t.length) return -1;
			i = j + 1;
			continue;
		}
		if (c === "/") return i + 1;
		i++;
	}
	return -1;
}
/** One address at `at`: the index after it, or -1 (none there, or a form that is refused). */
function sedAddressEnd(t, at, second) {
	const rest = t.slice(at);
	const m = (second ? /^(?:\d+|\$|[+~]\d+)/ : /^(?:\d+~\d+|\d+|\$)/).exec(rest);
	if (m) return at + m[0].length;
	if (t[at] === "/") {
		let i = sedRegexEnd(t, at);
		if (i < 0) return -1;
		while (t[i] === "I" || t[i] === "M") i++;
		return i;
	}
	return -1;
}
/**
* The substitution at t[at] (`s`): the index after its flags, or -1. The
* delimiter is any character but a backslash, a newline or a blank; the
* regular expression honors escapes and bracket expressions; the
* replacement honors escapes; the flags are only g, p, i, I, m, M and digits.
*/
function sedSubstitutionEnd(t, at) {
	const d = t[at + 1];
	if (d === void 0 || /[\\\n \t;{}]/.test(d) || /[A-Za-z0-9]/.test(d)) return -1;
	let i = at + 2;
	for (let part = 0; part < 2; part++) {
		let inBracket = false;
		for (; i < t.length; i++) {
			const c = t[i];
			if (c === "\\") {
				i++;
				continue;
			}
			if (part === 0 && !inBracket && c === "[") {
				inBracket = true;
				if (t[i + 1] === "^") i++;
				if (t[i + 1] === "]") i++;
				continue;
			}
			if (c === "\n" || inBracket && c === d) return -1;
			if (inBracket) {
				if (c === "[" && /[:.=]/.test(t[i + 1] ?? "")) {
					const close = t.indexOf(`${t[i + 1]}]`, i + 2);
					if (close < 0 || t.slice(i, close).includes(d)) return -1;
					i = close + 1;
				} else if (c === "]") inBracket = false;
				continue;
			}
			if (c === d) break;
		}
		if (i >= t.length) return -1;
		i++;
	}
	while (i < t.length && /[gpiImM0-9]/.test(t[i])) i++;
	return i;
}
/** A sed script that only prints or moves through its input (see the header). */
function sedScriptReadOnly(t) {
	let i = 0;
	let depth = 0;
	const blank = (c) => c === " " || c === "	";
	const skip = () => {
		while (i < t.length && (blank(t[i]) || t[i] === ";" || t[i] === "\n")) i++;
	};
	for (skip(); i < t.length; skip()) {
		if (t[i] === "}") {
			if (--depth < 0) return no("sed: an unmatched }");
			i++;
			continue;
		}
		if (/[0-9$/]/.test(t[i])) {
			const e = sedAddressEnd(t, i, false);
			if (e < 0) return no("sed: an address form that is not on the read-only list");
			i = e;
			if (t[i] === ",") {
				const e2 = sedAddressEnd(t, i + 1, true);
				if (e2 < 0) return no("sed: an address form that is not on the read-only list");
				i = e2;
			}
		}
		while (blank(t[i])) i++;
		if (t[i] === "!") {
			i++;
			while (blank(t[i])) i++;
		}
		const c = t[i];
		if (c === "{") {
			depth++;
			i++;
			continue;
		}
		if (c === "s") {
			const e = sedSubstitutionEnd(t, i);
			if (e < 0) return no("sed: a substitution form that is not on the read-only list");
			i = e;
			while (blank(t[i])) i++;
			if (i < t.length && t[i] !== ";" && t[i] !== "\n" && t[i] !== "}") return no("sed: text after a command");
			continue;
		}
		if (c === void 0 || !"pP=lnNdDqQ".includes(c)) return no(`sed: the command ${c === void 0 ? "(none)" : JSON.stringify(c)} is not on the read-only list`);
		i++;
		if (c === "q" || c === "Q") {
			while (blank(t[i])) i++;
			while (/[0-9]/.test(t[i] ?? "")) i++;
		}
		while (blank(t[i])) i++;
		if (i < t.length && t[i] !== ";" && t[i] !== "\n" && t[i] !== "}") return no("sed: text after a command");
	}
	return depth === 0 ? OK : no("sed: an unclosed {");
}
/** sed / gsed: the print-only options and script forms (see the header). */
function sedReadOnly(args) {
	if (args.length === 1 && args[0] === "--version") return OK;
	const scripts = [];
	const operands = [];
	let ended = false;
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (ended || a === "-" || !a.startsWith("-")) {
			operands.push(a);
			continue;
		}
		if (a === "--") {
			ended = true;
			continue;
		}
		if (SED_FLAGS.has(a)) continue;
		if (a === "-e" || a === "--expression") {
			if (i + 1 >= args.length) return no(`sed ${a} needs a script`);
			scripts.push(args[++i]);
			continue;
		}
		if (a.startsWith("--expression=")) {
			scripts.push(a.slice(13));
			continue;
		}
		if (/^-[A-Za-z]/.test(a) && !a.startsWith("--")) {
			let j = 1;
			for (; j < a.length && SED_SHORT.has(a[j]); j++);
			if (j === a.length) continue;
			if (a[j] === "e") {
				const attached = a.slice(j + 1);
				if (attached) scripts.push(attached);
				else if (i + 1 < args.length) scripts.push(args[++i]);
				else return no("sed -e needs a script");
				continue;
			}
		}
		return no(`sed option ${a} is not on the read-only list`);
	}
	if (scripts.length === 0) {
		const first = operands.shift();
		if (first === void 0) return no("sed with no script");
		scripts.push(first);
	}
	for (const sc of scripts) {
		const v = sedScriptReadOnly(sc);
		if (!v.ok) return v;
	}
	return OK;
}
const PERF_ANALYSIS = new Set([
	"report",
	"annotate",
	"script",
	"diff",
	"evlist",
	"buildid-list"
]);
const PERF_VALUE = new Set([
	"-i",
	"--input",
	"-s",
	"--sort",
	"--symbol",
	"--symbols",
	"-S",
	"-F",
	"--fields",
	"-c",
	"--comms",
	"-d",
	"--dsos",
	"--percent-limit",
	"--percentage",
	"--percent-type",
	"-t",
	"--field-separator",
	"--max-stack",
	"-g",
	"--call-graph",
	"--pid",
	"--tid",
	"-C",
	"--cpu",
	"--time"
]);
const PERF_FLAG = new Set([
	"--stdio",
	"--stdio2",
	"--stdio-color",
	"--no-children",
	"--children",
	"-n",
	"--show-nr-samples",
	"-q",
	"--quiet",
	"-v",
	"--verbose",
	"--header",
	"--header-only",
	"--no-demangle",
	"--demangle",
	"--hide-unresolved",
	"-l",
	"--print-line",
	"--asm-raw",
	"--no-source",
	"--source",
	"--show-total-period",
	"--stats",
	"-f",
	"--force",
	"-D",
	"--dump-raw-trace",
	"-L",
	"--fields-list",
	"--show-mmap-events",
	"--show-task-events"
]);
/** perf: only the analysis subcommands, printing, with no program, script or output named. */
function perfReadOnly(args) {
	const sub = args[0] ?? "";
	if (!PERF_ANALYSIS.has(sub)) return no(`perf ${sub}: only report, annotate, script, diff, evlist and buildid-list`);
	const rest = args.slice(1);
	let printing = false;
	for (let i = 0; i < rest.length; i++) {
		const a = rest[i];
		const eq = a.startsWith("--") ? a.indexOf("=") : -1;
		const name = eq > 0 ? a.slice(0, eq) : a;
		if (sub === "script" && /^(?:-s|--script|-g|--gen-script)$/.test(name)) return no(`perf script ${name} runs or writes a script`);
		if (name === "--stdio" || name === "--stdio2") printing = true;
		if (PERF_FLAG.has(name) && eq < 0) continue;
		if (PERF_VALUE.has(name)) {
			const v = eq > 0 ? a.slice(eq + 1) : rest[++i];
			if (v === void 0 || v === "") return no(`perf ${sub} ${name} needs a value`);
			continue;
		}
		if (!a.startsWith("-") && (sub === "diff" || sub === "annotate")) continue;
		return no(`perf ${sub} ${name} is not an option Enclawed reads as only printing`);
	}
	if ((sub === "report" || sub === "annotate") && !printing) return no(`perf ${sub} without --stdio starts an interactive front end`);
	return OK;
}
const BINARY_READERS = new Set([
	"cuobjdump",
	"nvdisasm",
	"objdump",
	"readelf",
	"nm",
	"size",
	"c++filt"
]);
const BINARY_REFUSED_LONG = [
	"plugin",
	"target-plugin",
	"disassembler",
	"disassembler-options",
	"disassembler-color",
	"debuginfod",
	"dwarf-check",
	"output",
	"outputfile"
];
const BINARY_EXACT_OK = {
	objdump: [
		"disassemble",
		"dwarf",
		"target"
	],
	nm: ["target"],
	size: ["target"]
};
/** An object-file reader that only prints (see above). */
function binaryReaderReadOnly(cmd, args) {
	for (const a of args) {
		if (a.startsWith("@")) return no(`${cmd}: an @FILE word reads options from a file`);
		if (a.startsWith("--") && a.length > 2) {
			const name = a.slice(2).split("=")[0];
			const hit = BINARY_REFUSED_LONG.find((r) => r.startsWith(name));
			if (name && hit && !(BINARY_EXACT_OK[cmd] ?? []).includes(name)) return no(`${cmd} ${a}${name === hit ? "" : ` (--${hit}: getopt takes the prefix)`} loads code, writes or downloads`);
		}
		if (/^-(?:-plugin|-target-plugin|-disassembler|-debuginfod|-dwarf-check)\b|^--plugin=/.test(a) || /^(?:-?-?plugin)$/.test(a)) return no(`${cmd} ${a} loads code from a file`);
		if (cmd === "cuobjdump" && /^-(?:x|-extract)/.test(a)) return no(`cuobjdump ${a} writes the files it extracts`);
		if (/^(?:-o|--output(?:=.*)?|--outputfile.*)$/.test(a)) return no(`${cmd} ${a} writes a file`);
	}
	return OK;
}
//#endregion
//#region src/enclawed/adapter/version-probe-rules.ts
const LOADS_PROJECT_CODE = /^(?:node|nodejs|npm|npx|pnpm|pnpx|yarn|yarnpkg|corepack|bun|bunx|deno|tsx|ts-node|python|python[23]|pythonw|pip|pip[23]|pipx|uv|uvx|poetry|pdm|hatch|conda|mamba|pytest|tox|nox|sh|bash|dash|zsh|ksh|mksh|ash|fish|csh|tcsh|busybox|toybox|make|gmake|bmake|cmake|ctest|cpack|ninja|meson|scons|bazel|bazelisk|buck|buck2|pants|gradle|gradlew|mvn|mvnw|ant|sbt|lein|cargo|rustc|rustup|rustdoc|go|gofmt|dotnet|msbuild|xcodebuild|swift|swiftc|java|javac|jar|jshell|kotlin|kotlinc|scala|groovy|ruby|gem|bundle|bundler|rake|irb|perl|cpan|php|composer|lua|luajit|R|Rscript|julia|elixir|mix|erl|rebar3|ghc|ghci|cabal|stack|dune|opam|ocaml|gdb|lldb|valgrind|strace|ltrace|vim|vi|nvim|view|ex|emacs|nano|less|more|most|man|git|gh|hg|svn|awk|gawk|mawk|nawk|sed|gsed|find|xargs|env|mpirun|mpiexec|docker-compose|terraform|ansible|vagrant|helm)$/;
/** Version flags other than `--version`, per program (its real name), where that flag only prints the version. */
const VERSION_FLAGS = new Map([["nvcc", ["-V"]]]);
const base = (p) => {
	const b = path.basename(p).replace(/\.(?:c?js|mjs|py|pl|rb|sh)$/, "").replace(/-cli$/, "");
	return b.replace(/(?:[-.]?\d+)+$/, "") || b;
};
/** Can this program (by a name or a path to it) load code or configuration of the project? */
function loadsProjectCode(nameOrPath) {
	const b = base(nameOrPath);
	return LOADS_PROJECT_CODE.test(b) || LOADS_PROJECT_CODE.test(path.basename(nameOrPath)) || UNGUARDED_INTERPRETERS.test(b) || UNGUARDED_INTERPRETERS.test(path.basename(nameOrPath)) || PROJECT_SCRIPT_PROGRAMS.some((p) => path.basename(p) === path.basename(nameOrPath) || path.basename(p) === b);
}
/**
* Is `args` a version probe of the program named `prog` whose file is `real` (its real path,
* when known): exactly `--version`, or the program's own entry in VERSION_FLAGS, and neither
* the name nor the file a program that loads the project's code?
*/
function versionProbeArgs(prog, args, real) {
	if (args.length !== 1 || loadsProjectCode(prog) || real !== null && loadsProjectCode(real)) return false;
	if (args[0] === "--version") return true;
	const flags = VERSION_FLAGS.get(base(real ?? prog));
	return !!flags && flags.includes(args[0]) && base(real ?? prog) === base(prog);
}
/** The version flags of programs that load project code, each its own exact one (never python -v). */
const LOADER_VERSION_FLAGS = new Map([
	["node", ["--version", "-v"]],
	["nodejs", ["--version", "-v"]],
	["npm", ["--version", "-v"]],
	["pnpm", ["--version", "-v"]],
	["yarn", ["--version", "-v"]],
	["python", ["--version", "-V"]],
	["python3", ["--version", "-V"]],
	["bash", ["--version"]],
	["make", ["--version"]],
	["gmake", ["--version"]],
	["cmake", ["--version"]],
	["ninja", ["--version"]],
	["meson", ["--version"]],
	["gawk", ["--version"]],
	["awk", ["--version"]],
	["git", ["--version"]]
]);
/**
* A version probe of a program that loads project code (`node --version`, `make --version`):
* never on the host, never as a "toolchain version probe"; a line of a contained run (its
* program's own guard or wrapper, where there is one, starts it with that flag alone).
*/
function loaderVersionFlag(prog, args, real) {
	if (args.length !== 1) return false;
	const b = base(real);
	const flags = LOADER_VERSION_FLAGS.get(base(prog));
	return !!flags && flags.includes(args[0]) && (b === base(prog) || LOADER_VERSION_FLAGS.has(b) || /^[a-z]+(?:-cli)?\.c?js$/.test(path.basename(real)));
}
//#endregion
//#region src/enclawed/adapter/shell-readonly.ts
const UNQUOTED_REFUSED = new Set([
	"|",
	"&",
	";",
	"<",
	">",
	"(",
	")",
	"$",
	"`",
	"\\",
	"{",
	"}",
	"!",
	"\n",
	"\r",
	"#"
]);
const DQUOTE_REFUSED = new Set([
	"$",
	"`",
	"\\",
	"!",
	"\n",
	"\r"
]);
/** Split one simple command into words; anything a shell would expand or chain is refused. */
function splitSimpleCommand(command) {
	if (typeof command !== "string") return {
		ok: false,
		code: "no-command"
	};
	if (command.length > 4096) return {
		ok: false,
		code: "command-too-long"
	};
	const argv = [];
	let cur = "";
	let inWord = false;
	let i = 0;
	while (i < command.length) {
		const c = command[i];
		if (c === " " || c === "	") {
			if (inWord) {
				argv.push(cur);
				cur = "";
				inWord = false;
			}
			i++;
			continue;
		}
		if (c === "'") {
			const end = command.indexOf("'", i + 1);
			if (end < 0) return {
				ok: false,
				code: "unbalanced-quote"
			};
			cur += command.slice(i + 1, end);
			inWord = true;
			i = end + 1;
			continue;
		}
		if (c === "\"") {
			let j = i + 1;
			while (j < command.length && command[j] !== "\"") {
				if (DQUOTE_REFUSED.has(command[j])) return {
					ok: false,
					code: "shell-expansion",
					detail: command[j]
				};
				j++;
			}
			if (j >= command.length) return {
				ok: false,
				code: "unbalanced-quote"
			};
			cur += command.slice(i + 1, j);
			inWord = true;
			i = j + 1;
			continue;
		}
		if (UNQUOTED_REFUSED.has(c)) return {
			ok: false,
			code: "shell-metacharacter",
			detail: c
		};
		cur += c;
		inWord = true;
		i++;
	}
	if (inWord) argv.push(cur);
	if (argv.length === 0) return {
		ok: false,
		code: "no-command"
	};
	if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[0])) return {
		ok: false,
		code: "env-assignment"
	};
	return {
		ok: true,
		argv
	};
}
function grepSpec() {
	return spec({
		flags: "EFGPiyvwxcLloqsbHhnTZzraIUu",
		args: "efmABCdD",
		numeric: true,
		long: "extended-regexp fixed-strings basic-regexp perl-regexp ignore-case no-ignore-case word-regexp line-regexp count files-without-match files-with-matches only-matching quiet silent no-messages byte-offset with-filename no-filename line-number initial-tab null null-data text recursive dereference-recursive binary line-buffered",
		longArgs: "regexp file max-count label after-context before-context context binary-files devices directories exclude exclude-from exclude-dir include",
		longOpt: "color colour"
	});
}
function sumSpec(extraArgs = "") {
	return spec({
		flags: "bctwz",
		args: extraArgs,
		long: "binary check tag text zero ignore-missing quiet status strict warn",
		longArgs: "length"
	});
}
const APT_CACHE_QUERIES = new Set(words("policy show showpkg showsrc depends rdepends search madison pkgnames stats"));
const SYSTEMCTL_QUERIES = new Set(words("status is-active is-enabled is-failed is-system-running list-units list-unit-files list-timers list-sockets list-dependencies list-jobs list-machines get-default"));
const APT_QUERIES = new Set(words("list show search policy depends rdepends showsrc"));
/** Commands whose every option is read-only are "any" (they have no option that writes or runs anything). */
const COMMANDS = {
	pwd: spec({ flags: "LP" }),
	cd: spec({
		flags: "LPe@",
		maxPos: 1
	}),
	echo: "any",
	printf: "any",
	test: "any",
	"[": "any",
	true: "any",
	false: "any",
	wait: "any",
	jobs: "any",
	tr: "any",
	set: "set",
	ps: "any",
	sleep: spec({
		long: "help version",
		check: (r) => r.positionals.every((a) => /^(?:\d+(?:\.\d+)?|\.\d+)[smhd]?$|^infinity$/.test(a)) && (r.positionals.length > 0 || r.options.length > 0)
	}),
	pgrep: spec({
		flags: "flaxnoicvwAhV",
		args: "dgGPstuUr",
		long: "full list-name list-full exact newest oldest count inverse lightweight ignore-case ignore-ancestors require-handler help version",
		longArgs: "delimiter pgroup group parent session terminal euid uid runstates ns nslist env cgroup",
		longOpt: "logpidfile",
		check: (r) => !r.options.some((o) => o.name === "--logpidfile")
	}),
	pidof: spec({
		flags: "scqwxznhV",
		args: "oSd"
	}),
	printenv: spec({
		flags: "0",
		long: "null"
	}),
	seq: "any",
	expr: "any",
	yes: "any",
	factor: "any",
	bc: spec({
		flags: "hilqsvwg",
		long: "help interactive mathlib quiet standard version warn global-stacks"
	}),
	tac: spec({
		flags: "br",
		args: "s",
		long: "before regex",
		longArgs: "separator"
	}),
	rev: spec({
		flags: "0",
		long: "zero help version"
	}),
	expand: spec({
		flags: "i",
		args: "t",
		numeric: true,
		long: "initial",
		longArgs: "tabs"
	}),
	unexpand: spec({
		flags: "a",
		args: "t",
		numeric: true,
		long: "all first-only",
		longArgs: "tabs"
	}),
	fold: spec({
		flags: "bs",
		args: "w",
		numeric: true,
		long: "bytes spaces",
		longArgs: "width"
	}),
	fmt: spec({
		flags: "ctsu",
		args: "wpg",
		numeric: true,
		long: "crown-margin tagged-paragraph split-only uniform-spacing",
		longArgs: "width prefix goal"
	}),
	column: spec({
		flags: "tdmeLJxhV",
		args: "nOCNlEHRTWripcosS",
		long: "table table-noheadings table-maxout table-header-repeat keep-empty-lines json fillrows help version",
		longArgs: "table-name table-order table-column table-columns table-columns-limit table-noextreme table-hide table-right table-truncate table-wrap tree tree-id tree-parent output-width output-separator separator use-spaces"
	}),
	paste: spec({
		flags: "sz",
		args: "d",
		long: "serial zero-terminated",
		longArgs: "delimiters"
	}),
	join: spec({
		flags: "iz",
		args: "aveotj12",
		long: "ignore-case check-order nocheck-order header zero-terminated"
	}),
	strings: spec({
		flags: "afdwhvU",
		args: "ntesT",
		numeric: true,
		long: "all data print-file-name include-all-whitespace help version",
		longArgs: "bytes radix encoding output-separator target unicode",
		check: (r) => !r.positionals.some((a) => a.startsWith("@"))
	}),
	base64: spec({
		flags: "di",
		args: "w",
		long: "decode ignore-garbage",
		longArgs: "wrap",
		maxPos: 1
	}),
	base32: spec({
		flags: "di",
		args: "w",
		long: "decode ignore-garbage",
		longArgs: "wrap",
		maxPos: 1
	}),
	sum: spec({
		flags: "rs",
		long: "sysv"
	}),
	tty: spec({
		flags: "s",
		long: "silent quiet",
		maxPos: 0
	}),
	logname: spec({ maxPos: 0 }),
	users: spec({ maxPos: 1 }),
	who: spec({
		flags: "abdHlmpqrstTuw",
		long: "all boot dead heading login lookup process count runlevel short time mesg users writable",
		maxPos: 2
	}),
	top: spec({
		flags: "bcHiSs1",
		args: "dnpuUoOwEe",
		check: (r) => r.positionals.length === 0 && r.options.some((o) => o.name === "-b") && r.options.some((o) => o.name === "-n")
	}),
	ss: spec({
		flags: "hVHOnraloemipsEZzb46071tudwxSM",
		args: "fAF",
		long: "help version no-header oneline numeric resolve all listening options extended memory processes threads info tos cgroup summary events context contexts bpf ipv4 ipv6 packet tcp udp dccp raw unix sctp vsock xdp mptcp tipc tipcinfo inet-sockets",
		longArgs: "family query socket filter"
	}),
	systemctl: spec({
		flags: "aqlrt",
		args: "pnPt",
		long: "user system all quiet full no-pager no-legend plain value failed recursive reverse after before show-types version help",
		longArgs: "property type state lines output",
		check: (r) => r.positionals.length > 0 ? SYSTEMCTL_QUERIES.has(r.positionals[0]) : r.options.some((o) => o.name === "--version" || o.name === "--help")
	}),
	journalctl: spec({
		flags: "bkrxeqamfN",
		args: "nuptogUS",
		long: "user system no-pager reverse catalog pager-end quiet all merge follow no-full full utc list-boots disk-usage no-hostname dmesg header version help",
		longArgs: "lines unit user-unit priority identifier output grep since until boot facility output-fields"
	}),
	kpsewhich: spec({
		long: "all help version",
		longArgs: "format progname engine dpi var-value expand-var expand-path expand-braces show-path path subdir",
		check: (r) => !r.positionals.some((a) => a.startsWith("-"))
	}),
	findmnt: spec({
		flags: "AabcDdefiklmnPRrsSTtUuvJxyMhV",
		args: "CEFINOopSTtwQ",
		long: "all ascii bytes canonicalize df direction evaluate first-only invert kernel list mountinfo-fd noheadings pairs raw submounts fstab mtab tree uniq verbose json verify notruncate shell pseudo real help version",
		longArgs: "id-tables output output-all poll timeout source target tab-file types nofsroot options mountpoint filter"
	}),
	ls: spec({
		flags: "aAbBcCdfFghGHiklLmnNopqQrRsStuUvxXZ1",
		args: "IwT",
		long: "all almost-all author escape directory dired classify file-type full-time group-directories-first no-group human-readable si dereference-command-line dereference-command-line-symlink-to-dir dereference inode kibibytes literal numeric-uid-gid hide-control-chars show-control-chars quote-name recursive reverse size zero context",
		longArgs: "block-size format hide ignore indicator-style quoting-style sort time time-style tabsize width",
		longOpt: "color hyperlink"
	}),
	cat: spec({
		flags: "AbeEnstTuv",
		long: "show-all number-nonblank number squeeze-blank show-ends show-tabs show-nonprinting"
	}),
	head: spec({
		flags: "qvz",
		args: "nc",
		numeric: true,
		long: "quiet silent verbose zero-terminated",
		longArgs: "lines bytes"
	}),
	tail: spec({
		flags: "fFqvz",
		args: "ncs",
		numeric: true,
		long: "retry quiet silent verbose zero-terminated",
		longArgs: "lines bytes pid sleep-interval max-unchanged-stats",
		longOpt: "follow"
	}),
	wc: spec({
		flags: "clmwL",
		long: "bytes chars lines words max-line-length",
		longArgs: "files0-from total"
	}),
	nl: spec({
		flags: "p",
		args: "bdfhilnsvw",
		long: "no-renumber",
		longArgs: "body-numbering section-delimiter footer-numbering header-numbering line-increment join-blank-lines number-format number-separator starting-line-number number-width"
	}),
	cut: spec({
		flags: "nsz",
		args: "bcdf",
		long: "complement only-delimited zero-terminated",
		longArgs: "bytes characters delimiter fields output-delimiter"
	}),
	comm: spec({
		flags: "123z",
		long: "check-order nocheck-order total zero-terminated",
		longArgs: "output-delimiter"
	}),
	cmp: spec({
		flags: "bls",
		args: "in",
		long: "print-bytes verbose quiet silent",
		longArgs: "ignore-initial bytes"
	}),
	diff: spec({
		flags: "abBdeEfHiInNpPqrsStTuwyZ",
		args: "CDFIlLSUWxX",
		numeric: true,
		long: "normal brief report-identical-files ed rcs side-by-side left-column suppress-common-lines show-c-function expand-tabs initial-tab suppress-blank-empty new-file unidirectional-new-file ignore-case ignore-file-name-case no-ignore-file-name-case ignore-tab-expansion ignore-trailing-space ignore-space-change ignore-all-space ignore-blank-lines strip-trailing-cr text minimal speed-large-files recursive no-dereference",
		longArgs: "ignore-matching-lines label width tabsize exclude exclude-from starting-file from-file to-file horizon-lines show-function-line line-format old-line-format new-line-format unchanged-line-format old-group-format new-group-format changed-group-format unchanged-group-format ifdef palette",
		longOpt: "context unified color"
	}),
	od: spec({
		flags: "bcdfilosvx",
		args: "AjNtwS",
		long: "output-duplicates traditional",
		longArgs: "address-radix skip-bytes read-bytes format strings endian",
		longOpt: "width"
	}),
	hexdump: spec({
		flags: "bcCdovx",
		args: "enfs"
	}),
	stat: spec({
		flags: "LfZt",
		args: "c",
		long: "dereference file-system terse",
		longArgs: "format printf cached"
	}),
	realpath: spec({
		flags: "eEmLPqsz",
		long: "canonicalize-existing canonicalize-missing logical physical quiet strip no-symlinks zero",
		longArgs: "relative-to relative-base"
	}),
	readlink: spec({
		flags: "efmnqsvz",
		long: "canonicalize canonicalize-existing canonicalize-missing no-newline quiet silent verbose zero"
	}),
	basename: spec({
		flags: "az",
		args: "s",
		long: "multiple zero",
		longArgs: "suffix"
	}),
	dirname: spec({
		flags: "z",
		long: "zero"
	}),
	du: spec({
		flags: "0abcDhHklLmPsSx",
		args: "dBtX",
		long: "null all apparent-size bytes total dereference-args human-readable inodes count-links dereference no-dereference separate-dirs si summarize one-file-system",
		longArgs: "block-size max-depth threshold exclude exclude-from time-style files0-from",
		longOpt: "time"
	}),
	df: spec({
		flags: "ahHiklPTv",
		args: "tBx",
		long: "all human-readable si inodes local portability print-type total sync no-sync",
		longArgs: "block-size type exclude-type",
		longOpt: "output"
	}),
	which: spec({ flags: "a" }),
	type: spec({ flags: "afptP" }),
	whoami: spec({ maxPos: 0 }),
	id: spec({
		flags: "agGnruzZ",
		long: "group groups name real user zero context"
	}),
	uname: spec({
		flags: "asnrvmpio",
		long: "all kernel-name nodename kernel-release kernel-version machine processor hardware-platform operating-system",
		maxPos: 0
	}),
	uptime: spec({
		flags: "ps",
		long: "pretty since",
		maxPos: 0
	}),
	nproc: spec({
		long: "all",
		longArgs: "ignore",
		maxPos: 0
	}),
	free: spec({
		flags: "bkmghltwv",
		args: "sc",
		long: "bytes kibi mebi gibi tebi pebi kilo mega giga tera peta human lohi total wide si committed",
		longArgs: "seconds count",
		maxPos: 0
	}),
	grep: grepSpec(),
	egrep: grepSpec(),
	fgrep: grepSpec(),
	jq: spec({
		flags: "rcnesSjaCMRh",
		args: "fL",
		long: "raw-output compact-output null-input exit-status slurp sort-keys join-output ascii-output color-output monochrome-output raw-input tab seq stream stream-errors raw-output0 args jsonargs",
		longArgs: "indent"
	}),
	sha1sum: sumSpec(),
	sha224sum: sumSpec(),
	sha256sum: sumSpec(),
	sha384sum: sumSpec(),
	sha512sum: sumSpec(),
	md5sum: sumSpec(),
	b2sum: sumSpec("l"),
	cksum: spec({
		flags: "bctwz",
		args: "al",
		long: "base64 binary check raw tag text untagged warn status quiet strict ignore-missing zero debug",
		longArgs: "algorithm length"
	}),
	hostname: spec({
		flags: "afdisAIT",
		long: "alias fqdn long domain ip-address all-fqdns all-ip-addresses short",
		maxPos: 0
	}),
	date: spec({
		flags: "uR",
		args: "dfr",
		optArgs: "I",
		long: "utc universal rfc-email debug",
		longArgs: "date file reference rfc-3339",
		longOpt: "iso-8601",
		check: (p) => p.positionals.every((x) => x.startsWith("+"))
	}),
	rg: spec({
		flags: "abcFHhiIlLnNoPqsSUuvwxz0",
		args: "AeBCEfgjmMrtT",
		numeric: true,
		long: "binary block-buffered byte-offset case-sensitive column count count-matches crlf debug files files-with-matches files-without-match fixed-strings follow glob-case-insensitive heading hidden ignore-case invert-match json line-buffered line-number line-regexp max-columns-preview mmap multiline multiline-dotall no-config no-filename no-heading no-ignore no-ignore-dot no-ignore-exclude no-ignore-files no-ignore-global no-ignore-parent no-ignore-vcs no-line-number no-messages no-mmap no-pcre2-unicode no-require-git no-unicode null null-data one-file-system only-matching passthru pcre2 pretty quiet search-zip smart-case sort-files stats text trim type-list unrestricted vimgrep with-filename word-regexp files-with-matches no-column no-hidden no-follow",
		longArgs: "after-context before-context context color colors context-separator dfa-size-limit encoding engine field-context-separator field-match-separator file glob iglob ignore-file max-columns max-count max-depth max-filesize path-separator regex-size-limit regexp replace sort sortr threads type type-add type-clear type-not"
	}),
	find: "find",
	sort: spec({
		flags: "bdfgiMhnRrVcCsumz",
		args: "ktS",
		long: "ignore-leading-blanks dictionary-order ignore-case general-numeric-sort ignore-nonprinting month-sort human-numeric-sort numeric-sort random-sort reverse version-sort merge stable unique zero-terminated debug",
		longArgs: "key field-separator buffer-size parallel sort random-source files0-from",
		longOpt: "check"
	}),
	uniq: spec({
		flags: "cdDiuz",
		args: "fsw",
		long: "count repeated ignore-case unique zero-terminated",
		longArgs: "skip-fields skip-chars check-chars",
		longOpt: "all-repeated group",
		maxPos: 1
	}),
	xxd: spec({
		flags: "abCEiepuh",
		args: "clgosn",
		maxPos: 1
	}),
	file: spec({
		flags: "bcdEhiklLNnprsSvzZ0",
		args: "eFfmP",
		long: "brief checking-printout dereference no-dereference keep-going list mime mime-type mime-encoding no-buffer no-pad preserve-date raw special-files uncompress uncompress-noreport print0 extension apple",
		longArgs: "exclude exclude-quiet files-from magic-file parameter separator"
	}),
	tree: spec({
		flags: "adlfxpsughDFqNQrtvcUSnCAJX",
		args: "LPIHT",
		long: "noreport dirsfirst filesfirst du prune matchdirs ignore-case gitignore fromfile metafirst inodes device si",
		longArgs: "filelimit timefmt sort charset gitfile infofile hintro houtro",
		longOpt: "info"
	}),
	git: "git",
	lscpu: spec({
		flags: "abBcJrxyhV",
		optArgs: "Cep",
		long: "all online bytes offline json raw hex physical output-all help version",
		longOpt: "caches extended parse hierarchic",
		maxPos: 0
	}),
	lsblk: spec({
		flags: "ADJMOPSNvabdfilmnprstzyHhV",
		optArgs: "T",
		args: "EIQeowx",
		long: "noempty discard json merge output-all pairs scsi nvme virtio all bytes nodeps fs ascii list perms noheadings paths raw inverse topology zoned shell list-columns help version",
		longArgs: "dedup include filter highlight ct-filter ct exclude output width sort properties-by",
		longOpt: "tree"
	}),
	lspci: spec({
		flags: "mtkbDPnv",
		args: "sd",
		long: "version help",
		maxPos: 0
	}),
	lsusb: spec({
		flags: "vtVh",
		args: "sd",
		long: "verbose tree version help",
		maxPos: 0
	}),
	lsmod: spec({ maxPos: 0 }),
	groups: spec({ long: "help version" }),
	getconf: spec({
		flags: "a",
		args: "v",
		maxPos: 2
	}),
	arch: spec({
		long: "help version",
		maxPos: 0
	}),
	locale: spec({
		flags: "amckv",
		long: "all-locales charmaps category-name keyword-name verbose help usage version"
	}),
	whereis: spec({
		flags: "bmsulf",
		args: "BMS"
	}),
	ulimit: spec({
		flags: "HSabcdefiklmnpqrstuvxPRT",
		maxPos: 0
	}),
	"pkg-config": pkgConfigSpec(),
	pkgconf: pkgConfigSpec(),
	dpkg: spec({
		flags: "lLsSp",
		long: "list listfiles status search print-avail get-selections print-architecture print-foreign-architectures version help no-pager"
	}),
	"apt-cache": spec({
		flags: "qifanhv",
		long: "quiet important full all-versions no-all-versions names-only all-names recurse installed implicit no-pre-depends no-depends no-recommends no-suggests no-conflicts no-breaks no-replaces no-enhances no-generate help version",
		check: (r) => r.positionals.length === 0 ? r.options.some((o) => [
			"-h",
			"-v",
			"--help",
			"--version"
		].includes(o.name)) : APT_CACHE_QUERIES.has(r.positionals[0])
	}),
	apt: spec({
		flags: "qa",
		long: "quiet all-versions installed upgradable manual-installed names-only full",
		check: (r) => r.positionals.length > 0 && APT_QUERIES.has(r.positionals[0])
	}),
	"dpkg-query": spec({
		flags: "lWLsSpc",
		args: "f",
		long: "list show listfiles status search print-avail control-list control-show control-path load-avail no-pager version help",
		longArgs: "showformat"
	})
};
function pkgConfigSpec() {
	return spec({
		long: "help about version verbose list-all list-package-names exists cflags cflags-only-I cflags-only-other libs libs-only-l libs-only-L libs-only-other modversion static shared print-errors short-errors silence-errors errors-to-stdout print-variables print-requires print-requires-private print-provides uninstalled no-uninstalled",
		longArgs: "atleast-version exact-version max-version variable define-variable atleast-pkgconfig-version"
	});
}
const FIND_GLOBAL = new Set([
	"-H",
	"-L",
	"-P"
]);
const FIND_NOARG = new Set(words("-print -print0 -ls -prune -not -a -o -and -or -true -false -follow -depth -mount -xdev -empty -readable -writable -executable -nouser -nogroup -noleaf -ignore_readdir_race -noignore_readdir_race -daystart -quit ! ( ) ,"));
const FIND_ARG = new Set(words("-name -iname -path -ipath -wholename -iwholename -regex -iregex -regextype -type -xtype -maxdepth -mindepth -size -mtime -mmin -atime -amin -ctime -cmin -newer -anewer -cnewer -newermm -newerma -newermc -newerBt -user -group -uid -gid -perm -samefile -links -inum -lname -ilname -used -fstype -printf -context"));
function findReadOnly(args) {
	let i = 0;
	while (i < args.length && FIND_GLOBAL.has(args[i])) i++;
	while (i < args.length && !args[i].startsWith("-") && ![
		"!",
		"(",
		")",
		","
	].includes(args[i])) i++;
	for (; i < args.length; i++) {
		const a = args[i];
		if (FIND_NOARG.has(a)) continue;
		if (FIND_ARG.has(a) || /^-newer[aBcmt][aBcmt]$/.test(a)) {
			if (i + 1 >= args.length) return {
				ok: false,
				detail: `${a} needs a value`
			};
			i++;
			continue;
		}
		if (a === "-exec" || a === "-execdir") {
			const end = args.findIndex((x, k) => k > i && (x === ";" || x === "+"));
			const cmd = end > i + 1 ? args.slice(i + 1, end) : [];
			const inner = cmd.length === 0 ? null : classifyArgv(cmd.map((x) => x === "{}" ? "." : x));
			if (!inner || args[end] === "+" && args[end - 1] !== "{}" || cmd[0] === "find" || cmd[0] === "xargs" || !inner.readOnly) return {
				ok: false,
				detail: `find ${a} runs a command that is not read-only`
			};
			if (inner.git || inner.gitImplicit) return {
				ok: false,
				detail: `find ${a} ${cmd[0]}: git runs where its configuration is not checked`
			};
			i = end;
			continue;
		}
		return {
			ok: false,
			detail: `find ${a} is not on the read-only list`
		};
	}
	return { ok: true };
}
function jqReadOnly(args) {
	const rest = [];
	for (let i = 0; i < args.length; i++) {
		if ([
			"--arg",
			"--argjson",
			"--slurpfile",
			"--rawfile"
		].includes(args[i])) {
			if (i + 2 >= args.length) return {
				ok: false,
				detail: `${args[i]} needs a name and a value`
			};
			i += 2;
			continue;
		}
		if (args[i] === "--args" || args[i] === "--jsonargs") break;
		rest.push(args[i]);
	}
	const r = parseOptions(rest, COMMANDS.jq);
	return r.ok ? { ok: true } : r;
}
const GIT_LOG = spec({
	flags: "pusmctwbRiEFPzN",
	optArgs: "MCBU",
	args: "nSGL",
	numeric: true,
	long: "oneline graph no-decorate shortstat numstat name-only name-status raw patch no-patch patch-with-stat patch-with-raw summary abbrev-commit no-abbrev-commit full-history first-parent merges no-merges reverse follow date-order author-date-order topo-order left-right cherry-pick cherry-mark cherry boundary source walk-reflogs no-color cached staged ignore-all-space ignore-space-change ignore-space-at-eol ignore-blank-lines ignore-cr-at-eol minimal patience histogram function-context full-index binary no-renames no-relative exit-code quiet check no-ext-diff no-textconv mailmap no-mailmap use-mailmap no-notes standard-notes no-standard-notes parents children dense sparse simplify-merges simplify-by-decoration do-walk all-match invert-grep regexp-ignore-case basic-regexp extended-regexp fixed-strings perl-regexp remove-empty no-min-parents no-max-parents log-size no-expand-tabs numbered email committer cc combined-all-paths irreversible-delete text root no-prefix default-prefix compact-summary cumulative merge-base find-copies-harder all ita-invisible-in-index ita-visible-in-index no-indent-heuristic indent-heuristic pickaxe-all pickaxe-regex no-stat",
	longArgs: "max-count skip since after until before author committer grep grep-reflog format date min-parents max-parents diff-filter src-prefix dst-prefix line-prefix stat-width stat-name-width stat-count stat-graph-width word-diff-regex anchored diff-algorithm ws-error-highlight color-moved-ws ignore-matching-lines rotate-to skip-to exclude glob encoding unified inter-hunk-context relative-date-format",
	longOpt: "branches tags remotes decorate stat abbrev color word-diff color-words find-renames find-copies relative notes show-notes ancestry-path no-walk expand-tabs pretty dirstat ignore-submodules submodule color-moved break-rewrites show-linear-break"
});
const GIT_SPECS = {
	log: GIT_LOG,
	show: GIT_LOG,
	diff: GIT_LOG,
	whatchanged: GIT_LOG,
	shortlog: GIT_LOG,
	status: spec({
		flags: "sbvz",
		optArgs: "u",
		long: "short branch long verbose no-column ahead-behind no-ahead-behind renames no-renames show-stash null",
		longOpt: "porcelain untracked-files ignore-submodules ignored column find-renames"
	}),
	blame: spec({
		flags: "bcflnpsetwk",
		optArgs: "MC",
		args: "LS",
		long: "root show-stats porcelain line-porcelain incremental progress no-progress minimal reverse first-parent color-lines color-by-age score-debug show-name show-number show-email",
		longArgs: "contents date ignore-rev ignore-revs-file encoding",
		longOpt: "abbrev"
	}),
	grep: spec({
		flags: "aiIvwcLlhHnoqrzEFGPWp",
		args: "efmABC",
		numeric: true,
		long: "cached untracked no-index no-exclude-standard exclude-standard recurse-submodules text ignore-case word-regexp invert-match full-name extended-regexp basic-regexp fixed-strings perl-regexp line-number column files-with-matches name-only files-without-match null count no-color break heading show-function function-context and or not all-match quiet no-textconv",
		longArgs: "max-depth context after-context before-context max-count threads",
		longOpt: "color"
	}),
	"cat-file": spec({
		flags: "epts",
		long: "use-mailmap no-use-mailmap mailmap no-mailmap",
		maxPos: 2
	})
};
const GIT_PLUMBING_READ = new Set([
	"rev-parse",
	"ls-files",
	"ls-tree",
	"describe",
	"merge-base",
	"rev-list",
	"name-rev",
	"check-ignore",
	"count-objects",
	"version",
	"diff-tree"
]);
const GIT_REFUSED_LONG = [
	"output",
	"open-files-in-pager",
	"ext-diff",
	"exec",
	"textconv",
	"upload-pack",
	"receive-pack",
	"config-env",
	"work-tree",
	"git-dir",
	"filters",
	"batch-command",
	"show-signature"
];
const GIT_FORMATS_COMMITS = new Set([
	"log",
	"show",
	"whatchanged",
	"shortlog",
	"rev-list",
	"reflog",
	"diff-tree"
]);
/**
* git's parse-options accepts any unambiguous prefix of a long option, down
* to one character after `--`, and an exact match of a real option name
* always wins. So `git cat-file --te` runs --textconv. An option name that is
* a prefix of a refused long option (or of its `no-` negation) is refused,
* unless it is exactly a listed option of that subcommand. `--n`, `--no`,
* `--no-` are prefixes of every negation and so are refused too (R1).
*/
function abbreviatesRefused(name, exact = null) {
	if (name.length === 0 || exact?.has(name)) return null;
	for (const r of GIT_REFUSED_LONG) if (r.startsWith(name) || `no-${r}`.startsWith(name)) return r;
	return null;
}
function gitAbbrevCheck(args, s = null) {
	const exact = s ? new Set([
		...s.long,
		...s.longArgs,
		...s.longOpt
	]) : null;
	for (const a of args) {
		if (a === "--") break;
		if (a.startsWith("--")) {
			const name = a.slice(2).split("=")[0];
			const r = abbreviatesRefused(name, exact);
			if (r) return {
				ok: false,
				detail: `git option --${name} ${name === r ? "is" : `abbreviates --${r}, which is`} not on the read-only list`
			};
		}
	}
	return { ok: true };
}
function gitPlumbingOk(args) {
	const abbrev = gitAbbrevCheck(args);
	if (!abbrev.ok) return abbrev;
	for (const a of args) {
		if (a === "--") break;
		if (!a.startsWith("--") && /^-[A-Za-z]*O/.test(a)) return {
			ok: false,
			detail: `git option -O (in ${a}) is not on the read-only list`
		};
	}
	return { ok: true };
}
const BRANCH_LIST = new Set([
	"-a",
	"-r",
	"-v",
	"-vv",
	"-l",
	"--list",
	"--show-current",
	"--all",
	"--remotes",
	"--verbose",
	"--merged",
	"--no-merged",
	"--contains"
]);
function gitReadOnly(args) {
	let i = 0;
	const cdirs = [];
	while (i < args.length && args[i].startsWith("-")) if (args[i] === "-C" && i + 1 < args.length) {
		cdirs.push(args[i + 1]);
		i += 2;
	} else if (args[i] === "--no-pager") i += 1;
	else return {
		ok: false,
		detail: `git ${args[i]} is not on the read-only list`
	};
	const sub = args[i];
	const rest = args.slice(i + 1);
	if (sub === void 0) return {
		ok: false,
		detail: "git with no subcommand"
	};
	const done = (r) => r.ok ? {
		ok: true,
		git: {
			sub,
			cdirs
		}
	} : {
		ok: false,
		detail: r.detail
	};
	if (GIT_FORMATS_COMMITS.has(sub)) {
		const dd = rest.indexOf("--");
		const sig = (dd < 0 ? rest : rest.slice(0, dd)).find((a) => a.includes("%G"));
		if (sig !== void 0) return {
			ok: false,
			detail: `git ${sub} ${sig}: a signature placeholder runs gpg`
		};
	}
	if (Object.hasOwn(GIT_SPECS, sub)) {
		const abbrev = gitAbbrevCheck(rest, GIT_SPECS[sub]);
		return done(abbrev.ok ? parseOptions(rest, GIT_SPECS[sub]) : abbrev);
	}
	if (GIT_PLUMBING_READ.has(sub)) return done(gitPlumbingOk(rest));
	const listOnly = (ok) => ok ? done({ ok: true }) : {
		ok: false,
		detail: `git ${sub} ${rest.join(" ")} may write`
	};
	switch (sub) {
		case "hash-object": {
			const noFilters = rest.includes("--no-filters");
			let ok = true;
			for (let i = 0; i < rest.length; i++) {
				const a = rest[i];
				if (a === "-t" && /^(?:blob|tree|commit|tag)$/.test(rest[i + 1] ?? "")) i++;
				else if (a === "--no-filters") continue;
				else if (a.startsWith("-") || a !== "/dev/null" && !noFilters) ok = false;
			}
			return listOnly(ok);
		}
		case "branch": return listOnly(rest.every((o) => BRANCH_LIST.has(o)));
		case "tag": return listOnly(rest.length === 0 || rest.length === 1 && (rest[0] === "-l" || rest[0] === "--list"));
		case "remote":
			if (rest[0] === "get-url") {
				const ops = rest.slice(1);
				const names = ops.filter((a) => !a.startsWith("-"));
				return listOnly(names.length === 1 && /^[A-Za-z0-9._-]+$/.test(names[0]) && ops.every((a) => !a.startsWith("-") || a === "--push" || a === "--all"));
			}
			return listOnly(rest.length === 0 || rest.length === 1 && rest[0] === "-v");
		case "stash":
		case "worktree": return listOnly(rest.length === 1 && rest[0] === "list");
		case "reflog": return listOnly(rest.length === 0 || rest[0] === "show" && gitPlumbingOk(rest.slice(1)).ok);
		case "clean": {
			let dry = false;
			let ok = true;
			for (let k = 0; k < rest.length; k++) {
				const a = rest[k];
				if (a === "--") break;
				if (a === "--dry-run") dry = true;
				else if (a === "--quiet") {} else if (/^-[ndxXq]+$/.test(a)) dry ||= a.includes("n");
				else if (a.startsWith("-")) ok = false;
			}
			return listOnly(ok && dry);
		}
		case "config": {
			const scoped = (rest[0] === "--global" || rest[0] === "--local" ? rest.slice(1) : rest).filter((a) => a !== "--show-origin" && a !== "--show-scope");
			return listOnly(scoped.length === 1 && ["--list", "-l"].includes(scoped[0]) || scoped.length === 1 && GIT_CONFIG_KEY.test(scoped[0]) || scoped.length >= 2 && scoped.length <= 3 && [
				"--get",
				"--get-all",
				"--get-regexp"
			].includes(scoped[0]) && !scoped.slice(1).some((a) => a.startsWith("-")));
		}
		default: return {
			ok: false,
			detail: `git ${sub} is not on the read-only list`
		};
	}
}
const GIT_CONFIG_KEY = /^[A-Za-z][A-Za-z0-9-]*(?:\.[^\s=]+)?\.[A-Za-z][A-Za-z0-9-]*$/;
const VERSION_ONLY = new Set([
	"gcc",
	"clang",
	"docker",
	"kubectl",
	"cc",
	"c++",
	"g++",
	"gfortran",
	"clang++",
	"flang",
	"ld",
	"as",
	"nvcc",
	"nvc",
	"nvc++",
	"nvfortran",
	"icx",
	"icpx",
	"ifx"
]);
const VERSION_CONTAINED = new Set([
	"node",
	"npm",
	"pnpm",
	"yarn",
	"bun",
	"deno",
	"python",
	"python3",
	"go",
	"cargo",
	"rustc",
	"java",
	"javac",
	"dotnet",
	"ruby",
	"make",
	"cmake",
	"ninja",
	"mpirun",
	"mpiexec"
]);
const AWKS = new Set([
	"awk",
	"gawk",
	"mawk",
	"nawk"
]);
const SEDS = new Set(["sed", "gsed"]);
const NUMACTL_SHOW = new Set([
	"-H",
	"--hardware",
	"-s",
	"--show"
]);
const XARGS_NAMES_ONLY = new Set([
	"ls",
	"stat",
	"du",
	"wc",
	"file"
]);
const XARGS_FLAGS = new Set([
	"-0",
	"--null",
	"-r",
	"--no-run-if-empty",
	"-t",
	"--verbose"
]);
const XARGS_ARG = new Set([
	"-n",
	"--max-args",
	"-L",
	"--max-lines",
	"-P",
	"--max-procs",
	"-d",
	"--delimiter",
	"-s",
	"--max-chars"
]);
/** xargs [options] CMD ARGS: read-only when CMD only shows names, sizes, counts or types. */
function xargsReadOnly(args) {
	let i = 0;
	while (i < args.length && args[i].startsWith("-")) if (XARGS_FLAGS.has(args[i])) i++;
	else if (XARGS_ARG.has(args[i]) && i + 1 < args.length) i += 2;
	else return {
		ok: false,
		detail: `xargs ${args[i]} is not on the read-only list`
	};
	const cmd = args.slice(i);
	if (cmd.length === 0 || !XARGS_NAMES_ONLY.has(cmd[0])) return {
		ok: false,
		detail: "xargs runs a command that may show content"
	};
	if (cmd.some((a) => a.startsWith("--files0") || a === "--f")) return {
		ok: false,
		detail: "xargs wc --files0-from"
	};
	if ([
		"du",
		"wc",
		"file"
	].includes(cmd[0]) && !cmd.includes("--")) return {
		ok: false,
		detail: `xargs ${cmd[0]}: a name from its input may be an option (give -- before the names)`
	};
	const v = classifyArgv(cmd);
	return v.readOnly && !v.git && !v.gitImplicit ? { ok: true } : {
		ok: false,
		detail: `xargs ${cmd[0]}: not read-only`
	};
}
/**
* Read-only PDF inspection. Poppler's tools take single-dash word options
* (`-list`, `-f 3`), so they are matched word by word: pdfinfo prints
* metadata (-js prints the document's scripts as text, it runs none);
* pdfimages only with -list (without it, it writes every image); mutool show,
* info and pages print objects and page data (show -o writes a file; run
* executes JavaScript, draw/convert/clean/extract/... write files: not here).
* The operands are files they read (the path rules check them).
*/
function pdfReadOnly(cmd, args) {
	const words = (flags, vals) => ({
		flags: new Set(flags.split(" ")),
		vals: new Set(vals.split(" "))
	});
	const scan = (a, o) => {
		const pos = [];
		const seen = /* @__PURE__ */ new Set();
		for (let i = 0; i < a.length; i++) {
			const w = a[i];
			if (w.startsWith("-") && w !== "-") if (o.flags.has(w)) seen.add(w);
			else if (o.vals.has(w) && i + 1 < a.length) {
				seen.add(w);
				i++;
			} else return {
				ok: false,
				pos,
				seen
			};
			else pos.push(w);
		}
		return {
			ok: true,
			pos,
			seen
		};
	};
	const bad = {
		ok: false,
		detail: `${cmd}: not a read-only form`
	};
	if (cmd === "pdfinfo") {
		const r = scan(args, words("-box -meta -custom -js -struct -struct-text -url -isodates -rawdates -dests -listenc -v -h -help --help", "-f -l -enc -opw -upw"));
		return r.ok && r.pos.length <= 1 ? { ok: true } : bad;
	}
	if (cmd === "pdftotext") {
		const r = scan(args, words("-layout -raw -nodiag -htmlmeta -tsv -nopgbrk -bbox -bbox-layout -cropbox -q -v -h -help --help", "-f -l -r -x -y -W -H -fixed -enc -eol -colspacing -opw -upw"));
		return r.ok && r.pos.length === 2 && r.pos[1] === "-" && r.pos[0] !== "-" ? { ok: true } : bad;
	}
	if (cmd === "pdfimages") {
		const r = scan(args, words("-list -j -png -tiff -all -p -print-filenames -v -h -help", "-f -l -opw -upw"));
		return r.ok && r.seen.has("-list") && r.pos.length >= 1 && r.pos.length <= 2 ? { ok: true } : bad;
	}
	const [sub, ...rest] = args;
	const r = sub === "show" ? scan(rest, words("-e -b -g -r -L", "-p")) : sub === "info" ? scan(rest, words("-F -I -M -P -S -X -Z", "-p")) : sub === "pages" ? scan(rest, words("", "-p")) : null;
	return r?.ok && r.pos.length >= 1 ? { ok: true } : bad;
}
const PDF_READERS = new Set([
	"pdfinfo",
	"pdfimages",
	"mutool",
	"pdftotext"
]);
/**
* Wrappers that run one command: timeout, nice, stdbuf, and env with no option
* and no assignment. The wrapped command is classified as itself; how many
* words the wrapper takes, or null when this is not such a wrapper form.
*/
function wrapperWords(argv) {
	const [w, ...a] = argv;
	let i = 0;
	if (w === "timeout") {
		for (; i < a.length && a[i].startsWith("-"); i++) if (/^(?:-s|--signal|-k|--kill-after)$/.test(a[i])) i++;
		else if (!/^(?:--preserve-status|--foreground|-v|--verbose|--signal=\S+|--kill-after=\S+|-s\S+|-k\S+)$/.test(a[i])) return null;
		if (!/^\d+(?:\.\d+)?[smhd]?$/.test(a[i] ?? "")) return null;
		i++;
	} else if (w === "nice") {
		if (a[0] === "-n" || a[0] === "--adjustment") i = /^-?\d+$/.test(a[1] ?? "") ? 2 : -1;
		else if (/^(?:-n-?\d+|-\d+|--adjustment=-?\d+)$/.test(a[0] ?? "")) i = 1;
		if (i < 0) return null;
	} else if (w === "stdbuf") {
		for (; i < a.length && a[i].startsWith("-"); i++) if (/^(?:-[ioe]|--input|--output|--error)$/.test(a[i])) i++;
		else if (!/^(?:-[ioe]\S+|--(?:input|output|error)=\S+)$/.test(a[i])) return null;
	} else if (w === "env") {
		if (a.length === 0 || a[0].startsWith("-") || /^[A-Za-z_][A-Za-z0-9_]*=/.test(a[0])) return null;
	} else return null;
	return i < a.length ? i + 1 : null;
}
const XARGS_LISTED_READERS = new Set([
	"grep",
	"wc",
	"head",
	"tail",
	"file",
	"stat",
	"ls",
	"du"
]);
/** `xargs -0 [opts] CMD ARGS` where CMD reads the files it is given and the rest is read-only. */
function xargsListedReadOnly(argv) {
	const args = argv.slice(1);
	let i = 0;
	while (i < args.length && args[i].startsWith("-")) if (XARGS_FLAGS.has(args[i])) i++;
	else if (XARGS_ARG.has(args[i]) && args[i] !== "-d" && args[i] !== "--delimiter" && i + 1 < args.length) i += 2;
	else return false;
	const cmd = args.slice(i);
	if (!XARGS_LISTED_READERS.has(cmd[0] ?? "")) return false;
	if (cmd.some((a) => a.startsWith("--files0"))) return false;
	const v = classifyArgv(cmd);
	return v.readOnly && !v.git && !v.gitImplicit;
}
/** Is one simple command (its words, quotes removed) on the strict read-only allowlist? */
/**
* bash's printf, test, [, jobs and wait (round 8): each runs a command where it seems only to print or
* test. `jobs -x CMD` runs CMD; bash evaluates an array subscript in a variable name as an
* arithmetic expression, command substitutions and all (`test -v 'a[$(cmd)]'`, `printf -v
* 'b[$(cmd)]'`, an operand of -eq). Read-only only with no such option and no word holding a
* subscript, a command substitution or a backquote.
*/
function builtinReadOnly(cmd, args) {
	if (args.some((a) => /\$\(|`|[A-Za-z_][A-Za-z0-9_]*\[/.test(a))) return {
		ok: false,
		detail: `${cmd}: a word bash may evaluate (a subscript or a command substitution)`
	};
	if (cmd === "jobs") return args.every((a) => /^-[lnprs]+$/.test(a) || /^%[A-Za-z0-9+-]*$/.test(a)) ? { ok: true } : {
		ok: false,
		detail: "jobs: only listing (jobs -x runs a command)"
	};
	if (cmd === "wait" && args.some((a) => /^-[a-z]*p/.test(a))) return {
		ok: false,
		detail: "wait -p assigns a variable (its name is evaluated)"
	};
	if (cmd === "printf" && args.some((a) => a.startsWith("-v"))) return {
		ok: false,
		detail: "printf -v assigns a variable (its name is evaluated)"
	};
	if ((cmd === "test" || cmd === "[") && args.some((a) => a === "-v" || a === "-R")) return {
		ok: false,
		detail: `${cmd} -v / -R evaluates a variable name`
	};
	return { ok: true };
}
function classifyArgv(argv) {
	if (argv.length === 0) return {
		readOnly: false,
		code: "no-command"
	};
	const [cmd, ...args] = argv;
	if (cmd.includes("/")) return {
		readOnly: false,
		code: "command-not-allowlisted",
		detail: cmd
	};
	const wrapped = wrapperWords(argv);
	if (wrapped !== null) {
		const innerProg = argv[wrapped];
		if ([
			"git",
			"gh",
			"find",
			"xargs"
		].includes(innerProg)) return {
			readOnly: false,
			code: "argument-not-read-only",
			detail: `${cmd} ${innerProg}`
		};
		const v = classifyArgv(argv.slice(wrapped));
		return v.readOnly ? {
			...v,
			argv,
			inner: wrapped + (v.inner ?? 0)
		} : v;
	}
	let result;
	let gitImplicit = null;
	if (VERSION_ONLY.has(cmd)) result = args.length === 1 && args[0] === "--version" && !loadsProjectCode(cmd) ? { ok: true } : {
		ok: false,
		detail: `${cmd}: only --version`
	};
	else if (VERSION_CONTAINED.has(cmd)) result = {
		ok: false,
		detail: `${cmd} loads the project's code or configuration: it runs contained`
	};
	else if (cmd === "printf" || cmd === "test" || cmd === "[" || cmd === "jobs" || cmd === "wait") result = builtinReadOnly(cmd, args);
	else if (cmd === "env") result = args.length === 0 ? { ok: true } : {
		ok: false,
		detail: "env with arguments runs a program"
	};
	else if (cmd === "command") result = (args[0] === "-v" || args[0] === "-V") && args.length >= 2 && !args.slice(1).some((a) => a.startsWith("-")) ? { ok: true } : {
		ok: false,
		detail: "only command -v NAME"
	};
	else if (cmd === "xargs") result = xargsReadOnly(args);
	else if (AWKS.has(cmd)) result = awkReadOnly(args);
	else if (SEDS.has(cmd)) result = sedReadOnly(args);
	else if (PDF_READERS.has(cmd)) result = pdfReadOnly(cmd, args);
	else if (cmd === "nvidia-smi") result = nvidiaSmiReadOnly(args);
	else if (cmd === "perf") result = perfReadOnly(args);
	else if (BINARY_READERS.has(cmd)) result = binaryReaderReadOnly(cmd, args);
	else if (MPI_WRAPPERS.has(cmd)) result = mpiWrapperReadOnly(args);
	else if (cmd === "gh") {
		const g = ghReadOnly(args);
		result = g.ok ? { ok: true } : g;
		if (g.ok && g.repoScoped) gitImplicit = {
			sub: "remote",
			args: ["-v"],
			global: ["--no-pager"]
		};
	} else if (cmd === "numactl") result = args.length === 1 && NUMACTL_SHOW.has(args[0]) ? { ok: true } : {
		ok: false,
		detail: "numactl: only --hardware or --show"
	};
	else if (!Object.hasOwn(COMMANDS, cmd)) return {
		readOnly: false,
		code: "command-not-allowlisted",
		detail: cmd
	};
	else {
		const s = COMMANDS[cmd];
		if (s === "any") result = { ok: true };
		else if (s === "set") result = args.length > 0 && args.every((a, i) => /^[-+][euxo]+$/.test(a) || /^[-+][a-z]*o$/.test(args[i - 1] ?? "") && [
			"pipefail",
			"errexit",
			"nounset",
			"xtrace"
		].includes(a)) ? { ok: true } : {
			ok: false,
			detail: "set: only -e, -u, -x and -o pipefail/errexit/nounset/xtrace"
		};
		else if (s === "find") result = findReadOnly(args);
		else if (s === "git") result = gitReadOnly(args);
		else if (cmd === "jq") result = jqReadOnly(args);
		else {
			const r = parseOptions(args, s);
			result = r.ok && s.check && !s.check(r) ? {
				ok: false,
				detail: `${cmd}: operand not allowed`
			} : r.ok ? { ok: true } : r;
		}
	}
	if (!result.ok) return {
		readOnly: false,
		code: "argument-not-read-only",
		detail: result.detail ?? cmd
	};
	return {
		readOnly: true,
		argv,
		...result.git ? { git: result.git } : {},
		...gitImplicit ? { gitImplicit } : {}
	};
}
/** Is a POSIX shell command (one simple command) on the strict read-only allowlist? */
function classifyShellCommand(command) {
	const parsed = splitSimpleCommand(command);
	if (!parsed.ok) return {
		readOnly: false,
		code: parsed.code,
		...parsed.detail ? { detail: parsed.detail } : {}
	};
	return classifyArgv(parsed.argv);
}
/** A simple command as the shell runs it: assignments, words and redirections, joined by blanks. */
function segmentOf(c) {
	return [
		...c.assigns.map((a) => `${a.name}=${a.value}`),
		...c.argv,
		...c.redirects.map((r) => r.text)
	].join(" ").slice(0, 400);
}
/**
* Is a POSIX command line read-only? It is when it parses (./shell-compound.ts:
* lists, pipelines, harmless redirections, the known expansions, `cd`) and
* every simple command in it is on the strict allowlist with no variable
* assignment in front (an assignment can change what an allowlisted program
* runs, such as GIT_EXTERNAL_DIFF or PAGER).
*/
function classifyCompound(command, ctx) {
	const p = parseCompound(command, ctx, { fileRedirects: true });
	if (!p.ok) return {
		readOnly: false,
		code: p.code,
		...p.detail ? { detail: p.detail } : {}
	};
	const gits = [];
	const host = ctx.readOnlyArgv ?? [];
	for (const c of p.commands) {
		const segment = segmentOf(c);
		if (c.writes?.length) return {
			readOnly: false,
			code: "redirect",
			commands: p.commands,
			segment
		};
		if (c.argv[0] === "cd") continue;
		if (c.assigns.length) return {
			readOnly: false,
			code: "env-assignment",
			commands: p.commands,
			segment
		};
		if (!c.unknownArgs && !c.globbed?.some(Boolean) && matchesHostForms(host, c.argv, {
			cwd: c.cwd,
			projectDir: ctx.projectDir ?? null
		})) continue;
		if (c.xargsListed && xargsListedReadOnly(c.argv)) continue;
		if (c.exports?.length && c.argv[0] === "export") continue;
		const v = classifyArgv(c.argv[0]?.includes("/") && ctx.trustedProgram?.(c.argv[0], c.cwd) ? [path.basename(c.argv[0]), ...c.argv.slice(1)] : c.argv);
		if (!v.readOnly) return {
			readOnly: false,
			code: v.code,
			...v.detail ? { detail: v.detail } : {},
			commands: p.commands,
			segment
		};
		if (v.git) {
			const g = v.git;
			const argv = c.argv.slice(v.inner ?? 0);
			let at = 1;
			while (at < argv.length && argv[at].startsWith("-")) at += argv[at] === "-C" ? 2 : 1;
			for (const d of c.cwds) gits.push({
				cwd: g.cdirs.reduce((acc, x) => path.resolve(acc, x), d),
				sub: g.sub,
				args: argv.slice(at + 1),
				global: argv.slice(1, at)
			});
		}
		if (v.gitImplicit) for (const d of c.cwds) gits.push({
			cwd: d,
			...v.gitImplicit
		});
	}
	return {
		readOnly: true,
		commands: p.commands,
		gits
	};
}
const PS_REFUSED = /[|&;<>()$`@{}[\]\n\r#]/;
const PS_COMMANDS = new Set([
	"get-childitem",
	"gci",
	"dir",
	"ls",
	"get-content",
	"gc",
	"cat",
	"type",
	"get-location",
	"pwd",
	"gl",
	"get-item",
	"gi",
	"test-path",
	"select-string",
	"sls",
	"get-filehash",
	"resolve-path",
	"get-date"
]);
/** Is a PowerShell command one of the read-only cmdlets, as one simple command? */
function classifyPowerShellCommand(command) {
	if (typeof command !== "string" || command.trim() === "") return {
		readOnly: false,
		code: "no-command"
	};
	if (command.length > 4096) return {
		readOnly: false,
		code: "command-too-long"
	};
	if (PS_REFUSED.test(command)) return {
		readOnly: false,
		code: "shell-metacharacter"
	};
	const argv = command.trim().split(/\s+/);
	const cmd = argv[0].replace(/^['"]|['"]$/g, "").toLowerCase();
	if (!PS_COMMANDS.has(cmd)) return {
		readOnly: false,
		code: "command-not-allowlisted",
		detail: argv[0]
	};
	return {
		readOnly: true,
		argv
	};
}
/**
* The kit's default ShellClassifier: the strict allowlist above for POSIX
* shells and PowerShell. A command it does not accept is not refused; it is
* irreversible, so it waits for a person.
*/
const strictShellClassifier = { classify(command, dialect, ctx) {
	if (dialect === "powershell") {
		const v = classifyPowerShellCommand(command);
		return v.readOnly ? { readOnly: true } : v;
	}
	if (ctx) {
		const v = classifyCompound(command, ctx);
		if (!v.readOnly) return {
			readOnly: false,
			code: v.code,
			...v.detail ? { detail: v.detail } : {},
			...v.segment ? { segment: v.segment } : {}
		};
		return {
			readOnly: true,
			commands: v.commands,
			gits: v.gits,
			...v.gits.length ? { git: { cdirs: [] } } : {}
		};
	}
	const v = classifyShellCommand(command);
	if (!v.readOnly) return v;
	return v.git || v.gitImplicit ? {
		readOnly: true,
		git: { cdirs: v.git?.cdirs ?? [] }
	} : { readOnly: true };
} };
//#endregion
//#region src/enclawed/adapter/file-integrity.ts
/**
* Reason codes: a changed file followed or loaded in a way containment does not cover (asked), code
* from a changed file run outside containment (asked), and the former commit-acceptance code (no
* longer produced: a commit accepts nothing; kept so adapters that name it still compile).
*/
const FILE_CHANGED_CODE = "file-changed-outside-agent";
const FILE_CHANGED_EXEC_CODE = "file-changed-outside-agent-exec";
const GIT_COMMIT_ACCEPTS_CODE = "git-commit-accepts-changes";
const MAX_FILES = 5e4;
const MAX_BYTES = 1024 * 1024 * 1024;
const MAX_UNCOVERED = 2e3;
const MAX_EVENTS = 500;
const CHUNK = 1024 * 1024;
const RACY_MS = 2e3;
const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0;
/**
* Whether a relative path is in scope: everything but a version-control
* object store. In a `.git` directory (at any depth) only `config` and
* `hooks/` are kept; in `.hg` only `hgrc`; `.svn` and `.bzr` are left out.
*/
function inIntegrityScope(rel) {
	const parts = rel.split("/");
	for (let i = 0; i < parts.length; i++) {
		const seg = parts[i];
		const rest = parts.slice(i + 1);
		if (seg === ".git" && rest.length > 0) return rest[0] === "config" && rest.length === 1 || rest[0] === "hooks";
		if (seg === ".hg" && rest.length > 0) return rest[0] === "hgrc" && rest.length === 1;
		if (seg === ".svn" || seg === ".bzr") return false;
	}
	return true;
}
const ELF = [
	127,
	69,
	76,
	70
];
const MACHO = [
	[
		207,
		250,
		237,
		254
	],
	[
		206,
		250,
		237,
		254
	],
	[
		254,
		237,
		250,
		206
	],
	[
		254,
		237,
		250,
		207
	],
	[
		202,
		254,
		186,
		190
	]
];
const WASM = [
	0,
	97,
	115,
	109
];
function runnableHead(b) {
	const starts = (m) => m.every((x, i) => b[i] === x);
	return b[0] === 35 && b[1] === 33 || starts(ELF) || starts(WASM) || MACHO.some(starts);
}
function statKey(st) {
	return `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}:${st.mode}`;
}
/**
* A file recorded by its identity only (device, inode, size, times, mode), its
* content not read: what the record keeps past its byte bound. Any later change
* to the file changes its identity, so it is still found; its content is never
* kept (nothing to put back but what git or history holds).
*/
const IDENTITY_PREFIX = "identity:";
function identityEntry(abs) {
	const st = fs.lstatSync(abs, { bigint: true });
	if (!st.isFile()) return entryOf(abs, null);
	let head = null;
	try {
		const fd = fs.openSync(abs, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
		try {
			const b = Buffer.alloc(4);
			const n = fs.readSync(fd, b, 0, 4, 0);
			head = b.subarray(0, n);
		} finally {
			fs.closeSync(fd);
		}
	} catch {
		head = null;
	}
	const key = statKey(st);
	return {
		kind: "file",
		sha256: `${IDENTITY_PREFIX}${key}`,
		size: Number(st.size),
		lines: 0,
		exec: (Number(st.mode) & 73) !== 0,
		runnable: head !== null && runnableHead(head),
		stat: key
	};
}
/** lstat errors that mean the name names nothing. */
const ABSENT_CODES = new Set(["ENOENT", "ENOTDIR"]);
/**
* ENAMETOOLONG names nothing only when one of the path's names is longer than any
* filesystem allows (255 bytes): a shell word `echo <5000 characters> > out`. A whole path
* past PATH_MAX can still be a real file (reached by relative steps), so it is not absent.
*/
function absentByName(err, p) {
	const code = err?.code ?? "";
	return ABSENT_CODES.has(code) || code === "ENAMETOOLONG" && p.split(path.sep).some((n) => Buffer.byteLength(n) > 255);
}
/** The entry for one path now (lstat: a link is recorded, never followed); null when absent or a directory. */
function entryOf(abs, prior) {
	let st;
	try {
		st = fs.lstatSync(abs, { bigint: true });
	} catch (err) {
		if (absentByName(err, abs)) return null;
		throw err;
	}
	if (st.isSymbolicLink()) return {
		kind: "link",
		target: fs.readlinkSync(abs)
	};
	if (st.isDirectory()) return null;
	if (!st.isFile()) return { kind: "special" };
	const key = statKey(st);
	if (prior?.kind === "file" && prior.stat === key) return prior;
	const h = createHash("sha256");
	const fd = fs.openSync(abs, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
	let size = 0;
	let lines = 0;
	let head = null;
	try {
		const buf = Buffer.allocUnsafe(CHUNK);
		for (;;) {
			const n = fs.readSync(fd, buf, 0, CHUNK, null);
			if (n <= 0) break;
			const chunk = buf.subarray(0, n);
			head ??= Buffer.from(chunk.subarray(0, 4));
			h.update(chunk);
			size += n;
			for (let i = chunk.indexOf(10); i !== -1; i = chunk.indexOf(10, i + 1)) lines++;
		}
	} finally {
		fs.closeSync(fd);
	}
	const racy = Date.now() - Number(st.ctimeNs / 1000000n) < RACY_MS;
	return {
		kind: "file",
		sha256: h.digest("hex"),
		size,
		lines,
		exec: (Number(st.mode) & 73) !== 0,
		runnable: head !== null && runnableHead(head),
		stat: racy ? `racy:${key}` : key
	};
}
/**
* A bounded, deterministic snapshot of a project: breadth first, names in
* code-unit order, so the same tree always covers the same paths. Over a
* bound, the rest is listed as not covered.
*/
function snapshotProject(root, o = {}) {
	const maxFiles = Math.min(o.maxFiles ?? MAX_FILES, MAX_FILES);
	const maxBytes = Math.min(o.maxBytes ?? MAX_BYTES, MAX_BYTES);
	const excluded = new Set((o.exclude ?? []).map((e) => e.replace(/\\/g, "/").replace(/\/+$/, "")));
	const files = {};
	const uncovered = [...excluded].toSorted(cmp);
	let incomplete = null;
	let count = 0;
	let bytes = 0;
	const queue = o.under ? [] : [""];
	const stopAt = (rest, why) => {
		incomplete ??= why;
		uncovered.push(...rest);
	};
	for (const r of o.under ?? []) {
		if (!inIntegrityScope(r) || [...excluded].some((x) => r === x || r.startsWith(`${x}/`))) continue;
		let st;
		try {
			st = fs.lstatSync(path.join(root, r));
		} catch (err) {
			if (!absentByName(err, path.join(root, r))) stopAt([r], "unreadable");
			continue;
		}
		if (st.isDirectory()) {
			queue.push(r);
			continue;
		}
		try {
			const e = entryOf(path.join(root, r), o.prior?.[r] ?? null);
			if (e) {
				files[r] = e;
				count++;
				bytes += e.kind === "file" ? e.size : 0;
			}
		} catch {
			stopAt([r], "unreadable");
		}
	}
	while (queue.length) {
		const dir = queue.shift();
		let names;
		try {
			names = fs.readdirSync(path.join(root, dir)).toSorted(cmp);
		} catch {
			stopAt([dir], "unreadable");
			continue;
		}
		for (let i = 0; i < names.length; i++) {
			const rel = dir ? `${dir}/${names[i]}` : names[i];
			if (!inIntegrityScope(rel) || excluded.has(rel)) continue;
			if (incomplete === "too-many-files" || incomplete === "too-many-bytes") {
				uncovered.push(rel);
				continue;
			}
			const abs = path.join(root, rel);
			let st;
			try {
				st = fs.lstatSync(abs);
			} catch {
				stopAt([rel], "unreadable");
				continue;
			}
			if (st.isDirectory()) {
				queue.push(rel);
				continue;
			}
			if (count >= maxFiles) {
				stopAt(names.slice(i).map((n) => dir ? `${dir}/${n}` : n), "too-many-files");
				uncovered.push(...queue.splice(0));
				break;
			}
			if (bytes + (st.isFile() ? st.size : 0) > maxBytes) {
				try {
					const prior = o.prior?.[rel] ?? null;
					const e = prior?.kind === "file" && prior.stat === statKey(fs.lstatSync(abs, { bigint: true })) ? prior : identityEntry(abs);
					if (e) {
						files[rel] = e;
						count++;
					}
				} catch {
					stopAt([rel], "unreadable");
				}
				continue;
			}
			try {
				const e = entryOf(abs, o.prior?.[rel] ?? null);
				if (e) {
					files[rel] = e;
					count++;
					bytes += e.kind === "file" ? e.size : 0;
				}
			} catch {
				stopAt([rel], "unreadable");
			}
		}
	}
	const unc = [...new Set(uncovered)].filter((u) => inIntegrityScope(u)).toSorted(cmp);
	return {
		root,
		files,
		uncovered: unc.length > MAX_UNCOVERED ? [""] : unc,
		incomplete
	};
}
const MAX_LATE_VISITS = 4e5;
const MAX_LATE_BYTES = 16 * 1024 * 1024 * 1024;
/**
* What a checked action that may write changed in the part of the project a
* bounded walk did not cover (`snap.uncovered`): every file or link there whose
* change time is not before `since` (the action's start, less the clock slack),
* with its entry. Only metadata is read for the rest; a file is digested only
* when it changed then. Over a bound the rest stays not covered (fail closed:
* decided at its next use as before). A build's large outputs (session
* 7b2243a5: build-cpu/lib/libopenmc.so after an approved `cmake --build`) lie
* past the snapshot's byte bound; without this they stayed "not covered by the
* recorded state", so every later line that ran them asked.
*/
function lateWrites(root, snap, since, exclude = []) {
	const out = {};
	if (snap.uncovered.length === 0) return out;
	const excluded = new Set(exclude.map((e) => e.replace(/\\/g, "/").replace(/\/+$/, "")));
	const skip = (rel) => !inIntegrityScope(rel) || [...excluded].some((x) => rel === x || rel.startsWith(`${x}/`));
	let visits = 0;
	let bytes = 0;
	const queue = snap.uncovered.includes("") ? [""] : [...snap.uncovered];
	while (queue.length) {
		const rel = queue.shift();
		if (rel !== "" && skip(rel)) continue;
		if (++visits > MAX_LATE_VISITS) return out;
		const abs = rel === "" ? root : path.join(root, rel);
		let st;
		try {
			st = fs.lstatSync(abs, { bigint: true });
		} catch {
			continue;
		}
		if (st.isDirectory()) {
			let names;
			try {
				names = fs.readdirSync(abs).toSorted(cmp);
			} catch {
				continue;
			}
			for (const n of names) queue.push(rel === "" ? n : `${rel}/${n}`);
			continue;
		}
		if (Object.hasOwn(snap.files, rel)) continue;
		if (Number(st.ctimeNs / 1000000n) < since - CLOCK_SLACK_MS) continue;
		if (st.isFile() && bytes + Number(st.size) > MAX_LATE_BYTES) return out;
		try {
			const e = entryOf(abs, null);
			if (e) {
				out[rel] = e;
				bytes += e.kind === "file" ? e.size : 0;
			}
		} catch {}
	}
	return out;
}
function coveredBy(uncovered, rel) {
	return !uncovered.some((u) => u === "" || rel === u || rel.startsWith(`${u}/`));
}
/** Same content: digest and executable bit for a file, target for a link. */
function sameEntry(a, b) {
	if (!a || !b) return a === b;
	if (a.kind === "file" && b.kind === "file") return a.sha256 === b.sha256 && a.exec === b.exec;
	if (a.kind === "link" && b.kind === "link") return a.target === b.target;
	return a.kind === b.kind;
}
/** A trace in memory (tests, a ledger without a file). */
function memoryTraceSink() {
	const all = [];
	return {
		append: (r) => void all.push(r),
		read: () => [...all]
	};
}
/** A trace in a JSON-lines file (mode 0600), one record per line; a torn last line is skipped. */
function fileTraceSink(file) {
	return {
		append(r) {
			fs.mkdirSync(path.dirname(file), {
				recursive: true,
				mode: 448
			});
			fs.appendFileSync(file, `${JSON.stringify(r)}\n`, { mode: 384 });
		},
		read() {
			let text = "";
			try {
				text = fs.readFileSync(file, "utf8");
			} catch {
				return [];
			}
			const out = [];
			for (const line of text.split("\n")) {
				if (!line) continue;
				try {
					const r = JSON.parse(line);
					if (r?.v === 1 && typeof r.path === "string") out.push(r);
				} catch {}
			}
			return out;
		}
	};
}
/** The trace summed per path, executables and build files first, then by path. */
function touchedFiles(records) {
	const by = /* @__PURE__ */ new Map();
	for (const r of records) {
		const t = by.get(r.path);
		by.set(r.path, {
			path: r.path,
			ops: [...t?.ops ?? [], r.op],
			first: t?.first ?? r.at,
			last: r.at,
			callIds: [...new Set([...t?.callIds ?? [], ...r.callId ? [r.callId] : []])],
			now: r.after,
			executable: r.executable ?? t?.executable ?? null,
			buildFile: r.buildFile || Boolean(t?.buildFile)
		});
	}
	const rank = (t) => t.executable || t.buildFile ? 0 : 1;
	return [...by.values()].toSorted((a, b) => rank(a) - rank(b) || cmp(a.path, b.path));
}
function traceSide(e) {
	if (!e) return null;
	return e.kind === "file" ? {
		kind: "file",
		sha256: e.sha256,
		size: e.size,
		exec: e.exec
	} : e.kind === "link" ? {
		kind: "link",
		target: e.target
	} : { kind: "special" };
}
function traceOp(before, after) {
	if (!after) return "delete";
	if (after.kind === "link") return "link";
	if (!before) return "create";
	if (before.kind === "file" && after.kind === "file" && before.sha256 === after.sha256) return before.exec !== after.exec ? "mode" : "write";
	return "write";
}
/** The record is held by another process and the caller asked not to wait (an event loop that must not stall). */
var LedgerBusyError = class extends Error {
	constructor(file) {
		super(`the file-integrity record ${file} is held by another process`);
		this.code = "ledger-busy";
		this.name = "LedgerBusyError";
	}
};
const RECORDS = new Set([
	"files",
	"uncovered",
	"changed",
	"approvals",
	"asked",
	"actions",
	"ended",
	"kept",
	"agent",
	"events"
]);
/**
* The record, with every change to it or to one of its maps noted (so an
* unchanged record is not written). Nested values are changed only by
* replacing them in their map (or through log, which marks it too).
*/
function tracked(s, mark) {
	const wrapped = /* @__PURE__ */ new Map();
	const watch = (o) => new Proxy(o, {
		set(t, k, v) {
			mark();
			return Reflect.set(t, k, v);
		},
		deleteProperty(t, k) {
			mark();
			return Reflect.deleteProperty(t, k);
		}
	});
	return new Proxy(s, {
		get(t, k, r) {
			const v = Reflect.get(t, k, r);
			if (typeof k !== "string" || !RECORDS.has(k) || !v || typeof v !== "object") return v;
			let w = wrapped.get(k);
			if (!w || w.target !== v) {
				w = {
					target: v,
					proxy: watch(v)
				};
				wrapped.set(k, w);
			}
			return w.proxy;
		},
		set(t, k, v) {
			mark();
			return Reflect.set(t, k, v);
		},
		deleteProperty(t, k) {
			mark();
			return Reflect.deleteProperty(t, k);
		}
	});
}
/** Bound of the record of paths the agent changed (internal). */
const MAX_AGENT_PATHS = 5e4;
const empty = (root) => ({
	v: 1,
	root,
	recordedAt: null,
	files: {},
	uncovered: [""],
	changed: {},
	approvals: {},
	asked: {},
	actions: {},
	kept: {},
	agent: {},
	events: []
});
function shortSha(e) {
	return e?.kind === "file" ? e.sha256.slice(0, 16) : e?.kind === "link" ? "link" : e ? e.kind : "absent";
}
const byIdentity = (e) => e?.kind === "file" && e.sha256.startsWith("identity:");
/** Two file entries of which exactly one is recorded by identity. */
function representationDiffers(a, b) {
	return a?.kind === "file" && b?.kind === "file" && byIdentity(a) !== byIdentity(b);
}
/** The change in plain words: digests, sizes, line counts (no content). */
function changeSummary(c) {
	const b = c.before;
	const a = c.after;
	const parts = [`sha256 ${shortSha(b)} -> ${shortSha(a)}`];
	if (b?.kind === "file" || a?.kind === "file") {
		const bs = b?.kind === "file" ? b.size : 0;
		const as = a?.kind === "file" ? a.size : 0;
		const bl = b?.kind === "file" ? b.lines : 0;
		const al = a?.kind === "file" ? a.lines : 0;
		parts.push(`${bs} -> ${as} bytes`);
		if (!byIdentity(b) && !byIdentity(a)) parts.push(`${bl} -> ${al} lines (at least ${Math.max(0, al - bl)} added, ${Math.max(0, bl - al)} removed)`);
		if (b?.kind === "file" && a?.kind === "file" && b.exec !== a.exec) parts.push(a.exec ? "made executable" : "no longer executable");
	}
	if (b?.kind === "link" || a?.kind === "link") parts.push(`link target ${b?.kind === "link" ? JSON.stringify(b.target) : "none"} -> ${a?.kind === "link" ? JSON.stringify(a.target) : "none"}`);
	if (!b && c.covered) parts.push("created");
	if (!a) parts.push("deleted");
	if (!c.covered) parts.push("not covered by the recorded state");
	return parts.join(", ");
}
/**
* The record of a project's files at the last audited state, the changes
* nobody's checked action made, and the approvals a person gave. Every
* method reads the current record (several processes share one file); the
* ones that change it hold the ledger's lock.
*/
var FileIntegrityLedger = class {
	constructor(root, backend, o = {}) {
		this.repoCache = void 0;
		this.batch = null;
		this.traceBatch = null;
		this.trace = o.trace ?? null;
		this.root = path.resolve(root);
		this.backend = backend;
		this.audit = o.audit ?? null;
		this.now = o.now ?? Date.now;
		this.own = o.own ? path.resolve(o.own) : null;
		this.store = o.store ?? null;
		this.useGit = o.git !== false;
		const ownDir = this.own ? path.relative(this.root, path.dirname(this.own)) : null;
		this.snapOpts = ownDir !== null && !ownDir.startsWith("..") && !path.isAbsolute(ownDir) ? {
			...o.snapshot,
			exclude: [...o.snapshot?.exclude ?? [], ownDir === "" ? path.basename(this.own) : ownDir.split(path.sep).join("/")]
		} : o.snapshot ?? {};
	}
	/** The current record (a copy). Throws when the record is unreadable or for another project. */
	state() {
		return this.loaded(false);
	}
	peek() {
		return this.loaded(true);
	}
	loaded(shared) {
		const s = this.backend.load({ shared });
		if (s && s.root !== this.root) throw new Error(`the file-integrity record is for ${s.root}, not ${this.root}`);
		return s ?? empty(this.root);
	}
	/** The path relative to the project ("/"-separated), or null outside it. */
	relOf(p) {
		const abs = path.resolve(this.root, p);
		const rel = path.relative(this.root, abs);
		if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) return null;
		const r = rel.split(path.sep).join("/");
		return inIntegrityScope(r) ? r : null;
	}
	snapshot(prior) {
		return snapshotProject(this.root, {
			...this.snapOpts,
			prior: prior ?? null
		});
	}
	mutate(fn, o = {}) {
		const pending = [];
		const out = this.backend.locked(() => {
			const raw = this.loaded(true);
			let dirty = false;
			const s = tracked(raw, () => {
				dirty = true;
			});
			try {
				s.kept ??= {};
				s.agent ??= {};
				const log = (e) => {
					const ev = {
						...e,
						at: this.now()
					};
					s.events.push(ev);
					pending.push(ev);
				};
				const k = {
					git: false,
					want: /* @__PURE__ */ new Map(),
					dropped: /* @__PURE__ */ new Set()
				};
				this.batch = k;
				const traced = [];
				this.traceBatch = traced;
				let r;
				try {
					r = fn(s, log, k);
				} finally {
					this.batch = null;
					this.traceBatch = null;
				}
				this.flushKeep(s, k);
				if (s.events.length > MAX_EVENTS) s.events.splice(0, s.events.length - MAX_EVENTS);
				if (dirty) this.backend.save(raw);
				for (const t of traced) this.trace?.append(t);
				return r;
			} catch (err) {
				this.backend.invalidate?.();
				throw err;
			}
		}, o.wait !== false);
		for (const e of pending) try {
			Promise.resolve(this.audit?.(e)).catch(() => {});
		} catch {}
		return out;
	}
	/** The git repository holding the project (looked up once), or null. */
	repo() {
		if (this.repoCache === void 0) this.repoCache = this.useGit ? gitRepoOf(this.root) : null;
		return this.repoCache;
	}
	/** The path's recorded content becomes `e` (kept when the change is saved). */
	keep(rel, e) {
		this.batch?.want.set(rel, e);
	}
	/**
	* The agent changed this path (a gated write, its checked command). A build
	* file is flagged (a "build-file" event): the commit's question names it.
	*/
	noteAgent(s, rel, log, t) {
		if (t && this.trace) {
			const abs = path.join(this.root, rel);
			const runnable = (e) => e?.kind === "file" ? e.exec ? "exec-bit" : e.runnable ? "shebang" : null : null;
			(this.traceBatch ?? []).push({
				v: 1,
				at: this.now(),
				path: rel,
				op: traceOp(t.before, t.after),
				callId: t.callId,
				via: t.via,
				before: traceSide(t.before),
				after: traceSide(t.after),
				executable: runnable(t.before) ?? runnable(t.after) ?? executableKindOfPath(abs, this.root),
				buildFile: isBuildFilePath(rel),
				...t.session ? { session: t.session } : {},
				...t.contained ? { contained: true } : {},
				...t.approved ? { approved: true } : {}
			});
		}
		const a = s.agent ??= {};
		const fresh = !Object.hasOwn(a, rel);
		if (!fresh || Object.keys(a).length < MAX_AGENT_PATHS) a[rel] = this.now();
		if (fresh && isBuildFilePath(rel)) log?.({
			type: "build-file",
			paths: [rel],
			detail: "build file changed by the agent: review it before a build outside Enclawed (the commit's question names it)"
		});
	}
	flushKeep(s, k) {
		const kept = s.kept ??= {};
		const store = this.store;
		countCopies(s);
		const todo = [];
		for (const [rel, e] of k.want) {
			const old = kept[rel];
			if (e?.kind !== "file" || s.changed[rel] || e.sha256.startsWith("identity:")) {
				if (!s.changed[rel]) setKept(s, rel, null, k);
				continue;
			}
			if (old && old.sha256 === e.sha256 && (old.at === "git" || store?.has(old.sha256))) continue;
			setKept(s, rel, null, k);
			if (store && e.size <= 67108864) todo.push([rel, e]);
		}
		if (store && todo.length) {
			const repo = this.repo();
			const head = repo && k.git ? gitHeadOf(repo) : null;
			const tree = repo && head ? gitTreeOf(repo, head) : null;
			const copies = [];
			for (const [rel, e] of todo) {
				const t = repo && tree ? topRelOf(repo, this.root, rel) : null;
				const blob = t ? tree?.get(t) : void 0;
				if (blob && head) {
					const data = readPlainFile(path.join(this.root, rel), MAX_KEPT_FILE_BYTES);
					if (data && sha256Of(data) === e.sha256 && gitBlobId(data, blob.length) === blob) {
						setKept(s, rel, {
							sha256: e.sha256,
							size: e.size,
							at: "git",
							blob,
							commit: head
						}, k);
						continue;
					}
				}
				if (store.has(e.sha256)) {
					setKept(s, rel, {
						sha256: e.sha256,
						size: e.size,
						at: "copy"
					}, k);
					continue;
				}
				copies.push([rel, e]);
			}
			if (copies.length) {
				const tops = repo ? copies.map(([rel]) => topRelOf(repo, this.root, rel)) : [];
				const ignored = repo ? gitIgnoredOf(repo, tops.filter((t) => t !== null)) : /* @__PURE__ */ new Set();
				copies.forEach(([rel, e], i) => {
					const t = tops[i];
					if (t && ignored.has(t) || (s.copyBytes ?? 0) + onDisk(e.size) > 536870912) return;
					const data = readPlainFile(path.join(this.root, rel), MAX_KEPT_FILE_BYTES);
					if (!data || sha256Of(data) !== e.sha256 || !store.put(e.sha256, data)) return;
					setKept(s, rel, {
						sha256: e.sha256,
						size: e.size,
						at: "copy"
					}, k);
				});
			}
		}
		if (store) {
			for (const sha of k.dropped) if (!s.copies?.[sha]) store.remove(sha);
		}
	}
	verify(s, rel, source, log, current) {
		const prior = s.files[rel] ?? null;
		const ch = s.changed[rel] ?? null;
		let cur = current === void 0 ? entryOf(path.join(this.root, rel), prior) : current;
		const ref = prior ?? ch?.before ?? null;
		if (current !== void 0 && representationDiffers(ref, cur)) cur = entryOf(path.join(this.root, rel), ref);
		if (ch && representationDiffers(ch.before, cur)) cur = entryOf(path.join(this.root, rel), ch.before);
		if (ch) {
			if (sameEntry(cur, ch.before) && ch.covered) {
				delete s.changed[rel];
				delete s.approvals[rel];
				setEntry(s, rel, cur);
				this.keep(rel, cur);
				log({
					type: "reverted",
					paths: [rel],
					detail: `back to the recorded state (sha256 ${shortSha(cur)})`
				});
				return {
					path: rel,
					state: cur ? "clean" : "absent",
					entry: cur,
					change: null
				};
			}
			let c = ch;
			if (!sameEntry(cur, ch.after)) {
				c = {
					...ch,
					after: cur,
					at: this.now(),
					source
				};
				s.changed[rel] = c;
				delete s.approvals[rel];
				setEntry(s, rel, cur);
				markOutside(s, rel, cur);
				log({
					type: "detected",
					paths: [rel],
					detail: changeSummary(c)
				});
			}
			if (!cur) return {
				path: rel,
				state: "absent",
				entry: null,
				change: c
			};
			const ap = s.approvals[rel];
			return {
				path: rel,
				state: ap && cur.kind === "file" && ap.sha256 === cur.sha256 ? "approved" : "changed",
				entry: cur,
				change: c
			};
		}
		const recorded = Object.hasOwn(s.files, rel);
		if (recorded ? sameEntry(prior, cur) : cur === null) {
			if (cur && prior !== cur) s.files[rel] = cur;
			return {
				path: rel,
				state: cur ? "clean" : "absent",
				entry: cur,
				change: null
			};
		}
		if (duringAction(s, rel, cur)) return {
			path: rel,
			state: cur ? "clean" : "absent",
			entry: cur,
			change: null
		};
		const c = {
			path: rel,
			source,
			at: this.now(),
			before: prior,
			after: cur,
			covered: recorded || coveredBy(s.uncovered, rel)
		};
		s.changed[rel] = c;
		setEntry(s, rel, cur);
		markOutside(s, rel, cur);
		log({
			type: "detected",
			paths: [rel],
			detail: changeSummary(c)
		});
		return {
			path: rel,
			state: cur ? "changed" : "absent",
			entry: cur,
			change: c
		};
	}
	/**
	* At launch: the current snapshot against the recorded state. What differs
	* is recorded as changed outside the agent; the snapshot becomes the
	* recorded state (the changes stay outstanding until reverted, accepted
	* by a person outside the agent, or, for a plain file, approved).
	*/
	compareAtLaunch(current) {
		return this.mutate((s, log, k) => {
			const keepClean = () => {
				k.git = true;
				for (const rel of new Set([...Object.keys(s.files), ...Object.keys(s.kept ?? {})])) if (!s.changed[rel]) this.keep(rel, s.files[rel] ?? null);
			};
			const firstRun = s.recordedAt === null;
			const found = [];
			s.actions = {};
			s.ended = [];
			s.asked = {};
			if (firstRun) {
				s.files = { ...current.files };
				s.gitPaths = Object.keys(current.files).filter((r) => GIT_CONFIG.test(r)).toSorted(cmp);
				s.uncovered = [...current.uncovered];
				s.recordedAt = this.now();
				keepClean();
				log({
					type: "baseline",
					paths: [],
					detail: `${Object.keys(current.files).length} files recorded${current.incomplete ? ` (incomplete: ${current.incomplete})` : ""}`
				});
				return {
					firstRun,
					found,
					outstanding: Object.values(s.changed),
					incomplete: current.incomplete
				};
			}
			const rels = [...new Set([
				...Object.keys(s.files),
				...Object.keys(current.files),
				...Object.keys(s.changed)
			])].toSorted(cmp);
			for (const rel of rels) {
				const inNow = Object.hasOwn(current.files, rel);
				if (!inNow && !coveredBy(current.uncovered, rel)) continue;
				const had = s.changed[rel];
				const st = this.verify(s, rel, "launch", log, inNow ? current.files[rel] : null);
				if (st.change && st.change !== had) found.push(st.change);
			}
			s.uncovered = [...current.uncovered];
			s.recordedAt = this.now();
			s.gitPaths = Object.keys(s.files).filter((r) => GIT_CONFIG.test(r)).toSorted(cmp);
			keepClean();
			return {
				firstRun,
				found,
				outstanding: Object.values(s.changed),
				incomplete: current.incomplete
			};
		});
	}
	/** The used paths, each verified now (a new difference is flagged). */
	check(rels) {
		return this.mutate((s, log) => [...new Set(rels)].toSorted(cmp).map((r) => this.verify(s, r, "use", log)));
	}
	/** Every path in scope verified now (a rescan); returns the changes found (a running command's own changes are left to it). */
	rescan(under = null) {
		const roots = scopeRoots(under);
		const prior = this.peek().files;
		const snap = snapshotProject(this.root, {
			...this.snapOpts,
			prior,
			under: roots
		});
		return this.mutate((s, log) => {
			const found = [];
			for (const rel of [...new Set([...keysWithin(s.files, roots), ...Object.keys(snap.files)])].toSorted(cmp)) {
				const inNow = Object.hasOwn(snap.files, rel);
				if (!inNow && !coveredBy(snap.uncovered, rel)) continue;
				const had = s.changed[rel];
				const cur = this.fresh(s, rel, inNow ? snap.files[rel] : null);
				const st = this.verify(s, rel, "rescan", log, cur);
				if (st.change && st.change !== had) found.push(st.change);
			}
			return found;
		});
	}
	/**
	* After a gated write (the agent's own write, checked before it ran): the
	* file's new digest is the recorded state. A change flagged on the file
	* stays unless the write replaced the whole content, or the flag was this
	* very write seen before this call recorded it: by the watcher (same
	* digest), or by any scan (a fork's Bash or Read ending while this Edit
	* ran; session 7b2243a5 denied every later call on the file) when the
	* flagged content is exactly what the write was decided to produce
	* (`expectedSha256`). A change found at launch is never this write.
	*/
	noteGatedWrite(p, op = "edit", callId = null, session = null, expectedSha256 = null) {
		const rel = this.relOf(p);
		if (!rel) return null;
		return this.mutate((s, log) => {
			const prior = s.files[rel] ?? null;
			const cur = entryOf(path.join(this.root, rel), prior);
			const ch = s.changed[rel];
			const thisWrite = ch !== void 0 && ch.source !== "launch" && (expectedSha256 !== null ? ch.after?.kind === "file" && ch.after.sha256 === expectedSha256 && cur?.kind === "file" && cur.sha256 === expectedSha256 : ch.source === "watch" && sameEntry(cur, ch.after));
			const agents = expectedSha256 === null || cur?.kind !== "file" || cur.sha256 === expectedSha256;
			if (agents) this.noteAgent(s, rel, log, {
				before: prior,
				after: cur,
				callId,
				via: "gated-write",
				...session ? { session } : {}
			});
			else if (s.agent) delete s.agent[rel];
			log({
				type: "gated-write",
				paths: [rel],
				detail: `${op}, sha256 ${shortSha(cur)}${agents ? "" : " (not the bytes it was decided to write)"}`
			});
			if (ch && !(op === "write" || op === "delete" || thisWrite)) {
				const ap = s.approvals[rel];
				if (ap && ch.after?.kind === "file" && ap.sha256 === ch.after.sha256 && cur?.kind === "file") s.approvals[rel] = {
					...ap,
					sha256: cur.sha256
				};
				s.changed[rel] = {
					...ch,
					after: cur
				};
				setEntry(s, rel, cur);
				return {
					path: rel,
					state: "changed",
					entry: cur,
					change: s.changed[rel]
				};
			}
			if (thisWrite) for (const [id, v] of Object.entries(s.actions)) {
				const a = runningOf(v);
				a.outside = a.outside.filter((r) => r !== rel);
				s.actions[id] = a;
			}
			delete s.changed[rel];
			delete s.approvals[rel];
			setEntry(s, rel, cur);
			this.keep(rel, cur);
			return {
				path: rel,
				state: cur ? "clean" : "absent",
				entry: cur,
				change: null
			};
		});
	}
	/** A watcher event: the path verified now (null: the watcher lost track, everything is rescanned). */
	noteOutsideChange(p, o = {}) {
		if (p === null) {
			this.mutate((_s, log) => log({
				type: "watch-lost",
				paths: [],
				detail: "the watcher reported a change without a path"
			}));
			return this.rescan();
		}
		const rel = this.relOf(p);
		if (!rel) return [];
		return this.mutate((s, log) => {
			const had = s.changed[rel];
			const st = this.verify(s, rel, "watch", log);
			return st.change && st.change !== had ? [st.change] : [];
		}, o);
	}
	/**
	* A checked action starts (once the call is allowed), with what its
	* decision decided it may change and reads (the engine passes the scope of
	* every call it allows: ./action-scope.ts). An action already running
	* under this id keeps its scope, so an adapter's own later call changes
	* nothing. Without a scope (an adapter bracketing a call the engine did
	* not open) it is the record's behavior before scopes: everything changed
	* after it started is credited to it, and it has no read set.
	*/
	beginAuditedAction(id, scope, who) {
		const writes = !scope ? "any" : scope.writes === "none" ? "none" : scope.writes === "any" ? "any" : [...new Set(scope.writes.flatMap((p) => this.scopeRels(p, false)))].toSorted(cmp);
		const reads = !scope ? [] : scope.reads === "any" ? "any" : [...new Set(scope.reads.flatMap((p) => this.scopeRels(p, true)))].toSorted(cmp);
		if (writes === "any" && !Object.hasOwn(this.peek().actions, id)) this.rescan();
		this.mutate((s) => {
			if (Object.hasOwn(s.actions, id)) return;
			s.actions[id] = {
				at: this.now(),
				writes,
				reads,
				outside: [],
				...who?.session ? { session: who.session } : {},
				...who?.contained ? { contained: true } : {},
				...who?.approved ? { approved: true } : {},
				...scope?.bytecode ? { bytecode: true } : {},
				...scope?.bytecode && scope.bytecodePins?.length ? { bytecodePins: [...scope.bytecodePins] } : {}
			};
		});
	}
	/** A begun action that will not run (its call was blocked after all): removed, nothing credited to it. */
	dropAuditedAction(id) {
		this.mutate((s) => {
			delete s.actions[id];
			s.ended = [...(s.ended ?? []).filter((x) => x !== id), id].slice(-64);
		});
	}
	scopeRels(p, read) {
		if (typeof p !== "string" || p === "") return [];
		const abs = path.resolve(this.root, p);
		const named = path.join(realpathNearestSync(path.dirname(abs)), path.basename(abs));
		const out = [];
		for (const cand of read ? [named, realpathNearestSync(abs)] : [named]) {
			if (read && isInside$1(cand, this.root)) {
				out.push("");
				continue;
			}
			const r = path.relative(this.root, cand);
			if (r === "" || r.startsWith("..") || path.isAbsolute(r)) continue;
			out.push(r.split(path.sep).join("/"));
		}
		return out;
	}
	/**
	* A checked action ended: what changed since it started inside its write
	* scope is its own and becomes the recorded state; every other change is
	* outside the agent (flagged, audited). Returns what was outside, and what
	* of that is in its read set (the caller withholds its output). Ending an
	* action that already ended does nothing; ending one never begun (an
	* adapter that brackets without beginning) credits only what changed
	* after this moment, as before scopes.
	*/
	endAuditedAction(id, o = {}) {
		const seen = this.peek();
		if ((seen.ended ?? []).includes(id)) return {
			ended: false,
			outside: [],
			outsideReads: []
		};
		const v = seen.actions[id];
		const ra = v === void 0 ? null : runningOf(v);
		const roots = ra && ra.writes !== "any" && ra.reads !== "any" && !ra.bytecode ? scopeRoots([...ra.writes === "none" ? [] : ra.writes, ...ra.reads]) : null;
		const snap = roots && roots.length === 0 ? {
			root: this.root,
			files: {},
			uncovered: [],
			incomplete: null
		} : snapshotProject(this.root, {
			...this.snapOpts,
			prior: seen.files,
			under: roots
		});
		const late = ra && (ra.writes !== "none" || ra.bytecode) && snap.uncovered.length ? lateWrites(this.root, snap, ra.at, this.snapOpts.exclude ?? []) : {};
		return this.mutate((s, log) => {
			const known = Object.hasOwn(s.actions, id);
			const a = known ? runningOf(s.actions[id]) : {
				at: this.now(),
				writes: "any",
				reads: [],
				outside: []
			};
			const started = a.at;
			delete s.actions[id];
			s.ended = [...(s.ended ?? []).filter((x) => x !== id), id].slice(-64);
			const accepted = [];
			const outside = new Set(a.outside);
			for (const rel of [...new Set([...keysWithin(s.files, roots), ...Object.keys(snap.files)])].toSorted(cmp)) {
				const inNow = Object.hasOwn(snap.files, rel);
				if (s.changed[rel] || !inNow && !coveredBy(snap.uncovered, rel)) continue;
				const cur = this.fresh(s, rel, inNow ? snap.files[rel] : null);
				if (sameEntry(s.files[rel] ?? null, cur)) {
					setEntry(s, rel, cur);
					continue;
				}
				if (changedBefore(cur, started)) {
					this.verify(s, rel, "rescan", log, cur);
					continue;
				}
				const byBytecodeOnly = a.writes !== "any" && !(Array.isArray(a.writes) && a.writes.includes(rel)) && a.bytecode === true;
				if (writesCover(a, rel) && (!byBytecodeOnly || pycMatchesSource(path.join(this.root, rel), a.bytecodePins))) {
					accepted.push(rel);
					const before = s.files[rel] ?? null;
					setEntry(s, rel, cur);
					this.keep(rel, cur);
					this.noteAgent(s, rel, log, {
						before,
						after: cur,
						callId: id,
						via: "checked-call",
						session: a.session,
						contained: a.contained,
						approved: a.approved
					});
					continue;
				}
				if (duringAction(s, rel, cur)) continue;
				this.verify(s, rel, "rescan", log, cur);
				outside.add(rel);
			}
			for (const [rel, seenLate] of Object.entries(late)) {
				if (s.changed[rel] || !writesCover(a, rel) || a.writes !== "any" && !(Array.isArray(a.writes) && a.writes.includes(rel)) && !pycMatchesSource(path.join(this.root, rel), a.bytecodePins)) continue;
				const cur = this.fresh(s, rel, seenLate);
				if (!cur || sameEntry(s.files[rel] ?? null, cur)) {
					if (cur) setEntry(s, rel, cur);
					continue;
				}
				if (changedBefore(cur, started)) continue;
				accepted.push(rel);
				const before = s.files[rel] ?? null;
				setEntry(s, rel, cur);
				this.keep(rel, cur);
				this.noteAgent(s, rel, log, {
					before,
					after: cur,
					callId: id,
					via: "checked-call",
					session: a.session,
					contained: a.contained,
					approved: a.approved
				});
			}
			if (!roots) s.uncovered = [...snap.uncovered];
			if (accepted.length) log({
				type: "agent-action",
				paths: accepted.slice(0, 50),
				detail: `${accepted.length} files changed by the checked call ${JSON.stringify(id)}`
			});
			const all = [...outside].toSorted(cmp);
			const reads = all.filter((r) => readsCover(a, r));
			if (reads.length) log({
				type: "blocked",
				paths: reads.slice(0, 50),
				detail: `${FILE_CHANGED_CODE}: changed outside the agent while the checked call ${JSON.stringify(id)} that reads it ran; its output is withheld from the model`
			});
			return {
				ended: known,
				outside: all,
				outsideReads: reads
			};
		}, o);
	}
	fresh(s, rel, seen) {
		const prior = s.files[rel] ?? null;
		if (sameEntry(prior, seen)) return seen;
		try {
			return entryOf(path.join(this.root, rel), prior);
		} catch {
			return seen;
		}
	}
	/** An "ask" was returned for a call: what the person would approve (bound to the digests now). */
	noteAsked(callId, statuses, detail, commit = null) {
		this.mutate((s, log) => {
			const files = statuses.flatMap((x) => x.entry?.kind === "file" ? [{
				path: x.path,
				sha256: x.entry.sha256
			}] : []);
			if (callId) {
				s.asked[callId] = {
					at: this.now(),
					files,
					...commit ? { commit } : {}
				};
				const ids = Object.keys(s.asked);
				for (const old of ids.slice(0, Math.max(0, ids.length - 64))) delete s.asked[old];
			}
			log({
				type: "asked",
				paths: statuses.map((x) => x.path),
				detail
			});
		});
	}
	/**
	* The call ran (the adapter's post-call event): an "ask" it carried was
	* approved by a person, so the plain files it named are approved at the
	* digests they were asked with.
	*/
	noteCallRan(callId) {
		if (!callId || !this.peek().asked[callId]) return;
		this.mutate((s, log) => {
			const a = s.asked[callId];
			if (!a) return;
			delete s.asked[callId];
			const changed = a.files.filter((f) => s.approvals[f.path]?.sha256 !== f.sha256);
			for (const f of changed) s.approvals[f.path] = {
				sha256: f.sha256,
				at: this.now(),
				callId
			};
			if (changed.length === 0) return;
			log({
				type: "approved",
				paths: changed.map((f) => f.path),
				detail: changed.map((f) => `${f.path} sha256 ${f.sha256.slice(0, 16)}`).join("; ")
			});
		});
	}
	/**
	* A changed file that runs or configures what runs was read as text (a Read, or a read-only
	* command): reading is not use, so it was allowed, and recorded here.
	*/
	noteInspected(paths, detail) {
		this.mutate((_s, log) => log({
			type: "inspected",
			paths: [...paths],
			detail
		}));
	}
	noteBlocked(paths, detail) {
		this.mutate((_s, log) => log({
			type: "blocked",
			paths: [...paths],
			detail
		}));
	}
	/** Changed files an allowed call reads, edits or names (not as code): allowed, and recorded. */
	noteUsed(paths, detail) {
		this.mutate((_s, log) => log({
			type: "used",
			paths: [...paths],
			detail
		}));
	}
	/** Code from changed files runs in an allowed contained call: allowed, and recorded. */
	noteContained(paths, detail) {
		this.mutate((_s, log) => log({
			type: "contained",
			paths: [...paths],
			detail
		}));
	}
	/** These paths' agent changes were accepted by a person (their history may be pruned): no longer listed. */
	forgetAgentChanges(paths) {
		this.mutate((s) => {
			for (const p of paths) {
				const rel = this.relOf(p);
				if (rel) delete s.agent?.[rel];
			}
		});
	}
	/**
	* Flagged bytecode re-examined (lazily, bounded): every `__pycache__/*.pyc` flagged as changed
	* outside the agent is recompiled from its source by the system's interpreter of its version
	* (pycMatchesSources, at most PYC_RECHECK_MAX per call, each pair of pyc identity and source
	* digest examined once per process); a byte-identical one is no longer flagged (audited as
	* pyc-verified), any other stays flagged. Returns the paths cleared.
	*/
	reverifyBytecode() {
		const flagged = Object.values(this.peek().changed).filter((c) => BYTECODE.test(c.path) && c.after?.kind === "file").map((c) => c.path).filter((rel) => !pycSeen.has(pycSeenKey(this.root, rel))).toSorted(cmp).slice(0, PYC_RECHECK_MAX);
		if (!flagged.length) return [];
		const ok = pycMatchesSources(flagged.map((rel) => path.join(this.root, rel)));
		const matched = flagged.filter((_rel, i) => ok[i]);
		for (const rel of flagged) pycSeen.add(pycSeenKey(this.root, rel));
		if (!matched.length) return [];
		return this.mutate((s, log) => {
			const cleared = [];
			for (const rel of matched) {
				const c = s.changed[rel];
				const cur = entryOf(path.join(this.root, rel), null);
				if (!c || !cur || cur.kind !== "file" || c.after?.kind !== "file") continue;
				if (cur.sha256 !== c.after.sha256 && !c.after.sha256.startsWith("identity:")) continue;
				delete s.changed[rel];
				setEntry(s, rel, cur);
				cleared.push(rel);
			}
			if (cleared.length) log({
				type: "pyc-verified",
				paths: cleared,
				detail: `${cleared.length} bytecode file(s) the interpreter makes byte for byte from their sources`
			});
			return cleared;
		});
	}
	/** The changes outside the agent outstanding now (read only: the record as held, not a copy). */
	changes() {
		return this.peek().changed;
	}
	/** Recorded paths that configure what git starts (hooks, config, attributes, modules). */
	gitConfigPaths() {
		const s = this.peek();
		return s.gitPaths ?? Object.keys(s.files).filter((r) => GIT_CONFIG.test(r));
	}
	/**
	* Content provenance: the (real path, SHA-256) pairs a contained run of
	* `session` left as its output (created or rewritten), by the trace. A
	* later change to such a file by anyone else replaces the pair's content,
	* so a pair matches only while the file holds what the run made.
	*/
	producedByContainedRun(session) {
		const made = /* @__PURE__ */ new Map();
		for (const t of this.trace?.read() ?? []) {
			const abs = path.join(this.root, t.path);
			if (t.contained && t.session === session && t.after?.kind === "file") made.set(abs, t.after.sha256);
			else made.delete(abs);
		}
		return (real, sha256) => made.get(real) === sha256;
	}
	/**
	* What the agent touched in `session` (every trace record of it), summed per
	* path: executables, build files, test and tool configuration and package
	* entry modules first. What an adapter shows when the session ends.
	*/
	sessionTouched(session) {
		return touchedFiles((this.trace?.read() ?? []).filter((t) => t.session === session));
	}
	/** Build files the agent changed since they were last accepted or committed, sorted. */
	agentBuildFiles() {
		return this.agentChanged().filter((r) => isBuildFilePath(r));
	}
	/**
	* Whether a build tree's marker (CMakeCache.txt, build.ninja, ...) is the
	* build system's own, not one the agent planted: the agent has not changed it
	* since it was last accepted or committed, or what it holds now is what a
	* contained run of any session made (a contained cmake configure) or a call a
	* person approved made (a configure or build approved on the host), or what
	* it holds now is not what the agent's last change left (rewritten outside
	* the agent since). Only a marker holding what the agent wrote unasked (a
	* write tool, an unasked redirect or edit) is not.
	*/
	settledMarker(abs, session = null) {
		const rel = this.relOf(abs);
		if (!rel) return false;
		if (!(rel in (this.peek().agent ?? {}))) return true;
		let sha;
		try {
			sha = createHash("sha256").update(fs.readFileSync(abs)).digest("hex");
		} catch {
			return false;
		}
		let made = null;
		let last = null;
		for (const t of this.trace?.read() ?? []) {
			if (t.path !== rel) continue;
			last = t;
			made = (t.contained || t.approved) && t.after?.kind === "file" ? t.after.sha256 : null;
		}
		if (session !== null && last !== null && last.session !== session && last.after?.kind === "file" && last.after.sha256 === sha) return true;
		if (last !== null && (last.after?.kind !== "file" || last.after.sha256 !== sha)) return true;
		return made === sha;
	}
	/** Paths the agent changed since they were last accepted or committed, sorted. */
	agentChanged() {
		return Object.keys(this.peek().agent ?? {}).toSorted(cmp);
	}
	/** Bytes the copies of recorded content take now (the store's own count). */
	keptBytes() {
		return this.store?.bytes() ?? 0;
	}
	/**
	* The recorded content of a path changed outside the agent: what putting
	* the change back writes. Null: the path is not changed outside the agent.
	* A kept blob or copy is checked against the recorded digest; one that is
	* gone or does not match is "none" (the change is recorded, but Enclawed
	* cannot put it back).
	*/
	baselineOf(p) {
		const rel = this.relOf(p);
		const s = this.peek();
		const ch = rel ? s.changed[rel] : void 0;
		if (!rel || !ch) return null;
		const before = ch.covered ? ch.before : null;
		if (!ch.covered) return {
			path: rel,
			before: null,
			content: null,
			kept: "none"
		};
		if (!before) return {
			path: rel,
			before: null,
			content: null,
			kept: "absent"
		};
		if (before.kind === "link") return {
			path: rel,
			before,
			content: null,
			kept: "link"
		};
		if (before.kind !== "file") return {
			path: rel,
			before,
			content: null,
			kept: "none"
		};
		const ref = s.kept?.[rel];
		if (ref && ref.sha256 === before.sha256) if (ref.at === "copy") {
			const b = this.store?.get(ref.sha256) ?? null;
			if (b) return {
				path: rel,
				before,
				content: b,
				kept: "copy"
			};
		} else {
			const repo = this.repo();
			const b = repo ? gitBlobOf(repo, ref.blob) : null;
			if (b && sha256Of(b) === before.sha256) return {
				path: rel,
				before,
				content: b,
				kept: "git"
			};
		}
		return {
			path: rel,
			before,
			content: null,
			kept: "none"
		};
	}
	/** A git commit asked of a person was not approved at Enclawed's own prompt: running it accepts nothing. */
	dropCommitAcceptance(callId) {
		if (!callId || !this.peek().asked[callId]?.commit) return;
		this.mutate((s) => {
			const a = s.asked[callId];
			if (a) {
				const { commit: _dropped, ...rest } = a;
				s.asked[callId] = rest;
			}
		});
	}
	/**
	* A git commit a person approved ran (the adapter's post-call event, ran or
	* failed: HEAD moving is what counts). Every path the new commit changed
	* that is on disk exactly as committed (same blob id; absent when the
	* commit deletes it) is accepted: a change outside the agent on it is
	* cleared (audited, with the digests), its recorded content is now HEAD's
	* blob (its copy is released), and it leaves the list of paths the agent
	* changed. A path committed with content other than what is on disk (a
	* partial staging) stays as it is. Null: the call was no such commit.
	*/
	acceptCommit(callId) {
		const c = (callId ? this.peek().asked[callId] : void 0)?.commit;
		if (!callId || !c) return null;
		const repo = this.useGit ? gitRepoOf(c.dir) : null;
		const head = repo ? gitHeadOf(repo) : null;
		const moved = repo !== null && head !== null && head !== c.head;
		const paths = moved && repo && head ? gitChangedPaths(repo, c.head, head) : null;
		const tree = moved && repo && head ? gitTreeOf(repo, head) : null;
		return this.mutate((s, log) => {
			const a = s.asked[callId];
			if (a) {
				const { commit: _dropped, ...rest } = a;
				s.asked[callId] = rest;
			}
			if (!repo || !head || !moved || !paths || !tree) return {
				commit: null,
				accepted: [],
				committed: []
			};
			const accepted = [];
			const committed = [];
			for (const p of paths) {
				const abs = path.join(repo.top, p);
				const rel = this.relOf(abs);
				if (!rel) continue;
				const blob = tree.get(p) ?? null;
				const cur = entryOf(abs, s.files[rel] ?? null);
				let asOnDisk;
				if (blob === null) asOnDisk = cur === null;
				else if (cur?.kind === "file") {
					const data = readPlainFile(abs, Number.MAX_SAFE_INTEGER);
					asOnDisk = data !== null && sha256Of(data) === cur.sha256 && gitBlobId(data, blob.length) === blob;
				} else asOnDisk = false;
				if (!asOnDisk) continue;
				committed.push(rel);
				const ch = s.changed[rel];
				if (ch) {
					accepted.push(rel);
					log({
						type: "accepted",
						paths: [rel],
						detail: `${changeSummary({
							...ch,
							after: cur
						})}; included in the git commit ${head.slice(0, 12)} a person approved at Enclawed's prompt`
					});
					delete s.changed[rel];
					delete s.approvals[rel];
				}
				setEntry(s, rel, cur);
				delete s.agent?.[rel];
				countCopies(s);
				setKept(s, rel, cur?.kind === "file" && blob ? {
					sha256: cur.sha256,
					size: cur.size,
					at: "git",
					blob,
					commit: head
				} : null, this.batch);
			}
			log({
				type: "accepted",
				paths: committed.slice(0, 50),
				detail: `git commit ${head.slice(0, 12)} approved by a person: ${committed.length} committed file(s) as on disk, ${accepted.length} of them changed outside the agent (accepted)`
			});
			return {
				commit: head,
				accepted,
				committed
			};
		});
	}
	/**
	* A person, outside the agent (a command of the adapter's own, never a
	* tool call), reviewed the changes and makes them part of the recorded
	* state. The only way back for an executable or execution configuration,
	* besides putting the file back.
	*/
	acceptByPerson(paths, note) {
		return this.mutate((s, log, k) => {
			k.git = true;
			const done = [];
			for (const p of paths) {
				const rel = this.relOf(p);
				if (!rel) continue;
				const cur = entryOf(path.join(this.root, rel), null);
				const ch = s.changed[rel];
				delete s.changed[rel];
				delete s.approvals[rel];
				setEntry(s, rel, cur);
				this.keep(rel, cur);
				done.push(rel);
				log({
					type: "accepted",
					paths: [rel],
					detail: `${ch ? changeSummary({
						...ch,
						after: cur
					}) : `sha256 ${shortSha(cur)}`}; ${note.slice(0, 200)}`
				});
			}
			return done;
		});
	}
	/** The session ended: running actions and unanswered asks are dropped (the record and changes stay). */
	endSession() {
		this.mutate((s) => {
			s.actions = {};
			s.asked = {};
			s.ended = [];
		});
	}
};
const CLOCK_SLACK_MS = 1e3;
function ctimeMs(e) {
	if (e.kind !== "file") return null;
	const ns = e.stat.replace(/^racy:/, "").split(":")[4];
	return ns && /^\d+$/.test(ns) ? Number(BigInt(ns) / 1000000n) : null;
}
/** A file whose change time is before `since` (minus the clock slack): not changed by what started then. */
function changedBefore(e, since) {
	const t = e ? ctimeMs(e) : null;
	return t !== null && t < since - CLOCK_SLACK_MS;
}
/** A running action as recorded (a bare start time is a record written before scopes). */
function runningOf(v) {
	return typeof v === "number" ? {
		at: v,
		writes: "any",
		reads: [],
		outside: []
	} : v;
}
const BYTECODE = /(?:^|\/)__pycache__\/[^/]+\.pyc$/;
/** Flagged bytecode files recompiled in one call (one interpreter process per version). */
const PYC_RECHECK_MAX = 200;
const pycSeen = /* @__PURE__ */ new Set();
function pycSeenKey(root, rel) {
	try {
		const st = fs.lstatSync(path.join(root, rel), { bigint: true });
		const src = path.join(root, path.dirname(path.dirname(rel)), `${path.basename(rel).split(".")[0]}.py`);
		const ss = fs.lstatSync(src, { bigint: true });
		return `${root}\0${rel}\0${statKey(st)}\0${statKey(ss)}`;
	} catch {
		return `${root}\0${rel}\0gone`;
	}
}
/**
* pycMatchesSource for many files, one isolated interpreter process per Python version (the
* system's own of that version): each source compiled (never run) into a temporary file at the
* optimization level and invalidation mode its .pyc declares, and compared byte for byte.
* A file without its source, interpreter or a readable header, or any failure: false.
*/
function pycMatchesSources(pycs, systemDirs = ["/usr/bin", "/usr/local/bin"]) {
	const out = pycs.map(() => false);
	const byPython = /* @__PURE__ */ new Map();
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-pycs-"));
	try {
		pycs.forEach((pyc, i) => {
			const m = /^(.+)\.cpython-(\d)(\d+)(?:\.opt-([12]))?\.pyc$/.exec(path.basename(pyc));
			if (!m || path.basename(path.dirname(pyc)) !== "__pycache__") return;
			const src = path.join(path.dirname(path.dirname(pyc)), `${m[1]}.py`);
			const python = systemDirs.map((d) => `${d}/python${m[2]}.${m[3]}`).find((p) => {
				try {
					return fs.statSync(p).isFile();
				} catch {
					return false;
				}
			});
			let have;
			try {
				if (!python || !fs.statSync(src).isFile()) return;
				have = fs.readFileSync(pyc);
			} catch {
				return;
			}
			if (have.length < 16) return;
			const flags = have.readUInt32LE(4);
			const mode = flags & 1 ? flags & 2 ? "CHECKED_HASH" : "UNCHECKED_HASH" : "TIMESTAMP";
			const list = byPython.get(python) ?? [];
			list.push({
				i,
				src,
				target: path.join(tmp, `${i}.pyc`),
				opt: m[4] ?? "0",
				mode,
				have
			});
			byPython.set(python, list);
		});
		for (const [python, list] of byPython) {
			if (spawnSync(python, [
				"-I",
				"-S",
				"-E",
				"-B",
				"-c",
				"import json,py_compile,sys\nfor src,target,opt,mode in json.load(sys.stdin):\n  try: py_compile.compile(src, cfile=target, doraise=True, optimize=int(opt), invalidation_mode=getattr(py_compile.PycInvalidationMode, mode))\n  except Exception: pass"
			], {
				cwd: tmp,
				env: { PATH: "/usr/bin:/bin" },
				input: JSON.stringify(list.map((x) => [
					x.src,
					x.target,
					x.opt,
					x.mode
				])),
				timeout: 3e4,
				stdio: [
					"pipe",
					"ignore",
					"ignore"
				]
			}).status !== 0) continue;
			for (const x of list) try {
				out[x.i] = fs.readFileSync(x.target).equals(x.have);
			} catch {
				out[x.i] = false;
			}
		}
	} finally {
		fs.rmSync(tmp, {
			recursive: true,
			force: true
		});
	}
	return out;
}
/**
* Whether a `__pycache__/NAME.cpython-XY[.opt-N].pyc` holds exactly the bytes the
* system's Python X.Y compiles from its sibling source NAME.py (the same
* optimization level and the invalidation mode its header declares): bytecode a
* Python run left, never bytes another process put there. The source is compiled
* (never run) by that interpreter, isolated, into a temporary file. No source, no
* such interpreter, or other bytes: false.
*/
function pycMatchesSource(pyc, pins = [], systemDirs = ["/usr/bin", "/usr/local/bin"]) {
	const m = /^(.+)\.cpython-(\d)(\d+)(?:\.opt-([12]))?\.pyc$/.exec(path.basename(pyc));
	if (!m || path.basename(path.dirname(pyc)) !== "__pycache__") return false;
	const src = path.join(path.dirname(path.dirname(pyc)), `${m[1]}.py`);
	const python = systemDirs.map((d) => `${d}/python${m[2]}.${m[3]}`).find((p) => {
		try {
			return fs.statSync(p).isFile();
		} catch {
			return false;
		}
	}) ?? pins.find((p) => path.basename(p.stdlib) === `python${m[2]}.${m[3]}` && baseInterpreterPinMismatch(p) === null)?.interpreter;
	let have;
	try {
		if (!fs.statSync(src).isFile()) return false;
		have = fs.readFileSync(pyc);
	} catch {
		return false;
	}
	if (!python || have.length < 16) return false;
	const flags = have.readUInt32LE(4);
	const mode = flags & 1 ? flags & 2 ? "CHECKED_HASH" : "UNCHECKED_HASH" : "TIMESTAMP";
	const out = fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-pyc-"));
	try {
		const target = path.join(out, "x.pyc");
		return spawnSync(python, [
			"-I",
			"-S",
			"-E",
			"-B",
			"-c",
			"import py_compile,sys\npy_compile.compile(sys.argv[1], cfile=sys.argv[2], doraise=True, optimize=int(sys.argv[3]), invalidation_mode=getattr(py_compile.PycInvalidationMode, sys.argv[4]))",
			src,
			target,
			m[4] ?? "0",
			mode
		], {
			cwd: out,
			env: { PATH: "/usr/bin:/bin" },
			timeout: 2e4,
			stdio: [
				"ignore",
				"ignore",
				"ignore"
			]
		}).status === 0 && fs.readFileSync(target).equals(have);
	} catch {
		return false;
	} finally {
		fs.rmSync(out, {
			recursive: true,
			force: true
		});
	}
}
function writesCover(a, rel) {
	return a.writes === "any" || Array.isArray(a.writes) && a.writes.includes(rel) || a.bytecode === true && BYTECODE.test(rel);
}
function readsCover(a, rel) {
	return a.reads === "any" || a.reads.some((p) => p === "" || rel === p || rel.startsWith(`${p}/`));
}
/**
* A checked command whose write scope covers `rel` runs, and the entry may be
* its doing (changed after it started).
*/
function duringAction(s, rel, e) {
	return Object.values(s.actions).some((v) => {
		const a = runningOf(v);
		return writesCover(a, rel) && !changedBefore(e, a.at);
	});
}
/** A change outside the agent: every running action it happened during notes it (its output may carry it). */
function markOutside(s, rel, e) {
	for (const [id, v] of Object.entries(s.actions)) {
		const a = runningOf(v);
		if (!writesCover(a, rel) && !changedBefore(e, a.at) && !a.outside.includes(rel)) {
			a.outside = [...a.outside, rel].slice(-256);
			s.actions[id] = a;
		}
	}
}
/** Scope roots as relative paths, or null for the whole project ("" or none given). */
function scopeRoots(under) {
	if (!under) return null;
	const rs = [...new Set(under.map((r) => r.replace(/\/+$/, "")))].toSorted(cmp);
	if (rs.includes("")) return null;
	return rs.filter((r) => !rs.some((o) => o !== r && r.startsWith(`${o}/`)));
}
/** The record's paths under the roots (all of them for null), loading only the shards needed. */
function keysWithin(files, roots) {
	return keysOf(files, roots);
}
function setEntry(s, rel, e) {
	if (e) s.files[rel] = e;
	else delete s.files[rel];
	if (GIT_CONFIG.test(rel)) {
		const g = new Set(s.gitPaths ?? []);
		if (e ? !g.has(rel) : g.has(rel)) {
			if (e) g.add(rel);
			else g.delete(rel);
			s.gitPaths = [...g].toSorted(cmp);
		}
	}
}
/** The copy counters, computed from `kept` once for a record from before they existed. */
function countCopies(s) {
	if (s.copies && typeof s.copyBytes === "number") return;
	const refs = {};
	let bytes = 0;
	for (const r of Object.values(s.kept ?? {})) if (r.at === "copy") {
		if (!refs[r.sha256]) bytes += onDisk(r.size);
		refs[r.sha256] = (refs[r.sha256] ?? 0) + 1;
	}
	s.copies = refs;
	s.copyBytes = bytes;
}
/** What a copy takes on disk: whole 4 KiB blocks (a small file still takes one). */
const onDisk = (size) => Math.max(1, Math.ceil(size / 4096)) * 4096;
/** Where a path's recorded content is kept (null: nowhere), with the copy counters in step. */
function setKept(s, rel, ref, k) {
	const kept = s.kept ??= {};
	const copies = s.copies ??= {};
	const old = kept[rel];
	if (old?.at === "copy") {
		const n = (copies[old.sha256] ?? 1) - 1;
		if (n > 0) copies[old.sha256] = n;
		else {
			delete copies[old.sha256];
			s.copyBytes = Math.max(0, (s.copyBytes ?? 0) - onDisk(old.size));
			k?.dropped.add(old.sha256);
		}
	}
	if (ref) {
		kept[rel] = ref;
		if (ref.at === "copy") {
			if (!copies[ref.sha256]) s.copyBytes = (s.copyBytes ?? 0) + onDisk(ref.size);
			copies[ref.sha256] = (copies[ref.sha256] ?? 0) + 1;
			k?.dropped.delete(ref.sha256);
		}
	} else if (old) delete kept[rel];
}
/** A ledger kept in memory (tests, a single-process adapter). */
function memoryFileIntegrityLedger(root, o = {}) {
	let held = null;
	return new FileIntegrityLedger(root, {
		load: (lo) => held === null ? null : lo?.shared ? held : structuredClone(held),
		save: (s) => {
			held = s;
		},
		invalidate: () => {
			held = held === null ? null : JSON.parse(JSON.stringify(held));
		},
		locked: (fn) => fn()
	}, {
		...o,
		store: o.store === void 0 ? memoryContentStore() : o.store,
		trace: o.trace === void 0 ? memoryTraceSink() : o.trace
	});
}
const LOCK_WAIT_MS = 1e4;
const LOCK_STALE_MS = 6e4;
/**
* A ledger in a JSON file the adapter places in its own state directory
* (out of the agent's reach), written atomically (temporary file, fsync,
* rename) under a lock directory, so the launcher's watcher and every hook
* process share it. An unreadable record throws: the rule then denies.
*/
function fileIntegrityLedger(file, root, o = {}) {
	const lockDir = `${file}.lock`;
	const sleeper = new Int32Array(new SharedArrayBuffer(4));
	const validate = (s) => {
		if (!s || s.v !== 1 || typeof s.root !== "string" || typeof s.files !== "object" || typeof s.changed !== "object") throw new Error(`the file-integrity record ${file} is not a version 1 record`);
		s.approvals ??= {};
		s.asked ??= {};
		s.actions ??= {};
		s.ended ??= [];
		s.events ??= [];
		s.uncovered ??= [""];
		s.kept ??= {};
		s.agent ??= {};
		return s;
	};
	const record = shardedRecord(file, validate);
	return new FileIntegrityLedger(root, {
		load: (lo) => record.load(lo),
		save: (s) => record.save(s),
		invalidate: () => record.invalidate(),
		locked: (fn, wait = true) => {
			fs.mkdirSync(path.dirname(file), {
				recursive: true,
				mode: 448
			});
			const deadline = performance.now() + LOCK_WAIT_MS;
			for (;;) try {
				fs.mkdirSync(lockDir);
				break;
			} catch (err) {
				if (err.code !== "EEXIST") throw err;
				try {
					if (Date.now() - fs.statSync(lockDir).mtimeMs > LOCK_STALE_MS) {
						fs.rmdirSync(lockDir);
						continue;
					}
				} catch {
					continue;
				}
				if (!wait) throw new LedgerBusyError(file);
				if (performance.now() > deadline) throw new Error(`the file-integrity record ${file} stayed locked`, { cause: err });
				Atomics.wait(sleeper, 0, 0, 5);
			}
			try {
				return fn();
			} finally {
				fs.rmdirSync(lockDir);
			}
		}
	}, {
		...o,
		own: file,
		store: dirContentStore(`${file}.kept`),
		trace: o.trace === void 0 ? fileTraceSink(`${file}.trace.jsonl`) : o.trace
	});
}
/**
* Reports changes under `root` (recursive fs.watch; inotify on Linux): each
* changed relative path once per settle period, `null` when the watcher
* could not name it (the caller rescans). The adapter passes each to
* ledger.noteOutsideChange, which tells the agent's own writes apart by
* digest. Correctness never rests on the watcher: every use verifies again.
*/
function watchProject(root, onChange, o = {}) {
	const pending = /* @__PURE__ */ new Set();
	let timer = null;
	const flush = () => {
		timer = null;
		const items = [...pending].toSorted((a, b) => cmp(a ?? "", b ?? ""));
		pending.clear();
		for (const r of items) try {
			onChange(r);
		} catch (err) {
			o.onError?.(err);
		}
	};
	const w = fs.watch(root, {
		recursive: true,
		persistent: false
	}, (_ev, name) => {
		const rel = typeof name === "string" ? name.split(path.sep).join("/") : null;
		if (rel !== null && !inIntegrityScope(rel)) return;
		pending.add(rel);
		timer ??= setTimeout(flush, o.settleMs ?? 50);
	});
	w.on("error", (err) => o.onError?.(err));
	return { stop() {
		w.close();
		if (timer) {
			clearTimeout(timer);
			flush();
		}
	} };
}
const CODE_EXT = new Set("sh bash zsh ksh fish csh py pyw pyc pyo pyx pxd js mjs cjs jsx ts mts cts tsx rb erb pl pm t php lua ps1 psm1 psd1 bat cmd vbs vba r jl go rs java kt kts scala groovy gradle c h cc cpp cxx hh hpp hxx m mm cs fs swift dart ex exs erl hrl clj cljs el vim tcl awk sed mk cmake ninja bzl star nix ipynb wasm so dylib dll exe com jar class war node lib a o elc".split(" "));
/** Why a changed path is never approvable (it runs or configures what runs), or null for a plain file. */
function execClassOf(abs, rel, entry, opts) {
	if (entry?.kind === "link") return "a symbolic link";
	if (entry?.kind === "special") return "not a regular file";
	if (isExecConfigPath(abs, opts.execConfig)) return "execution configuration";
	if (entry?.kind === "file" && buildOutputTree(opts.projectDir, abs, gitTracksBelow)) return null;
	if (isBuildFilePath(abs)) return "a build file";
	if (entry?.kind === "file" && entry.exec) return "an executable file";
	if (entry?.kind === "file" && entry.runnable) return "a program or script";
	const base = rel.slice(rel.lastIndexOf("/") + 1).toLowerCase();
	const dot = base.lastIndexOf(".");
	if (dot > 0 && CODE_EXT.has(base.slice(dot + 1))) return "source or compiled code";
	if ([...[...opts.skills?.verified ?? [], ...opts.skills?.excluded ?? []].map((s) => s.dir), ...opts.skills?.roots ?? []].some((d) => abs === d || abs.startsWith(`${d}${path.sep}`))) return "part of a skill";
	return null;
}
const PLAIN_PROGRAMS = new Set("ls cat head tail wc grep egrep fgrep rg echo printf pwd mkdir rmdir rm touch cp mv ln chmod stat file diff cmp sort uniq cut tr true false test [ basename dirname realpath readlink du df date sleep which cd tree nl od xxd hexdump sha256sum sha1sum md5sum b2sum base64 column fold paste comm join tac rev tee mktemp truncate".split(" "));
const CONTENT_FREE = new Set("ls pwd cd mkdir rmdir rm touch stat du df which test [ true false basename dirname realpath readlink date sleep tree wc sha256sum sha1sum md5sum b2sum".split(" "));
const GIT_CONFIG = /(^|\/)\.git\/(config$|hooks\/)|(^|\/)\.git(attributes|modules)$/;
/**
* Whether a sed command's script may execute a program: GNU sed's `e` command or the s///e
* flag. Any script it does not read plainly (a script file, -f) counts as executing.
*/
function sedExecutes(args) {
	if (args.some((a) => a === "-f" || a.startsWith("--file") || /^-[a-zA-Z]*f/.test(a))) return true;
	const scripts = [];
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === "-e" || a === "--expression") scripts.push(args[++i] ?? "");
		else if (a.startsWith("--expression=")) scripts.push(a.slice(13));
		else if (!a.startsWith("-") && scripts.length === 0 && !args.slice(0, i).some((x) => x === "-e")) {
			scripts.push(a);
			break;
		}
	}
	return scripts.some((t) => /(^|[;{}\n]|\d|\$|\/)\s*e(\s|;|}|$)/.test(t) || /s(.).*?\1.*?\1[gpIiMm0-9w]*e/.test(t));
}
const GIT_NO_HOOK_SUBCOMMANDS = new Set([
	"status",
	"diff",
	"log",
	"show",
	"ls-files",
	"grep",
	"rev-parse",
	"branch",
	"describe",
	"blame",
	"shortlog",
	"remote",
	"config"
]);
const isGlob = (w) => /[*?[]/.test(w);
/** The PATH a line starts with, as the engine reads it (engine.ts linePathStart). */
function linePathOf(opts) {
	return opts.pinnedPath ?? opts.environment?.PATH ?? (opts.hostShell === "bash" && typeof opts.hostPath === "string" && opts.hostPath !== "" ? opts.hostPath : null);
}
/** The context the engine's shell reader runs with (engine.ts decideShellAsExpanded), host forms left out. */
function shellContextOf(cwd, home, opts) {
	return {
		cwd,
		home,
		env: opts.environment ?? null,
		pathVar: linePathOf(opts),
		projectDir: opts.projectDir,
		trustedProgram: (w, at) => compilerProgram(w, at).ok,
		zsh: opts.shellDialect !== "bash"
	};
}
/**
* sed's arguments with the in-place options taken out (-i[SUFFIX], --in-place[=SUFFIX],
* --follow-symlinks): they choose where the output is written, never what runs, so the rest is
* read by the read-only check exactly as it would be without them. GNU sed reads everything after
* -i in a word as its suffix; BSD sed (which reads the next word as the suffix) has no command
* that executes. The value of -e/-f/-l is never taken for an option.
*/
function sedWithoutInPlace(args) {
	const out = [];
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === "--") {
			out.push(...args.slice(i));
			break;
		}
		if (/^--in-place(=|$)/.test(a) || a === "--follow-symlinks") continue;
		if ([
			"-e",
			"-f",
			"-l",
			"--expression",
			"--file",
			"--line-length"
		].includes(a)) {
			out.push(a, ...i + 1 < args.length ? [args[++i]] : []);
			continue;
		}
		if (/^-[A-Za-z]/.test(a)) {
			let j = 1;
			while (j < a.length && "nErsuz".includes(a[j])) j++;
			if (a[j] === "i") {
				if (j > 1) out.push(a.slice(0, j));
				continue;
			}
			out.push(a);
			if (j === a.length - 1 && "efl".includes(a[j]) && i + 1 < args.length) out.push(args[++i]);
			continue;
		}
		out.push(a);
	}
	return out;
}
/** The first executable named `name` along `pathVar` (relative entries from `cwd`), or null. */
function onPath(name, pathVar, cwd) {
	for (const d of pathVar.split(":")) {
		const cand = path.resolve(cwd, d === "" ? "." : d, name);
		try {
			const st = fs.statSync(cand);
			if (st.isFile() && st.mode & 73) return cand;
		} catch {}
	}
	return null;
}
/**
* Whether one simple command (as the engine's reader parsed it) may load project code: "none"
* when it provably runs nothing of the project, "git" when it runs git (only the repository's own
* configuration and hooks), else "any". Never "none" for a program named by a path the machine
* does not own, a bare name found along PATH inside the project, a command with assignments in
* front (LD_PRELOAD=..., PYTHONPATH=...), or a program the read-only classifier does not pass.
*/
function commandLoads(c, opts, trusted) {
	if (!c.commandWord || c.argv[0] === "cd") return "none";
	if (c.assigns.length || c.argv.length === 0) return "any";
	const prog = c.argv[0];
	let named = c.argv;
	if (prog.includes("/")) {
		if (!trusted(prog, c.cwd)) return "any";
		named = [path.basename(prog), ...c.argv.slice(1)];
	} else {
		const pathVar = c.path ?? linePathOf(opts);
		const found = pathVar !== null ? onPath(prog, pathVar, c.cwd) : null;
		if (found !== null && (isInside$1(opts.projectDir, found) || isInside$1(opts.projectDir, realpathNearestSync(found)))) return "any";
	}
	if (named[0] === "git") return "git";
	if (PLAIN_PROGRAMS.has(named[0])) return "none";
	const v = classifyArgv(named[0] === "sed" || named[0] === "gsed" ? [named[0], ...sedWithoutInPlace(named.slice(1))] : named);
	if (v.readOnly) return v.git || v.gitImplicit ? "git" : "none";
	return "any";
}
/**
* What the line's simple commands may load, decided per command with the engine's reader, or
* null when the line is not read exactly (the coarser per-word reading then decides).
*/
function lineLoads(text, cwd, home, opts) {
	const ctx = shellContextOf(cwd, home, opts);
	const p = parseCompound(text, ctx, { fileRedirects: true });
	if (!p.ok) return null;
	let loads = "none";
	for (const c of p.commands) {
		const l = commandLoads(c, opts, ctx.trustedProgram);
		if (l === "any") return "any";
		if (l === "git") loads = "git";
	}
	return loads;
}
function usesOf(event, cwd, home, opts) {
	const at = (p) => path.resolve(cwd, expandHome(p, home));
	const uses = [];
	let loadsCode = "none";
	let runsPython = false;
	let gitNoHooks = true;
	if (event.kind === "read") {
		for (const r of event.reads ?? []) if (!r.listOnly) uses.push({
			abs: at(r.path),
			how: "read",
			recursive: r.recursive === true
		});
	} else if (event.kind === "fs-write") {
		for (const w of event.writes ?? []) if (w.op === "edit") uses.push({
			abs: at(w.path),
			how: "edit",
			recursive: false
		});
	} else if (event.kind === "shell") {
		const text = event.command?.text ?? "";
		const runWords = /* @__PURE__ */ new Set();
		let contentFree = event.command?.dialect === "posix" && !text.includes("`");
		if (event.command?.dialect === "posix") {
			let onlyGit = true;
			let prevWords = [];
			for (const seg of segments(text)) {
				const p = programOf(seg.words);
				const words = seg.words;
				if (!p) {
					prevWords = words;
					continue;
				}
				contentFree &&= CONTENT_FREE.has(p.prog) && !words.includes("<") && !words.includes("<<<");
				const argv0 = words.find((w) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) ?? "";
				if (argv0.includes("/")) runWords.add(argv0);
				if (INTERPRETERS$1.has(p.prog)) {
					let script = null;
					for (let i = 0; i < p.args.length; i++) {
						const a = p.args[i];
						if (/^-(?:[cemp]|-command|-eval|-module)?$/.test(a) || /^-[A-Za-z]*[cem]$/.test(a)) break;
						if (/^<[^<]/.test(a)) {
							runWords.add(a.slice(1));
							continue;
						}
						if (a === "<" || a === "<<<") {
							if (a === "<" && p.args[i + 1] !== void 0) runWords.add(p.args[i + 1]);
							i++;
							continue;
						}
						if (/^-(?:X|W|r|-require|-import|-loader)$/.test(a)) {
							i++;
							continue;
						}
						if (!a.startsWith("-")) {
							script = a;
							break;
						}
					}
					if (script !== null) runWords.add(script);
					for (const w of seg.pipedFromPrev ? prevWords : []) for (const x of [w, ...pathWords(w)]) runWords.add(x);
				}
				if (!PLAIN_PROGRAMS.has(p.prog)) {
					runsPython ||= !(p.prog === "sed" && !sedExecutes(p.args));
					loadsCode = "any";
					onlyGit &&= p.prog === "git";
					if (p.prog === "git") {
						const sub = p.args.find((a) => !a.startsWith("-"));
						gitNoHooks &&= !p.args.some((a) => a === "-c" || a.startsWith("--exec-path") || a.startsWith("-c")) && GIT_NO_HOOK_SUBCOMMANDS.has(sub ?? "");
					}
				}
				prevWords = words;
			}
			if (loadsCode === "any" && onlyGit) loadsCode = "git";
			loadsCode = lineLoads(text, cwd, home, opts) ?? loadsCode;
		} else {
			loadsCode = "any";
			runsPython = true;
		}
		for (const w of contentFree ? [] : pathWords(text)) {
			const glob = isGlob(w);
			const base = glob ? w.slice(0, w.search(/[*?[]/)).replace(/[^/]*$/, "") || "." : w;
			uses.push({
				abs: at(base),
				how: runWords.has(w) ? "run" : "mention",
				recursive: glob,
				word: w
			});
		}
	} else if (event.kind === "mcp" || event.kind === "unknown") {
		const seen = /* @__PURE__ */ new Set();
		const walk = (v, d) => {
			if (d > 16 || seen.size > 256) return;
			if (typeof v === "string" && v.length > 0 && v.length < 4096 && !v.includes("\n") && !/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) seen.add(v);
			else if (Array.isArray(v)) v.forEach((x) => walk(x, d + 1));
			else if (v && typeof v === "object") Object.values(v).forEach((x) => walk(x, d + 1));
		};
		walk(event.params, 0);
		for (const v of seen) {
			const abs = at(v);
			if (fs.existsSync(abs)) uses.push({
				abs,
				how: "mention",
				recursive: false,
				word: v
			});
		}
	} else if (event.kind === "skill") {
		const name = (event.skill ?? "").replace(/^\//, "");
		for (const s of opts.skills?.verified ?? []) if (s.name === name) uses.push({
			abs: s.dir,
			how: "load",
			recursive: true
		});
	}
	for (const u of uses) if (!u.recursive) try {
		u.recursive = fs.lstatSync(u.abs).isDirectory();
	} catch {}
	return {
		uses,
		loadsCode,
		gitNoHooks,
		runsPython
	};
}
/** Where a person accepts a change outside the agent (the adapter's own command, never a tool call). */
const ACCEPT_HINT = "a person accepts it outside the agent (in Enclawed Code: `ecwctl files accept`; `ecwctl files` shows the change and can put it back); a git commit that includes it does not accept it";
const CONTAINMENT = "Enclawed's containment (the project read-write and nothing else, a snapshot first, no network)";
/**
* Whether the call only reads: a Read tool call, or a POSIX line the strict read-only classifier
* (./shell-readonly.ts classifyCompound) accepts. Such a call builds, runs, sources and imports
* nothing, so reading a changed file with it is not running its code. `git` says whether the line
* runs git, which still reads the repository's own configuration (hooks, diff drivers), so a
* changed one of those still counts as code it runs. Null: not read-only.
*/
function readOnlyCall(event, cwd, home, opts) {
	if (event.kind === "read") return { git: false };
	if (event.kind === "shell" && event.command?.dialect === "posix") {
		const v = classifyCompound(event.command.text ?? "", shellContextOf(cwd, home, opts));
		return v.readOnly ? { git: v.gits.length > 0 } : null;
	}
	return null;
}
const linkish = (f) => f.status.entry?.kind === "link" || f.status.entry?.kind === "special";
const cache$1 = /* @__PURE__ */ new WeakMap();
const finalized = /* @__PURE__ */ new WeakMap();
function callText(event) {
	return event.kind === "shell" ? `Command (quoted as the agent gave it): ${quoteUntrusted(event.command?.text ?? "", { max: 400 })}` : `Tool (name as given): ${quoteUntrusted(event.tool, { max: 120 })}`;
}
const VERB = {
	read: "read",
	edit: "edited",
	mention: "used",
	run: "run",
	load: "loaded"
};
const USE_VERB = {
	read: "read",
	edit: "edit",
	mention: "use",
	run: "run",
	load: "load"
};
const more = (xs, what) => xs.length > 1 ? ` (${xs.length - 1} more ${what}: ${xs.slice(1, 6).map((x) => showPath(x.path)).join(", ")}${xs.length > 6 ? ", ..." : ""})` : "";
function assess(event, opts) {
	const none = {
		deny: null,
		always: null,
		uncontained: null,
		used: [],
		commit: null
	};
	const ledger = opts.fileIntegrity;
	if (!ledger || ![
		"read",
		"fs-write",
		"shell",
		"mcp",
		"skill",
		"unknown"
	].includes(event.kind)) return none;
	const cwd = path.isAbsolute(event.cwd) ? event.cwd : opts.projectDir;
	const used = usesOf(event, cwd, opts.home ?? null, opts);
	const uses = used.uses;
	const readOnly = readOnlyCall(event, cwd, opts.home ?? null, opts);
	const loadsCode = readOnly ? readOnly.git ? "git" : "none" : used.loadsCode;
	const roots = [];
	let whole = loadsCode === "any";
	for (const u of uses.filter((x) => x.recursive)) for (const abs of new Set([u.abs, realpathNearestSync(u.abs)])) {
		const rel = ledger.relOf(abs);
		if (rel) roots.push(rel);
		else if (isInside$1(path.resolve(abs), ledger.root)) whole = true;
	}
	if (loadsCode === "git") roots.push(".git/config", ".git/hooks", ".gitattributes", ".gitmodules", ...ledger.gitConfigPaths());
	if (whole) ledger.rescan();
	else if (roots.length) ledger.rescan(roots);
	const owned = (rel) => {
		const abs = path.join(ledger.root, rel);
		return ledger.own !== null && (isInside$1(ledger.own, abs) || isInside$1(path.dirname(ledger.own), abs)) || (opts.protected ? isProtectedPath(opts.protected, [abs]) : false) || (opts.secretPaths ?? []).some((x) => isInside$1(x, abs));
	};
	const rels = /* @__PURE__ */ new Map();
	const changedNow = ledger.changes();
	for (const u of uses) for (const abs of new Set([u.abs, realpathNearestSync(u.abs)])) {
		const rel = ledger.relOf(abs);
		const top = rel ?? (path.resolve(abs) === ledger.root ? "" : null);
		if (top === null) continue;
		if (rel && !owned(rel)) rels.set(rel, pick(rels.get(rel), u));
		if (u.recursive) {
			for (const c of Object.keys(changedNow)) if ((top === "" || c.startsWith(`${top}/`)) && !owned(c)) rels.set(c, pick(rels.get(c), u));
		}
	}
	const findings = ledger.check([...rels.keys()]).filter((st) => st.state === "changed" || st.state === "approved").map((st) => {
		const abs = path.join(ledger.root, st.path);
		return {
			status: st,
			how: rels.get(st.path).how,
			abs,
			why: execClassOf(abs, st.path, st.entry, opts)
		};
	});
	const always = [];
	const uncontained = [];
	const usedFiles = [];
	for (const f of findings) if (event.kind === "fs-write") usedFiles.push(f);
	else if (linkish(f)) (event.kind === "shell" && !readOnly ? uncontained : always).push(f);
	else if (event.kind === "read" || readOnly && (f.how === "read" || f.how === "mention")) usedFiles.push(f);
	else if (event.kind === "skill") always.push(f);
	else if (event.kind === "shell") (f.how === "run" || f.how === "load" || f.why !== null && (loadsCode === "any" || loadsCode === "git" && (!used.gitNoHooks || GIT_CONFIG.test(f.status.path))) ? uncontained : usedFiles).push(f);
	else (f.why !== null ? always : usedFiles).push(f);
	let reached = [];
	if (loadsCode !== "none") {
		if (used.runsPython) ledger.reverifyBytecode();
		const named = new Set(findings.map((f) => f.status.path));
		reached = Object.values(ledger.changes()).filter((c) => c.after !== null && !named.has(c.path) && !owned(c.path) && (loadsCode === "any" || GIT_CONFIG.test(c.path)) && (used.runsPython || !BYTECODE.test(c.path))).filter((c) => execClassOf(path.join(ledger.root, c.path), c.path, c.after, opts) !== null).toSorted((a, b) => cmp(a.path, b.path));
	}
	const a = {
		...none,
		used: usedFiles
	};
	if (always.length) {
		const f = always[0];
		const what = f.status.entry?.kind === "link" ? "a symbolic link, which would be followed" : f.status.entry?.kind === "special" ? "not a regular file" : event.kind === "skill" ? "part of the skill that would be loaded" : `${f.why ?? "code"}, handed to a tool that may run it outside ${CONTAINMENT}`;
		a.always = {
			code: FILE_CHANGED_CODE,
			files: always.map((x) => x.status),
			why: `the file ${showPath(f.status.path)} was changed outside the agent (${changeSummary(f.status.change)}), and it is ${what}${more(always.map((x) => x.status), "such files")}`
		};
	}
	if (uncontained.length || reached.length) {
		const f = uncontained[0];
		const why = f ? `the file ${showPath(f.status.path)} was changed outside the agent (${changeSummary(f.status.change)}), and it is ${linkish(f) ? "a symbolic link or special file" : f.why ?? "a file the agent would run as code"} that this command would ${USE_VERB[f.how]} outside ${CONTAINMENT}${more(uncontained.map((x) => x.status), "such files")}` : `this command may load code of the project, and ${showPath(reached[0].path)} was changed outside the agent (${changeSummary(reached[0])}); it is ${execClassOf(path.join(ledger.root, reached[0].path), reached[0].path, reached[0].after, opts)}, and the command would run outside ${CONTAINMENT}${more(reached, "such files")}`;
		a.uncontained = {
			code: FILE_CHANGED_EXEC_CODE,
			files: [...uncontained.map((x) => x.status), ...reached.map((c) => ({
				path: c.path,
				state: "changed",
				entry: c.after,
				change: c
			}))],
			why: `${why}. Code from a file changed outside the agent runs without asking only contained, until ${ACCEPT_HINT}. Approve only if you made or reviewed the change`
		};
	}
	return a;
}
const RANK = {
	mention: 0,
	read: 1,
	edit: 2,
	run: 3,
	load: 4
};
const pick = (a, b) => a && RANK[a.how] >= RANK[b.how] ? a : b;
function assessed(event, opts) {
	let a = cache$1.get(event);
	if (!a) {
		try {
			a = assess(event, opts);
		} catch (err) {
			a = {
				deny: deny([FILE_CHANGED_EXEC_CODE], `the record of the project's files could not be checked (${quoteUntrusted(err?.message ?? String(err), { max: 200 })}), so whether this call runs code from a file changed outside the agent is unknown. ${callText(event)}`, null),
				always: null,
				uncontained: null,
				used: [],
				commit: null
			};
		}
		cache$1.set(event, a);
	}
	return a;
}
/**
* The deny half: only fail closed (the record could not be read or
* checked). A change outside the agent is never denied by itself; it is
* asked about only where code from it would run outside containment (the
* ask half). Goes before every rule that may ask or allow (it also rescans
* the project for the call).
*/
async function fileIntegrityDenyRule(event, opts) {
	return assessed(event, opts).deny;
}
/**
* The ask half, given the decision the call's own rules reached (`decided`;
* null: as if not contained). Asked of a person (denied where no person can
* be asked):
*   - code from a changed file run outside containment (not when `decided`
*     runs the call contained: then allowed, recorded as "contained");
*   - a changed link or special file followed, a skill loaded from changed
*     files, a changed code file handed to an MCP or unknown tool;
* Reads, edits and other uses of changed files are allowed and recorded
* ("used", "inspected"). Null: nothing to ask. Goes after the call's own
* rules (the engine merges both reasons into one question).
*/
async function fileIntegrityAskRule(event, opts, decided = null) {
	if (finalized.has(event)) return finalized.get(event) ?? null;
	const a = assessed(event, opts);
	const ledger = opts.fileIntegrity;
	if (a.deny || !ledger) return null;
	const contained = Boolean(decided?.contain) && decided?.outcome !== "deny";
	const parts = [];
	if (a.always) parts.push(a.always);
	if (a.uncontained && contained) ledger.noteContained(a.uncontained.files.map((x) => x.path), `runs contained (${a.uncontained.files.map((x) => `${x.path}: ${x.change ? changeSummary(x.change) : "changed"}`).join("; ").slice(0, 1500)})`);
	else if (a.uncontained) parts.push(a.uncontained);
	if (a.used.length) {
		const inspected = a.used.filter((f) => f.why !== null);
		const plain = a.used.filter((f) => f.why === null);
		const detail = (xs) => xs.map((x) => `${x.status.path}${x.why ? ` (${x.why})` : ""}: ${changeSummary(x.status.change)}`).join("; ").slice(0, 1500);
		if (inspected.length) ledger.noteInspected(inspected.map((x) => x.status.path), `${event.kind === "fs-write" ? "edited by the agent" : "read as text, not run"} (${detail(inspected)})`);
		if (plain.length) ledger.noteUsed(plain.map((x) => x.status.path), `${event.kind === "fs-write" ? "edited by the agent" : `${VERB[plain[0].how]} by an allowed call`} (${detail(plain)})`);
	}
	if (a.commit) parts.push({
		code: GIT_COMMIT_ACCEPTS_CODE,
		files: [],
		why: a.commit.why
	});
	if (!parts.length) {
		finalized.set(event, null);
		return null;
	}
	const d = personOnly([...new Set(parts.map((p) => p.code))], `${parts.map((p) => p.why).join(". Also: ")}. ${callText(event)}`, a.uncontained && !contained ? CAPABILITY.SPAWN_PROC : CAPABILITY.FS_READ, event);
	const files = parts.flatMap((p) => p.files);
	const detail = parts.map((p) => `${p.code}: ${p.files.length ? p.files.map((x) => `${x.path} (${x.change ? changeSummary(x.change) : "changed"})`).join("; ") : "git commit"}`).join(" | ").slice(0, 1500);
	if (d.outcome === "ask") ledger.noteAsked(event.callId, files, detail, a.commit ? {
		dir: a.commit.dir,
		head: a.commit.head
	} : null);
	else ledger.noteBlocked(files.map((x) => x.path), `${detail} (no person to ask)`);
	finalized.set(event, d);
	return d;
}
/**
* The content a gated write produces from `before` (null: no file): a Write
* its content, an Edit `old_string` replaced by `new_string` (the first, or
* every one with `replace_all`), applied in order for several edits. Null when
* the input cannot produce a result (an Edit whose old text is absent).
* Adapters hash it for FileIntegrityLedger.noteGatedWrite's expectedSha256.
*/
function gatedWriteResult(before, input) {
	if (typeof input.content === "string") return input.content;
	const edits = Array.isArray(input.edits) ? input.edits : [input];
	let text = before;
	for (const e of edits) {
		if (text === null || typeof e.old_string !== "string" || typeof e.new_string !== "string") return null;
		if (e.old_string === "" || !text.includes(e.old_string)) return null;
		text = e.replace_all === true ? text.split(e.old_string).join(e.new_string) : text.replace(e.old_string, () => e.new_string);
	}
	return text;
}
/**
* The call kinds bracketed with begin/endAuditedAction: those whose effects
* on files are not known by path, and reads (what a read shows must be what
* was decided: a file swapped while it runs withholds its output).
*/
function bracketsAuditedAction(kind) {
	return kind === "shell" || kind === "mcp" || kind === "skill" || kind === "unknown" || kind === "read";
}
//#endregion
//#region src/enclawed/adapter/package-json-inert.ts
/** Top-level keys whose change starts nothing. */
const INERT_KEYS = new Set([
	"name",
	"version",
	"description",
	"keywords",
	"homepage",
	"bugs",
	"license",
	"licenses",
	"author",
	"contributors",
	"maintainers",
	"funding",
	"repository",
	"private",
	"files",
	"engines",
	"os",
	"cpu"
]);
/** Dependency lists: their names and registry specifiers are checked when they change. */
const DEPENDENCY_KEYS = new Set([
	"dependencies",
	"devDependencies",
	"peerDependencies",
	"optionalDependencies"
]);
const PACKAGE_NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;
/** A version, range or tag: no ":", "/", "#" or "@" (file:, git, URLs, owner/repo, aliases). */
const REGISTRY_SPEC = /^[0-9A-Za-z.+~^<>=*| -]{1,128}$/;
/** Strict JSON: one value, objects as Maps, null on any duplicate key or syntax error. */
function parseStrictJson(text) {
	let i = 0;
	const ws = () => {
		while (i < text.length && " 	\n\r".includes(text[i])) i++;
	};
	const fail = () => {
		throw new Error("json");
	};
	const str = () => {
		if (text[i] !== "\"") fail();
		const start = i;
		i++;
		while (i < text.length && text[i] !== "\"") {
			if (text[i] === "\\") i++;
			else if (text.charCodeAt(i) < 32) fail();
			i++;
		}
		if (text[i] !== "\"") fail();
		i++;
		return JSON.parse(text.slice(start, i));
	};
	const value = (depth) => {
		if (depth > 64) fail();
		ws();
		const c = text[i];
		if (c === "{") {
			i++;
			const m = /* @__PURE__ */ new Map();
			ws();
			if (text[i] === "}") {
				i++;
				return m;
			}
			let more = true;
			while (more) {
				ws();
				const k = str();
				if (m.has(k)) fail();
				ws();
				if (text[i] !== ":") fail();
				i++;
				m.set(k, value(depth + 1));
				ws();
				more = text[i] === ",";
				if (more) i++;
			}
			if (text[i] !== "}") fail();
			i++;
			return m;
		}
		if (c === "[") {
			i++;
			const a = [];
			ws();
			if (text[i] === "]") {
				i++;
				return a;
			}
			let more = true;
			while (more) {
				a.push(value(depth + 1));
				ws();
				more = text[i] === ",";
				if (more) i++;
			}
			if (text[i] !== "]") fail();
			i++;
			return a;
		}
		if (c === "\"") return str();
		const m = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(i));
		if (!m) fail();
		i += m[0].length;
		return JSON.parse(m[0]);
	};
	try {
		const v = value(0);
		ws();
		return i === text.length ? v : void 0;
	} catch {
		return;
	}
}
function same(a, b) {
	if (a instanceof Map || b instanceof Map) {
		if (!(a instanceof Map) || !(b instanceof Map) || a.size !== b.size) return false;
		for (const [k, v] of a) if (!b.has(k) || !same(v, b.get(k))) return false;
		return true;
	}
	if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, k) => same(x, b[k]));
	return a === b;
}
const registryDeps = (v) => v === void 0 || v instanceof Map && [...v].every(([name, spec]) => PACKAGE_NAME.test(name) && typeof spec === "string" && REGISTRY_SPEC.test(spec));
/**
* Whether writing `after` over `before` (null: no file yet) changes only what
* starts nothing. False when either is not one strict JSON object.
*/
function inertPackageJsonChange(before, after) {
	if (after === null) return false;
	const a = before === null ? /* @__PURE__ */ new Map() : parseStrictJson(before);
	const b = parseStrictJson(after);
	if (!(a instanceof Map) || !(b instanceof Map)) return false;
	for (const k of new Set([...a.keys(), ...b.keys()])) {
		if (same(a.get(k), b.get(k))) continue;
		if (DEPENDENCY_KEYS.has(k)) {
			if (!registryDeps(b.get(k))) return false;
			continue;
		}
		if (!INERT_KEYS.has(k)) return false;
	}
	return true;
}
//#endregion
//#region src/enclawed/adapter/protected-aliases.ts
const MAX_ENTRIES = 2e5;
const SKIP = new Set([".git", "node_modules"]);
const cache = /* @__PURE__ */ new Map();
/** Every symbolic link below `root` (.git and node_modules left out), with each directory's mtime. */
function indexOf(root) {
	const dirs = /* @__PURE__ */ new Map();
	const links = [];
	const stack = [root];
	let left = MAX_ENTRIES;
	while (stack.length) {
		const d = stack.pop();
		let ents;
		try {
			dirs.set(d, fs.lstatSync(d).mtimeMs);
			ents = fs.readdirSync(d, { withFileTypes: true });
		} catch {
			continue;
		}
		for (const e of ents) {
			if (--left < 0) return {
				dirs,
				links,
				complete: false
			};
			const p = path.join(d, e.name);
			if (e.isSymbolicLink()) links.push(p);
			else if (e.isDirectory() && !SKIP.has(e.name)) stack.push(p);
		}
	}
	return {
		dirs,
		links,
		complete: true
	};
}
/** The index of `root`, made again when any directory in it changed (one stat per directory). */
function currentIndex(root) {
	const known = cache.get(root);
	if (known) {
		let same = true;
		for (const [d, m] of known.dirs) try {
			if (fs.lstatSync(d).mtimeMs !== m) {
				same = false;
				break;
			}
		} catch {
			same = false;
			break;
		}
		if (same) return known;
	}
	const ix = indexOf(root);
	if (cache.size > 64) cache.clear();
	cache.set(root, ix);
	return ix;
}
/**
* The project's symbolic links whose own path is protected (`isProtected`),
* each with its real target. `complete` false: the project held more entries
* than are walked (callers treat a path they cannot place as protected).
*/
function protectedAliasesOf(root, isProtected) {
	let real;
	try {
		real = fs.realpathSync(root);
	} catch {
		return {
			aliases: [],
			complete: true
		};
	}
	const ix = currentIndex(real);
	const aliases = [];
	for (const l of ix.links) {
		if (!isProtected(l)) continue;
		try {
			aliases.push({
				real: fs.realpathSync(l),
				alias: l
			});
		} catch {}
	}
	return {
		aliases,
		complete: ix.complete
	};
}
/**
* The protected name `real` (a real path) is reached as through one of the
* project's protected links (`conf/settings.json` as `.claude/settings.json`),
* or null.
*/
function protectedAliasOf(root, real, isProtected) {
	const { aliases } = protectedAliasesOf(root, isProtected);
	for (const a of aliases) if (isInside$1(a.real, real)) {
		const rest = path.relative(a.real, real);
		const named = rest ? path.join(a.alias, rest) : a.alias;
		if (isProtected(named) || isProtected(a.alias)) return named;
	}
	return null;
}
//#endregion
//#region src/enclawed/adapter/rule-kit.ts
const conservativeShellClassifier = { classify: () => ({
	readOnly: false,
	code: "not-classified"
}) };
function memoryDecidedStore() {
	const m = /* @__PURE__ */ new Map();
	return {
		remember: (id, d) => {
			m.set(id, d);
			if (m.size > 4096) m.delete(m.keys().next().value);
		},
		recall: (id) => m.get(id) ?? null
	};
}
function hostOf(url) {
	try {
		return new URL(String(url)).hostname.toLowerCase();
	} catch {
		return null;
	}
}
/** The agent id kept in history entries and audit records: host, session and subagent. */
function historyAgentId(host, actor) {
	if (!actor.sessionId) return actor.subagentId ? `${host}:${actor.subagentId}` : host;
	return actor.subagentId ? `${host}:${actor.sessionId}/${actor.subagentId}` : `${host}:${actor.sessionId}`;
}
function actorOf(host, actor) {
	if (actor.subagentId) return `${host}:${actor.subagentId}`;
	return actor.sessionId ? `${host}:${actor.sessionId}` : host;
}
function contextOf(event, opts) {
	return {
		event,
		opts,
		fs: withSecretVerdicts(opts.fs ?? nodeFsProbe(), opts.secretScanCache ?? null),
		home: opts.home ?? null,
		cwd: path.isAbsolute(event.cwd) ? event.cwd : opts.projectDir
	};
}
//#endregion
//#region src/enclawed/adapter/path-rules.ts
const hasGlob = (p) => /[*?[]/.test(p);
/** One UTF-16 code unit as a RegExp escape, valid inside and outside a class. */
const unitEscape = (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`;
/** POSIX character classes of a bracket expression ([:alpha:]) as RegExp class members. */
const POSIX_CLASSES = {
	alpha: "a-zA-Z",
	digit: "0-9",
	alnum: "a-zA-Z0-9",
	upper: "A-Z",
	lower: "a-z",
	xdigit: "0-9A-Fa-f",
	space: "\\s",
	blank: " \\t",
	punct: "!-\\/:-@\\[-`{-~",
	cntrl: "\\u0000-\\u001f\\u007f",
	print: "\\u0020-\\u007e",
	graph: "\\u0021-\\u007e",
	word: "\\w"
};
/**
* The shell bracket expression that opens at glob[start] ("["), as a RegExp
* class and the index of its closing "]", or null when there is none (the "["
* is then literal).
*
* The word may be text that was never a glob: pathWords drops quotes, so a
* quoted regex (grep -P '[\x{200B}-\x{200D}]') arrives here as one. Every
* member is therefore emitted escaped and every range checked, so the result
* is always a valid RegExp (a throw here denied the whole call as
* "engine-error"). Where the shell's reading is ambiguous the class matches
* more, never less (a backslash is both an escape and itself; an unknown
* [:name:] is any character but "/"): a secret a glob reaches is still found.
*/
function bracketClass(glob, start) {
	let i = start + 1;
	const negate = glob[i] === "!" || glob[i] === "^";
	if (negate) i++;
	const members = [];
	let last = null;
	let anyChar = false;
	let first = true;
	for (; i < glob.length; first = false) {
		const c = glob[i];
		if (c === "]" && !first) {
			const body = members.join("");
			return {
				cls: anyChar ? "[^/]" : negate ? `[^/${body}]` : body ? `[${body}]` : "(?!)",
				end: i
			};
		}
		const kind = glob[i + 1];
		if (c === "[" && (kind === ":" || kind === "=" || kind === ".")) {
			const close = glob.indexOf(`${kind}]`, i + 2);
			if (close >= 0) {
				const name = glob.slice(i + 2, close);
				if (kind === ":" && POSIX_CLASSES[name]) {
					members.push(POSIX_CLASSES[name]);
					last = null;
				} else if (kind !== ":" && name.length === 1) {
					members.push(unitEscape(name));
					last = name;
				} else {
					anyChar = true;
					last = null;
				}
				i = close + 2;
				continue;
			}
		}
		if (c === "\\" && i + 1 < glob.length) {
			members.push(unitEscape("\\"), unitEscape(glob[i + 1]));
			last = glob[i + 1];
			i += 2;
			continue;
		}
		if (c === "-" && last !== null && i + 1 < glob.length && glob[i + 1] !== "]") {
			let hi = glob[i + 1];
			let step = 2;
			if (hi === "\\" && i + 2 < glob.length) {
				members.push(unitEscape("\\"));
				hi = glob[i + 2];
				step = 3;
			}
			if (!(hi === "[" && /^[:=.]$/.test(glob[i + step] ?? ""))) {
				members.push(last.charCodeAt(0) <= hi.charCodeAt(0) ? `${unitEscape(last)}-${unitEscape(hi)}` : unitEscape(hi));
				last = null;
				i += step;
				continue;
			}
		}
		members.push(unitEscape(c));
		last = c;
		i++;
	}
	return null;
}
/**
* A shell glob as an anchored RegExp over absolute paths. It matches the word
* literally as well: quotes are gone by now, and a pattern the shell cannot
* expand is passed on as it is.
*/
function globRegExp(glob, dotGlob = false) {
	let re = "";
	for (let i = 0; i < glob.length; i++) {
		const c = glob[i];
		const b = c === "[" ? bracketClass(glob, i) : null;
		if ((c === "*" || c === "?" || b) && (i === 0 || glob[i - 1] === "/")) re += dotGlob ? "(?!\\.\\.?(?:/|$))" : "(?!\\.)";
		if (c === "*" && glob[i + 1] === "*") {
			re += ".*";
			while (glob[i + 1] === "*") i++;
		} else if (c === "*") re += "[^/]*";
		else if (c === "?") re += "[^/]";
		else if (b) {
			re += b.cls;
			i = b.end;
		} else re += unitEscape(c);
	}
	const literal = Array.from({ length: glob.length }, (_, k) => unitEscape(glob[k])).join("");
	return new RegExp(`^(?:${re}|${literal})$`, "i");
}
function ancestors(p) {
	const out = [];
	let d = path.dirname(p);
	while (d !== path.dirname(d)) {
		out.push(d);
		d = path.dirname(d);
	}
	return out;
}
/**
* Whether the session's shell lets a pattern match a leading dot (dotglob,
* GLOB_DOTS), from its snapshot (ShellDefinitions.options). Shell definitions
* not known: as if it does (a pattern then reaches more names, never fewer).
*/
function dotGlobOf(ctx) {
	const d = ctx.opts.shellDefinitions;
	if (!d || d === "unknown" || typeof d !== "object") return true;
	return d.options?.dotGlob === true;
}
function meetsSecret(ctx, abs, secrets, ancestorsToo) {
	if (hasGlob(abs)) {
		const dots = dotGlobOf(ctx);
		const re = globRegExp(abs, dots);
		for (const s of secrets) {
			if (re.test(s)) return {
				secret: s,
				how: "matches"
			};
			if (ancestorsToo && ancestors(s).some((a) => re.test(a))) return {
				secret: s,
				how: "searches a directory that contains"
			};
			if (ancestors(abs).some((a) => hasGlob(a) ? globRegExp(a, dots).test(s) : isInside$1(s, a))) return {
				secret: s,
				how: "is inside"
			};
		}
		return null;
	}
	const real = ctx.fs.realpathNearest(abs);
	for (const s of secrets) {
		if (isInside$1(s, abs) || isInside$1(s, real)) return {
			secret: s,
			how: "is inside"
		};
		if (ancestorsToo && (isInside$1(abs, s) || isInside$1(real, s))) return {
			secret: s,
			how: "searches a directory that contains"
		};
	}
	const linked = ctx.fs.sameInodeAs(real, secrets);
	if (linked) return {
		secret: linked,
		how: "is a hard link to"
	};
	if (ancestorsToo) {
		const via = linkedSecretBelow(real, secrets.map((s) => ({
			path: s,
			include: () => true
		})), (t) => {
			const s = secrets.find((x) => isInside$1(x, t) || isInside$1(t, x));
			return s ? {
				path: s,
				what: "a secret"
			} : null;
		}, "a secret");
		if (via) return {
			secret: via.path,
			how: "searches a directory with a link to"
		};
	}
	return null;
}
function literalForms(p, home, cwd) {
	const forms = [p];
	if (home && isInside$1(home, p) && comparablePath(home) !== comparablePath(p)) {
		const rel = path.relative(home, p);
		forms.push(`~/${rel}`, `$home/${rel}`, `\${home}/${rel}`);
	}
	if (cwd && isInside$1(cwd, p) && comparablePath(cwd) !== comparablePath(p)) forms.push(path.relative(cwd, p));
	return forms;
}
const GREP_FAMILY = new Set([
	"grep",
	"egrep",
	"fgrep",
	"rg",
	"ag",
	"ack",
	"zgrep"
]);
/** A secret a command names, literally (also through ~ / $HOME / a relative path) or by a word resolving onto it. */
/**
* Does `text` name the path `form` (or something below it, or a pattern
* that starts with it): an occurrence that ends where a name ends, not one
* that only shares its first letters with a longer name (`/x/h` in `/x/home`).
*/
function mentionsPath(text, form) {
	for (let i = text.indexOf(form); i >= 0; i = text.indexOf(form, i + 1)) {
		const next = text[i + form.length];
		if (next === void 0 || !/[\p{L}\p{N}_.+@%~-]/u.test(next)) return true;
	}
	return false;
}
function commandNamesSecret(ctx, command, secrets) {
	if (!secrets.length) return null;
	const text = command.normalize("NFC").toLowerCase();
	for (const s of secrets) if (literalForms(s, ctx.home, ctx.cwd).some((f) => f && mentionsPath(text, f.normalize("NFC").toLowerCase()))) return s;
	const words = pathWords(command);
	const prog = words.length > 0 ? path.basename(words[0]) : "";
	const searcher = GREP_FAMILY.has(prog) && (!/^(?:grep|egrep|fgrep|zgrep)$/.test(prog) || /(^|\s)-[a-zA-Z]*[rR]|--recursive|--dereference-recursive|--directories=recurse|-d\s*recurse/.test(command));
	for (const w of words.slice(1)) {
		const hit = meetsSecret(ctx, path.resolve(ctx.cwd, expandHome(w, ctx.home)), secrets, searcher);
		if (hit) return hit.secret;
	}
	for (const w of attachedOptionValues(command)) {
		const hit = meetsSecret(ctx, path.resolve(ctx.cwd, expandHome(w, ctx.home)), secrets, false);
		if (hit) return hit.secret;
	}
	if (searcher && words.length === 1) return meetsSecret(ctx, ctx.cwd, secrets, true)?.secret ?? null;
	return null;
}
const REMOVERS = new Set([
	"rm",
	"rmdir",
	"shred",
	"unlink",
	"trash",
	"trash-put",
	"mv",
	"find",
	"rsync",
	"gio",
	"git",
	"tar",
	"zip",
	"chmod",
	"chown",
	"chgrp",
	"perl",
	"python",
	"python3",
	"node",
	"ruby"
]);
/** A shell pattern over an absolute path as a regular expression (`*` and `?` within one name, `[...]` as is). */
function globRegex(pattern) {
	let re = "";
	for (let i = 0; i < pattern.length; i++) {
		const c = pattern[i];
		if (c === "*") re += "[^/]*";
		else if (c === "?") re += "[^/]";
		else if (c === "[") {
			const end = pattern.indexOf("]", i + 1);
			if (end < 0) re += "\\[";
			else {
				re += `[${pattern.slice(i + 1, end).replace(/^!/, "^").replace(/\\/g, "\\\\")}]`;
				i = end;
			}
		} else re += c.replace(/[.+^${}()|\\]/g, "\\$&");
	}
	try {
		return new RegExp(`^${re}$`);
	} catch {
		return /^$/;
	}
}
/** A path and every folder above it. */
function ancestorsOf(p) {
	const out = [];
	for (let q = p;; q = path.dirname(q)) {
		out.push(q);
		if (path.dirname(q) === q) return out;
	}
}
/** Interpreters whose one-liners are read for a tree they remove. */
const INTERPRETERS = new Set([
	"perl",
	"python",
	"python3",
	"node",
	"ruby",
	"bun",
	"deno"
]);
/** Programs that run the next word as the command (their own options skipped). */
const WRAPPERS = new Set([
	"env",
	"command",
	"builtin",
	"exec",
	"nice",
	"ionice",
	"nohup",
	"time",
	"timeout",
	"sudo",
	"doas",
	"busybox",
	"stdbuf",
	"chrt",
	"setsid"
]);
/** The simple commands of a line, split at ; & | && || and newlines outside quotes. */
function simpleCommands(line) {
	const out = [];
	let cur = "";
	let q = null;
	for (let i = 0; i < line.length; i++) {
		const c = line[i];
		if (q) {
			cur += c;
			if (c === q) q = null;
			else if (c === "\\" && q === "\"" && i + 1 < line.length) cur += line[++i];
			continue;
		}
		if (c === "'" || c === "\"") {
			q = c;
			cur += c;
		} else if (c === "\\" && i + 1 < line.length) cur += c + line[++i];
		else if (c === ";" || c === "&" || c === "|" || c === "\n") {
			out.push(cur);
			cur = "";
		} else cur += c;
	}
	out.push(cur);
	return out.filter((x) => x.trim());
}
/** A simple command's words, split at whitespace outside quotes (a quoted word keeps its spaces and newlines). */
function shellWords(seg) {
	const out = [];
	let cur = "";
	let q = null;
	let has = false;
	for (let i = 0; i < seg.length; i++) {
		const c = seg[i];
		if (q) {
			cur += c;
			if (c === q) q = null;
		} else if (c === "'" || c === "\"") {
			q = c;
			cur += c;
			has = true;
		} else if (/\s/.test(c)) {
			if (has) out.push(cur);
			cur = "";
			has = false;
		} else {
			cur += c;
			has = true;
		}
	}
	if (has) out.push(cur);
	return out;
}
/** A shell word as the shell would pass it, for this purpose: quotes and escapes off. */
function unquoted(w) {
	return w.replace(/^\$'(.*)'$/, "$1").replace(/["'\\]/g, "");
}
/** A protected path inside a folder some simple command of `command` removes, moves away or locks. */
function removedProtected(ctx, command, prot) {
	const home = ctx.home ?? "";
	let cwd = ctx.cwd;
	for (const seg of simpleCommands(command)) {
		const words = shellWords(seg).map((w) => unquoted(w).replace(/^\$\{?HOME\}?(?=\/|$)/, home));
		const cdAt = words[0] === "builtin" || words[0] === "command" ? 1 : 0;
		if (words[cdAt] === "cd" || words[cdAt] === "pushd") {
			const to = words.slice(cdAt + 1).find((w) => w !== "--" && !/^-[LPe@]+$/.test(w));
			cwd = path.resolve(cwd, expandHome(to ?? home, ctx.home));
			continue;
		}
		const envC = words[0] === "env" ? words.findIndex((w) => w === "-C" || w.startsWith("--chdir")) : -1;
		if (envC >= 0) {
			const dir = words[envC].startsWith("--chdir=") ? words[envC].slice(8) : words[envC + 1];
			if (dir) cwd = path.resolve(cwd, expandHome(dir, ctx.home));
			words.splice(envC, words[envC].startsWith("--chdir=") ? 1 : 2);
		}
		let k = 0;
		while (k < words.length && (WRAPPERS.has(path.basename(words[k])) || /^-|^\d+[smhd]?$|^[A-Z_]+=/.test(words[k]))) k++;
		const prog = path.basename(words[k] ?? "");
		if (!REMOVERS.has(prog) && !INTERPRETERS.has(prog) && !/^python3\.\d+$/.test(prog)) continue;
		const args = words.slice(k + 1);
		const opts = args.filter((w) => w.startsWith("-"));
		let operands = args.filter((w) => !w.startsWith("-"));
		if (prog === "find" && !args.some((a) => a === "-delete" || a === "-exec" || a === "-execdir")) continue;
		if (prog === "rsync" && !opts.some((o) => o.startsWith("--delete") || o === "--remove-source-files")) continue;
		if (prog === "git") {
			const c = args.indexOf("-C");
			if (args.find((a, n) => !a.startsWith("-") && args[n - 1] !== "-C") !== "clean" || !opts.some((o) => /^-[a-zA-Z]*f|^--force$/.test(o))) continue;
			operands = [c >= 0 ? args[c + 1] ?? "." : "."];
		}
		if (prog === "tar" && !opts.some((o) => o === "--remove-files")) continue;
		if (prog === "zip" && !opts.some((o) => /^-[a-zA-Z]*m/.test(o))) continue;
		if ([
			"chmod",
			"chown",
			"chgrp"
		].includes(prog)) {
			if (!opts.some((o) => /^-[a-zA-Z]*R|^--recursive$/.test(o))) continue;
			operands = operands.slice(1);
		}
		if (INTERPRETERS.has(prog) || /^python3\.\d+$/.test(prog)) {
			const code = args.join(" ");
			if (!/(?<![A-Za-z0-9_])(?:rmtree|rmSync|rm_rf|unlink|unlinkSync|remove_tree|rmdir|rmdirSync|rm)\s*\(/.test(code)) continue;
			operands = (code.match(/(?<![A-Za-z0-9_/])(?:~(?:\/[^\s'"(),;]*)?|\/[A-Za-z0-9._~-][^\s'"(),;]*)/g) ?? []).map((w) => w.replace(/^~(?=\/|$)/, home));
		}
		if (prog === "mv") operands = operands.slice(0, -1);
		for (const w of operands) {
			const abs = path.resolve(cwd, expandHome(w, ctx.home));
			if (/[*?[]/.test(abs)) {
				const re = globRegex(abs);
				const hit = prot.paths.find((q) => ancestorsOf(q).some((a) => re.test(a)));
				if (hit) return hit;
				continue;
			}
			const real = ctx.fs.realpathNearest(abs);
			const hit = prot.paths.find((q) => isInside$1(real, q) || isInside$1(abs, q));
			if (hit) return hit;
		}
	}
	return null;
}
/** A protected path a command names, literally or by a word that resolves (symlink, hard link) onto it. */
function commandNamesProtected(ctx, command, prot) {
	const text = command.normalize("NFC").toLowerCase();
	for (const p of prot.paths) {
		if (prot.mentionExempt?.includes(p)) continue;
		if (literalForms(p, ctx.home, ctx.cwd).some((f) => f && mentionsPath(text, f.normalize("NFC").toLowerCase()))) return p;
	}
	const latch = prot.prefixes.find((x) => text.includes(x.basename));
	if (latch) return path.join(latch.dir, `${latch.basename}*`);
	const held = removedProtected(ctx, command, prot);
	if (held) return held;
	for (const w of pathWords(command)) {
		const abs = path.resolve(ctx.cwd, expandHome(w, ctx.home));
		const real = ctx.fs.realpathNearest(abs);
		if (isProtectedPath(prot, [abs, real])) return real;
		const link = ctx.fs.hardLink(real, prot);
		if (link?.kind === "protected") return link.match;
	}
	return null;
}
/** True when this session's history records that the file did not exist before an earlier write by this session. */
async function createdThisSession(ctx, realPath) {
	const sid = ctx.event.actor.sessionId;
	const store = ctx.opts.history.store;
	if (!sid || typeof store.list !== "function") return false;
	const own = `${ctx.opts.host}:${sid}`;
	let entries;
	try {
		entries = await store.list(realPath);
	} catch {
		return false;
	}
	if (entries.some((e) => e && !e.copyPattern && e.realPath === realPath && e.hash === null && (e.op === "write" || e.op === "edit") && typeof e.agentId === "string" && (e.agentId === own || e.agentId.startsWith(`${own}/`)))) return true;
	return createdByCheckedCall(ctx, realPath, sid);
}
/**
* The file-integrity trace says a checked call of this session (a contained run, an
* approved line, a redirect it decided) created this path, and the file is still exactly
* what the agent left (session 7b2243a5: a log a contained pip install wrote).
*/
function createdByCheckedCall(ctx, realPath, sid) {
	const ledger = ctx.opts.fileIntegrity ?? null;
	if (!ledger || !ledger.trace) return false;
	try {
		const rel = ledger.relOf(realPath);
		const t = rel ? ledger.sessionTouched(sid).find((x) => x.path === rel) : void 0;
		if (!t || t.ops[0] !== "create" || t.now?.kind !== "file") return false;
		const st = ledger.check([rel])[0];
		return st?.state === "clean" && st.entry?.kind === "file" && st.entry.sha256 === t.now.sha256;
	} catch {
		return false;
	}
}
/**
* Overwriting an existing file that git does not track: its only other copy
* would be Enclawed's own snapshot, so the write is irreversible and waits
* for a person. Allowed without one: a file git ignores (regenerable build
* output; credential files excepted), a file under an operator's
* overwritablePaths entry, a file this session itself created, a file outside
* any git work tree. git missing or failing asks (fail closed).
*/
async function untrackedOverwrite(ctx, realPath) {
	if (typeof realPath !== "string" || !path.isAbsolute(realPath)) return {
		code: "git-state-unknown",
		what: "could not be resolved"
	};
	if ((ctx.opts.overwritablePaths ?? []).some((e) => isInsideExact(e, realPath))) return null;
	if (/[\\/]\.git[\\/]info[\\/]exclude$/.test(realPath)) return null;
	const state = ctx.fs.gitTracking(realPath);
	if (state === "tracked" || state === "no-repo") return null;
	if (await createdThisSession(ctx, realPath)) return null;
	if (state === "ignored") {
		if (credentialPathOf(realPath, ctx.home)) return {
			code: "git-ignored",
			what: "git ignores (.gitignore) and that holds credentials"
		};
		return ctx.fs.gitTracking(path.dirname(realPath)) === "ignored" ? null : {
			code: "git-ignored",
			what: "git ignores (.gitignore) by its own name"
		};
	}
	if (state === "untracked") return {
		code: "git-untracked",
		what: "git does not track"
	};
	return {
		code: "git-state-unknown",
		what: "git could not classify (git is missing or failed; treated as untracked)"
	};
}
/** The system's temporary directories, as real paths. */
function tempRoots() {
	const out = /* @__PURE__ */ new Set();
	for (const d of [
		os.tmpdir(),
		"/tmp",
		"/var/tmp"
	]) try {
		out.add(fs.realpathSync(d));
	} catch {}
	return [...out];
}
/**
* `dir` as a real path when it is a private directory of this user: a
* directory (not a link once resolved), owned by this user, that no one else
* may enter or write (no group or other bits). Anything else is none: null.
*/
function ownPrivateDir(dir) {
	if (!dir || !path.isAbsolute(dir)) return null;
	try {
		const real = fs.realpathSync(dir);
		const st = fs.lstatSync(real);
		const uid = process.getuid?.();
		if (!st.isDirectory() || uid !== void 0 && st.uid !== uid || process.platform !== "win32" && (st.mode & 63) !== 0) return null;
		return real;
	} catch {
		return null;
	}
}
/**
* The temporary places the adapter declared this session's own: the
* session's private temporary directory (EngineOptions.privateTmp) and the
* agent CLI's own per-user temporary folders (EngineOptions.hostScratchRoots,
* an agent CLI's /tmp/<cli>-<uid>), each only while it is a private directory
* of this user. Declared by the adapter, never inferred from a name.
*/
function declaredTmp(ctx) {
	return [ctx.opts.privateTmp, ...ctx.opts.hostScratchRoots ?? []].map((d) => ownPrivateDir(d)).filter((d) => d !== null);
}
const TOOL_CACHE_NAME = /^(?:jest_|tsx-|ts-node|node-compile-cache|v8-compile-cache|babel|esbuild|vite|webpack|next|turbo|swc|jiti|parcel|nx|deno|bun|pnpm|npm|yarn|corepack|node-gyp|pip-|uv-|pycache|pytest-of-|mypy|ruff|pyright|go-build|gopls|cargo|rustc|sccache|ccache|hsperfdata_|vscode|\.)/i;
/**
* A temporary path no host tool keeps: below the temporary root `root`, every
* directory on the way to it either does not exist yet (the call creates it,
* or the file sits directly in the root) or is one of this session's own
* places or a directory above one (`session`: the project, the policy's
* scratch paths, the declared temporary places), and no name on the way is a host tool's cache. Any other existing
* directory was made by someone: a host tool keeps its cache in one and runs
* what it finds there later, so a file planted in it is not the agent's
* scratch.
*/
function freshTempPath(root, real, isDir, session) {
	const rel = path.relative(root, real);
	if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return false;
	const parts = rel.split(path.sep);
	if ((isDir ? parts : parts.slice(0, -1)).some((p) => TOOL_CACHE_NAME.test(p))) return false;
	const dirs = parts.slice(0, -1);
	let at = root;
	for (const part of dirs) {
		at = path.join(at, part);
		try {
			fs.lstatSync(at);
		} catch {
			continue;
		}
		if (!session.some((s) => isInside$1(at, s))) return false;
	}
	return true;
}
/** This session's own places a temporary path may lie in or above (freshTempPath). */
function sessionPlaces(ctx, declared) {
	const out = [ctx.fs.realpathNearest(ctx.opts.projectDir), ...declared];
	for (const p of ctx.opts.policy.scratchPaths ?? []) out.push(ctx.fs.realpathNearest(p));
	return out;
}
/**
* Is `abs` (real path `real`) a temporary place the agent may write with no
* person, and nothing that place may never be: Enclawed's own state and
* staged code, a file that configures what runs later, the home, the project
* or a secret (a home or project may live under a temporary directory)?
*
* The machine's shared temporary directories hold host tools' caches, which
* they run later without checking (a jest transform cache, tsx's cache, a
* compile cache). Scratch there is only (a) a temporary place the adapter
* declared (declaredTmp: the session's own temporary directory, the agent
* CLI's per-user temporary folder), or (b) a path no host tool keeps
* (freshTempPath): nothing existed on the way to it but the session's own
* places, so no tool's directory is written into.
*/
function inSessionTmp(ctx, abs, real, secrets, isDir) {
	const declared = declaredTmp(ctx);
	const roots = tempRoots().filter((t) => isInside$1(t, real) && comparablePath(t) !== comparablePath(real));
	if (roots.length === 0) return false;
	if (!declared.some((own) => isInside$1(own, real) && (isDir || comparablePath(own) !== comparablePath(real))) && !roots.some((t) => freshTempPath(t, real, isDir, sessionPlaces(ctx, declared)))) return false;
	const inside = (root) => isInside$1(root, abs) || isInside$1(root, real);
	const home = ctx.home ? [ctx.home, ctx.fs.realpathNearest(ctx.home)] : [];
	const project = [ctx.opts.projectDir, ctx.fs.realpathNearest(ctx.opts.projectDir)];
	if (ctx.opts.protected && isProtectedPath(ctx.opts.protected, [abs, real]) || enclawedOwnedRootOf([abs, real]) !== null || isExecConfigTarget(abs, real, ctx.opts.execConfig, void 0, windowsSemanticsFs(real))) return false;
	return ![
		...home,
		...project,
		...secrets
	].some(inside);
}
/**
* A write that creates a file (nothing exists at the name, no link either)
* inside the session's own temporary directory (inSessionTmp). Exec-config,
* protected and linked targets were decided before this is asked.
*/
function newTempFile(ctx, abs, real, secrets) {
	if (!abs || !real) return false;
	try {
		fs.lstatSync(abs);
		return false;
	} catch {}
	return inSessionTmp(ctx, abs, real, secrets, false);
}
/**
* A directory inside the session's own temporary directory (existing or to be
* made; inSessionTmp): making it changes nothing that was there.
*/
function tempScratchDir(ctx, abs, secrets) {
	return inSessionTmp(ctx, abs, ctx.fs.realpathNearest(abs), secrets, true);
}
let ownedSet = null;
/**
* Enclawed's own roots (../enclawed-owned-roots.ts) as a protected set, one
* object per list so the probe's inode index is built once.
*/
function enclawedOwnedSet() {
	const paths = enclawedOwnedRoots();
	const key = JSON.stringify(paths);
	if (ownedSet?.key !== key) ownedSet = {
		key,
		set: {
			paths,
			prefixes: []
		}
	};
	return ownedSet.set;
}
const ENVRC_LOADED = /^(\.env(\..+)?|shell\.nix|default\.nix|flake\.nix|flake\.lock|devenv\.nix|devenv\.yaml|devenv\.lock|devbox\.json|devbox\.lock)$/i;
/** A file an `.envrc` in its directory or above it (up to `root`) loads. */
/**
* The write `params` (a Write's content, an Edit's or MultiEdit's replacements)
* makes to the package.json at `real` changes only what starts nothing. A file
* that is not a regular file of at most 1 MiB, or input that does not apply, is not.
*/
function inertPackageJsonWrite(real, params) {
	let before = null;
	try {
		const st = fs.lstatSync(real);
		if (!st.isFile() || st.size > 1 << 20) return false;
		before = fs.readFileSync(real, "utf8");
	} catch (e) {
		if (e.code !== "ENOENT") return false;
	}
	if (before === null || params === null || typeof params !== "object") return false;
	return inertPackageJsonChange(before, gatedWriteResult(before, params));
}
/**
* Does the .envrc at `envrc` name `abs`: any word of it, relative to its folder or absolute, a
* folder holding it included (PATH, a loop, a glob's folder), except in comments and in
* watch_file/watch_dir lines (which only reload). An .envrc runs a named file in too many ways to
* list (a script run directly, `bash x`, `eval "$(cat x)"`, a function, an if, PATH): listing the
* loaders let an agent edit a script direnv then ran (round 16). A file only mentioned (an
* environment value) is asked about too: a needless question rather than an unseen script.
* Unreadable: no (direnv reads nothing either; the conventional names still count).
*/
function envrcNames(envrc, abs) {
	let text;
	try {
		const st = fs.statSync(envrc);
		if (!st.isFile() || st.size > 256 * 1024) return false;
		text = fs.readFileSync(envrc, "utf8");
	} catch {
		return false;
	}
	const dir = path.dirname(envrc);
	const target = comparablePath(abs);
	for (const line of text.split("\n")) {
		const code = line.replace(/(^|\s)#.*$/, "").replace(/\$\{PWD\}|\$PWD\b/g, ".");
		if (/^\s*watch_(?:file|dir)\b/.test(code)) continue;
		for (const raw of code.split(/[\s;&|()<>={}`]+/)) for (const part of raw.split(":")) {
			const w = part.replace(/^['"]+|['"]+$/g, "").replace(/^\$\{?PWD\}?\//, "").replace(/^\.\//, "").replace(/[*?[].*$/, "");
			if (!w || w.startsWith("-") || w.startsWith("$")) continue;
			const named = comparablePath(path.resolve(dir, w));
			if (named === target || target.startsWith(named.endsWith(path.sep) ? named : named + path.sep)) {
				if (named !== comparablePath(dir)) return true;
			}
		}
	}
	return false;
}
function loadedByEnvrc(root, abs) {
	if (!isInside$1(root, abs)) return false;
	const conventional = ENVRC_LOADED.test(path.basename(abs));
	for (let d = path.dirname(abs);; d = path.dirname(d)) {
		const envrc = path.join(d, ".envrc");
		try {
			fs.lstatSync(envrc);
			if (conventional || envrcNames(envrc, abs)) return true;
		} catch {}
		if (comparablePath(d) === comparablePath(root) || path.dirname(d) === d) return false;
	}
}
/**
* A file of an agent plugin package inside the project: below a directory that
* holds a plugin manifest directory (.claude-plugin, or another host's
* .<host>-plugin), every file loads into the agent when the plugin is used
* (its hooks, monitors, output styles, skills, commands, agents, MCP and
* language-server lists), so each is exec-config.
*/
function loadedByAgentPlugin(root, abs) {
	if (!isInside$1(root, abs)) return false;
	for (let d = path.dirname(abs);; d = path.dirname(d)) {
		try {
			if (fs.readdirSync(d).some((n) => /^\.[a-z0-9-]+-plugin$/i.test(n))) return true;
		} catch {}
		if (comparablePath(d) === comparablePath(root) || path.dirname(d) === d) return false;
	}
}
/**
* Is `abs` the file a yarn configuration of the project names to run in place
* of yarn (yarnPath, yarn-path)? The configurations yarn reads from the
* working directory and from the file's own directory, up to the project.
*/
function namedByYarnrc(root, abs, cwd) {
	const dirs = [root];
	for (const start of [path.dirname(abs), cwd]) for (let d = start; isInside$1(root, d); d = path.dirname(d)) {
		dirs.push(d);
		if (comparablePath(d) === comparablePath(root) || path.dirname(d) === d) break;
	}
	const read = (f) => {
		try {
			return fs.readFileSync(f, "utf8");
		} catch {
			return null;
		}
	};
	return yarnPathTargets(dirs, read).some((t) => comparablePath(t) === comparablePath(abs));
}
/** Write events of a line that runs contained: rule B is the name guard's to enforce there. */
const GUARD_ENFORCED = /* @__PURE__ */ new WeakSet();
/**
* Write targets the engine itself made for an append (`>>`, `tee -a`): the
* file is opened for appending, so none of its existing bytes can be lost.
* Only engine code can mark one (a host's event cannot carry the mark).
*/
const APPEND_ONLY = /* @__PURE__ */ new WeakSet();
/** A write target for a shell redirection or tee, marked when it appends. */
function redirectTarget(p, append) {
	const t = {
		path: p,
		op: append ? "edit" : "write"
	};
	if (append) APPEND_ONLY.add(t);
	return t;
}
async function decideFsWrite(ctx) {
	const { event, opts } = ctx;
	const policy = opts.policy;
	const writes = event.writes ?? [];
	if (writes.length === 0) return irreversible(["no-write-target"], "this write names no target path, so no history can be kept", CAPABILITY.FS_WRITE_IRREV, event, policy);
	const resolved = writes.map((w) => {
		const abs = w.path ? path.resolve(ctx.cwd, expandHome(w.path, ctx.home)) : null;
		return {
			w,
			abs,
			real: abs ? ctx.fs.realpathNearest(abs) : null
		};
	});
	const tgt = (r) => r.w.path ? `Target (quoted as the agent gave it): ${quoteUntrusted(r.w.path)}; resolves to: ${showPath(r.real)}` : "No target path was given";
	for (const r of resolved) if (r.abs && opts.protected && isProtectedPath(opts.protected, [r.abs, r.real])) return deny(["protected-path"], `blocked write to protected path. ${tgt(r)}. That path is part of Enclawed's own state, policy, audit log, history or code; the agent may not change it`, CAPABILITY.FS_WRITE_IRREV);
	for (const r of resolved) {
		const owned = r.abs ? enclawedOwnedRootOf([r.abs, r.real]) : null;
		if (owned) return deny(["protected-path", "enclawed-owned-path"], `blocked write to a directory Enclawed itself owns (${showPath(owned)}): it holds code and caches Enclawed stages and later runs; the agent may not change it. ${tgt(r)}`, CAPABILITY.FS_WRITE_IRREV);
	}
	const execScope = {
		projectDir: opts.projectDir,
		isExecConfig: (p) => isExecConfigPath(p, opts.execConfig)
	};
	const links = resolved.map((r) => r.real ? ctx.fs.hardLink(r.real, opts.protected ?? null, execScope) : null);
	for (let i = 0; i < resolved.length; i++) {
		const link = links[i];
		if (link?.kind === "protected") return deny(["protected-path", "hardlinked-path"], `blocked write to protected path. ${tgt(resolved[i])}. It is a hard link to ${showPath(link.match)}, which is part of Enclawed's own state, policy, audit log, history or code; the agent may not change it`, CAPABILITY.FS_WRITE_IRREV);
	}
	const historyTool = event.policyIds.find((id) => policy.history.noHistoryTools.has(id)) ?? event.policyIds[event.policyIds.length - 1] ?? event.tool;
	const outcome = await (opts.history.prepare ?? prepareFsWriteHistory)({
		tool: historyTool,
		targets: resolved.map((r) => ({
			path: r.w.path ?? "",
			absPath: r.abs,
			op: r.w.op
		})),
		fsRoot: opts.projectDir,
		home: ctx.home,
		policy,
		toolCallId: event.callId ?? void 0,
		agentId: historyAgentId(opts.host, event.actor),
		store: opts.history.store,
		gatewayTmpDir: null
	});
	const targets = outcome.targets.map((t, i) => {
		const mode = resolved[i]?.real ? ctx.fs.fileMode(resolved[i].real) : null;
		return mode !== null ? {
			...t,
			mode
		} : t;
	});
	for (let i = 0; i < resolved.length; i++) {
		const r = resolved[i];
		const link = links[i];
		const t = targets[i];
		const kept = t?.reversible && t.basis === "snapshot" && t.snapshot ? ` (its current content is kept as snapshot ${t.snapshot.slice(0, 12)})` : "";
		const undecided = link?.kind === "protected-unknown";
		let symlinked = false;
		if (r.abs && isInside$1(opts.projectDir, r.abs)) {
			const projectReal = ctx.fs.realpathNearest(opts.projectDir);
			symlinked = comparablePath(path.join(projectReal, path.relative(opts.projectDir, r.abs))) !== comparablePath(r.real ?? "");
		}
		const linkedExec = link?.kind === "exec-config" || link?.kind === "protected-unknown" && link.match !== null ? link.match : null;
		const isComposerVendor = (d) => ctx.fs.fileMode(path.join(d, "autoload.php")) !== null;
		const isVenvDir = (d) => ctx.fs.fileMode(path.join(d, "pyvenv.cfg")) !== null || ctx.fs.fileMode(path.join(d, "conda-meta")) !== null;
		const byName = r.abs !== null && isExecConfigTarget(r.abs, r.real, opts.execConfig, void 0, windowsSemanticsFs(r.real ?? r.abs)) && !(resolved.length === 1 && path.basename(r.abs) === "package.json" && r.real !== null && path.basename(r.real) === "package.json" && !isExecConfigTarget(path.join(path.dirname(r.abs), ".enclawed-sibling"), path.join(path.dirname(r.real), ".enclawed-sibling"), opts.execConfig, void 0, windowsSemanticsFs(r.real)) && inertPackageJsonWrite(r.real, event.params));
		const execConfig = r.abs !== null && (byName || loadedByEnvrc(opts.projectDir, r.abs) || loadedByAgentPlugin(opts.projectDir, r.abs) || r.real !== null && protectedAliasOf(ctx.fs.realpathNearest(opts.projectDir), r.real, (p) => isExecConfigTarget(p, null, opts.execConfig)) !== null || namedByYarnrc(opts.projectDir, r.abs, ctx.cwd) || r.real !== null && loadedByEnvrc(ctx.fs.realpathNearest(opts.projectDir), r.real) || linkedExec !== null || r.w.op !== "delete" && (implicitExecTarget(r.abs, isVenvDir) || r.real !== null && implicitExecTarget(r.real, isVenvDir) || packageStateTarget(r.abs, isComposerVendor) || r.real !== null && packageStateTarget(r.real, isComposerVendor)));
		const multiLinked = link !== null;
		if (execConfig || symlinked || multiLinked) {
			const codes = [
				...execConfig ? ["exec-config-path"] : [],
				...symlinked ? ["symlinked-path"] : [],
				...multiLinked ? ["hardlinked-path"] : [],
				...undecided ? ["protection-undecided"] : []
			];
			const linkedTo = linkedExec ? `; it is a hard link to ${showPath(linkedExec)}` : "";
			const why = execConfig ? `this write changes a file that configures what runs later (git, agent CLI, MCP, editor, package or build settings); undoing the file does not undo what it starts${kept}. ${tgt(r)}${linkedTo}` : symlinked ? `this write goes through a symbolic link to another location${kept}. ${tgt(r)}` : `the target has ${link?.nlink ?? 2} hard links, so this write also changes the file under its other names, which may be outside the project where no history is kept${kept}. ${tgt(r)}`;
			if (undecided) {
				const full = `${why}. It has ${link.nlink} hard links, and Enclawed's protected files are too many to rule out that one of them is this file: approve only if you know where its other names are`;
				if (event.approvalRoute === "no-person") return {
					...deny([...codes, `no-person:${event.hostMode ?? "headless"}`], `protection undecided, and this session cannot ask a person: ${full}`, CAPABILITY.FS_WRITE_IRREV),
					targets
				};
				return {
					outcome: "ask",
					reason: `${REASON_PREFIX}protection undecided, approve only if intended. ${upperFirst(full)}`,
					codes,
					capability: CAPABILITY.FS_WRITE_IRREV,
					reversible: false,
					targets
				};
			}
			return {
				...irreversible(codes, why, CAPABILITY.FS_WRITE_IRREV, event, policy),
				targets
			};
		}
	}
	for (const r of resolved) {
		const real = r.real ?? r.abs;
		if (real && ctx.fs.fileMode(real) !== null) {
			const cred = credentialPathOf(real, ctx.home);
			if (cred) return {
				...irreversible(["secret-file-change"], `this ${r.w.op === "delete" ? "deletes" : "changes"} ${cred.what}; a secret it holds would be lost or replaced. ${tgt(r)}`, CAPABILITY.FS_WRITE_IRREV, event, policy),
				targets
			};
		}
	}
	for (const r of GUARD_ENFORCED.has(event) || false ? [] : resolved) {
		if (!r.abs || r.w.op === "delete") continue;
		const inProject = (p, root) => p !== null && isInside$1(root, p) && p !== root;
		const root = opts.projectDir;
		const rootReal = ctx.fs.realpathNearest(root);
		const where = inProject(r.abs, root) ? {
			p: r.abs,
			root
		} : inProject(r.real, rootReal) ? {
			p: r.real,
			root: rootReal
		} : null;
		if (!where) continue;
		const rel = path.relative(where.root, where.p).split(path.sep);
		const why = ruleBViolation(rel, { inGitDir: rel.some((c, i) => c === ".git" && i < rel.length - 1) });
		if (why) return {
			...irreversible(["write-invariant"], `${why}: a file a tool could pick up by itself is made or changed only with a person's approval. ${tgt(r)}`, CAPABILITY.FS_WRITE_IRREV, event, policy),
			targets
		};
	}
	for (let i = 0; i < resolved.length; i++) {
		const t = targets[i];
		if (APPEND_ONLY.has(resolved[i].w)) continue;
		if (t?.reversible && t.basis === "snapshot" && t.prior === "content") {
			const u = await untrackedOverwrite(ctx, t.realPath ?? resolved[i].real);
			if (u) return {
				...irreversible(["untracked-overwrite", u.code], `this write replaces the content of an existing file that ${u.what}, so no copy of it exists outside this machine. Its current content is kept as snapshot ${(t.snapshot ?? "").slice(0, 12)} (undo with: ${ctx.opts.historyRestoreCommand ?? "enclawed history restore"}). Approve only if you asked for this file to be changed. ${tgt(resolved[i])}`, CAPABILITY.FS_WRITE_IRREV, event, policy),
				targets
			};
		}
	}
	const first = targets[0];
	if (outcome.reversible && first?.reversible) return {
		...allow([`history:${first.basis}`], first.basis === "snapshot" ? `previous content kept (${first.prior === "absent" ? "new file" : `snapshot ${(first.snapshot ?? "").slice(0, 12)}`}); undo with: ${ctx.opts.historyRestoreCommand ?? "enclawed history restore"}` : first.basis === "git-clean" ? "file is committed and unchanged in git" : "scratch location", CAPABILITY.FS_WRITE_REV),
		targets
	};
	if (resolved.every((r, i) => targets[i]?.reversible || newTempFile(ctx, r.abs, r.real, opts.secretPaths ?? []))) return {
		...allow(["temp-new-file"], "a new file in this session's own temporary directory (nothing was there; removing it undoes the write)", CAPABILITY.FS_WRITE_REV),
		targets
	};
	const codes = targets.flatMap((t) => t.reversible ? [] : [`fs:${t.code}`]);
	const irr = targets.findIndex((t) => !t.reversible);
	const later = targets[irr];
	if (later && !later.reversible && later.code === "runs-later") return {
		...irreversible(codes, `this changes a file in your home folder, where programs read settings that can make them run something (a shell, ssh, git, a package manager, an editor, a database client, the desktop session or an agent): what a program starts because of it is not undone with the file.${later.kept ? ` Its current content is kept as snapshot ${later.kept.slice(0, 12)}, so the change can be undone.` : ""} ${tgt(resolved[irr])}`, CAPABILITY.FS_WRITE_IRREV, event, policy),
		targets
	};
	return {
		...irreversible(codes.length ? codes : ["no-history"], `no history can be kept for this write (${codes.map((c) => c.slice(3)).join(", ") || "no-history"}).${codes.includes("fs:history-busy") ? " Another Enclawed process is writing the history at this moment (another session, ecwctl, a prune): the same call a moment later is kept and needs no question." : ""} ${tgt(resolved[Math.max(0, irr)])}`, CAPABILITY.FS_WRITE_IRREV, event, policy),
		targets
	};
}
//#endregion
//#region src/enclawed/hardware-tool-gate.ts
function auditAppend(type, actor, payload) {
	const runtime = getRuntime();
	if (!runtime) return;
	runtime.audit.append({
		type,
		actor: actor ?? "process",
		level: null,
		payload
	}).catch(() => {});
}
/**
* Enclaved flavor: refuse a tool call while the audit log cannot record it.
* Waits for pending records, so a decision just appended is known to be
* durable (or known to have failed) before the call runs. Open flavor: never
* blocks (the logger still reports the failure on stderr).
*/
async function checkAuditLogForToolCall() {
	const runtime = getRuntime();
	if (!runtime || runtime.flavor !== "enclaved") return { allowed: true };
	await runtime.audit.flush?.();
	const failure = runtime.audit.failure;
	if (failure) return {
		allowed: false,
		reason: `the audit log cannot be written (${failure.message}); refusing until it is fixed and enclawed restarts`
	};
	return { allowed: true };
}
/**
* Refuse a tool call while the hardware root is not CLEAN. Synchronous and
* O(1): only cached state is read.
*/
function checkHardwareRootForToolCall(toolName, ctx = {}) {
	let decision;
	if (hardwareRootPresent()) {
		const health = hardwareRootHealth();
		if (health.status === "CLEAN") return { allowed: true };
		decision = {
			allowed: false,
			code: health.status === "DIRTY" ? "hardware-dirty" : "hardware-unavailable",
			reason: `hardware root ${health.status}: ${health.reason}`
		};
	} else if (hardwareRootRequired()) decision = {
		allowed: false,
		code: "hardware-required-missing",
		reason: "ENCLAWEDER_ROOT=required but no Enclaweder is bound"
	};
	else return { allowed: true };
	auditAppend("tool.hardware.halt", ctx.agentId, {
		tool: toolName,
		toolCallId: ctx.toolCallId ?? null,
		sessionKey: ctx.sessionKey ?? null,
		code: decision.code,
		reason: decision.reason,
		hardwareRoot: hardwareRootInfo()
	});
	return decision;
}
//#endregion
export { versionProbeArgs as $, entryOf as A, pythonIsPureReader as At, sameEntry as B, protectedAliasOf as C, programOf as Ct, GIT_COMMIT_ACCEPTS_CODE as D, isPureSedFilter as Dt, FileIntegrityLedger as E, isPurePythonFilter as Et, fileTraceSink as F, BUILD_TREE_MARKERS as Ft, builtinReadOnly as G, touchedFiles as H, gatedWriteResult as I, isBuildProduct as It, classifyPowerShellCommand as J, classifyArgv as K, inIntegrityScope as L, prepareFsWriteHistory as Lt, fileIntegrityAskRule as M, compilerProgram as Mt, fileIntegrityDenyRule as N, readCompile as Nt, bracketsAuditedAction as O, isTrFilter as Ot, fileIntegrityLedger as P, validScratchRoots as Pt, loaderVersionFlag as Q, memoryFileIntegrityLedger as R, realpathOrNearest as Rt, memoryDecidedStore as S, WRAPPERS$1 as St, FILE_CHANGED_EXEC_CODE as T, isNodeGetOf as Tt, watchProject as U, snapshotProject as V, abbreviatesRefused as W, splitSimpleCommand as X, classifyShellCommand as Y, strictShellClassifier as Z, actorOf as _, FETCHERS as _t, commandNamesProtected as a, rememberableEnvName as at, historyAgentId as b, pipInstallKind as bt, decideFsWrite as c, deny as ct, loadedByEnvrc as d, REASON_PREFIX as dt, MPI_WRAPPERS as et, meetsSecret as f, MAX_KEPT_BYTES as ft, untrackedOverwrite as g, AGENT_HOSTS as gt, tempScratchDir as h, memoryContentStore as ht, GUARD_ENFORCED as i, parseCompound as it, execClassOf as j, compilerName as jt, changeSummary as k, pythonCodeIsGetOf as kt, enclawedOwnedSet as l, irreversible as lt, redirectTarget as m, dirContentStore as mt, checkAuditLogForToolCall as n, matchesHostForm as nt, commandNamesSecret as o, simpleCommandText as ot, newTempFile as p, MAX_KEPT_FILE_BYTES as pt, classifyCompound as q, checkHardwareRootForToolCall as r, matchesHostForms as rt, createdThisSession as s, allow as st, auditAppend as t, parseOptions as tt, loadedByAgentPlugin as u, personOnly as ut, conservativeShellClassifier as v, execProvenance as vt, FILE_CHANGED_CODE as w, segments as wt, hostOf as x, INTERPRETERS$1 as xt, contextOf as y, outputFileOf as yt, memoryTraceSink as z, storeFor as zt };
