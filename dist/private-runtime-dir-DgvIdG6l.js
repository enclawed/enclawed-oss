import { r as privateRuntimeDirPath } from "./enclawed-owned-roots-wqJkQ5mX.js";
import fs from "node:fs";
import path from "node:path";
import fs$1 from "node:fs/promises";
import { createHash } from "node:crypto";
//#region src/enclawed/private-runtime-dir.ts
function checkOwnDir(dir) {
	const st = fs.lstatSync(dir);
	if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`${dir} is not a directory (a symbolic link or another file is there)`);
	const uid = process.getuid?.();
	if (uid !== void 0 && st.uid !== uid) throw new Error(`${dir} is not this user's own`);
	if (process.platform !== "win32" && (st.mode & 63) !== 0) {
		fs.chmodSync(dir, 448);
		if ((fs.lstatSync(dir).mode & 63) !== 0) throw new Error(`${dir} is open to other users`);
	}
}
/** The private runtime dir, created when missing and checked (owner, 0700, no link). */
function ensurePrivateRuntimeDir(env = process.env) {
	const dir = privateRuntimeDirPath(env);
	fs.mkdirSync(path.dirname(dir), {
		recursive: true,
		mode: 448
	});
	try {
		fs.mkdirSync(dir, { mode: 448 });
	} catch (err) {
		if (err.code !== "EEXIST") throw err;
	}
	checkOwnDir(dir);
	return dir;
}
const MAX_ENTRIES = 2e4;
/**
* The content digest of a staged tree: every entry's relative path, type and
* mode, a file's bytes, a link's target (links are never followed). Any
* entry added, removed or changed changes it. Throws past MAX_ENTRIES.
*/
async function stagedTreeDigest(root) {
	const h = createHash("sha256");
	let count = 0;
	const walk = async (rel) => {
		const abs = rel ? path.join(root, rel) : root;
		const st = await fs$1.lstat(abs);
		if (++count > MAX_ENTRIES) throw new Error(`${root} has more than ${MAX_ENTRIES} entries`);
		const mode = (st.mode & 4095).toString(8);
		if (st.isSymbolicLink()) h.update(`L\0${rel}\0${mode}\0${await fs$1.readlink(abs)}\0`);
		else if (st.isFile()) {
			const fh = createHash("sha256").update(await fs$1.readFile(abs)).digest("hex");
			h.update(`F\0${rel}\0${mode}\0${fh}\0`);
		} else if (st.isDirectory()) {
			h.update(`D\0${rel}\0${mode}\0`);
			const names = (await fs$1.readdir(abs)).toSorted();
			for (const n of names) await walk(rel ? path.join(rel, n) : n);
		} else h.update(`O\0${rel}\0${mode}\0`);
	};
	await walk("");
	return h.digest("hex");
}
//#endregion
export { stagedTreeDigest as n, ensurePrivateRuntimeDir as t };
