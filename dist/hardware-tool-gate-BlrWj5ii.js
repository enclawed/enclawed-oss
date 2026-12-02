import { n as getRuntime } from "./runtime-Dt7e6nAN.js";
import { n as resolvePreferredEnclawedTmpDir } from "./tmp-enclawed-dir-Dv5ezX8B.js";
import { c as isProtectedPath, d as pathWords, o as isInside, r as expandHome, s as isInsideExact, t as comparablePath, u as nodeFsProbe, v as windowsSemanticsFs } from "./fs-probe-ETws_d7O.js";
import { r as showPath, t as quoteUntrusted } from "./untrusted-CVKPzaNH.js";
import { n as pathMatchesEntry, t as isInsideDir } from "./history-paths-BzHGEZOT.js";
import { c as hardwareRootHealth, d as hardwareRootPresent, f as hardwareRootRequired, l as hardwareRootInfo } from "./hardware-root-DL1CglGO.js";
import { n as CAPABILITY } from "./skill-capabilities-BThLTK0s.js";
import { n as enclawedOwnedRoots, t as enclawedOwnedRootOf } from "./enclawed-owned-roots-D134N2Dp.js";
import { c as isExecConfigPath, d as upperFirst, f as REASON_PREFIX, i as irreversible, l as isExecConfigTarget, n as allow, r as deny } from "./rule-decisions-C1yXQBPB.js";
import { a as executableKind, o as executableKindOfFile, t as HistoryStore } from "./history-store-CZCC6L_q.js";
import { c as packageStateTarget, l as yarnPathTargets, r as ruleBViolation, s as implicitExecTarget } from "./write-invariant-Cdz6b7dO.js";
import { S as linkedSecretBelow, l as credentialPathOf } from "./credentials-DVxpgP7m.js";
import { o as withSecretVerdicts } from "./secret-scan-cache-DkOUGgFK.js";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import os from "node:os";
import fs$1 from "node:fs/promises";
import { promisify } from "node:util";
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
		if (!workspaceRoot || !isInsideDir(workspaceRoot, realPath)) return {
			...at,
			reversible: false,
			code: "outside-allowed-roots"
		};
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
				} catch {
					failure = "store-failed";
				}
				else failure = put.code;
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
	for (const a of aliases) if (isInside(a.real, real)) {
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
			if (ancestors(abs).some((a) => hasGlob(a) ? globRegExp(a, dots).test(s) : isInside(s, a))) return {
				secret: s,
				how: "is inside"
			};
		}
		return null;
	}
	const real = ctx.fs.realpathNearest(abs);
	for (const s of secrets) {
		if (isInside(s, abs) || isInside(s, real)) return {
			secret: s,
			how: "is inside"
		};
		if (ancestorsToo && (isInside(abs, s) || isInside(real, s))) return {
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
			const s = secrets.find((x) => isInside(x, t) || isInside(t, x));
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
	if (home && isInside(home, p) && comparablePath(home) !== comparablePath(p)) {
		const rel = path.relative(home, p);
		forms.push(`~/${rel}`, `$home/${rel}`, `\${home}/${rel}`);
	}
	if (cwd && isInside(cwd, p) && comparablePath(cwd) !== comparablePath(p)) forms.push(path.relative(cwd, p));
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
	if (searcher && words.length === 1) return meetsSecret(ctx, ctx.cwd, secrets, true)?.secret ?? null;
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
		if (!session.some((s) => isInside(at, s))) return false;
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
	const roots = tempRoots().filter((t) => isInside(t, real) && comparablePath(t) !== comparablePath(real));
	if (roots.length === 0) return false;
	if (!declared.some((own) => isInside(own, real) && (isDir || comparablePath(own) !== comparablePath(real))) && !roots.some((t) => freshTempPath(t, real, isDir, sessionPlaces(ctx, declared)))) return false;
	const inside = (root) => isInside(root, abs) || isInside(root, real);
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
function loadedByEnvrc(root, abs) {
	if (!ENVRC_LOADED.test(path.basename(abs)) || !isInside(root, abs)) return false;
	for (let d = path.dirname(abs);; d = path.dirname(d)) {
		try {
			fs.lstatSync(path.join(d, ".envrc"));
			return true;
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
	if (!isInside(root, abs)) return false;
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
	for (const start of [path.dirname(abs), cwd]) for (let d = start; isInside(root, d); d = path.dirname(d)) {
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
		if (r.abs && isInside(opts.projectDir, r.abs)) {
			const projectReal = ctx.fs.realpathNearest(opts.projectDir);
			symlinked = comparablePath(path.join(projectReal, path.relative(opts.projectDir, r.abs))) !== comparablePath(r.real ?? "");
		}
		const linkedExec = link?.kind === "exec-config" || link?.kind === "protected-unknown" && link.match !== null ? link.match : null;
		const isComposerVendor = (d) => ctx.fs.fileMode(path.join(d, "autoload.php")) !== null;
		const isVenvDir = (d) => ctx.fs.fileMode(path.join(d, "pyvenv.cfg")) !== null || ctx.fs.fileMode(path.join(d, "conda-meta")) !== null;
		const execConfig = r.abs !== null && (isExecConfigTarget(r.abs, r.real, opts.execConfig, void 0, windowsSemanticsFs(r.real ?? r.abs)) || loadedByEnvrc(opts.projectDir, r.abs) || loadedByAgentPlugin(opts.projectDir, r.abs) || r.real !== null && protectedAliasOf(ctx.fs.realpathNearest(opts.projectDir), r.real, (p) => isExecConfigTarget(p, null, opts.execConfig)) !== null || namedByYarnrc(opts.projectDir, r.abs, ctx.cwd) || r.real !== null && loadedByEnvrc(ctx.fs.realpathNearest(opts.projectDir), r.real) || linkedExec !== null || r.w.op !== "delete" && (implicitExecTarget(r.abs, isVenvDir) || r.real !== null && implicitExecTarget(r.real, isVenvDir) || packageStateTarget(r.abs, isComposerVendor) || r.real !== null && packageStateTarget(r.real, isComposerVendor)));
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
		const inProject = (p, root) => p !== null && isInside(root, p) && p !== root;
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
	return {
		...irreversible(codes.length ? codes : ["no-history"], `no history can be kept for this write (${codes.map((c) => c.slice(3)).join(", ") || "no-history"}). ${tgt(resolved[Math.max(0, irr)])}`, CAPABILITY.FS_WRITE_IRREV, event, policy),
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
export { prepareFsWriteHistory as C, protectedAliasOf as S, storeFor as T, conservativeShellClassifier as _, commandNamesProtected as a, hostOf as b, decideFsWrite as c, loadedByEnvrc as d, meetsSecret as f, actorOf as g, untrackedOverwrite as h, GUARD_ENFORCED as i, enclawedOwnedSet as l, tempScratchDir as m, checkAuditLogForToolCall as n, commandNamesSecret as o, newTempFile as p, checkHardwareRootForToolCall as r, createdThisSession as s, auditAppend as t, loadedByAgentPlugin as u, contextOf as v, realpathOrNearest as w, memoryDecidedStore as x, historyAgentId as y };
