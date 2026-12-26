import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
//#region src/enclawed/adapter/base-interpreter-pin.ts
const MAX_ENTRIES = 2e5;
function identityOf(st) {
	return `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}:${Number(st.mode) & 4095}`;
}
function sha256File(file) {
	const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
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
/** The identity digest of a tree (lstat only) and, with `content`, its content digest. */
function treeDigests(root, content) {
	const ih = createHash("sha256");
	const ch = content ? createHash("sha256") : null;
	let count = 0;
	const go = (rel) => {
		const abs = rel ? path.join(root, rel) : root;
		const st = fs.lstatSync(abs, { bigint: true });
		if (++count > MAX_ENTRIES) throw new Error(`${root} has more than ${MAX_ENTRIES} entries`);
		ih.update(`${rel}\0${identityOf(st)}\0`);
		const mode = (Number(st.mode) & 4095).toString(8);
		if (st.isSymbolicLink()) ch?.update(`L\0${rel}\0${fs.readlinkSync(abs)}\0`);
		else if (st.isDirectory()) {
			ch?.update(`D\0${rel}\0${mode}\0`);
			for (const n of fs.readdirSync(abs).toSorted()) go(rel ? path.join(rel, n) : n);
		} else if (st.isFile()) ch?.update(`F\0${rel}\0${mode}\0${content ? sha256File(abs) : ""}\0`);
		else throw new Error(`${abs} is not a file, a directory or a link`);
	};
	go("");
	return {
		identity: ih.digest("hex"),
		digest: ch ? ch.digest("hex") : null
	};
}
/** The base interpreter and its version a virtual environment's pyvenv.cfg names, or null. */
function venvBaseInterpreter(venvDir) {
	let text;
	try {
		text = fs.readFileSync(path.join(venvDir, "pyvenv.cfg"), "utf8");
	} catch {
		return null;
	}
	const cfg = /* @__PURE__ */ new Map();
	for (const line of text.split(/\r?\n/)) {
		const m = /^\s*([A-Za-z0-9_.-]+)\s*=\s*(.*?)\s*$/.exec(line);
		if (m) cfg.set(m[1].toLowerCase(), m[2]);
	}
	const home = cfg.get("home");
	const ver = /^(\d+)\.(\d+)/.exec(cfg.get("version_info") ?? cfg.get("version") ?? "");
	if (!home || !path.isAbsolute(home) || !ver) return null;
	for (const n of [
		`python${ver[1]}.${ver[2]}`,
		`python${ver[1]}`,
		"python"
	]) try {
		return {
			interpreter: fs.realpathSync(path.join(home, n)),
			version: [Number(ver[1]), Number(ver[2])]
		};
	} catch {}
	return null;
}
/** The standard library directory of `interpreter` (a real path) for `version`. */
function stdlibOf(interpreter, version) {
	return fs.realpathSync(path.join(path.dirname(path.dirname(interpreter)), "lib", `python${version[0]}.${version[1]}`));
}
/** Pin `interpreter` (a real path) and its standard library as they are now. */
function buildBaseInterpreterPin(interpreter, version) {
	const real = fs.realpathSync(interpreter);
	const st = fs.lstatSync(real, { bigint: true });
	if (!st.isFile()) throw new Error(`${real} is not a file`);
	const stdlib = stdlibOf(real, version);
	const t = treeDigests(stdlib, true);
	return {
		interpreter: real,
		sha256: sha256File(real),
		identity: identityOf(st),
		stdlib,
		stdlibDigest: t.digest ?? "",
		stdlibIdentity: t.identity
	};
}
/** Why the interpreter or its standard library no longer hold what `pin` recorded, or null. */
function baseInterpreterPinMismatch(pin) {
	try {
		const st = fs.lstatSync(pin.interpreter, { bigint: true });
		if (!st.isFile()) return `${pin.interpreter} is not a file`;
		if (identityOf(st) !== pin.identity && sha256File(pin.interpreter) !== pin.sha256) return `${pin.interpreter} changed since it was trusted`;
		if (treeDigests(pin.stdlib, false).identity !== pin.stdlibIdentity) {
			if (treeDigests(pin.stdlib, true).digest !== pin.stdlibDigest) return `the standard library ${pin.stdlib} changed since it was trusted`;
		}
	} catch (err) {
		return `${pin.interpreter} or its standard library could not be read whole (${err.message})`;
	}
	return null;
}
/** A pin as stored in the trust record file (a string value), and back. */
function encodeBasePin(pin) {
	return JSON.stringify(pin);
}
function decodeBasePin(text) {
	if (!text) return null;
	try {
		const v = JSON.parse(text);
		return [
			"interpreter",
			"sha256",
			"identity",
			"stdlib",
			"stdlibDigest",
			"stdlibIdentity"
		].every((k) => typeof v[k] === "string") ? v : null;
	} catch {
		return null;
	}
}
/** The trust record key a base interpreter's pin is kept under. */
const basePinKey = (interpreter) => `base-interpreter:${interpreter}`;
const admitted = /* @__PURE__ */ new Map();
function binaryIdentity(program) {
	try {
		const st = fs.lstatSync(program, { bigint: true });
		return st.isFile() ? identityOf(st) : null;
	} catch {
		return null;
	}
}
/** Admit `program` (a real path) whose pin was just verified. */
function admitPinnedInterpreter(program) {
	const k = binaryIdentity(program);
	if (k) admitted.set(program, k);
}
/** Was `program` admitted by its pin and is it still the file it was then? */
function isAdmittedInterpreter(program) {
	const k = admitted.get(program);
	return k !== void 0 && k === binaryIdentity(program);
}
/** Forget every admitted interpreter: each decision checks the pins it relies on again. */
function clearAdmittedInterpreters() {
	admitted.clear();
}
//#endregion
export { clearAdmittedInterpreters as a, isAdmittedInterpreter as c, buildBaseInterpreterPin as i, venvBaseInterpreter as l, baseInterpreterPinMismatch as n, decodeBasePin as o, basePinKey as r, encodeBasePin as s, admitPinnedInterpreter as t };
