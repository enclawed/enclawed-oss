import { n as HISTORY_EXTEND_DISK_FRACTION } from "./policy-kr70daz1.js";
import { _ as resolveStateDir } from "./paths-Bp5HKMFG.js";
import { a as isAgentInstructionPath, o as isBuildFilePath } from "./rule-decisions-BEPlGtzr.js";
import fs from "node:fs";
import path from "node:path";
import fs$1 from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
//#region src/enclawed/executable-content.ts
const TOOL_CONFIG_FILES = new Set([
	"conftest.py",
	"pytest.ini",
	".pytest.ini",
	"setup.cfg",
	"tox.ini",
	"noxfile.py",
	".babelrc",
	".babelrc.json",
	".babelrc.js",
	".babelrc.cjs",
	".babelrc.mjs",
	".eslintrc",
	".eslintrc.json",
	".eslintrc.js",
	".eslintrc.cjs",
	".eslintrc.yml",
	".eslintrc.yaml",
	"tsconfig.json",
	"jsconfig.json",
	".mocharc.js",
	".mocharc.cjs",
	".mocharc.json",
	".mocharc.yml"
]);
const TOOL_CONFIG_STEMS = new Set([
	"jest.config",
	"vitest.config",
	"vitest.workspace",
	"karma.conf",
	"playwright.config",
	"cypress.config",
	"babel.config",
	"webpack.config",
	"vite.config",
	"rollup.config",
	"esbuild.config",
	"eslint.config",
	"prettier.config",
	"postcss.config",
	"tailwind.config",
	"svelte.config",
	"astro.config",
	"next.config",
	"nuxt.config",
	"metro.config"
]);
/** A file a test runner or tool loads on its own (TOOL_CONFIG_*). */
function isToolConfigPath(p) {
	const base = path.basename(p).normalize("NFC").toLowerCase();
	if (TOOL_CONFIG_FILES.has(base) || /^tsconfig\..+\.json$/.test(base)) return true;
	for (let i = base.indexOf("."); i > 0; i = base.indexOf(".", i + 1)) if (TOOL_CONFIG_STEMS.has(base.slice(0, i))) return true;
	return false;
}
/**
* The entry modules a package.json names (main, module, browser, bin, and
* every string target of exports): what `require('./')`, `import` of the
* package or its command runs. Absolute paths; empty when it names none.
*/
function packageEntries(pkgDir, pkgJson) {
	let j;
	try {
		j = JSON.parse(pkgJson);
	} catch {
		return [];
	}
	if (!j || typeof j !== "object") return [];
	const o = j;
	const out = /* @__PURE__ */ new Set();
	const add = (v) => {
		if (typeof v === "string" && v && !v.includes("*")) {
			const abs = path.resolve(pkgDir, v);
			out.add(abs);
			if (!path.extname(abs)) for (const x of [
				".js",
				".cjs",
				".mjs",
				".json",
				"/index.js"
			]) out.add(x.startsWith("/") ? path.join(abs, x.slice(1)) : `${abs}${x}`);
		}
	};
	const walk = (v, depth) => {
		if (depth > 8) return;
		if (typeof v === "string") add(v);
		else if (Array.isArray(v)) v.forEach((x) => walk(x, depth + 1));
		else if (v && typeof v === "object") Object.values(v).forEach((x) => walk(x, depth + 1));
	};
	add(o.main ?? "index.js");
	add(o.module);
	if (typeof o.browser === "string") add(o.browser);
	walk(o.bin, 0);
	walk(o.exports, 0);
	return [...out];
}
/** Whether `abs` is an entry module of the package.json in its directory or one above it (up to `stop`). */
function isPackageEntry(abs, stop = null) {
	let dir = path.dirname(abs);
	for (let guard = 0; guard < 64; guard++) {
		let text = null;
		try {
			text = fs.readFileSync(path.join(dir, "package.json"), "utf8");
		} catch {
			text = null;
		}
		if (text !== null) return packageEntries(dir, text).includes(abs);
		const up = path.dirname(dir);
		if (up === dir || stop !== null && path.relative(stop, dir) === "") return false;
		dir = up;
	}
	return false;
}
const SCRIPT_EXTENSIONS = new Set([
	".sh",
	".bash",
	".zsh",
	".fish",
	".ksh",
	".csh",
	".tcsh",
	".command",
	".ps1",
	".psm1",
	".bat",
	".cmd"
]);
/** Whether the first bytes are `#!` or an executable format's magic number. */
function runnableHead(head) {
	if (!head || head.length < 2) return null;
	if (head[0] === 35 && head[1] === 33) return "shebang";
	if (head[0] === 77 && head[1] === 90) return "binary";
	if (head.length >= 4) {
		const w = head.readUInt32BE(0);
		if (w === 2135247942 || w === 4277009102 || w === 4277009103 || w === 3472551422 || w === 3489328638 || w === 3405691582) return "binary";
	}
	return null;
}
/** What makes `p` executable content, from its name, its mode and its first bytes; null when nothing does. */
function executableKind(p, mode, head) {
	if (mode !== null && (mode & 73) !== 0) return "exec-bit";
	const h = runnableHead(head);
	if (h) return h;
	if (SCRIPT_EXTENSIONS.has(path.extname(p).toLowerCase())) return "script-type";
	return isBuildFilePath(p) ? "build-file" : isToolConfigPath(p) ? "tool-config" : isAgentInstructionPath(p) ? "agent-instructions" : null;
}
/** By name, or as a package's entry module (read from its package.json); no content read. */
function executableKindOfPath(abs, stop = null) {
	return executableKind(abs, null, null) ?? (isPackageEntry(abs, stop) ? "package-entry" : null);
}
/** The executable kind of an existing regular file (lstat and its first bytes); null for anything else. */
function executableKindOfFile(realPath) {
	let st;
	try {
		st = fs.lstatSync(realPath);
	} catch {
		return null;
	}
	if (!st.isFile()) return null;
	let head = null;
	try {
		const fd = fs.openSync(realPath, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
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
	return executableKind(realPath, st.mode, head) ?? (isPackageEntry(realPath) ? "package-entry" : null);
}
//#endregion
//#region src/enclawed/history-store.ts
const SNAPSHOT_HASH_RE = /^[0-9a-f]{64}$/;
const statfsSpace = async (dir) => {
	for (let probe = path.resolve(dir);; probe = path.dirname(probe)) try {
		const s = await fs$1.statfs(probe);
		return {
			total: s.blocks * s.bsize,
			available: s.bavail * s.bsize
		};
	} catch (err) {
		if (path.dirname(probe) === probe) throw err;
	}
};
var HistoryTamperedError = class extends Error {
	constructor(hash) {
		super(`snapshot ${hash} does not match its content hash; refusing to use it`);
		this.code = "tampered";
		this.name = "HistoryTamperedError";
	}
};
function resolveHistoryDir(env = process.env) {
	const explicit = env.ENCLAWED_HISTORY_DIR?.trim();
	return explicit ? path.resolve(explicit) : path.join(resolveStateDir(env), "history");
}
function sha256Hex(data) {
	return createHash("sha256").update(data).digest("hex");
}
const PRUNE_INTERVAL_MS = 600 * 1e3;
const UNREFERENCED_GRACE_MS = 60 * 1e3;
const pinnedSnapshots = /* @__PURE__ */ new Map();
function pinSnapshot(hash) {
	pinnedSnapshots.set(hash, (pinnedSnapshots.get(hash) ?? 0) + 1);
}
function unpinSnapshot(hash) {
	const n = pinnedSnapshots.get(hash) ?? 0;
	if (n <= 1) pinnedSnapshots.delete(hash);
	else pinnedSnapshots.set(hash, n - 1);
}
var HistoryStore = class {
	constructor(opts) {
		this.totalBytes = null;
		this.lastPrune = 0;
		this.dir = opts.dir ?? resolveHistoryDir();
		this.limits = opts.limits;
		this.now = opts.now ?? Date.now;
		this.disk = opts.disk ?? statfsSpace;
	}
	/**
	* "extend": the filesystem the store is on stays at or under 80% used with
	* `bytes` more on it. Unknown space: not extended.
	*/
	async diskAllows(bytes) {
		try {
			const { total, available } = await this.disk(this.dir);
			if (!(total > 0) || !(available >= 0)) return false;
			return total - available + bytes <= HISTORY_EXTEND_DISK_FRACTION * total;
		} catch {
			return false;
		}
	}
	/**
	* "erase": drop the oldest entries until `bytes` more fit in the budget.
	* A snapshot a write of this process still needs (pinned), or one another
	* process may not have indexed yet, is never erased. True when it fits.
	*/
	async eraseFor(bytes) {
		const budget = this.limits.maxTotalBytes;
		const entries = (await this.list()).toSorted((a, b) => a.ts - b.ts);
		const sizes = /* @__PURE__ */ new Map();
		for (const e of entries) if (e.hash && !sizes.has(e.hash)) try {
			sizes.set(e.hash, (await fs$1.stat(this.objectPath(e.hash))).size);
		} catch {
			sizes.set(e.hash, 0);
		}
		const refs = /* @__PURE__ */ new Map();
		for (const e of entries) if (e.hash) refs.set(e.hash, (refs.get(e.hash) ?? 0) + 1);
		let used = await this.usedBytes();
		let drop = 0;
		while (used + bytes > budget && drop < entries.length) {
			const h = entries[drop].hash;
			drop++;
			if (h) {
				const left = (refs.get(h) ?? 1) - 1;
				refs.set(h, left);
				if (left === 0 && !pinnedSnapshots.has(h)) used -= sizes.get(h) ?? 0;
			}
		}
		if (drop > 0) {
			const kept = entries.slice(drop);
			await this.writeIndex(kept);
			await this.removeUnreferenced(kept);
		}
		return await this.usedBytes() + bytes <= budget;
	}
	get objectsDir() {
		return path.join(this.dir, "objects");
	}
	get indexPath() {
		return path.join(this.dir, "index.jsonl");
	}
	objectPath(hash) {
		return path.join(this.objectsDir, hash);
	}
	async ensureDirs() {
		await fs$1.mkdir(this.objectsDir, {
			recursive: true,
			mode: 448
		});
	}
	async scanTotal() {
		let total = 0;
		let names = [];
		try {
			names = await fs$1.readdir(this.objectsDir);
		} catch {
			return 0;
		}
		for (const name of names) {
			if (!SNAPSHOT_HASH_RE.test(name)) continue;
			try {
				total += (await fs$1.stat(this.objectPath(name))).size;
			} catch {}
		}
		return total;
	}
	/** Bytes the store holds now. */
	async usedBytes() {
		if (this.totalBytes === null) this.totalBytes = await this.scanTotal();
		return this.totalBytes;
	}
	/**
	* Store content under its hash, unless that would exceed the budget.
	* mandatory: executable content (../executable-content.ts), kept whatever
	* the budget; only a failure to write it refuses.
	*/
	async put(content, o = {}) {
		const hash = sha256Hex(content);
		try {
			await this.maybePrune();
			await this.ensureDirs();
			const target = this.objectPath(hash);
			try {
				await fs$1.access(target);
				pinSnapshot(hash);
				return {
					ok: true,
					hash,
					stored: false
				};
			} catch {}
			let used = await this.usedBytes();
			if (!o.mandatory && used + content.length > this.limits.maxTotalBytes) {
				const when = this.limits.whenFull ?? "extend";
				if (when === "ask") return {
					ok: false,
					code: "history-full"
				};
				if (when === "extend" ? !await this.diskAllows(content.length) : !await this.eraseFor(content.length)) return {
					ok: false,
					code: "over-retention-budget"
				};
				used = await this.usedBytes();
			}
			const tmp = `${target}.${randomBytes(6).toString("hex")}.tmp`;
			await fs$1.writeFile(tmp, content, {
				mode: 384,
				flag: "wx"
			});
			await fs$1.rename(tmp, target);
			pinSnapshot(hash);
			this.totalBytes = used + content.length;
			return {
				ok: true,
				hash,
				stored: true
			};
		} catch (err) {
			return {
				ok: false,
				code: "store-failed",
				detail: String(err)
			};
		}
	}
	async record(entry) {
		const full = {
			v: 1,
			ts: this.now(),
			...entry
		};
		await this.ensureDirs();
		await fs$1.appendFile(this.indexPath, `${JSON.stringify(full)}\n`, { mode: 384 });
		if (full.hash !== null) unpinSnapshot(full.hash);
		return full;
	}
	async list(filterPath) {
		let raw = "";
		try {
			raw = await fs$1.readFile(this.indexPath, "utf8");
		} catch {
			return [];
		}
		const out = [];
		const wanted = filterPath ? path.resolve(filterPath) : null;
		for (const line of raw.split("\n")) {
			if (!line.trim()) continue;
			let entry;
			try {
				entry = JSON.parse(line);
			} catch {
				continue;
			}
			if (wanted && path.resolve(entry.path) !== wanted && path.resolve(entry.realPath) !== wanted) continue;
			out.push(entry);
		}
		return out;
	}
	/** The content of a snapshot, after checking it still hashes to its name. */
	async readVerified(hash) {
		if (!SNAPSHOT_HASH_RE.test(hash)) throw new TypeError(`not a snapshot hash: ${hash}`);
		const content = await fs$1.readFile(this.objectPath(hash));
		if (sha256Hex(content) !== hash) throw new HistoryTamperedError(hash);
		return content;
	}
	async maybePrune() {
		if (this.now() - this.lastPrune < PRUNE_INTERVAL_MS) return;
		await this.prune();
	}
	/**
	* The person accepted these files as they are (a commit they approved, an
	* acceptance outside the agent): drop every entry of theirs recorded at or
	* before `upTo` (matched by path or real path, resolved), whatever its age,
	* and the objects no entry references any more. The retention floor does
	* not apply: the accepted content is held elsewhere (git, or the file
	* itself as accepted). Returns what it removed and the bytes freed.
	*/
	async pruneFor(paths, upTo) {
		const wanted = new Set(paths.map((p) => path.resolve(p)));
		if (!wanted.size || !Number.isFinite(upTo)) return {
			removedEntries: 0,
			removedObjects: 0,
			freedBytes: 0
		};
		const entries = await this.list();
		const kept = entries.filter((e) => e.ts > upTo || e.sandbox !== void 0 || !(wanted.has(path.resolve(e.path)) || wanted.has(path.resolve(e.realPath))));
		if (kept.length !== entries.length) await this.writeIndex(kept);
		const r = await this.removeUnreferenced(kept);
		return {
			removedEntries: entries.length - kept.length,
			...r
		};
	}
	async writeIndex(entries) {
		const tmp = `${this.indexPath}.${randomBytes(6).toString("hex")}.tmp`;
		await fs$1.writeFile(tmp, entries.map((e) => `${JSON.stringify(e)}\n`).join(""), { mode: 384 });
		await fs$1.rename(tmp, this.indexPath);
	}
	async removeUnreferenced(kept) {
		const referenced = new Set(kept.map((e) => e.hash).filter((h) => h !== null));
		let removedObjects = 0;
		let freedBytes = 0;
		if (!Number.isFinite(this.now())) {
			this.totalBytes = null;
			return {
				removedObjects,
				freedBytes
			};
		}
		let names = [];
		try {
			names = await fs$1.readdir(this.objectsDir);
		} catch {
			names = [];
		}
		for (const name of names) {
			if (!SNAPSHOT_HASH_RE.test(name) || referenced.has(name) || pinnedSnapshots.has(name)) continue;
			try {
				const st = await fs$1.stat(this.objectPath(name));
				if (this.now() - st.mtimeMs < UNREFERENCED_GRACE_MS) continue;
				await fs$1.rm(this.objectPath(name));
				removedObjects++;
				freedBytes += st.size;
			} catch {}
		}
		this.totalBytes = null;
		return {
			removedObjects,
			freedBytes
		};
	}
	/** Drop entries older than maxAgeDays and the objects nothing references. */
	async prune() {
		this.lastPrune = this.now();
		const age = this.limits.maxAgeDays;
		if (typeof age !== "number" || !Number.isFinite(age) || !Number.isFinite(this.now())) return {
			removedEntries: 0,
			removedObjects: 0
		};
		const ageDays = Math.max(age, 7);
		const cutoff = this.now() - ageDays * 24 * 60 * 60 * 1e3;
		const entries = await this.list();
		const kept = entries.filter((e) => !Number.isFinite(e.ts) || e.ts >= cutoff);
		if (kept.length !== entries.length) await this.writeIndex(kept);
		const { removedObjects } = await this.removeUnreferenced(kept);
		return {
			removedEntries: entries.length - kept.length,
			removedObjects
		};
	}
};
//#endregion
export { executableKind as a, packageEntries as c, resolveHistoryDir as i, HistoryTamperedError as n, executableKindOfFile as o, SNAPSHOT_HASH_RE as r, executableKindOfPath as s, HistoryStore as t };
