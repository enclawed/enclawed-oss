import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createPrivateKey } from "node:crypto";
//#region src/enclawed/hardware-root/operator-keys.ts
const MAX_KEY_BYTES = 64 * 1024;
const MAX_ENTRIES = 4e3;
const KEYISH = /\.(pem|key|der|priv|sk)$/i;
const OPERATORISH = /operator|quorum|custod/i;
/** Is the file at `p` an Ed25519 private key? Never returns or logs the key. */
function isEd25519PrivateKeyFile(p) {
	let st;
	try {
		st = fs.statSync(p);
	} catch {
		return false;
	}
	if (!st.isFile() || st.size === 0 || st.size > MAX_KEY_BYTES) return false;
	if (st.size === 32) return KEYISH.test(p);
	let buf;
	try {
		buf = fs.readFileSync(p);
	} catch {
		return false;
	}
	try {
		const text = buf.toString("latin1");
		try {
			return (text.includes("-----BEGIN") ? createPrivateKey({
				key: text,
				format: "pem"
			}) : createPrivateKey({
				key: buf,
				format: "der",
				type: "pkcs8"
			})).asymmetricKeyType === "ed25519";
		} catch {
			return false;
		}
	} finally {
		buf.fill(0);
	}
}
function expand(p, home) {
	if (p.length === 0 || p.length > 4096) return null;
	if (p === "~" || p.startsWith("~/")) return path.join(home, p.slice(1));
	return path.isAbsolute(p) ? p : null;
}
function pathStrings(doc, home, out = /* @__PURE__ */ new Set(), depth = 0) {
	if (depth > 32) return out;
	if (typeof doc === "string") {
		const p = expand(doc, home);
		if (p) out.add(p);
	} else if (Array.isArray(doc)) for (const v of doc) pathStrings(v, home, out, depth + 1);
	else if (doc && typeof doc === "object") for (const v of Object.values(doc)) pathStrings(v, home, out, depth + 1);
	return out;
}
function filesUnder(dir, budget, depth = 4) {
	const out = [];
	const stack = [[dir, 0]];
	while (stack.length > 0 && budget.left > 0) {
		const [d, k] = stack.pop();
		let names;
		try {
			names = fs.readdirSync(d);
		} catch {
			continue;
		}
		for (const n of names) {
			if (--budget.left < 0) break;
			const p = path.join(d, n);
			let st;
			try {
				st = fs.lstatSync(p);
			} catch {
				continue;
			}
			if (st.isDirectory() && k < depth) stack.push([p, k + 1]);
			else if (st.isFile() || st.isSymbolicLink()) out.push(p);
		}
	}
	return out;
}
/**
* Operator private keys on this host. `bases`: the Enclawed and adapter
* state/config directories (any key under a directory named for operators
* counts); a key file named like an operator key directly in the home, a
* base or `cwd` counts; every path a policy document names that holds an
* Ed25519 private key counts.
*/
function findHostOperatorKeys(o) {
	const found = /* @__PURE__ */ new Map();
	const add = (p, why) => {
		let real = p;
		try {
			real = fs.realpathSync(p);
		} catch {}
		if (!found.has(real) && isEd25519PrivateKeyFile(real)) found.set(real, {
			path: p,
			why
		});
	};
	for (const f of o.extra ?? []) add(f, "given on the command line");
	for (const f of o.policyFiles ?? []) {
		let doc;
		try {
			doc = JSON.parse(fs.readFileSync(f, "utf8"));
		} catch {
			continue;
		}
		for (const p of pathStrings(doc, o.home)) if (KEYISH.test(p) || OPERATORISH.test(path.basename(p))) add(p, `named by the policy ${f}`);
	}
	const bases = [...new Set(o.bases)];
	const budget = { left: MAX_ENTRIES };
	for (const base of bases) {
		let names = [];
		try {
			names = fs.readdirSync(base);
		} catch {
			continue;
		}
		for (const n of names) {
			if (!OPERATORISH.test(n)) continue;
			const p = path.join(base, n);
			let st;
			try {
				st = fs.lstatSync(p);
			} catch {
				continue;
			}
			if (st.isDirectory()) for (const f of filesUnder(p, budget)) add(f, `in the operator key location ${p}`);
		}
	}
	for (const dir of new Set([
		o.home,
		...bases,
		o.cwd
	])) {
		let names = [];
		try {
			names = fs.readdirSync(dir);
		} catch {
			continue;
		}
		for (const n of names) if (OPERATORISH.test(n) && (KEYISH.test(n) || !n.includes("."))) add(path.join(dir, n), `named like an operator key in ${dir}`);
	}
	return [...found.values()];
}
/**
* May an operator-quorum operation run from this host? Never with a key file
* (`keyFiles`: the operator key files the command was given), never while an
* operator private key is on the host (`found`: findHostOperatorKeys).
*/
function decideOperatorAuthorization(o) {
	if (o.keyOnHost === "allow") return {
		ok: true,
		warnings: o.found.map((f) => `an operator private key is on this host: ${f.path} (${f.why}); move it to offline media when you are done`)
	};
	if (o.keyFiles.length > 0) return {
		ok: false,
		code: "operator-key-file",
		message: `${o.command} REFUSED: an operator key file is never accepted on the agent's host. Each operator signs the printed message on their own device (an offline station, a hardware token) and pastes the signature.`
	};
	if (o.found.length > 0) return {
		ok: false,
		code: "operator-key-on-host",
		message: `${o.command} REFUSED: operator private keys are on this host:\n` + o.found.map((f) => `  ${f.path} (${f.why})\n`).join("") + "An operator key on the agent's host lets any process of this user sign its own takeover, which defeats the device's operator quorum.\nMove every operator key off this machine (a hardware token, an offline station, or removable media that is not mounted), then run the command again with offline signatures.\n"
	};
	return { ok: true };
}
/** A pasted 64-byte Ed25519 signature (hex, whitespace ignored); anything else is empty, which the device refuses. */
function parseOfflineSignature(text) {
	const hex = text.replace(/\s/g, "");
	return Buffer.from(/^[0-9a-f]{128}$/i.test(hex) ? hex : "", "hex");
}
/**
* The Enclawed state and config directories where an operator key directory or file counts:
* Enclawed's own and Enclawed Code's (the same list its recover-root checks), plus the hardware
* root's state directory.
*/
function operatorKeyBases(env = process.env) {
	const home = env.HOME && path.isAbsolute(env.HOME) ? env.HOME : os.homedir();
	const xdg = env.XDG_CONFIG_HOME && path.isAbsolute(env.XDG_CONFIG_HOME) ? env.XDG_CONFIG_HOME : path.join(home, ".config");
	const bases = [
		path.join(home, ".enclawed"),
		path.join(xdg, "enclawed"),
		path.join(xdg, "enclawed-code"),
		path.join(home, ".enclawed-code"),
		path.join(xdg, "codenclawed"),
		path.join(home, ".codenclawed"),
		path.join(xdg, "ecwcode"),
		path.join(home, ".ecwcode")
	];
	for (const v of [env.ENCLAWEDER_STATE_DIR, env.ENCLAWED_STATE_DIR]) if (v && path.isAbsolute(v)) bases.push(v);
	return [...new Set(bases)];
}
/** May an operator-quorum command run from this host? (findHostOperatorKeys + the decision.) */
function operatorAuthorizationOnThisHost(command, o = {}) {
	const env = o.env ?? process.env;
	const found = findHostOperatorKeys({
		home: env.HOME && path.isAbsolute(env.HOME) ? env.HOME : os.homedir(),
		cwd: o.cwd ?? process.cwd(),
		bases: operatorKeyBases(env),
		policyFiles: o.policyFiles,
		extra: o.keyFiles
	});
	return {
		...decideOperatorAuthorization({
			command,
			keyFiles: o.keyFiles ?? [],
			found
		}),
		found
	};
}
const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
/**
* An operator's Ed25519 private key from its file, in any format the offline signer reads:
* PKCS#8 PEM, PKCS#8 DER, or the provisioning station's raw 32-byte seed. The file must not be
* readable or writable by others. The bytes read are wiped; the key never leaves the KeyObject.
*/
function loadOperatorPrivateKey(file) {
	const st = fs.statSync(file);
	if (process.platform !== "win32" && (st.mode & 63) !== 0) throw new Error(`${file} is readable or writable by others (mode ${(st.mode & 511).toString(8)}); chmod 600 it`);
	if (!st.isFile() || st.size > MAX_KEY_BYTES) throw new Error(`${file} is not a key file`);
	const buf = fs.readFileSync(file);
	try {
		let key;
		if (buf.length === 32) {
			const der = Buffer.concat([PKCS8_ED25519_PREFIX, buf]);
			try {
				key = createPrivateKey({
					key: der,
					format: "der",
					type: "pkcs8"
				});
			} finally {
				der.fill(0);
			}
		} else if (buf.toString("latin1").includes("-----BEGIN")) key = createPrivateKey({
			key: buf,
			format: "pem"
		});
		else key = createPrivateKey({
			key: buf,
			format: "der",
			type: "pkcs8"
		});
		if (key.asymmetricKeyType !== "ed25519") throw new Error(`${file} is not an Ed25519 private key`);
		return key;
	} catch (err) {
		if (err instanceof Error && /Ed25519/.test(err.message)) throw err;
		throw new Error(`${file} is not an Ed25519 private key (PKCS#8 PEM or DER, or a raw 32-byte seed)`, { cause: err });
	} finally {
		buf.fill(0);
	}
}
//#endregion
export { operatorAuthorizationOnThisHost as n, parseOfflineSignature as r, loadOperatorPrivateKey as t };
