import { _ as resolveStateDir } from "./paths-Bp5HKMFG.js";
import { t as realCopiesCandidateDirs } from "./real-copies-B6qqrF-l.js";
import fs from "node:fs";
import path from "node:path";
//#region src/enclawed/enclawed-owned-roots.ts
/** Where Enclawed stages its own runtime files (see ./private-runtime-dir.ts). */
function privateRuntimeDirPath(env = process.env) {
	return path.join(resolveStateDir(env), "private-runtime");
}
function withReal(p) {
	const abs = path.resolve(p);
	try {
		const real = fs.realpathSync(abs);
		return real === abs ? [abs] : [abs, real];
	} catch {
		return [abs];
	}
}
/** Every Enclawed-owned root, as given and as real path. */
function enclawedOwnedRoots(env = process.env) {
	const out = /* @__PURE__ */ new Set();
	for (const p of [privateRuntimeDirPath(env), ...realCopiesCandidateDirs(env)]) for (const x of withReal(p)) out.add(x);
	return [...out];
}
const fold = (p) => path.resolve(p).normalize("NFC").toLowerCase();
const inside = (root, p) => {
	const rel = path.relative(fold(root), fold(p));
	return rel === "" || rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
};
/** The Enclawed-owned root one of `paths` (absolute; given and real) is in, or null. */
function enclawedOwnedRootOf(paths, roots = enclawedOwnedRoots()) {
	for (const p of paths) {
		if (typeof p !== "string" || !path.isAbsolute(p)) continue;
		const hit = roots.find((r) => inside(r, path.resolve(p)));
		if (hit) return hit;
	}
	return null;
}
//#endregion
export { enclawedOwnedRoots as n, privateRuntimeDirPath as r, enclawedOwnedRootOf as t };
