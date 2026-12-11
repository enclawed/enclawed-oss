import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
//#region src/enclawed/containment/real-copies.ts
const SCRATCH = [
	"/tmp",
	"/dev/shm",
	"/run"
];
const under = (p, d) => p === d || p.startsWith(`${d}/`);
function cacheBaseOf(env) {
	const xdg = env.XDG_CACHE_HOME;
	return xdg && path.isAbsolute(xdg) ? xdg : path.join(os.homedir(), ".cache");
}
/**
* This user's uid outside any user namespace this process runs in (/proc/self/uid_map): under
* `unshare -r` or a test runner's namespace the uid inside is 0 for everyone, so a name keyed by
* it would collide between users. No map (not Linux) or no mapping: the uid as seen.
*/
function outsideUid(uidMap = readUidMap()) {
	const uid = process.getuid?.();
	if (uid === void 0) return null;
	for (const line of (uidMap ?? "").split("\n")) {
		const [inside, outside, count] = line.trim().split(/\s+/).map(Number);
		if ([
			inside,
			outside,
			count
		].every(Number.isFinite) && uid >= inside && uid < inside + count) return outside + (uid - inside);
	}
	return uid;
}
function readUidMap() {
	try {
		return fs.readFileSync("/proc/self/uid_map", "utf8");
	} catch {
		return null;
	}
}
/** The fallback in /var/tmp, used when the user's cache dir lies in a scratch place (by the real uid). */
function realCopiesFallbackDir() {
	return `/var/tmp/enclawed-real-${outsideUid() ?? "u"}`;
}
/**
* Every directory the copies may be kept in, whichever one realCopiesDir
* picks: `<cache>/enclawed` (the copies' own dir and Enclawed's cache beside
* it) and the /var/tmp fallback. Enclawed-owned (../enclawed-owned-roots.ts):
* no agent write reaches them.
*/
function realCopiesCandidateDirs(env = process.env) {
	return [path.join(cacheBaseOf(env), "enclawed"), realCopiesFallbackDir()];
}
/**
* Where the copies are kept: the user's cache directory, unless that lies in a
* scratch place (a contained run's own /tmp shows there, and the prefix links
* beside each copy must stay visible): then a directory of this user's own in
* /var/tmp, which must be the user's and writable by no one else.
*/
function realCopiesDir() {
	const dir = path.join(cacheBaseOf(process.env), "enclawed", "real");
	if (!SCRATCH.some((d) => under(path.resolve(dir), d) || under(path.resolve(dir), os.tmpdir()))) return dir;
	const own = realCopiesFallbackDir();
	try {
		fs.mkdirSync(own, { mode: 448 });
	} catch {}
	const st = fs.lstatSync(own);
	if (!st.isDirectory() || st.uid !== process.getuid?.() || (st.mode & 63) !== 0) throw new Error(`${own} is not a directory of this user's own`);
	return own;
}
/**
* Make (or check) `dir` and every directory below `top` on the way to it with
* no symbolic link on the way (each component is lstat'ed, never followed),
* each one a directory of this user's own that no one else may write. `top`
* itself is resolved once (a home or /var/tmp may be a link the system made,
* such as macOS /var); everything Enclawed creates below it is checked.
*/
function ownDirNoFollow(top, dir) {
	const realTop = fs.realpathSync(top);
	const rel = path.relative(top, dir);
	if (rel.startsWith("..") || path.isAbsolute(rel)) throw new Error(`${dir} is not below ${top}`);
	let at = realTop;
	for (const part of rel.split(path.sep).filter(Boolean)) {
		at = path.join(at, part);
		try {
			fs.mkdirSync(at, { mode: 448 });
		} catch (err) {
			if (err.code !== "EEXIST") throw err;
		}
		const st = fs.lstatSync(at);
		if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`${at} is not a directory (a symbolic link or another file is there)`);
		if (st.uid !== process.getuid?.() || (st.mode & 18) !== 0) throw new Error(`${at} is not a directory of this user's own that no one else may write`);
	}
	return at;
}
/** The top a copies dir is checked from: the cache base or /var/tmp. */
function topOf(dir) {
	const fallback = realCopiesFallbackDir();
	if (dir === fallback || dir.startsWith(`${fallback}/`)) return path.dirname(fallback);
	const base = cacheBaseOf(process.env);
	if (dir.startsWith(`${base}/`) && fs.existsSync(base)) return base;
	let top = path.dirname(dir);
	while (!fs.existsSync(top) && path.dirname(top) !== top) top = path.dirname(top);
	return top;
}
const identityOf = (st) => ({
	ino: String(st.ino),
	size: String(st.size),
	mtimeNs: String(st.mtimeNs),
	ctimeNs: String(st.ctimeNs)
});
const O_NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;
function sha256Of(file) {
	let fd;
	try {
		fd = fs.openSync(file, fs.constants.O_RDONLY | O_NOFOLLOW);
	} catch {
		return null;
	}
	try {
		const h = createHash("sha256");
		const buf = Buffer.allocUnsafe(1 << 20);
		for (;;) {
			const n = fs.readSync(fd, buf, 0, buf.length, null);
			if (n <= 0) break;
			h.update(buf.subarray(0, n));
		}
		return h.digest("hex");
	} finally {
		fs.closeSync(fd);
	}
}
/** Write `content` to a fresh temporary file beside `file` with `mode`, then move it into place. */
function placeFile(file, content, mode) {
	const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
	const fd = fs.openSync(tmp, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | O_NOFOLLOW, 384);
	try {
		fs.writeSync(fd, content);
		fs.fsyncSync(fd);
		fs.fchmodSync(fd, mode);
	} finally {
		fs.closeSync(fd);
	}
	fs.renameSync(tmp, file);
}
/**
* The execute-only copy of `program` (a real path) whose prefix is `prefix`:
* an existing one when it is still the inode its record names, unchanged
* since (size, modification and change times: a write or a mode change moves
* the change time, which only root can set back), and its twin (the same
* bytes, owner-readable, made with it) still hashes to the program's SHA-256;
* else made now. Nothing changes a copy in place: a new one is moved over the
* old name (a run already starting the old one keeps its inode), so two
* sessions sharing the copies never see one in another mode. The cache path
* is walked with no symbolic link on the way.
*/
function realProgramCopy(program, prefix, dir = realCopiesDir()) {
	const content = fs.readFileSync(program);
	const sha256 = createHash("sha256").update(content).digest("hex");
	const key = createHash("sha256").update(`${sha256}\0${prefix}`).digest("hex").slice(0, 32);
	const bin = ownDirNoFollow(topOf(dir), path.join(dir, key, "bin"));
	const file = path.join(bin, path.basename(program));
	const twin = `${file}.twin`;
	const side = `${file}.record.json`;
	try {
		const st = fs.lstatSync(file, { bigint: true });
		const tw = fs.lstatSync(twin, { bigint: true });
		const sideSt = fs.lstatSync(side);
		if (!sideSt.isFile() || sideSt.isSymbolicLink()) throw new Error("record is not a file");
		const rec = JSON.parse(fs.readFileSync(side, "utf8"));
		const uid = process.getuid?.();
		if (rec.sha256 === sha256 && st.isFile() && tw.isFile() && (Number(st.mode) & 4095) === 73 && (Number(tw.mode) & 4095) === 256 && Number(st.uid) === uid && Number(tw.uid) === uid && JSON.stringify(rec.copy) === JSON.stringify(identityOf(st)) && JSON.stringify(rec.twin) === JSON.stringify(identityOf(tw)) && sha256Of(twin) === sha256) return file;
	} catch {}
	placeFile(twin, content, 256);
	placeFile(file, content, 73);
	const rec = {
		sha256,
		copy: identityOf(fs.lstatSync(file, { bigint: true })),
		twin: identityOf(fs.lstatSync(twin, { bigint: true }))
	};
	placeFile(side, Buffer.from(JSON.stringify(rec)), 256);
	return file;
}
//#endregion
export { realCopiesDir as n, realProgramCopy as r, realCopiesCandidateDirs as t };
