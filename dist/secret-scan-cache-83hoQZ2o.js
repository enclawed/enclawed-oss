import { a as incompleteSecretVerdict } from "./secret-content-Bzs-Wxsn.js";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
/** File entries one root's table keeps (a walk reads at most 200,000 entries). */
const MAX_FILES = 25e4;
/** Roots kept: the least recently written go first. */
const MAX_ROOTS = 64;
/** Changed within this long before it was judged: not kept (racy). */
const SETTLED_NS = 2000000000n;
/** Nanoseconds since the epoch, now. */
const nowNs = () => BigInt(Date.now()) * 1000000n;
const settled = (st) => {
	const now = nowNs();
	return now - st.mtimeNs > SETTLED_NS && now - st.ctimeNs > SETTLED_NS;
};
const b36 = (n) => n.toString(36);
/** A regular file's identity, or "" when it has another name or changed too recently to be kept. */
function settledFileId(st) {
	return st.nlink === 1n && settled(st) ? [
		st.dev,
		st.ino,
		st.size,
		st.mtimeNs,
		st.ctimeNs
	].map(b36).join(":") : "";
}
/** A directory's identity, or "" when it changed too recently to be kept. */
function settledDirId(st) {
	return settled(st) ? [
		st.dev,
		st.ino,
		st.mtimeNs,
		st.ctimeNs
	].map(b36).join(":") : "";
}
function tableOver(t, onChange, flush) {
	let files = -1;
	return {
		dir(dir, id) {
			const v = id ? t().get(dir) : void 0;
			return v && v[0] === id ? v[1] : void 0;
		},
		setDir(dir, id, entries) {
			if (!id) return;
			const m = t();
			if (files < 0) {
				files = 0;
				for (const [, [, e]] of m) files += e.length;
			}
			files -= m.get(dir)?.[1].length ?? 0;
			m.delete(dir);
			m.set(dir, [id, entries]);
			files += entries.length;
			for (const k of m.keys()) {
				if (files <= MAX_FILES) break;
				files -= m.get(k)?.[1].length ?? 0;
				m.delete(k);
			}
			onChange();
		},
		flush
	};
}
const rootKey = (root, home) => createHash("sha256").update(`${home ?? ""}\0${root}`).digest("hex");
/** A cache held in memory (a test, or a process that makes many decisions). */
function memorySecretScanCache() {
	const tables = /* @__PURE__ */ new Map();
	return { walk(root, home) {
		const k = rootKey(root, home);
		let t = tables.get(k);
		if (!t) {
			t = /* @__PURE__ */ new Map();
			tables.set(k, t);
			for (const old of tables.keys()) {
				if (tables.size <= MAX_ROOTS) break;
				tables.delete(old);
			}
		}
		const table = t;
		return tableOver(() => table, () => {}, () => {});
	} };
}
/** Where an adapter keeps the cache: a directory in its containment state directory. */
function secretScanCacheDir(stateDir) {
	return path.join(stateDir, "secret-scan");
}
/**
* The cache in directory `dir` (of Enclawed's own state): one file per walked
* root, read when that root is walked, written whole (atomically, 0600) by
* flush when something changed.
*/
function fileSecretScanCache(dir) {
	return { walk(root, home) {
		const file = path.join(dir, `${rootKey(root, home)}.json`);
		let table = null;
		let dirty = false;
		return tableOver(() => table ??= readCacheFile(file, root, home), () => {
			dirty = true;
		}, () => {
			if (!dirty || !table) return;
			dirty = false;
			try {
				writeCacheFile(dir, file, root, home, table);
			} catch {}
		});
	} };
}
const isEntry = (e) => Array.isArray(e) && e.length === 4 && typeof e[0] === "string" && (e[1] === "d" || e[1] === "f" || e[1] === "o") && typeof e[2] === "string" && (e[3] === 0 || e[3] === 1);
/** The header line of a cache file: version, root and home it is for, digest of the rest. */
const header = (root, home, digest) => JSON.stringify([
	3,
	root,
	home,
	digest
]);
/**
* The table in `file` for a walk from `root` with `home`, or an empty one when
* it is missing, not whole, not this user's own private file, or of another
* version, root or home.
*/
function readCacheFile(file, root, home) {
	let text;
	try {
		const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
		try {
			const st = fs.fstatSync(fd);
			const uid = process.getuid?.();
			if (!st.isFile() || uid !== void 0 && st.uid !== uid || (st.mode & 63) !== 0) return /* @__PURE__ */ new Map();
			text = fs.readFileSync(fd, "utf8");
		} finally {
			fs.closeSync(fd);
		}
	} catch {
		return /* @__PURE__ */ new Map();
	}
	const nl = text.indexOf("\n");
	if (nl < 0) return /* @__PURE__ */ new Map();
	const body = text.slice(nl + 1);
	if (text.slice(0, nl) !== header(root, home, createHash("sha256").update(body).digest("hex"))) return /* @__PURE__ */ new Map();
	try {
		const raw = JSON.parse(body);
		if (!Array.isArray(raw)) return /* @__PURE__ */ new Map();
		const t = /* @__PURE__ */ new Map();
		for (const d of raw) {
			if (!Array.isArray(d) || typeof d[0] !== "string" || typeof d[1] !== "string" || !Array.isArray(d[2]) || !d[2].every(isEntry)) return /* @__PURE__ */ new Map();
			t.set(d[0], [d[1], d[2]]);
		}
		return t;
	} catch {
		return /* @__PURE__ */ new Map();
	}
}
function writeCacheFile(dir, file, root, home, t) {
	const body = JSON.stringify([...t].map(([k, [id, e]]) => [
		k,
		id,
		e
	]));
	const digest = createHash("sha256").update(body).digest("hex");
	fs.mkdirSync(dir, {
		recursive: true,
		mode: 448
	});
	const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
	fs.writeFileSync(tmp, `${header(root, home, digest)}\n${body}`, {
		mode: 384,
		flag: "wx"
	});
	fs.renameSync(tmp, file);
	const kept = fs.readdirSync(dir).filter((n) => n.endsWith(".json")).map((n) => {
		try {
			return {
				n,
				t: fs.lstatSync(path.join(dir, n)).mtimeMs
			};
		} catch {
			return {
				n,
				t: 0
			};
		}
	}).toSorted((a, b) => b.t - a.t);
	for (const { n } of kept.slice(MAX_ROOTS)) fs.rmSync(path.join(dir, n), { force: true });
}
const NAMED_FILES = "\0named-files";
const verdictProbes = /* @__PURE__ */ new WeakMap();
/**
* `probe` with secretVerdict over `cache`: a file judged clean before, with
* the same identity (device, inode, size, change times; settled, one name),
* is not read again. A secret verdict is judged again (its words are shown).
* Without a cache, the probe as it is.
*/
function withSecretVerdicts(probe, cache) {
	if (!cache || "secretVerdict" in probe) return probe;
	let per = verdictProbes.get(probe);
	if (!per) {
		per = /* @__PURE__ */ new WeakMap();
		verdictProbes.set(probe, per);
	}
	let wrapped = per.get(cache);
	if (!wrapped) {
		const seen = /* @__PURE__ */ new Map();
		let table = null;
		wrapped = Object.assign(Object.create(Object.getPrototypeOf(probe)), probe, { secretVerdict(real, judge) {
			let id = "";
			try {
				const st = fs.lstatSync(real, { bigint: true });
				id = st.isFile() ? settledFileId(st) : "";
			} catch {
				return judge(real);
			}
			const k = `${id}\0${real}`;
			if (id && seen.has(k)) return seen.get(k) ?? null;
			table ??= cache.walk(NAMED_FILES, null);
			if ((id ? table.dir(real, id) : void 0)?.[0]?.[3] === 0) return null;
			const what = judge(real);
			if (id && !incompleteSecretVerdict(what)) {
				seen.set(k, what);
				table.setDir(real, id, [[
					path.basename(real),
					"f",
					id,
					what ? 1 : 0
				]]);
				table.flush();
			}
			return what;
		} });
		per.set(cache, wrapped);
	}
	return wrapped;
}
//#endregion
export { settledFileId as a, settledDirId as i, memorySecretScanCache as n, withSecretVerdicts as o, secretScanCacheDir as r, fileSecretScanCache as t };
