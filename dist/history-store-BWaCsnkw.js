import { n as HISTORY_EXTEND_DISK_FRACTION } from "./policy-BWbga0L_.js";
import { _ as resolveStateDir } from "./paths-By0xBb6k.js";
import { n as isAgentInstructionPath, r as isBuildFilePath } from "./path-names-0AhPasBF.js";
import fs, { constants, existsSync } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import fs$1 from "node:fs/promises";
import { createCipheriv, createDecipheriv, createHash, createHmac, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import net from "node:net";
import { AsyncLocalStorage } from "node:async_hooks";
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
//#region src/enclawed/ml-kem.ts
const N = 256;
const Q = 3329;
const K = 3;
const ETA1 = 2;
const ETA2 = 2;
const DU = 10;
const DV = 4;
const ML_KEM_768 = Object.freeze({
	ekBytes: 1184,
	dkBytes: 2400,
	ctBytes: 1088,
	ssBytes: 32
});
const H = (b) => createHash("sha3-256").update(b).digest();
const G = (b) => {
	const d = createHash("sha3-512").update(b).digest();
	return [d.subarray(0, 32), d.subarray(32, 64)];
};
const J = (b) => createHash("shake256", { outputLength: 32 }).update(b).digest();
const PRF = (eta, s, b) => createHash("shake256", { outputLength: 64 * eta }).update(s).update(Uint8Array.of(b)).digest();
const mod = (x) => {
	const r = x % Q;
	return r < 0 ? r + Q : r;
};
function bitRev7(i) {
	let r = 0;
	for (let b = 0; b < 7; b++) r |= (i >> b & 1) << 6 - b;
	return r;
}
function powMod(b, e) {
	let r = 1;
	let x = b % Q;
	while (e > 0) {
		if (e & 1) r = r * x % Q;
		x = x * x % Q;
		e >>= 1;
	}
	return r;
}
const ZETAS = Int32Array.from({ length: 128 }, (_, i) => powMod(17, bitRev7(i)));
const GAMMAS = Int32Array.from({ length: 128 }, (_, i) => powMod(17, 2 * bitRev7(i) + 1));
/** Algorithm 9: NTT, in place. */
function ntt(f) {
	let k = 1;
	for (let len = 128; len >= 2; len >>= 1) for (let start = 0; start < N; start += 2 * len) {
		const zeta = ZETAS[k++];
		for (let j = start; j < start + len; j++) {
			const t = zeta * f[j + len] % Q;
			f[j + len] = mod(f[j] - t);
			f[j] = (f[j] + t) % Q;
		}
	}
	return f;
}
/** Algorithm 10: inverse NTT, in place. */
function invNtt(f) {
	let k = 127;
	for (let len = 2; len <= 128; len <<= 1) for (let start = 0; start < N; start += 2 * len) {
		const zeta = ZETAS[k--];
		for (let j = start; j < start + len; j++) {
			const t = f[j];
			f[j] = (t + f[j + len]) % Q;
			f[j + len] = zeta * mod(f[j + len] - t) % Q;
		}
	}
	for (let i = 0; i < N; i++) f[i] = f[i] * 3303 % Q;
	return f;
}
/** Algorithms 11 and 12: multiplication in the NTT domain. */
function mulNtt(f, g) {
	const h = new Int32Array(N);
	for (let i = 0; i < 128; i++) {
		const a0 = f[2 * i];
		const a1 = f[2 * i + 1];
		const b0 = g[2 * i];
		const b1 = g[2 * i + 1];
		h[2 * i] = (a0 * b0 + a1 * b1 % Q * GAMMAS[i]) % Q;
		h[2 * i + 1] = (a0 * b1 + a1 * b0) % Q;
	}
	return h;
}
function add(a, b) {
	const r = new Int32Array(N);
	for (let i = 0; i < N; i++) r[i] = (a[i] + b[i]) % Q;
	return r;
}
function sub(a, b) {
	const r = new Int32Array(N);
	for (let i = 0; i < N; i++) r[i] = mod(a[i] - b[i]);
	return r;
}
/** Algorithm 5: ByteEncode_d. */
function byteEncode(d, f) {
	const out = Buffer.alloc(32 * d);
	let bit = 0;
	for (let i = 0; i < N; i++) {
		const a = f[i];
		for (let j = 0; j < d; j++, bit++) out[bit >> 3] |= (a >> j & 1) << (bit & 7);
	}
	return out;
}
/** Algorithm 6: ByteDecode_d (d = 12: reduced mod q). */
function byteDecode(d, b) {
	const f = new Int32Array(N);
	let bit = 0;
	for (let i = 0; i < N; i++) {
		let a = 0;
		for (let j = 0; j < d; j++, bit++) a |= (b[bit >> 3] >> (bit & 7) & 1) << j;
		f[i] = d === 12 ? a % Q : a;
	}
	return f;
}
const compress = (d, f) => f.map((x) => Math.floor((x * 2 ** d + 1664) / Q) % 2 ** d);
const decompress = (d, f) => f.map((y) => Math.floor((y * Q + 2 ** (d - 1)) / 2 ** d));
/** Algorithm 7: SampleNTT from SHAKE128(rho || j || i). */
function sampleNtt(rho, j, i) {
	const seed = Buffer.concat([rho, Uint8Array.of(j, i)]);
	const a = new Int32Array(N);
	let len = 840;
	for (;;) {
		const c = createHash("shake128", { outputLength: len }).update(seed).digest();
		let n = 0;
		for (let p = 0; p + 3 <= c.length && n < N; p += 3) {
			const d1 = c[p] + 256 * (c[p + 1] & 15);
			const d2 = (c[p + 1] >> 4) + 16 * c[p + 2];
			if (d1 < Q) a[n++] = d1;
			if (d2 < Q && n < N) a[n++] = d2;
		}
		if (n === N) return a;
		len += 336;
	}
}
/** Algorithm 8: SamplePolyCBD_eta. */
function cbd(eta, b) {
	const f = new Int32Array(N);
	const bit = (k) => b[k >> 3] >> (k & 7) & 1;
	for (let i = 0; i < N; i++) {
		let x = 0;
		let y = 0;
		for (let j = 0; j < eta; j++) {
			x += bit(2 * i * eta + j);
			y += bit(2 * i * eta + eta + j);
		}
		f[i] = mod(x - y);
	}
	return f;
}
function matrix(rho) {
	return Array.from({ length: K }, (_, i) => Array.from({ length: K }, (_, j) => sampleNtt(rho, j, i)));
}
/** Algorithm 13: K-PKE.KeyGen. */
function pkeKeyGen(d) {
	const [rho, sigma] = G(Buffer.concat([d, Uint8Array.of(K)]));
	const A = matrix(rho);
	let n = 0;
	const s = Array.from({ length: K }, () => ntt(cbd(ETA1, PRF(ETA1, sigma, n++))));
	const e = Array.from({ length: K }, () => ntt(cbd(ETA1, PRF(ETA1, sigma, n++))));
	const t = Array.from({ length: K }, (_, i) => {
		let acc = new Int32Array(N);
		for (let j = 0; j < K; j++) acc = add(acc, mulNtt(A[i][j], s[j]));
		return add(acc, e[i]);
	});
	return {
		ek: Buffer.concat([...t.map((p) => byteEncode(12, p)), rho]),
		dk: Buffer.concat(s.map((p) => byteEncode(12, p)))
	};
}
/** Algorithm 14: K-PKE.Encrypt. */
function pkeEncrypt(ek, m, r) {
	const t = Array.from({ length: K }, (_, i) => byteDecode(12, ek.subarray(384 * i, 384 * (i + 1))));
	const A = matrix(ek.subarray(384 * K, 384 * K + 32));
	let n = 0;
	const y = Array.from({ length: K }, () => ntt(cbd(ETA1, PRF(ETA1, r, n++))));
	const e1 = Array.from({ length: K }, () => cbd(ETA2, PRF(ETA2, r, n++)));
	const e2 = cbd(ETA2, PRF(ETA2, r, n++));
	const u = Array.from({ length: K }, (_, i) => {
		let acc = new Int32Array(N);
		for (let j = 0; j < K; j++) acc = add(acc, mulNtt(A[j][i], y[j]));
		return add(invNtt(acc), e1[i]);
	});
	let tv = new Int32Array(N);
	for (let j = 0; j < K; j++) tv = add(tv, mulNtt(t[j], y[j]));
	const mu = decompress(1, byteDecode(1, m));
	const v = add(add(invNtt(tv), e2), mu);
	return Buffer.concat([...u.map((p) => byteEncode(DU, compress(DU, p))), byteEncode(DV, compress(DV, v))]);
}
/** Algorithm 15: K-PKE.Decrypt. */
function pkeDecrypt(dk, c) {
	const u = Array.from({ length: K }, (_, i) => ntt(decompress(DU, byteDecode(DU, c.subarray(32 * DU * i, 32 * DU * (i + 1))))));
	const v = decompress(DV, byteDecode(DV, c.subarray(32 * DU * K)));
	const s = Array.from({ length: K }, (_, i) => byteDecode(12, dk.subarray(384 * i, 384 * (i + 1))));
	let acc = new Int32Array(N);
	for (let j = 0; j < K; j++) acc = add(acc, mulNtt(s[j], u[j]));
	return byteEncode(1, compress(1, sub(v, invNtt(acc))));
}
/** Algorithm 16 (19 with a random seed): a key pair from a 64-byte seed d || z. */
function mlKemKeyGen(seed = randomBytes(64)) {
	if (seed.length !== 64) throw new Error("ML-KEM-768: the seed is 64 bytes (d || z)");
	const d = seed.subarray(0, 32);
	const z = seed.subarray(32, 64);
	const { ek, dk: dkPke } = pkeKeyGen(d);
	return {
		ek,
		dk: Buffer.concat([
			dkPke,
			ek,
			H(ek),
			z
		])
	};
}
/** The encapsulation-key check of FIPS 203 section 7.2 (length and modulus). */
function mlKemEkValid(ek) {
	if (ek.length !== ML_KEM_768.ekBytes) return false;
	for (let i = 0; i < K; i++) {
		const part = ek.subarray(384 * i, 384 * (i + 1));
		if (!byteEncode(12, byteDecode(12, part)).equals(Buffer.from(part))) return false;
	}
	return true;
}
/** Algorithms 17 and 20: a shared secret and its ciphertext for `ek` (`m`: tests only). */
function mlKemEncaps(ek, m = randomBytes(32)) {
	if (!mlKemEkValid(ek)) throw new Error("ML-KEM-768: not a valid encapsulation key");
	const [k, r] = G(Buffer.concat([m, H(ek)]));
	return {
		ss: Buffer.from(k),
		ct: pkeEncrypt(ek, m, r)
	};
}
/** Algorithms 18 and 21: the shared secret of `ct` (implicit rejection: a wrong ciphertext gives a pseudorandom key). */
function mlKemDecaps(dk, ct) {
	if (dk.length !== ML_KEM_768.dkBytes || ct.length !== ML_KEM_768.ctBytes) throw new Error("ML-KEM-768: wrong key or ciphertext length");
	const dkPke = dk.subarray(0, 384 * K);
	const ekPke = dk.subarray(384 * K, 768 * K + 32);
	const h = dk.subarray(768 * K + 32, 768 * K + 64);
	if (!H(ekPke).equals(Buffer.from(h))) throw new Error("ML-KEM-768: the decapsulation key fails its hash check");
	const z = dk.subarray(768 * K + 64);
	const m = pkeDecrypt(dkPke, ct);
	const [k, r] = G(Buffer.concat([m, h]));
	const kBar = J(Buffer.concat([z, ct]));
	const mask = timingSafeEqual(pkeEncrypt(ekPke, m, r), Buffer.from(ct)) ? 255 : 0;
	const out = Buffer.alloc(32);
	for (let i = 0; i < 32; i++) out[i] = k[i] & mask | kBar[i] & ~mask & 255;
	return out;
}
//#endregion
//#region src/enclawed/history-seal.ts
const MAGIC = Buffer.from([
	69,
	67,
	87,
	72,
	2
]);
const MAGIC_V1 = Buffer.from([
	69,
	67,
	87,
	72,
	1
]);
/**
* Padmé padding: the stored length reveals at most O(log log n) bits of the content's
* length (an exact size let the folder's holder tell one small file from another).
*/
function padme(n) {
	if (n < 256) return 256;
	const e = Math.floor(Math.log2(n));
	const s = Math.floor(Math.log2(e)) + 1;
	const mask = 2 ** Math.max(0, e - s) - 1;
	return Math.ceil((n + mask) / (mask + 1)) * (mask + 1);
}
const HEADER = MAGIC.length + ML_KEM_768.ctBytes + 32 + 12;
const INFO = Buffer.from("enclawed history copy v1");
const KEY_FILE = "history-key.json";
HEADER + 16;
const rawX25519 = (spkiDer) => spkiDer.subarray(spkiDer.length - 32);
const x25519Spki = (raw) => createPublicKey({
	key: Buffer.concat([Buffer.from("302a300506032b656e032100", "hex"), raw]),
	format: "der",
	type: "spki"
});
function isSealed(blob) {
	const head = blob.subarray(0, MAGIC.length);
	return blob.length >= HEADER + 16 && (head.equals(MAGIC) || head.equals(MAGIC_V1));
}
function newHistoryKey() {
	const { ek, dk } = mlKemKeyGen();
	const x = generateKeyPairSync("x25519");
	return {
		ek,
		dk,
		xPub: rawX25519(x.publicKey.export({
			format: "der",
			type: "spki"
		})),
		xPriv: x.privateKey.export({
			format: "der",
			type: "pkcs8"
		})
	};
}
function aeadKey(mlSs, xSs, header, key) {
	const salt = createHash("sha256").update(header).update(key.xPub).update(createHash("sha3-256").update(key.ek).digest()).digest();
	return Buffer.from(hkdfSync("sha256", Buffer.concat([mlSs, xSs]), salt, INFO, 32));
}
/**
* The name a copy is stored under: HMAC-SHA256 of its content under a key derived from
* the private half, so the names in the history folder say nothing about the content
* (a plain hash lets whoever holds the folder confirm a guess: a PIN, a templated .env).
*/
function copyName(plain, key) {
	if (!key.dk || !key.xPriv) throw new Error("naming a history copy needs this computer's private history key");
	return createHmac("sha256", Buffer.from(hkdfSync("sha256", Buffer.concat([key.xPriv, key.dk]), Buffer.alloc(0), "enclawed history names v1", 32))).update(plain).digest("hex");
}
const LINE = "ECWH2:";
/** Index lines are padded to a multiple of this many bytes (their length says little of the path). */
const LINE_BLOCK = 512;
/**
* The index key: AES-256-GCM under a key derived from the private half (only this computer's
* key holder writes or reads the index; a key encapsulation per line made every hook slower
* as the history grew: red team round 2).
*/
function indexKey(key) {
	if (!key.dk || !key.xPriv) throw new Error("the history index needs this computer's private history key");
	return Buffer.from(hkdfSync("sha256", Buffer.concat([key.xPriv, key.dk]), Buffer.alloc(0), "enclawed history index v2", 32));
}
/** An index line, sealed and padded (its path, size and time are the person's, not the folder's). */
function sealLine(json, key) {
	const body = Buffer.from(json, "utf8");
	const padded = Buffer.alloc(Math.ceil((body.length + 4) / LINE_BLOCK) * LINE_BLOCK);
	padded.writeUInt32BE(body.length, 0);
	body.copy(padded, 4);
	const nonce = randomBytes(12);
	const c = createCipheriv("aes-256-gcm", indexKey(key), nonce);
	const ct = Buffer.concat([c.update(padded), c.final()]);
	return `${LINE}${Buffer.concat([
		nonce,
		c.getAuthTag(),
		ct
	]).toString("base64")}`;
}
/** Whether a line is a sealed index line (of either version). */
const isSealedLine = (line) => line.startsWith(LINE) || line.startsWith("ECWH1:");
/** An index line's JSON: opened when sealed, as written otherwise (lines kept before 2.0.23). */
function openLine(line, key) {
	if (line.startsWith(LINE)) {
		const raw = Buffer.from(line.slice(6), "base64");
		const d = createDecipheriv("aes-256-gcm", indexKey(key()), raw.subarray(0, 12));
		d.setAuthTag(raw.subarray(12, 28));
		const padded = Buffer.concat([d.update(raw.subarray(28)), d.final()]);
		const n = padded.readUInt32BE(0);
		if (n > padded.length - 4) throw new Error("a sealed index line's length is wrong");
		return padded.subarray(4, 4 + n).toString("utf8");
	}
	if (line.startsWith("ECWH1:")) return openCopy(Buffer.from(line.slice(6), "base64"), key()).toString("utf8");
	return line;
}
var HistoryKeyMissingError = class extends Error {
	constructor(file) {
		super(`the history key (${file}) is missing, so kept versions sealed with it cannot be opened; put back the key you exported (ecwctl history key import FILE), or start over with a new history`);
		this.code = "key-missing";
		this.name = "HistoryKeyMissingError";
	}
};
/** Seal `plain` to the key's public half. */
function sealCopy(plain, key) {
	const { ss: mlSs, ct } = mlKemEncaps(key.ek);
	const eph = generateKeyPairSync("x25519");
	const ephRaw = rawX25519(eph.publicKey.export({
		format: "der",
		type: "spki"
	}));
	const xSs = diffieHellman({
		privateKey: eph.privateKey,
		publicKey: x25519Spki(key.xPub)
	});
	const nonce = randomBytes(12);
	const header = Buffer.concat([
		MAGIC,
		ct,
		ephRaw,
		nonce
	]);
	const cipher = createCipheriv("aes-256-gcm", aeadKey(mlSs, xSs, header, key), nonce);
	cipher.setAAD(header);
	const framed = Buffer.alloc(padme(plain.length + 8));
	framed.writeBigUInt64BE(BigInt(plain.length), 0);
	plain.copy(framed, 8);
	const body = Buffer.concat([cipher.update(framed), cipher.final()]);
	return Buffer.concat([
		header,
		cipher.getAuthTag(),
		body
	]);
}
/** Open a sealed copy (throws when it is not this key's, or was changed). */
function openCopy(blob, key) {
	if (!isSealed(blob)) throw new Error("not a sealed history copy");
	if (!key.dk || !key.xPriv) throw new Error("this history key can seal copies, not open them");
	let o = MAGIC.length;
	const ct = blob.subarray(o, o += ML_KEM_768.ctBytes);
	const ephRaw = blob.subarray(o, o += 32);
	const nonce = blob.subarray(o, o += 12);
	const header = blob.subarray(0, o);
	const tag = blob.subarray(o, o += 16);
	const body = blob.subarray(o);
	const decipher = createDecipheriv("aes-256-gcm", aeadKey(mlKemDecaps(key.dk, ct), diffieHellman({
		privateKey: createPrivateKey({
			key: key.xPriv,
			format: "der",
			type: "pkcs8"
		}),
		publicKey: x25519Spki(Buffer.from(ephRaw))
	}), header, key), nonce);
	decipher.setAAD(header);
	decipher.setAuthTag(tag);
	const out = Buffer.concat([decipher.update(body), decipher.final()]);
	if (blob[4] === 1) return out;
	const n = Number(out.readBigUInt64BE(0));
	if (n > out.length - 8) throw new Error("a sealed copy's length is wrong");
	return out.subarray(8, 8 + n);
}
function parseKey(text) {
	const j = JSON.parse(text);
	const b = (k) => typeof j[k] === "string" ? Buffer.from(j[k], "base64") : null;
	const ek = b("ek");
	const xPub = b("xPub");
	if (j.v !== 1 || !ek || ek.length !== ML_KEM_768.ekBytes || !xPub || xPub.length !== 32) throw new Error("not a version-1 history key");
	return {
		ek,
		dk: b("dk"),
		xPub,
		xPriv: b("xPriv")
	};
}
/**
* This computer's history key in `stateDir`. Made only when `create` (a copy is about to
* be kept); reading a copy never makes one (a new key would not open the old copies:
* HistoryKeyMissingError says so instead). A file that is not this user's own, or that
* others can read, is refused.
*/
function historyKeyAt(stateDir, opts = { create: true }) {
	const file = path.join(stateDir, KEY_FILE);
	const read = () => {
		const st = fs.lstatSync(file);
		if (!st.isFile()) throw new Error(`${file} is not a regular file`);
		if (typeof process.getuid === "function" && st.uid !== process.getuid()) throw new Error(`${file} belongs to another user`);
		if (process.platform !== "win32" && (st.mode & 63) !== 0) throw new Error(`${file} is readable by other users; expected mode 600`);
		return parseKey(fs.readFileSync(file, "utf8"));
	};
	try {
		return read();
	} catch (err) {
		if (err.code !== "ENOENT") throw err;
	}
	if (opts.create === false) throw new HistoryKeyMissingError(file);
	fs.mkdirSync(stateDir, {
		recursive: true,
		mode: 448
	});
	const k = newHistoryKey();
	const tmp = path.join(stateDir, `.${KEY_FILE}.${process.pid}.${randomBytes(4).toString("hex")}`);
	fs.writeFileSync(tmp, JSON.stringify({
		v: 1,
		ek: k.ek.toString("base64"),
		dk: k.dk?.toString("base64"),
		xPub: k.xPub.toString("base64"),
		xPriv: k.xPriv?.toString("base64")
	}), {
		mode: 384,
		flag: "wx"
	});
	try {
		fs.linkSync(tmp, file);
	} catch (err) {
		if (err.code !== "EEXIST") throw err;
	} finally {
		fs.rmSync(tmp, { force: true });
	}
	return read();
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
function resolveHistoryDir(env = process.env, limits) {
	const explicit = env.ENCLAWED_HISTORY_DIR?.trim();
	if (explicit) return path.resolve(explicit);
	return limits?.dir ? path.resolve(limits.dir) : path.join(resolveStateDir(env), "history");
}
function sha256Hex(data) {
	return createHash("sha256").update(data).digest("hex");
}
const PRUNE_INTERVAL_MS = 600 * 1e3;
const UNREFERENCED_GRACE_MS = 60 * 1e3;
const ORPHAN_AGE_MS = 10080 * 60 * 1e3;
const pinnedSnapshots = /* @__PURE__ */ new Map();
function pinSnapshot(hash) {
	pinnedSnapshots.set(hash, (pinnedSnapshots.get(hash) ?? 0) + 1);
}
function unpinSnapshot(hash) {
	const n = pinnedSnapshots.get(hash) ?? 0;
	if (n <= 1) pinnedSnapshots.delete(hash);
	else pinnedSnapshots.set(hash, n - 1);
}
const lockContext = new AsyncLocalStorage();
const processLocks = /* @__PURE__ */ new Map();
/** A folder whose lock could not be had after a full wait: for LOCK_RECENT_MS, later locks in this
* process wait only LOCK_RETRY_MS (a command that keeps two copies waited twice and outran the
* hook's limit: round 7); a short wait that fails does not extend it (round 8). */
const lockUnavailableUntil = /* @__PURE__ */ new Map();
/**
* Read a file of the history folder only when it is a regular file, never through a link, never
* blocking on a FIFO or device (planted by whoever holds the folder: red team round 7), and at
* most `max` bytes when given.
*/
async function readRegular(file, max) {
	const fh = await fs$1.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
	try {
		const st = await fh.stat();
		if (!st.isFile()) throw Object.assign(/* @__PURE__ */ new Error(`${file} is not a regular file`), { code: "ENOTREG" });
		if (max !== void 0 && st.size > max) throw Object.assign(/* @__PURE__ */ new Error(`${file} is larger than ${max} bytes`), { code: "EFBIG" });
		return await fh.readFile();
	} finally {
		await fh.close();
	}
}
/** How long a writer waits for the index lock: within the hook's own 10 s limit, then it fails closed. */
const LOCK_WAIT_MS = 8e3;
/**
* The largest index read (about 350 000 entries; 50 000 take 36 MB). A larger one, planted by
* whoever holds the folder, is refused at once (its size from fstat) instead of read on every
* call (2 GB took 4.5 s and 2 GB of memory per hook: round 9): writes then fail closed.
*/
const MAX_INDEX_BYTES = 256 * 1024 * 1024;
/** Within LOCK_RECENT_MS of a full wait that failed: a short wait only (both fit the hook's 10 s). */
const LOCK_RETRY_MS = 1e3;
const LOCK_RECENT_MS = 15e3;
const lockWaitMs = (dir) => (lockUnavailableUntil.get(dir) ?? 0) > Date.now() ? LOCK_RETRY_MS : LOCK_WAIT_MS;
/** flock(1) from util-linux, at fixed places only (never looked up on a PATH). */
const FLOCK_BINS = ["/usr/bin/flock", "/bin/flock"];
var HistoryStore = class {
	constructor(opts) {
		this.totalBytes = null;
		this.lastPrune = 0;
		this.key = null;
		this.unreadable = /* @__PURE__ */ new Set();
		this.keyBound = false;
		this.lockCheck = null;
		this.dirMustExist = opts.dirMustExist === true;
		this.dir = opts.dir ?? resolveHistoryDir(process.env, opts.limits);
		this.limits = opts.limits;
		this.now = opts.now ?? Date.now;
		this.disk = opts.disk ?? statfsSpace;
		const given = opts.key;
		this.keyOf = given ? () => given() : (create) => historyKeyAt(resolveStateDir(process.env), { create });
	}
	/** The key for reading: never made here (a new key would not open what is kept). */
	historyKey() {
		this.key ??= this.keyOf(false);
		return this.key;
	}
	/**
	* The key for keeping a copy: made only for a history that holds nothing sealed yet. With
	* sealed copies already kept and the key gone, a new key would leave them unreadable while
	* new writes counted as undoable: the store refuses instead (HistoryKeyMissingError).
	*/
	async writeKey() {
		if (this.key) return this.key;
		try {
			this.key = this.keyOf(false);
			return this.key;
		} catch (err) {
			if (!(err instanceof HistoryKeyMissingError) || await this.holdsSealed()) throw err;
		}
		this.key = this.keyOf(true);
		return this.key;
	}
	async bindKey(key) {
		if (this.keyBound) return;
		const id = createHash("sha256").update(key.ek).digest("hex");
		const file = path.join(this.dir, "key-id");
		let have = null;
		try {
			have = (await readRegular(file, 256)).toString("utf8").trim();
		} catch {
			have = null;
		}
		const wellFormed = (v) => v !== null && /^[0-9a-f]{64}$/.test(v);
		if (!wellFormed(have)) {
			const tmp = `${file}.new.${randomBytes(6).toString("hex")}`;
			await fs$1.writeFile(tmp, `${id}\n`, {
				mode: 384,
				flag: "wx"
			});
			try {
				if (have === null) await fs$1.link(tmp, file).catch(async (err) => {
					if (err.code !== "EEXIST") throw err;
				});
				else await fs$1.rename(tmp, file);
			} finally {
				await fs$1.rm(tmp, { force: true });
			}
			have = (await readRegular(file, 256)).toString("utf8").trim();
		}
		if (have !== null && have !== id) throw new Error(`this history is sealed with another key (${have.slice(0, 12)}), not this computer's (${id.slice(0, 12)}): no copy is kept in it; import its key (ecwctl history key import) or choose another history folder`);
		this.keyBound = true;
	}
	async holdsSealed() {
		try {
			return (await readRegular(this.indexPath, MAX_INDEX_BYTES)).toString("utf8").split("\n").some((l) => isSealedLine(l));
		} catch (err) {
			if (err.code === "ENOENT") return false;
			throw err;
		}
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
		return this.withIndexLock(() => this.eraseForLocked(bytes));
	}
	async eraseForLocked(bytes) {
		const budget = this.limits.maxTotalBytes;
		const entries = (await this.list()).toSorted((a, b) => a.ts - b.ts);
		const sizes = /* @__PURE__ */ new Map();
		const aliases = await this.aliases();
		for (const e of entries) if (e.hash && !sizes.has(e.hash)) {
			const at = [e.hash, aliases.get(e.hash)].filter((h) => Boolean(h));
			let size = 0;
			for (const h of at) try {
				size = (await fs$1.lstat(this.objectPath(h))).size;
				break;
			} catch {}
			sizes.set(e.hash, size);
		}
		const refs = /* @__PURE__ */ new Map();
		for (const e of entries) if (e.hash) refs.set(e.hash, (refs.get(e.hash) ?? 0) + 1);
		let used = await this.usedBytes();
		const dropped = /* @__PURE__ */ new Set();
		const release = (e) => {
			if (dropped.has(e)) return;
			dropped.add(e);
			const h = e.hash;
			if (h) {
				const left = (refs.get(h) ?? 1) - 1;
				refs.set(h, left);
				if (left === 0 && !pinnedSnapshots.has(h)) used -= sizes.get(h) ?? 0;
			}
		};
		for (const e of entries) {
			if (used + bytes <= budget) break;
			if (dropped.has(e)) continue;
			if (e.op === "context" && e.context) {
				for (const c of entries) if (c.op === "context" && c.realPath === e.realPath) release(c);
			} else release(e);
		}
		if (dropped.size > 0) {
			const kept = entries.filter((e) => !dropped.has(e));
			await this.writeIndex(kept);
			await this.removeUnreferenced(kept, [...dropped]);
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
	/** The history and its objects folder: real folders of this user's (a link there sent copies elsewhere). */
	async ensureDirs() {
		if (this.dirMustExist) await fs$1.mkdir(this.objectsDir, { mode: 448 }).catch((err) => {
			if (err.code !== "EEXIST") throw err;
		});
		else await fs$1.mkdir(this.objectsDir, {
			recursive: true,
			mode: 448
		});
		for (const d of [this.dir, this.objectsDir]) {
			const st = await fs$1.lstat(d);
			if (!st.isDirectory() || typeof process.getuid === "function" && st.uid !== process.getuid()) throw new Error(`${d} is not a folder of this user's (a link or another user's): no copy is kept there`);
		}
	}
	/**
	* One writer of the index at a time (a prune that rewrote the index lost another hook's line
	* appended meanwhile: red team round 2). In this process: a queue per history, re-entered by
	* the same call alone (an instance flag let a concurrent call through: round 3). Across
	* processes: a lock folder naming its owner (pid and token). It is stale when its owner's
	* process is gone, or when the same owner has held it 15 s by this process's own clock (a
	* planted lock with a future time was never stale: round 3). Taking a stale lock over is one
	* rename, which only one taker wins; a process removes only its own lock.
	*/
	async withIndexLock(fn) {
		if (lockContext.getStore() === this.dir) return fn();
		const prev = processLocks.get(this.dir) ?? Promise.resolve();
		let release;
		const mine = new Promise((r) => {
			release = r;
		});
		processLocks.set(this.dir, prev.then(() => mine));
		await prev;
		try {
			const flockBin = process.platform === "linux" ? FLOCK_BINS.find((b) => existsSync(b)) : void 0;
			return await (flockBin ? (f) => this.withFlockLock(f, flockBin) : process.platform === "linux" ? this.withSocketLock.bind(this) : this.withFolderLock.bind(this))(() => lockContext.run(this.dir, fn));
		} finally {
			release();
			if (processLocks.get(this.dir) === mine) processLocks.delete(this.dir);
		}
	}
	/**
	* Linux: the lock is the kernel's advisory lock (flock) on `index.flock` in the history folder
	* (0600: this user's processes only). A child `flock -o` holds it while this process works and
	* lets go when told, or when this process ends however it ends (its input closes); a paused
	* holder still holds it. No staleness to guess, no name to connect to or bind first, the same
	* lock whatever network namespace a process is in (red team rounds 3 to 6). The wait ends
	* within the hook's own time limit (LOCK_WAIT_MS), and then the write fails closed.
	*/
	async withFlockLock(fn, flockBin) {
		await this.ensureDirs();
		const file = path.join(this.dir, "index.flock");
		const fh = await fs$1.open(file, constants.O_RDWR | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0), 384);
		const waitMs = lockWaitMs(this.dir);
		let ino;
		let child;
		let ended;
		try {
			const st = await fh.stat();
			if (!st.isFile()) throw new Error(`${file} is not a file: the history index is not written`);
			ino = st.ino;
			child = spawn("/bin/sh", ["-c", `${flockBin} -x -w ${waitMs / 1e3} 3 && echo held && exec /bin/cat >/dev/null`], {
				stdio: [
					"pipe",
					"pipe",
					"ignore",
					fh.fd
				],
				env: { PATH: "/usr/bin:/bin" }
			});
			const c = child;
			ended = new Promise((r) => {
				c.once("exit", () => r());
				c.on("error", () => r());
				c.stdin?.on("error", () => void 0);
			});
		} finally {
			await fh.close();
		}
		if (!await Promise.race([new Promise((r) => child.stdout?.once("data", () => r(true))), ended.then(() => false)])) {
			child.kill("SIGKILL");
			if (waitMs === LOCK_WAIT_MS) lockUnavailableUntil.set(this.dir, Date.now() + LOCK_RECENT_MS);
			throw new Error(`another process holds the history (${file}): nothing was written`);
		}
		this.lockCheck = async () => {
			const st = await fs$1.lstat(file).catch(() => null);
			if (child.exitCode !== null || child.signalCode !== null || !st || st.ino !== ino) throw new Error(`the history lock (${file}) was lost while held: nothing more is written`);
		};
		try {
			return await fn();
		} finally {
			this.lockCheck = null;
			child.stdin?.end();
			await ended;
		}
	}
	/**
	* Linux without flock(1): a name in the kernel's abstract socket namespace. Every connection is
	* closed at once (one left open held the holder: round 6).
	*/
	async withSocketLock(fn) {
		await this.ensureDirs();
		const real = await fs$1.realpath(this.dir);
		const name = `\0enclawed-history-${createHash("sha256").update(real).digest("hex").slice(0, 40)}`;
		const started = Date.now();
		const waitMs = lockWaitMs(this.dir);
		let server;
		for (;;) {
			server = net.createServer((c) => c.destroy());
			if (await new Promise((resolve, reject) => {
				server.once("error", (e) => {
					if (e.code === "EADDRINUSE") resolve(false);
					else reject(e);
				});
				server.listen(name, () => resolve(true));
			})) break;
			if (Date.now() - started >= waitMs) {
				if (waitMs === LOCK_WAIT_MS) lockUnavailableUntil.set(this.dir, Date.now() + LOCK_RECENT_MS);
				throw new Error("the history index is held by another process: not written");
			}
			await new Promise((r) => setTimeout(r, 25));
		}
		server.unref();
		try {
			return await fn();
		} finally {
			await new Promise((r) => server.close(() => r()));
		}
	}
	/**
	* Other systems: the lock folder: made whole elsewhere (its owner file inside) and renamed into place, so it
	* never exists without its owner. Its holder beats a heartbeat file every 2 s while it works.
	* Stale: its owner's process is gone, or its heartbeat has not moved for 15 s by our clock (a
	* long prune keeps beating; a crash stops it). One taker at a time (a takeover folder), and it
	* removes only the lock whose owner it found stale (red team round 4: a taker removed a lock
	* another had just made, and a long erase let a second writer in).
	*/
	async withFolderLock(fn) {
		await this.ensureDirs();
		const lock = path.join(this.dir, "index.lock");
		const token = `${process.pid}:${randomBytes(8).toString("hex")}`;
		const started = Date.now();
		const waitMs = lockWaitMs(this.dir);
		let seen = null;
		for (;;) {
			const fresh = `${lock}.new.${randomBytes(6).toString("hex")}`;
			await fs$1.mkdir(fresh, { mode: 448 });
			await fs$1.writeFile(path.join(fresh, "owner"), token, {
				mode: 384,
				flag: "wx"
			});
			await fs$1.writeFile(path.join(fresh, "beat"), "0", {
				mode: 384,
				flag: "wx"
			});
			if (await fs$1.rename(fresh, lock).then(() => true, (err) => {
				if (err.code !== "EEXIST" && err.code !== "ENOTEMPTY" && err.code !== "ENOTDIR") throw err;
				return false;
			})) break;
			await fs$1.rm(fresh, {
				recursive: true,
				force: true
			}).catch(() => void 0);
			const owner = await readRegular(path.join(lock, "owner"), 256).then((b) => b.toString("utf8")).catch(() => "");
			const state = `${owner}|${await readRegular(path.join(lock, "beat"), 256).then((b) => b.toString("utf8")).catch(() => "")}`;
			if (!seen || seen.state !== state) seen = {
				state,
				since: Date.now()
			};
			const pid = Number(owner.split(":")[0]);
			let gone = false;
			if (Number.isInteger(pid) && pid > 0) try {
				process.kill(pid, 0);
			} catch (e) {
				gone = e.code === "ESRCH";
			}
			if (gone || Date.now() - seen.since > 15e3) {
				await this.takeOver(lock, owner);
				seen = null;
				continue;
			}
			if (Date.now() - started >= waitMs) {
				if (waitMs === LOCK_WAIT_MS) lockUnavailableUntil.set(this.dir, Date.now() + LOCK_RECENT_MS);
				throw new Error(`the history index is locked by another process (${lock})`);
			}
			await new Promise((r) => setTimeout(r, 25));
		}
		let n = 0;
		const heart = setInterval(() => {
			fs$1.writeFile(path.join(lock, "beat"), String(++n), { mode: 384 }).catch(() => void 0);
		}, 2e3);
		heart.unref?.();
		try {
			return await fn();
		} finally {
			clearInterval(heart);
			if (await readRegular(path.join(lock, "owner"), 256).then((b) => b.toString("utf8")).catch(() => "") === token) {
				const aside = `${lock}.done.${randomBytes(6).toString("hex")}`;
				if (await fs$1.rename(lock, aside).then(() => true, () => false)) await fs$1.rm(aside, {
					recursive: true,
					force: true
				}).catch(() => void 0);
			}
		}
	}
	/** Remove the stale lock owned by `owner`, one taker at a time, and nothing else. */
	async takeOver(lock, owner) {
		const gate = `${lock}.takeover`;
		try {
			await fs$1.mkdir(gate, { mode: 448 });
		} catch (err) {
			if (err.code !== "EEXIST") throw err;
			const st = await fs$1.stat(gate).catch(() => null);
			if (st && Date.now() - st.mtimeMs > 3e4) await fs$1.rm(gate, {
				recursive: true,
				force: true
			}).catch(() => void 0);
			return;
		}
		try {
			const now = await readRegular(path.join(lock, "owner"), 256).then((b) => b.toString("utf8")).catch(() => null);
			const st = await fs$1.lstat(lock).catch(() => null);
			if (st && (now === owner || now === null || !st.isDirectory())) {
				const aside = `${lock}.stale.${randomBytes(6).toString("hex")}`;
				if (await fs$1.rename(lock, aside).then(() => true, () => false)) await fs$1.rm(aside, {
					recursive: true,
					force: true
				}).catch(() => void 0);
			}
		} finally {
			await fs$1.rm(gate, {
				recursive: true,
				force: true
			}).catch(() => void 0);
		}
	}
	get aliasPath() {
		return path.join(this.dir, "aliases.jsonl");
	}
	/**
	* Copies kept before 2.0.23 were named by their plain hash, which the audit log still names;
	* sealed since, they are stored under their keyed name, and this sealed map says which
	* (a plain name in the folder let its holder confirm a guessed content: red team round 2).
	*/
	async aliases() {
		const out = /* @__PURE__ */ new Map();
		let raw = "";
		try {
			raw = (await readRegular(this.aliasPath, MAX_INDEX_BYTES)).toString("utf8");
		} catch {
			return out;
		}
		for (const line of raw.split("\n")) {
			if (!line.trim()) continue;
			try {
				const a = JSON.parse(openLine(line, () => this.historyKey()));
				if (typeof a.from === "string" && typeof a.to === "string" && SNAPSHOT_HASH_RE.test(a.from) && SNAPSHOT_HASH_RE.test(a.to)) out.set(a.from, a.to);
			} catch {}
		}
		return out;
	}
	/** Append one line to the index, never through a link. */
	async appendLine(line, file = this.indexPath) {
		await this.lockCheck?.();
		const fh = await fs$1.open(file, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0), 384);
		try {
			if (!(await fh.stat()).isFile()) throw new Error(`${file} is not a regular file: nothing was written`);
			const { size } = await fh.stat();
			let lead = "";
			if (size > 0) {
				const last = Buffer.alloc(1);
				const r = await fs$1.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
				try {
					await r.read(last, 0, 1, size - 1);
				} finally {
					await r.close();
				}
				lead = last[0] === 10 ? "" : "\n";
			}
			await fh.appendFile(`${lead}${line}\n`);
		} finally {
			await fh.close();
		}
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
				total += (await fs$1.lstat(this.objectPath(name))).size;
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
		try {
			const key = await this.writeKey();
			const hash = copyName(content, key);
			await this.ensureDirs();
			if (!this.keyBound) await this.withIndexLock(() => this.bindKey(key));
			await this.maybePrune();
			const target = this.objectPath(hash);
			try {
				if ((await this.readVerified(hash)).equals(content)) {
					pinSnapshot(hash);
					const t = /* @__PURE__ */ new Date();
					if (await fs$1.lutimes(target, t, t).then(() => true, () => false) && await fs$1.lstat(target).then((st) => st.isFile(), () => false)) return {
						ok: true,
						hash,
						stored: false
					};
				}
			} catch {}
			const sealed = sealCopy(content, key);
			let used = await this.usedBytes();
			if (!o.mandatory && used + sealed.length > this.limits.maxTotalBytes) {
				const when = this.limits.whenFull ?? "extend";
				if (when === "ask") return {
					ok: false,
					code: "history-full"
				};
				if (when === "extend" ? !await this.diskAllows(sealed.length) : !await this.eraseFor(sealed.length)) return {
					ok: false,
					code: "over-retention-budget"
				};
				used = await this.usedBytes();
			}
			const tmp = `${target}.${randomBytes(6).toString("hex")}.tmp`;
			await fs$1.writeFile(tmp, sealed, {
				mode: 384,
				flag: "wx"
			});
			await fs$1.rename(tmp, target);
			pinSnapshot(hash);
			this.totalBytes = used + sealed.length;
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
		const key = await this.writeKey();
		const line = sealLine(JSON.stringify(full), key);
		await this.withIndexLock(async () => {
			await this.bindKey(key);
			if (!await this.holdsSealed() && await this.holdsPlainLines()) {
				const legacy = await this.list();
				await this.writeIndex(legacy);
				await this.resealPlain(legacy);
			}
			await this.appendLine(line);
		});
		if (full.hash !== null) unpinSnapshot(full.hash);
		return full;
	}
	async list(filterPath) {
		this.unreadable = /* @__PURE__ */ new Set();
		let raw = "";
		try {
			raw = (await readRegular(this.indexPath, MAX_INDEX_BYTES)).toString("utf8");
		} catch (err) {
			if (err.code === "ENOENT") return [];
			throw err;
		}
		const out = [];
		const wanted = filterPath ? path.resolve(filterPath) : null;
		const lines = raw.split("\n");
		const sealedIndex = lines.some((l) => isSealedLine(l));
		for (const line of lines) {
			if (!line.trim()) continue;
			if (sealedIndex && !isSealedLine(line)) {
				this.unreadable.add(line);
				continue;
			}
			let json;
			try {
				json = openLine(line, () => this.historyKey());
			} catch (err) {
				if (err instanceof HistoryKeyMissingError) throw err;
				this.unreadable.add(line);
				continue;
			}
			let entry;
			try {
				entry = JSON.parse(json);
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
		let stored;
		try {
			stored = await readRegular(this.objectPath(hash));
		} catch (err) {
			const to = err.code === "ENOENT" ? (await this.aliases()).get(hash) : void 0;
			if (!to) throw err;
			const content = await this.readVerified(to);
			if (sha256Hex(content) !== hash) throw new HistoryTamperedError(hash);
			return content;
		}
		if (!isSealed(stored)) {
			if (sha256Hex(stored) !== hash) throw new HistoryTamperedError(hash);
			return stored;
		}
		const key = this.historyKey();
		let content;
		try {
			content = openCopy(stored, key);
		} catch {
			throw new HistoryTamperedError(hash);
		}
		if (copyName(content, key) !== hash && sha256Hex(content) !== hash) throw new HistoryTamperedError(hash);
		return content;
	}
	/**
	* Keep a conversation (op "context"): only what it gained since the last copy of the same
	* file, when that copy is still its beginning (a host's transcript grows by appending), else
	* the whole of it; within the budget like any copy (the context is kept, not at any cost).
	*/
	async keepContext(realPath, content, tool) {
		return this.withIndexLock(() => this.keepContextLocked(realPath, content, tool));
	}
	async keepContextLocked(realPath, content, tool) {
		const whole = sha256Hex(content);
		const last = (await this.list(realPath)).findLast((e) => e.op === "context" && e.context);
		let offset = 0;
		if (last?.context && content.length >= last.context.end && sha256Hex(content.subarray(0, last.context.end)) === last.context.sha256) offset = last.context.end;
		if (offset === content.length && last) return {
			kept: true,
			sha256: whole,
			bytes: content.length,
			offset,
			partBytes: 0,
			copy: null
		};
		let part = content.subarray(offset);
		let put = await this.put(part);
		if (!put.ok) return {
			kept: false,
			why: put.code
		};
		if (offset > 0 && !(await this.list(realPath)).some((e) => e.op === "context" && e.context?.end === offset)) {
			if (put.stored) {
				unpinSnapshot(put.hash);
				await fs$1.rm(this.objectPath(put.hash), { force: true });
				this.totalBytes = null;
			}
			offset = 0;
			part = content;
			put = await this.put(part);
			if (!put.ok) return {
				kept: false,
				why: put.code
			};
		}
		await this.record({
			path: realPath,
			realPath,
			op: "context",
			hash: put.hash,
			size: part.length,
			tool,
			toolCallId: null,
			agentId: null,
			context: {
				offset,
				end: content.length,
				sha256: whole
			}
		});
		return {
			kept: true,
			sha256: whole,
			bytes: content.length,
			offset,
			partBytes: part.length,
			copy: put.hash
		};
	}
	/**
	* A kept conversation of `realPath`, whole: the version whose SHA-256 is `sha256` (the
	* newest without it), reassembled from its parts and checked against that hash.
	*/
	async context(realPath, sha256) {
		const parts = (await this.list(realPath)).filter((e) => e.op === "context" && e.context && e.hash);
		function* chains(e, depth, on) {
			const c = e.context;
			if (c.offset === 0) {
				yield [e];
				return;
			}
			if (depth > 1e4) return;
			on.add(e);
			for (const p of parts) {
				if (on.has(p) || p.context.end !== c.offset || p.context.offset >= c.offset) continue;
				for (const ch of chains(p, depth + 1, on)) yield [...ch, e];
			}
			on.delete(e);
		}
		for (const e of parts.toReversed()) {
			if (sha256 && e.context.sha256 !== sha256) continue;
			let tried = 0;
			for (const ch of chains(e, 0, /* @__PURE__ */ new Set())) {
				if (++tried > 64) break;
				try {
					const pieces = await Promise.all(ch.map((x) => this.readVerified(x.hash)));
					const b = Buffer.concat(pieces);
					if (b.length === e.context.end && sha256Hex(b) === e.context.sha256) return b;
				} catch {}
			}
		}
		throw new Error(`no whole kept conversation of ${realPath}${sha256 ? ` with SHA-256 ${sha256.slice(0, 12)}` : ""}`);
	}
	/**
	* At most one prune per interval for all processes (every hook process pruned the whole
	* history on its first copy, holding the lock for seconds: red team round 3): the time of the
	* last one is kept beside the index (a time in the future counts as none).
	*/
	async maybePrune() {
		if (this.now() - this.lastPrune < PRUNE_INTERVAL_MS) return;
		const mark = path.join(this.dir, ".pruned");
		try {
			const st = await fs$1.lstat(mark);
			if (!st.isFile()) throw new Error("not a mark");
			const at = st.mtimeMs;
			if (at <= this.now() && this.now() - at < PRUNE_INTERVAL_MS) {
				this.lastPrune = at;
				return;
			}
		} catch {}
		await this.prune();
		try {
			const st = await fs$1.lstat(mark).catch(() => null);
			if (st && !st.isFile()) await fs$1.rm(mark, {
				recursive: true,
				force: true
			});
			const fh = await fs$1.open(mark, constants.O_WRONLY | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0), 384);
			try {
				if ((await fh.stat()).isFile()) {
					const t = new Date(this.now());
					await fh.utimes(t, t);
				}
			} finally {
				await fh.close();
			}
		} catch {}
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
		return this.withIndexLock(() => this.pruneForLocked(paths, upTo));
	}
	async pruneForLocked(paths, upTo) {
		const wanted = new Set(paths.map((p) => path.resolve(p)));
		if (!wanted.size || !Number.isFinite(upTo)) return {
			removedEntries: 0,
			removedObjects: 0,
			freedBytes: 0
		};
		const entries = await this.list();
		const kept = entries.filter((e) => e.ts > upTo || e.sandbox !== void 0 || !(wanted.has(path.resolve(e.path)) || wanted.has(path.resolve(e.realPath))));
		if (kept.length !== entries.length) await this.writeIndex(kept);
		const r = await this.removeUnreferenced(kept, entries.filter((e) => !kept.includes(e)));
		return {
			removedEntries: entries.length - kept.length,
			...r
		};
	}
	async writeIndex(entries) {
		const tmp = `${this.indexPath}.${randomBytes(6).toString("hex")}.tmp`;
		const key = await this.writeKey();
		if (this.unreadable.size > 0) {
			await this.appendLine([...this.unreadable].join("\n"), path.join(this.dir, "index.unreadable"));
			this.unreadable = /* @__PURE__ */ new Set();
		}
		const lines = entries.map((e) => sealLine(JSON.stringify(e), key));
		await fs$1.writeFile(tmp, lines.map((l) => `${l}\n`).join(""), {
			mode: 384,
			flag: "wx"
		});
		try {
			await this.lockCheck?.();
		} catch (err) {
			await fs$1.rm(tmp, { force: true });
			throw err;
		}
		await fs$1.rename(tmp, this.indexPath);
	}
	/**
	* Delete the copies the dropped entries held and no kept entry holds; and orphans only when
	* they open with this computer's key and are a week old. A copy no readable entry names is
	* otherwise kept: one sealed with another key, one kept before sealing whose line was set
	* aside, one another process kept and has not recorded yet (deleting "everything nothing
	* names" lost whole histories: red team round 4). Nothing touched within the grace period
	* is deleted (a copy reused by another process is touched then).
	*/
	async removeUnreferenced(kept, dropped = []) {
		const aliases = await this.aliases();
		const names = (list) => {
			const out = /* @__PURE__ */ new Set();
			for (const e of list) if (e.hash) {
				out.add(e.hash);
				const to = aliases.get(e.hash);
				if (to) out.add(to);
			}
			return out;
		};
		const referenced = names(kept);
		const released = names(dropped);
		let removedObjects = 0;
		let freedBytes = 0;
		if (!Number.isFinite(this.now())) {
			this.totalBytes = null;
			return {
				removedObjects,
				freedBytes
			};
		}
		let all = [];
		try {
			all = await fs$1.readdir(this.objectsDir);
		} catch {
			all = [];
		}
		for (const name of all) {
			if (!SNAPSHOT_HASH_RE.test(name) || referenced.has(name) || pinnedSnapshots.has(name)) continue;
			try {
				const st = await fs$1.lstat(this.objectPath(name));
				const age = this.now() - st.mtimeMs;
				if (age < UNREFERENCED_GRACE_MS) continue;
				if (!released.has(name)) {
					if (age < ORPHAN_AGE_MS) continue;
					const stored = await readRegular(this.objectPath(name));
					if (!isSealed(stored)) continue;
					try {
						openCopy(stored, this.historyKey());
					} catch {
						continue;
					}
				}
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
		return this.withIndexLock(() => this.pruneLocked());
	}
	async pruneLocked() {
		const age = this.limits.maxAgeDays;
		if (typeof age !== "number" || !Number.isFinite(age) || !Number.isFinite(this.now())) return {
			removedEntries: 0,
			removedObjects: 0
		};
		const ageDays = Math.max(age, 7);
		const cutoff = this.now() - ageDays * 24 * 60 * 60 * 1e3;
		const entries = await this.list();
		const keep = new Set(entries.filter((e) => !Number.isFinite(e.ts) || e.ts >= cutoff));
		const chains = /* @__PURE__ */ new Map();
		for (const e of entries) if (e.op === "context" && e.context) chains.set(e.realPath, [...chains.get(e.realPath) ?? [], e]);
		for (const chain of chains.values()) {
			const first = chain.findIndex((e) => keep.has(e));
			if (first < 0) continue;
			let j = first;
			while (j > 0 && chain[j].context.offset !== 0) j--;
			for (let k = j; k < first; k++) keep.add(chain[k]);
		}
		const kept = entries.filter((e) => keep.has(e));
		if (kept.length !== entries.length || await this.holdsPlainLines()) await this.writeIndex(kept);
		const { removedObjects } = await this.removeUnreferenced(kept, entries.filter((e) => !keep.has(e)));
		await this.resealPlain(kept);
		return {
			removedEntries: entries.length - kept.length,
			removedObjects
		};
	}
	async holdsPlainLines() {
		try {
			return (await readRegular(this.indexPath, MAX_INDEX_BYTES)).toString("utf8").split("\n").some((l) => l.trim() !== "" && !isSealedLine(l));
		} catch (err) {
			if (err.code === "ENOENT") return false;
			throw err;
		}
	}
	/**
	* Copies kept before 2.0.23 (plain, named by their plain hash) are sealed in place, under
	* the same name, once their content still hashes to it: every kept copy ends up encrypted.
	*/
	async resealPlain(kept) {
		const hashes = new Set(kept.map((e) => e.hash).filter((h) => typeof h === "string"));
		for (const h of hashes) try {
			const target = this.objectPath(h);
			const head = Buffer.alloc(5);
			const fh = await fs$1.open(target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
			try {
				await fh.read(head, 0, 5, 0);
			} finally {
				await fh.close();
			}
			if (head.subarray(0, 4).toString() === "ECWH") continue;
			const stored = await readRegular(target);
			if (sha256Hex(stored) !== h) continue;
			const key = await this.writeKey();
			const to = copyName(stored, key);
			const dest = this.objectPath(to);
			const tmp = `${dest}.${randomBytes(6).toString("hex")}.tmp`;
			await fs$1.writeFile(tmp, sealCopy(stored, key), {
				mode: 384,
				flag: "wx"
			});
			await fs$1.rename(tmp, dest);
			await this.appendLine(sealLine(JSON.stringify({
				from: h,
				to
			}), key), this.aliasPath);
			await fs$1.rm(target, { force: true });
		} catch {}
		this.totalBytes = null;
	}
};
//#endregion
export { executableKind as a, packageEntries as c, resolveHistoryDir as i, HistoryTamperedError as n, executableKindOfFile as o, SNAPSHOT_HASH_RE as r, executableKindOfPath as s, HistoryStore as t };
