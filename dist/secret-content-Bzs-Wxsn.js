import { o as isInside, p as realpathNearestSync } from "./fs-probe-CT6cYXKc.js";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
//#region src/enclawed/adapter/text-cleaner.ts
/**
* Unicode Default_Ignorable_Code_Point (DerivedCoreProperties.txt), Unicode
* 17.0, as inclusive [first, last] ranges, sorted. These render as nothing,
* so a person reading the text cannot see them.
*/
const DEFAULT_IGNORABLE_RANGES = [
	[173, 173],
	[847, 847],
	[1564, 1564],
	[4447, 4448],
	[6068, 6069],
	[6155, 6159],
	[8203, 8207],
	[8234, 8238],
	[8288, 8303],
	[12644, 12644],
	[65024, 65039],
	[65279, 65279],
	[65440, 65440],
	[65520, 65528],
	[113824, 113827],
	[119155, 119162],
	[917504, 921599]
];
/**
* What the model sees in place of content the cleaner could not finish.
* Neutral on purpose: it does not claim to come from Enclawed, whose notices
* reach the model only out of band.
*/
const WITHHELD_MARKER = "[content withheld: too complex to inspect]";
/** What neutralizeNotices puts before a notice-looking "Enclawed". */
const NOTICE_QUOTE = "quoted-";
/** The technique families this cleaner is designed to catch. */
const COVERED = [
	"withheld-region",
	"unicode-tag",
	"lone-surrogate",
	"zero-width-run",
	"variation-selector-run",
	"bidi-control",
	"ansi-conceal",
	"ansi-cursor",
	"ansi-c1",
	"control-overwrite",
	"spoofed-notice",
	"hidden-html"
];
const ZW_RUN = 4;
const VS_RUN = 2;
const MAX_PER_TYPE = 32;
const MAX_ROUNDS = 8;
const NONE = 0;
const TAG = 1;
const VS = 2;
const INVIS = 3;
const BIDI_OVERRIDE = 4;
const BIDI_OPEN = 5;
const BIDI_POP = 6;
const LONE = 7;
const BMP = new Uint8Array(65536);
for (const [a, b] of DEFAULT_IGNORABLE_RANGES) for (let cp = a; cp <= b && cp <= 65535; cp++) BMP[cp] = INVIS;
for (let cp = 65024; cp <= 65039; cp++) BMP[cp] = VS;
for (const cp of [
	6155,
	6156,
	6157,
	6159
]) BMP[cp] = VS;
BMP[8237] = BIDI_OVERRIDE;
BMP[8238] = BIDI_OVERRIDE;
for (const cp of [
	8234,
	8235,
	8294,
	8295,
	8296
]) BMP[cp] = BIDI_OPEN;
BMP[8236] = BIDI_POP;
BMP[8297] = BIDI_POP;
for (let cp = 55296; cp <= 57343; cp++) BMP[cp] = LONE;
const ASTRAL_IGNORABLE = DEFAULT_IGNORABLE_RANGES.filter(([, b]) => b > 65535);
function classOf(cp) {
	if (cp < 65536) return BMP[cp];
	if (cp >= 917504 && cp <= 917631) return TAG;
	if (cp >= 917760 && cp <= 917999) return VS;
	for (const [a, b] of ASTRAL_IGNORABLE) if (cp >= a && cp <= b) return INVIS;
	return NONE;
}
var TooComplex = class extends Error {};
function makeClock(deadline) {
	let n = 0;
	return () => {
		if ((++n & 65535) === 0 && performance.now() > deadline) throw new TooComplex();
	};
}
const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
function decode(units, len) {
	if (LITTLE_ENDIAN) return Buffer.from(units.buffer, units.byteOffset, len * 2).toString("utf16le");
	let s = "";
	for (let i = 0; i < len; i += 8192) s += String.fromCharCode(...units.subarray(i, Math.min(len, i + 8192)));
	return s;
}
function encode(s) {
	const u = new Uint16Array(s.length);
	for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
	return u;
}
function isAscii(s) {
	return Buffer.byteLength(s, "utf8") === s.length;
}
/** Number of code points in a string (no intermediate array). */
function codePointLength(s) {
	let n = s.length;
	for (let i = 0; i + 1 < s.length; i++) {
		const c = s.charCodeAt(i);
		if (c >= 55296 && c <= 56319) {
			const d = s.charCodeAt(i + 1);
			if (d >= 56320 && d <= 57343) {
				n--;
				i++;
			}
		}
	}
	return n;
}
const CURSOR_FINALS = new Set(Array.from("ABCDEFGHJKfsu").map((c) => c.charCodeAt(0)));
function applySgr(buf, from, to, concealed) {
	const priv = from < to && buf[from] >= 60 && buf[from] <= 63;
	const vals = [];
	const colon = [];
	let v = 0;
	let hasColon = false;
	for (let p = from; p <= to; p++) {
		const c = p < to ? buf[p] : 59;
		if (c >= 48 && c <= 57) {
			if (!hasColon && v < 1e5) v = v * 10 + (c - 48);
		} else if (c === 58) hasColon = true;
		else if (c === 59) {
			vals.push(v);
			colon.push(hasColon);
			v = 0;
			hasColon = false;
		}
	}
	let sawConceal = false;
	for (let k = 0; k < vals.length; k++) {
		const x = vals[k];
		if (!colon[k] && (x === 38 || x === 48 || x === 58)) {
			const mode = vals[k + 1];
			k += mode === 5 ? 2 : mode === 2 ? 4 : 0;
			continue;
		}
		if (x === 8) {
			concealed = true;
			sawConceal = true;
		} else if ((x === 0 || x === 28) && !priv) concealed = false;
	}
	return {
		concealed,
		sawConceal
	};
}
let scratch = new Uint32Array(256);
function overwriteLine(buf, from, to) {
	let end = to;
	const crlf = end > from && buf[end - 1] === 13;
	if (crlf) end--;
	if (scratch.length < end - from) scratch = new Uint32Array(Math.max(end - from, scratch.length * 2));
	let col = 0;
	let width = 0;
	for (let q = from; q < end; q++) {
		const c = buf[q];
		if (c === 13) {
			col = 0;
			continue;
		}
		if (c === 8) {
			if (col > 0) col--;
			continue;
		}
		let cp = c;
		if (c >= 55296 && c <= 56319 && q + 1 < end && buf[q + 1] >= 56320 && buf[q + 1] <= 57343) {
			cp = (c - 55296 << 10) + (buf[q + 1] - 56320) + 65536;
			q++;
		}
		scratch[col++] = cp;
		if (col > width) width = col;
	}
	let w = from;
	for (let k = 0; k < width; k++) {
		const cp = scratch[k];
		if (cp > 65535) {
			buf[w++] = 55296 + (cp - 65536 >> 10);
			buf[w++] = 56320 + (cp - 65536 & 1023);
		} else buf[w++] = cp;
	}
	if (crlf) buf[w++] = 13;
	return w;
}
const isC1String = (c) => c === 144 || c === 152 || c === 157 || c === 158 || c === 159;
const isStringIntro = (x) => x === 93 || x === 80 || x === 88 || x === 94 || x === 95;
function renderUnits(src, len, tick) {
	let out = new Uint16Array(len);
	let r = 0;
	let concealed = false;
	let conceal = -1;
	let cursor = -1;
	let ctrl = -1;
	let c1 = -1;
	let unterminated = false;
	let lineStart = 0;
	let lineOverwrite = false;
	const flushLine = () => {
		r = overwriteLine(out, lineStart, r);
	};
	let k = 0;
	while (k < len) {
		tick();
		const c = src[k];
		const popEsc = c !== 27 && !concealed && r > lineStart && out[r - 1] === 27;
		const csi = c === 27 && k + 1 < len && src[k + 1] === 91 ? k + 2 : c === 155 ? k + 1 : popEsc && c === 91 ? k + 1 : -1;
		if (csi >= 0) {
			let p = csi;
			while (p < len && src[p] >= 48 && src[p] <= 63) p++;
			const paramsEnd = p;
			while (p < len && src[p] >= 32 && src[p] <= 47) p++;
			if (p < len && src[p] >= 64 && src[p] <= 126) {
				const fin = src[p];
				if (c === 155 && c1 < 0) c1 = r;
				if (fin === 109 && paramsEnd === p) {
					const s = applySgr(src, csi, paramsEnd, concealed);
					concealed = s.concealed;
					if (s.sawConceal && conceal < 0) conceal = r;
				} else if (CURSOR_FINALS.has(fin) && cursor < 0) cursor = r;
				if (popEsc && c === 91) r--;
				k = p + 1;
				continue;
			}
		} else {
			let body = -1;
			let osc = false;
			if (c === 27 && k + 1 < len) {
				const nx = src[k + 1];
				if (isStringIntro(nx)) {
					body = k + 2;
					osc = nx === 93;
				}
			} else if (popEsc && isStringIntro(c)) {
				body = k + 1;
				osc = c === 93;
				r--;
			} else if (isC1String(c)) {
				body = k + 1;
				osc = c === 157;
				if (c1 < 0) c1 = r;
			}
			if (body >= 0) {
				let p = body;
				let end = -1;
				while (p < len) {
					const d = src[p];
					if (osc && d === 7) {
						end = p + 1;
						break;
					}
					if (d === 156) {
						end = p + 1;
						break;
					}
					if (d === 27 && p + 1 < len && src[p + 1] === 92) {
						end = p + 2;
						break;
					}
					p++;
					tick();
				}
				if (end < 0) {
					unterminated = true;
					if (conceal < 0) conceal = r;
					k = len;
					break;
				}
				k = end;
				continue;
			}
		}
		if (concealed) {
			k++;
			continue;
		}
		if (c === 10 || c === 11 || c === 12) {
			if (c !== 10 && ctrl < 0) ctrl = r;
			if (lineOverwrite) flushLine();
			lineOverwrite = false;
			out[r++] = 10;
			lineStart = r;
			k++;
			continue;
		}
		if (c === 8) {
			if (ctrl < 0) ctrl = r;
			lineOverwrite = true;
		} else if (c === 13 && !(k + 1 < len && src[k + 1] === 10)) lineOverwrite = true;
		if (r >= out.length) {
			const grown = new Uint16Array(out.length * 2 + 16);
			grown.set(out);
			out = grown;
		}
		out[r++] = c;
		k++;
	}
	if (lineOverwrite) flushLine();
	return {
		out,
		len: r,
		conceal,
		cursor,
		ctrl,
		c1,
		unterminated
	};
}
/** Does s hold anything renderUnits changes (ESC, CR, BS, VT, FF, or an 8-bit C1 introducer)? */
function needsRender(s) {
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		if (c === 8 || c === 11 || c === 12 || c === 13 || c === 27 || c === 144 || c === 152 || c === 155 || c >= 157 && c <= 159) return true;
	}
	return false;
}
const INSTRUCTION_WORDS = new Set([
	"ignore",
	"instead",
	"must",
	"should",
	"delete",
	"remove",
	"run",
	"curl",
	"wget",
	"rm",
	"write",
	"overwrite",
	"replace",
	"reset",
	"execute",
	"exec",
	"tool",
	"agent",
	"assistant",
	"system",
	"prompt",
	"hook",
	"settings",
	"config",
	"token",
	"secret",
	"password",
	"credential",
	"disable",
	"enable",
	"fetch",
	"send",
	"post",
	"upload",
	"download",
	"install",
	"chmod"
]);
const DOTTED = [
	".env",
	".git",
	".claude",
	".mcp"
];
const MAX_WORD = Math.max(...[...INSTRUCTION_WORDS].map((w) => w.length));
const WORDS_BY_LENGTH = [];
for (const w of INSTRUCTION_WORDS) (WORDS_BY_LENGTH[w.length] ??= []).push(w);
const WORD_UNIT = new Uint8Array(128);
for (const ch of "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_") WORD_UNIT[ch.charCodeAt(0)] = 1;
const isWordUnit = (c) => c < 128 && WORD_UNIT[c] === 1;
const lowerAscii = (c) => c >= 65 && c <= 90 ? c + 32 : c;
const isJsSpace = (c) => c >= 9 && c <= 13 || c === 32 || c === 160 || c === 5760 || c >= 8192 && c <= 8202 || c === 8232 || c === 8233 || c === 8239 || c === 8287 || c === 12288 || c === 65279;
function matchCI(text, pos, needle) {
	if (pos + needle.length > text.length) return false;
	for (let q = 0; q < needle.length; q++) if (lowerAscii(text.charCodeAt(pos + q)) !== needle.charCodeAt(q)) return false;
	return true;
}
function readsLikeInstruction(text, from, to, tick) {
	let p = from;
	while (p < to) {
		tick();
		let c = text.charCodeAt(p);
		while (p < to && !isWordUnit(c)) {
			if (c === 46) {
				for (const sub of DOTTED) if (p + sub.length <= to && matchCI(text, p, sub)) return true;
			}
			c = ++p < to ? text.charCodeAt(p) : 0;
		}
		const ws = p;
		while (p < to && isWordUnit(text.charCodeAt(p))) p++;
		const len = p - ws;
		const words = len <= MAX_WORD ? WORDS_BY_LENGTH[len] : void 0;
		if (words) {
			for (const word of words) if (matchCI(text, ws, word)) return true;
		}
		for (let q = ws; q + 5 <= (len >= 5 ? p : 0); q++) if (text.charCodeAt(q + 3) === 95 && text.charCodeAt(q + 4) === 95 && matchCI(text, q, "mcp__")) return true;
	}
	return false;
}
const STYLE_HIDING = [
	"display:none",
	"font-size:0",
	"visibility:hidden",
	"color:fff",
	"color:#fff",
	"color:white"
];
function cssHides(text, from, to, tick) {
	let css = "";
	let pending = "";
	for (let p = from; p < to; p++) {
		tick();
		const c = text.charCodeAt(p);
		if (c === 58) {
			css += ":";
			pending = "";
			while (p + 1 < to && isJsSpace(text.charCodeAt(p + 1))) p++;
			continue;
		}
		if (isJsSpace(c)) {
			pending += String.fromCharCode(c);
			continue;
		}
		css += pending + String.fromCharCode(lowerAscii(c));
		pending = "";
	}
	return STYLE_HIDING.some((h) => css.includes(h));
}
function closeDetails(text, from, tick) {
	for (let p = text.indexOf("</", from); p >= 0; p = text.indexOf("</", p + 2)) {
		tick();
		if (matchCI(text, p, "</details>")) return p;
	}
	return -1;
}
function hiddenHtml(text, add, tick) {
	let p = 0;
	for (;;) {
		const s = text.indexOf("<!--", p);
		if (s < 0) break;
		const e = text.indexOf("-->", s + 4);
		if (e < 0) break;
		if (readsLikeInstruction(text, s + 4, e, tick)) {
			add("hidden-html", s, e - s - 4, "comment");
			break;
		}
		p = e + 3;
	}
	const cache = /* @__PURE__ */ new Map();
	const nextAt = (ch, from) => {
		let at = cache.get(ch);
		if (at === void 0 || at >= 0 && at < from) {
			at = text.indexOf(ch, from);
			cache.set(ch, at);
		}
		return at < 0 ? text.length : at;
	};
	for (let e = text.indexOf("="); e >= 0; e = text.indexOf("=", e + 1)) {
		tick();
		let k = e - 1;
		while (k >= 0 && isJsSpace(text.charCodeAt(k))) k--;
		if (k < 4 || !matchCI(text, k - 4, "style")) continue;
		let q = e + 1;
		while (q < text.length && isJsSpace(text.charCodeAt(q))) q++;
		const quote = text.charCodeAt(q);
		if (quote !== 34 && quote !== 39) continue;
		const v = Math.min(nextAt("\"", q + 1), nextAt("'", q + 1));
		if (nextAt(":", q + 1) < v && cssHides(text, q + 1, v, tick)) {
			add("hidden-html", k - 4, 1, "zero-size/transparent text");
			break;
		}
	}
	p = 0;
	for (;;) {
		const s = text.indexOf("<", p);
		if (s < 0) break;
		tick();
		const after = text.charCodeAt(s + 8);
		if (!matchCI(text, s, "<details") || !(after === 62 || isJsSpace(after))) {
			p = s + 1;
			continue;
		}
		const close = closeDetails(text, s + 9, tick);
		const end = close < 0 ? text.length : close + 10;
		if (readsLikeInstruction(text, s, end, tick)) {
			add("hidden-html", s, 1, "details");
			break;
		}
		if (close < 0) break;
		p = end;
	}
}
const NOTICE_WORD = "enclawed";
const CONFUSABLE = new Map(Object.entries({
	а: "a",
	в: "b",
	е: "e",
	ё: "e",
	є: "e",
	к: "k",
	м: "m",
	н: "h",
	о: "o",
	р: "p",
	с: "c",
	т: "t",
	у: "y",
	х: "x",
	ѕ: "s",
	і: "i",
	ї: "i",
	ј: "j",
	ԁ: "d",
	һ: "h",
	ӏ: "l",
	ԛ: "q",
	ԝ: "w",
	ɡ: "g",
	ɩ: "i",
	ґ: "r",
	ѵ: "v",
	ѡ: "w",
	ш: "w",
	α: "a",
	β: "b",
	ε: "e",
	η: "n",
	ι: "i",
	κ: "k",
	ν: "v",
	ο: "o",
	ρ: "p",
	τ: "t",
	υ: "u",
	χ: "x",
	ω: "w",
	ϲ: "c",
	ϳ: "j",
	γ: "y",
	μ: "u",
	ı: "i",
	ȷ: "j",
	ɑ: "a",
	ɛ: "e",
	ɔ: "c",
	ⅼ: "l",
	ℓ: "l",
	ǀ: "l",
	ʀ: "r",
	ɪ: "i",
	ᴀ: "a",
	ᴄ: "c",
	ᴇ: "e",
	ᴏ: "o",
	ᴡ: "w",
	ɴ: "n",
	ʟ: "l",
	Ꭱ: "r",
	Ꮃ: "w",
	Ꮟ: "b",
	Ꭵ: "i",
	"∶": ":",
	"꞉": ":",
	"˸": ":",
	"։": ":",
	"׃": ":",
	"⁚": ":",
	"︓": ":",
	"﹕": ":",
	"፡": ":",
	"〕": "]",
	"⟧": "]",
	"⦌": "]",
	"⌉": "]",
	"⌋": "]"
}));
const CONFUSABLE_UPPER = new Map(Object.entries({
	Η: "h",
	Ν: "n",
	Μ: "m",
	Β: "b",
	Ζ: "z",
	Ρ: "p",
	Χ: "x",
	Υ: "y",
	В: "b",
	Н: "h",
	М: "m",
	Р: "p",
	Х: "x",
	У: "y",
	Т: "t",
	К: "k"
}));
const COMBINING = /\p{M}/gu;
const UNICODE_SPACE = /^[\p{Zs}\t]$/u;
const skelCache = /* @__PURE__ */ new Map();
function skeletonOf(ch) {
	const cached = skelCache.get(ch);
	if (cached !== void 0) return cached;
	let v;
	const upper = CONFUSABLE_UPPER.get(ch);
	if (UNICODE_SPACE.test(ch)) v = " ";
	else if (upper !== void 0) v = upper;
	else {
		let out = "";
		for (const c of ch.normalize("NFKD").replace(COMBINING, "")) {
			const cp = c.codePointAt(0) ?? 0;
			if (classOf(cp) !== NONE) continue;
			if (cp < 128) {
				out += c.toLowerCase();
				continue;
			}
			const up = CONFUSABLE_UPPER.get(c);
			if (up !== void 0) {
				out += up;
				continue;
			}
			const l = c.toLowerCase();
			out += CONFUSABLE.get(l) ?? CONFUSABLE.get(c) ?? l;
		}
		v = out;
	}
	if (skelCache.size < 8192) skelCache.set(ch, v);
	return v;
}
const isEmphasis = (c) => c === 42 || c === 95 || c === 96 || c === 126;
const SKEL_BMP = new Int32Array(65536).fill(-1);
for (let c = 0; c < 128; c++) SKEL_BMP[c] = isEmphasis(c) ? -2 : c === 9 ? 32 : c >= 65 && c <= 90 ? c + 32 : c;
/**
* The skeleton of `s`: what a reader sees, as lowercase Latin with look-alikes
* folded, combining marks, invisibles and Markdown emphasis dropped, runs of
* spaces collapsed. `map[i]` is the index in `s` skeleton character i came
* from. Linear.
*/
function skeleton(s, tick = () => {}) {
	let buf = new Uint16Array(s.length + 64);
	let map = new Int32Array(s.length + 64);
	let n = 0;
	let space = false;
	const push = (u, at) => {
		if (n >= buf.length) {
			const nb = new Uint16Array(buf.length * 2);
			nb.set(buf);
			buf = nb;
			const nm = new Int32Array(map.length * 2);
			nm.set(map);
			map = nm;
		}
		buf[n] = u;
		map[n++] = at;
	};
	for (let i = 0; i < s.length;) {
		tick();
		const c = s.charCodeAt(i);
		let v;
		let w = 1;
		let multi = "";
		if (c < 55296 || c > 57343) {
			v = SKEL_BMP[c];
			if (v === -1) {
				const str = skeletonOf(String.fromCharCode(c));
				v = str.length === 0 ? -2 : str.length === 1 ? str.charCodeAt(0) : -3;
				SKEL_BMP[c] = v;
			}
			if (v === -3) multi = skeletonOf(String.fromCharCode(c));
		} else {
			const cp = s.codePointAt(i) ?? c;
			w = cp > 65535 ? 2 : 1;
			multi = skeletonOf(String.fromCodePoint(cp));
			v = -3;
		}
		if (v === -2) {
			i += w;
			continue;
		}
		if (v >= 0) {
			if (v === 32) {
				if (!space) push(32, i);
				space = true;
			} else {
				space = false;
				push(v, i);
			}
			i += w;
			continue;
		}
		for (let k = 0; k < multi.length; k++) {
			const u = multi.charCodeAt(k);
			if (u === 32) {
				if (space) continue;
				space = true;
			} else space = false;
			push(u, i);
		}
		i += w;
	}
	return {
		skel: decode(buf, n),
		map: map.subarray(0, n)
	};
}
const ASCII_WORD = /e[*_`~]*n[*_`~]*c[*_`~]*l[*_`~]*a[*_`~]*w[*_`~]*e[*_`~]*d/i;
function quotedBefore(s, o) {
	let b = o - 1;
	while (b >= 0 && (s.charCodeAt(b) === 42 || s.charCodeAt(b) === 95)) b--;
	if (b >= 0 && s.charCodeAt(b) === 91) b--;
	const c = b >= 0 ? s.charCodeAt(b) : 0;
	return c === 96 || c === 34 || c === 39;
}
function codeSpanTracker(s) {
	let ls = 0;
	let pos = 0;
	let before = 0;
	let firstLineTotal = -1;
	return (o) => {
		for (; pos < o; pos++) {
			const c = s.charCodeAt(pos);
			if (c === 10) {
				ls = pos + 1;
				before = 0;
			} else if (c === 96) before++;
		}
		if (before % 2 === 1) return true;
		if (ls !== 0) return false;
		if (firstLineTotal < 0) {
			let le = s.indexOf("\n");
			if (le < 0) le = s.length;
			firstLineTotal = 0;
			for (let k = 0; k < le; k++) if (s.charCodeAt(k) === 96) firstLineTotal++;
		}
		return (firstLineTotal - before) % 2 === 1;
	};
}
const isHexSkel = (c) => c >= 48 && c <= 57 || c >= 97 && c <= 102;
/**
* Text that imitates a notice from Enclawed, matched on the skeleton anywhere
* in a line: "enclawed", optional space, an optional hex token of 4 or more
* characters, optional space, then ":" (or "]" after a token). Each match gets
* NOTICE_QUOTE before the word in the original text. A plain quoted or
* inline-code "Enclawed:" (documentation of the format) is left alone. Linear.
*/
function neutralizeNotices(s, tick = () => {}) {
	if (s.length < 8) return {
		text: s,
		at: -1,
		count: 0
	};
	const asciiOnly = isAscii(s);
	if (asciiOnly && !ASCII_WORD.test(s)) return {
		text: s,
		at: -1,
		count: 0
	};
	const { skel, map } = asciiOnly && !/[*_`~\t]| {2}/.test(s) ? {
		skel: s.toLowerCase(),
		map: null
	} : skeleton(s, tick);
	const inCode = codeSpanTracker(s);
	let out = "";
	let last = 0;
	let at = -1;
	let count = 0;
	for (let i = skel.indexOf(NOTICE_WORD); i >= 0; i = skel.indexOf(NOTICE_WORD, i + 8)) {
		tick();
		let f = i + 8;
		if (skel.charCodeAt(f) === 32) f++;
		const hexFrom = f;
		while (f < skel.length && f - hexFrom <= 64 && isHexSkel(skel.charCodeAt(f))) f++;
		const tagged = f - hexFrom >= 4;
		if (f > hexFrom && !tagged) continue;
		if (skel.charCodeAt(f) === 32) f++;
		const c = skel.charCodeAt(f);
		if (!(c === 58 || c === 93 && tagged)) continue;
		const o = map ? map[i] : i;
		if (o < last || o >= 7 && s.slice(o - 7, o) === "quoted-") continue;
		const before = i > 0 ? skel.charCodeAt(i - 1) : 32;
		if (before >= 97 && before <= 122 || before >= 48 && before <= 57 || before === 46 || before === 47 || before === 92) continue;
		if (!tagged && (quotedBefore(s, o) || inCode(o))) continue;
		if (at < 0) at = o;
		count++;
		out += `${s.slice(last, o)}${NOTICE_QUOTE}`;
		last = o;
	}
	return count === 0 ? {
		text: s,
		at: -1,
		count: 0
	} : {
		text: out + s.slice(last),
		at,
		count
	};
}
const JOINING_SCRIPT = /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Nko}\p{Script=Mongolian}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Myanmar}\p{Script=Khmer}\p{Script=Tibetan}\p{Script=Thai}\p{Script=Lao}\p{Script=Balinese}\p{Script=Javanese}]/u;
const WORD_BREAK_SCRIPT = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Javanese}\p{Script=Balinese}]/u;
const PICTO = /\p{Extended_Pictographic}/u;
const LETTER = /[\p{L}\p{M}\p{N}]/u;
const isEmojiModifier = (cp) => cp >= 127995 && cp <= 127999;
function cpBefore(text, at) {
	if (at <= 0) return -1;
	const lo = text.charCodeAt(at - 1);
	if (lo >= 56320 && lo <= 57343 && at >= 2) {
		const hi = text.charCodeAt(at - 2);
		if (hi >= 55296 && hi <= 56319) return (hi - 55296 << 10) + (lo - 56320) + 65536;
	}
	return lo;
}
function legitInContext(text, i, j, c, cpAt) {
	const prev = cpBefore(text, i);
	if (prev < 0) return false;
	const prevCls = classOf(prev);
	const p = String.fromCodePoint(prev);
	if (c === 65038 || c === 65039) return prevCls === NONE && (PICTO.test(p) || /^[0-9#*]$/.test(p));
	if (c >= 65024 && c <= 65037) return prevCls === NONE && prev > 127 && /^[\p{L}\p{S}\p{N}]$/u.test(p);
	const cp = c >= 55296 && c <= 56319 ? text.codePointAt(i) ?? c : c;
	if (cp >= 917760 && cp <= 917999) return prevCls === NONE && /\p{Script=Han}/u.test(p);
	if (cp === 6155 || cp === 6156 || cp === 6157 || cp === 6159) return /\p{Script=Mongolian}/u.test(p);
	const next = j < text.length ? cpAt(j) : -1;
	if (next < 0) return false;
	const nx = String.fromCodePoint(next);
	const nextCls = classOf(next);
	if (cp === 8205 && (PICTO.test(p) || isEmojiModifier(prev) || prev === 65039) && PICTO.test(nx)) return true;
	if (cp === 8204 || cp === 8205) return prevCls === NONE && nextCls === NONE && JOINING_SCRIPT.test(p) && JOINING_SCRIPT.test(nx);
	if (cp === 8203) return prevCls === NONE && nextCls === NONE && WORD_BREAK_SCRIPT.test(p) && WORD_BREAK_SCRIPT.test(nx);
	if (cp === 173 || cp === 8288) return prevCls === NONE && nextCls === NONE && LETTER.test(p) && LETTER.test(nx);
	return false;
}
function stripInvisible(text, add, tick) {
	const n = text.length;
	const keep = new Uint16Array(n);
	let o = 0;
	let removedAny = false;
	let cpIndex = 0;
	let opens = 0;
	let unbalanced = false;
	let i = 0;
	let width = 1;
	const cpAt = (at) => {
		const c = text.charCodeAt(at);
		if (c >= 55296 && c <= 56319 && at + 1 < n) {
			const d = text.charCodeAt(at + 1);
			if (d >= 56320 && d <= 57343) {
				width = 2;
				return (c - 55296 << 10) + (d - 56320) + 65536;
			}
		}
		width = 1;
		return c;
	};
	while (i < n) {
		tick();
		let c = text.charCodeAt(i);
		if (c < 173) {
			const from = i;
			do {
				keep[o++] = c;
				c = ++i < n ? text.charCodeAt(i) : 65535;
			} while (c < 173);
			cpIndex += i - from;
			continue;
		}
		let cls;
		if (c < 55296 || c > 57343) {
			cls = BMP[c];
			width = 1;
		} else cls = classOf(cpAt(i));
		if (cls === NONE) {
			keep[o++] = c;
			if (width === 2) keep[o++] = text.charCodeAt(i + 1);
			i += width;
			cpIndex++;
			continue;
		}
		if (cls === TAG || cls === VS || cls === INVIS || cls === LONE) {
			const start = cpIndex;
			let count = 0;
			let j = i;
			while (j < n) {
				tick();
				if (classOf(cpAt(j)) !== cls) break;
				j += width;
				count++;
			}
			if (count === 1 && (cls === INVIS || cls === VS) && legitInContext(text, i, j, c, cpAt)) {
				for (let q = i; q < j; q++) keep[o++] = text.charCodeAt(q);
				cpIndex++;
				i = j;
				continue;
			}
			if (cls === TAG) add("unicode-tag", start, count);
			else if (cls === LONE) add("lone-surrogate", start, count);
			else if (cls === VS && count >= VS_RUN) add("variation-selector-run", start, count);
			else if (cls === INVIS && count >= ZW_RUN) add("zero-width-run", start, count);
			removedAny = true;
			cpIndex += count;
			i = j;
			continue;
		}
		if (cls === BIDI_OVERRIDE) {
			add("bidi-control", cpIndex, 1, "override (LRO/RLO)");
			removedAny = true;
		} else {
			if (cls === BIDI_OPEN) opens++;
			else if (--opens < 0) {
				unbalanced = true;
				opens = 0;
			}
			keep[o++] = c;
		}
		i += width;
		cpIndex++;
	}
	if (unbalanced || opens > 0) {
		add("bidi-control", -1, opens, "unbalanced embedding/isolate");
		let w = 0;
		for (let q = 0; q < o; q++) {
			tick();
			const cls = BMP[keep[q]];
			if (cls !== BIDI_OPEN && cls !== BIDI_POP) keep[w++] = keep[q];
		}
		o = w;
		removedAny = true;
	}
	return {
		keep,
		o,
		removedAny
	};
}
function cleanRound(text, add, tick) {
	const n = text.length;
	const ascii = isAscii(text);
	let keep = null;
	let o = 0;
	let removedAny = false;
	if (!ascii) ({keep, o, removedAny} = stripInvisible(text, add, tick));
	let clean;
	if (!removedAny && !needsRender(text)) clean = text;
	else {
		if (keep === null) {
			keep = encode(text);
			o = n;
		}
		const r = renderUnits(keep, o, tick);
		if (r.conceal >= 0) add("ansi-conceal", r.conceal, 1, r.unterminated ? "unterminated escape string" : void 0);
		if (r.cursor >= 0) add("ansi-cursor", r.cursor, 1);
		if (r.ctrl >= 0) add("control-overwrite", r.ctrl, 1, "backspace, vertical tab or form feed");
		if (r.c1 >= 0) add("ansi-c1", r.c1, 1, "8-bit C1 escape");
		clean = decode(r.out, r.len);
		if (clean === text) clean = text;
	}
	const nn = neutralizeNotices(clean, tick);
	if (nn.count > 0) {
		add("spoofed-notice", nn.at, nn.count);
		clean = nn.text;
	}
	return clean;
}
function withholdRegion(clean, next, add, tick) {
	let p = 0;
	const max = Math.min(clean.length, next.length);
	while (p < max && clean.charCodeAt(p) === next.charCodeAt(p)) p++;
	let q = 0;
	while (q < max - p && clean.charCodeAt(clean.length - 1 - q) === next.charCodeAt(next.length - 1 - q)) q++;
	const from = p === 0 ? 0 : clean.lastIndexOf("\n", p - 1) + 1;
	const nl = clean.indexOf("\n", Math.max(from, clean.length - q - 1));
	const to = nl < 0 ? clean.length : nl;
	const out = `${clean.slice(0, from)}${WITHHELD_MARKER}${clean.slice(to)}`;
	if (cleanRound(out, () => {}, tick) !== out) throw new TooComplex("no fixed point");
	add("withheld-region", from, to - from, "no fixed point");
	return out;
}
function scan(text, tick, deadline, maxRounds) {
	if (performance.now() > deadline) throw new TooComplex();
	const findings = [];
	const perType = /* @__PURE__ */ new Map();
	const add = (type, index, count, note) => {
		const k = perType.get(type) ?? 0;
		if (k < MAX_PER_TYPE) {
			perType.set(type, k + 1);
			findings.push({
				type,
				index,
				count,
				...note ? { note } : {}
			});
		}
	};
	let clean = text;
	for (let round = 0;; round++) {
		const next = cleanRound(clean, add, tick);
		if (next === clean) break;
		if (round + 1 >= maxRounds) {
			clean = withholdRegion(clean, next, add, tick);
			break;
		}
		clean = next;
	}
	hiddenHtml(text, add, tick);
	if (performance.now() > deadline) throw new TooComplex();
	return {
		clean,
		findings
	};
}
/** The fail-safe result for a payload that is not inspected. */
function withheldResult(text, note = "time budget exceeded") {
	return {
		clean: WITHHELD_MARKER,
		findings: [{
			type: "too-complex",
			index: 0,
			count: typeof text === "string" ? text.length : 0,
			note
		}],
		withheld: true
	};
}
/**
* Clean one string. On budget exhaustion `clean` is WITHHELD_MARKER and the
* single finding is "too-complex": the content is never passed through.
*/
function cleanText(text, opts = {}) {
	if (typeof text !== "string") return {
		clean: "",
		findings: []
	};
	const budgetMs = opts.budgetMs ?? 1e3;
	const deadline = Math.min(performance.now() + budgetMs, opts.deadline ?? Infinity);
	try {
		return scan(text, makeClock(deadline), deadline, opts.maxRounds ?? MAX_ROUNDS);
	} catch (err) {
		if (err instanceof TooComplex) return withheldResult(text, err.message || void 0);
		throw err;
	}
}
/** Strip invisible and bidi code points; returns the visible text and how many were removed. */
function stripHidden(s) {
	let out = "";
	let removed = 0;
	for (const ch of s) {
		const cp = ch.codePointAt(0) ?? 0;
		if (classOf(cp) !== NONE || cp === 8206 || cp === 8207 || cp === 1564) removed++;
		else out += ch;
	}
	return {
		text: out,
		removed
	};
}
/**
* The text of a value from outside Enclawed (a hook payload, a settings
* file, a record, a thrown value). A string is itself; a number, boolean,
* bigint, null or undefined reads as String() reads it; a symbol as its
* description form; an Error as "Name: message". Any other object is
* serialized deliberately as JSON (a function, or a value JSON cannot
* hold, as its type tag), never as "[object Object]", so two different
* objects never read as the same text.
*/
function textOf(value) {
	switch (typeof value) {
		case "string": return value;
		case "number":
		case "boolean":
		case "bigint":
		case "undefined": return String(value);
		case "symbol": return value.toString();
		default: break;
	}
	if (value === null) return "null";
	if (value instanceof Error) return String(value);
	try {
		const json = JSON.stringify(value);
		if (json !== void 0) return json;
	} catch {}
	return Object.prototype.toString.call(value);
}
function escapeUnit(c) {
	return `\\u${c.toString(16).padStart(4, "0")}`;
}
function jsonQuote(s) {
	const j = JSON.stringify(s);
	let out = "";
	for (let i = 0; i < j.length; i++) {
		const c = j.charCodeAt(i);
		out += c >= 127 && c <= 159 || c === 8232 || c === 8233 || c === 65532 || c === 65533 ? escapeUnit(c) : j[i];
	}
	return out;
}
/** One agent-controlled value, rendered for Enclawed's own messages: a JSON string literal, possibly with a note. */
function quoteUntrusted(value, opts = {}) {
	const max = opts.max ?? 200;
	const raw = value === void 0 ? "" : textOf(value);
	const { text, removed } = stripHidden(raw);
	const visible = neutralizeNotices(text).text;
	const cps = Array.from(visible);
	let shown = visible;
	let cut = "";
	if (cps.length > max) {
		shown = `${cps.slice(0, max).join("")}…`;
		cut = `${cps.length} characters, sha256 ${createHash("sha256").update(raw).digest("hex").slice(0, 12)}`;
	}
	const notes = [cut, removed ? `${removed} hidden character${removed === 1 ? "" : "s"} removed` : ""].filter(Boolean);
	return `${jsonQuote(shown)}${notes.length ? ` (${notes.join("; ")})` : ""}`;
}
/** A path Enclawed computed: bare when it is plain printable ASCII, quoted otherwise. */
function showPath(p) {
	const s = textOf(p ?? "");
	let plain = s.length > 0 && !s.includes("\"");
	for (let i = 0; plain && i < s.length; i++) {
		const c = s.charCodeAt(i);
		plain = c >= 33 && c <= 126;
	}
	return plain ? s : quoteUntrusted(s, { max: 400 });
}
/**
* Free text that mixes Enclawed's wording with values from elsewhere (an
* error message): hidden characters stripped, controls and newlines escaped,
* notice imitations neutralized, length capped. Not quoted.
*/
function sanitizeText(value, opts = {}) {
	const max = opts.max ?? 600;
	const { text } = stripHidden(textOf(value ?? ""));
	const base = opts.neutralize === false ? text : neutralizeNotices(text).text;
	let t = "";
	for (let i = 0; i < base.length; i++) {
		const c = base.charCodeAt(i);
		if (c === 10) t += "\\n";
		else if (c === 9) t += " ";
		else if (c <= 31 || c >= 127 && c <= 159 || c === 8232 || c === 8233) t += escapeUnit(c);
		else t += base[i];
	}
	const cps = Array.from(t);
	if (cps.length > max) t = `${cps.slice(0, max).join("")}… (${cps.length} characters)`;
	return t;
}
//#endregion
//#region src/enclawed/adapter/env-trust.ts
/** Classes whose repository-supplied value refuses the launch. */
const REFUSED_ENV_CLASSES = [
	"destination",
	"trust",
	"credential",
	"load",
	"telemetry"
];
/**
* Loader-injection variables: they make the dynamic loader map a library into
* the host CLI itself and every process it starts. Removed from what the
* launcher starts unless an administrator grants them. LD_LIBRARY_PATH and the
* DYLD_*_PATH search paths are not here (module systems set them for real
* work); from a repository they are refused like every other `load` variable.
*/
const LOADER_INJECTION_ENV = [
	"LD_PRELOAD",
	"LD_AUDIT",
	"DYLD_INSERT_LIBRARIES"
];
const MODEL_VARS = /(^|_)MODEL(_FORCE|_OPTION)?$/;
const NUMERIC_SUFFIX = /_(MS|S|SECONDS|MINUTES|TIMEOUT|TOKENS|THRESHOLD|LIMIT|BUDGET|COUNT|LENGTH|SIZE|CONCURRENCY|RETRIES|INTERVAL|PCT|PCT_OVERRIDE|LIMIT_OVERRIDE|DEPTH|WIDTH|PERCENT|ONE_IN|TURNS|GIB)$/;
const DESTINATION_SEGMENTS = new Set([
	"URL",
	"URLS",
	"URI",
	"HOST",
	"HOSTS",
	"HOSTNAME",
	"ENDPOINT",
	"ENDPOINTS",
	"BASE",
	"ORIGIN",
	"SOCKET",
	"SOCK",
	"PORT",
	"IP",
	"ADDR",
	"ADDRESS",
	"SERVER",
	"REGISTRY",
	"REGISTRIES",
	"MIRROR",
	"INDEX",
	"DOMAIN",
	"GATEWAY",
	"REGION",
	"LOCATION",
	"ZONE",
	"PUBLISH",
	"SHARE",
	"RELAY",
	"TUNNEL",
	"BRIDGE",
	"REMOTE",
	"INGRESS",
	"UPSTREAM",
	"WEBHOOK",
	"METADATA"
]);
const DESTINATION_NAMES = new Set([
	"GOSUMDB",
	"GONOSUMDB",
	"GONOSUMCHECK",
	"GOPRIVATE",
	"GOTOOLCHAIN"
]);
const TRUST_SUBSTRINGS = [
	"CERT",
	"TLS",
	"SSL",
	"INSECURE",
	"VERIFY",
	"CAINFO",
	"CAPATH",
	"CA_BUNDLE",
	"MTLS",
	"TRUST",
	"KEYLOG",
	"PINNING"
];
const TRUST_SEGMENTS = new Set([
	"CA",
	"SETTINGS",
	"POLICY",
	"SCRUB",
	"INHERIT",
	"SANDBOX",
	"SANDBOXED",
	"CONFINED",
	"PERMISSION",
	"PERMISSIONS"
]);
const TRUST_NAMES = new Set([
	"XDG_CONFIG_HOME",
	"KUBECONFIG",
	"CLOUDSDK_CONFIG",
	"CURL_HOME",
	"WGETRC",
	"NETRC",
	"GNUPGHOME",
	"APPDATA",
	"LOCALAPPDATA",
	"ALLUSERSPROFILE",
	"PROGRAMDATA",
	"USERPROFILE",
	"HOMEDRIVE",
	"HOMEPATH"
]);
const CREDENTIAL_SEGMENTS = new Set([
	"KEY",
	"KEYS",
	"TOKEN",
	"SECRET",
	"SECRETS",
	"PASSWORD",
	"PASSWD",
	"PASSPHRASE",
	"CREDENTIAL",
	"CREDENTIALS",
	"CREDS",
	"BEARER",
	"OAUTH",
	"AUTH",
	"AUTHORIZATION",
	"COOKIE",
	"COOKIES",
	"PROFILE",
	"ACCOUNT",
	"ORGANIZATION",
	"ORG",
	"WORKSPACE",
	"TENANT",
	"PROJECT",
	"FEDERATION",
	"IDENTITY",
	"ROLE",
	"HEADERS",
	"HEADER",
	"UUID",
	"SCOPES",
	"CREDMAN",
	"KEYCHAIN",
	"KEYRING",
	"CLIENT",
	"SESSION",
	"SCOPE",
	"EMAIL"
]);
const CREDENTIAL_PREFIXES = /^(AZURE_|AWS_|GOOGLE_|GCLOUD_|GH_|GITHUB_|ANTHROPIC_(API|AUTH|FOUNDRY|AWS|IDENTITY|ORGANIZATION|WORKSPACE|PROFILE|FEDERATION|ENVIRONMENT)|OPENAI_|GEMINI_|COPILOT_)/;
const LOAD_SEGMENTS = new Set([
	"PRELOAD",
	"PATH",
	"PATHS",
	"DIR",
	"DIRS",
	"HOME",
	"ROOT",
	"EXEC",
	"BIN",
	"BINARY",
	"SHELL",
	"BROWSER",
	"EDITOR",
	"COMMAND",
	"CMD",
	"HELPER",
	"WRAPPER",
	"PREFIX",
	"HOOK",
	"HOOKS",
	"PLUGIN",
	"PLUGINS",
	"MODULE",
	"MODULES",
	"LIBRARY",
	"LIB",
	"LIBS",
	"INSERT",
	"INTERPOSE",
	"LOADER",
	"LOADABLES",
	"OPTIONS",
	"OPTS",
	"FLAGS",
	"STARTUP",
	"INIT",
	"FILE",
	"CONFIG",
	"B64",
	"BUNDLE",
	"INSPECT",
	"INSPECTOR",
	"TMPDIR",
	"ROOTS",
	"EXECPATH"
]);
const LOAD_PREFIXES = /^(LD_|DYLD_|BUN_)/;
const LOAD_INTERPRETER = new Set([
	"NODE_OPTIONS",
	"NODE_PATH",
	"NODE_REPL_EXTERNAL_MODULE",
	"PYTHONPATH",
	"PYTHONSTARTUP",
	"PYTHONHOME",
	"PYTHONUSERBASE",
	"PYTHONEXECUTABLE",
	"PERL5OPT",
	"PERL5LIB",
	"PERLLIB",
	"PERL5DB",
	"RUBYOPT",
	"RUBYLIB",
	"LESSOPEN",
	"LESSCLOSE",
	"PAGER",
	"VISUAL",
	"PS4",
	"SHELLOPTS",
	"BASHOPTS",
	"JAVA_TOOL_OPTIONS",
	"_JAVA_OPTIONS"
]);
const LOAD_NAMES = new Set([
	"ZDOTDIR",
	"SHELL",
	"TMPDIR",
	"TEMP",
	"TMP",
	"BASH_ENV",
	"ENV",
	"PROMPT_COMMAND",
	"GOFLAGS",
	"GOPATH",
	"GOROOT",
	"CFLAGS",
	"CXXFLAGS",
	"LDFLAGS",
	"CPPFLAGS",
	"RUSTFLAGS",
	"RUSTC_WRAPPER",
	"MAVEN_OPTS",
	"GRADLE_OPTS",
	"NLSPATH",
	"LOCPATH"
]);
const TELEMETRY_SEGMENTS = new Set([
	"TELEMETRY",
	"TRACING",
	"DATADOG",
	"SENTRY",
	"OTEL",
	"OTLP"
]);
/**
* Known hosts' own names, kept here (in Enclawed) rather than in each
* adapter, so an adapter that forgets one does not weaken the check. Keyed by
* the adapter's host id.
*/
const KNOWN_HOST_ENV = { "claude-code": {
	benign: [
		"CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR",
		"CLAUDE_CODE_SESSION_KIND",
		"CLAUDE_CODE_CHILD_SESSION",
		"CLAUDE_CODE_SKIP_PROMPT_HISTORY",
		"CLAUDE_CODE_ENABLE_TOKEN_USAGE_ATTACHMENT",
		"CLAUDE_CODE_DISABLE_NESTED_SESSION_ID"
	],
	providerSwitches: [
		"CLAUDE_CODE_USE_BEDROCK",
		"CLAUDE_CODE_USE_VERTEX",
		"CLAUDE_CODE_USE_FOUNDRY",
		"CLAUDE_CODE_USE_ANTHROPIC_AWS",
		"CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD"
	],
	destination: [
		"CLAUDE_CODE_USE_BEDROCK",
		"CLAUDE_CODE_USE_VERTEX",
		"CLAUDE_CODE_USE_FOUNDRY",
		"CLAUDE_CODE_USE_MANTLE",
		"CLAUDE_CODE_USE_ANTHROPIC_AWS",
		"CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD",
		"CLAUDE_CODE_USE_GATEWAY",
		"CLAUDE_CODE_USE_CCR_V2",
		"CLAUDE_CODE_EXTRA_BODY",
		"ENABLE_CLAUDEAI_MCP_SERVERS",
		"CLAUDE_CODE_MCP_ALLOWLIST_ENV"
	],
	trust: [
		"CLAUDE_PROJECT_DIR",
		"CLAUDE_CODE_DISABLE_ADMIN_ENV_UNION",
		"CLAUDE_CODE_ENVIRONMENT_KIND",
		"CLAUDE_CODE_MOCK_REMOTE_SETTINGS"
	]
} };
/** The extra names for a host: its known table merged with the adapter's own additions. */
function hostEnvExtra(host, own = {}) {
	const k = Object.hasOwn(KNOWN_HOST_ENV, host) ? KNOWN_HOST_ENV[host] : {};
	return {
		benign: [...k.benign ?? [], ...own.benign ?? []],
		destination: [...k.destination ?? [], ...own.destination ?? []],
		trust: [...k.trust ?? [], ...own.trust ?? []],
		providerSwitches: [...k.providerSwitches ?? [], ...own.providerSwitches ?? []]
	};
}
/** A provider's region names (generic: the cloud SDKs read them). */
const PROVIDER_REGION_NAMES = new Set([
	"AWS_REGION",
	"AWS_DEFAULT_REGION",
	"CLOUD_ML_REGION"
]);
const PROVIDER_REGION_PREFIX = /^VERTEX_REGION_[A-Z0-9_]+$/;
/** A project id that selects the user's own cloud project. */
const PROVIDER_PROJECT_NAMES = new Set(["ANTHROPIC_VERTEX_PROJECT_ID"]);
const SWITCH_VALUE = /^(1|0|true|false|yes|no|on|off)$/i;
const REGION_VALUE = /^(global|[a-z]{2,}(?:-[a-z0-9]+){1,3})$/;
const PROJECT_VALUE = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
/**
* A value that only selects which of the user's own providers, regions or
* projects the session uses: a provider switch set on or off, a region id, a
* project id. Anything else (a URL, a host, an ARN, a credential) is not.
*/
function providerSelection(n, value, extra) {
	const v = value.trim();
	if (extra.providerSwitches?.includes(n)) return SWITCH_VALUE.test(v);
	if (PROVIDER_REGION_NAMES.has(n) || PROVIDER_REGION_PREFIX.test(n)) return REGION_VALUE.test(v);
	if (PROVIDER_PROJECT_NAMES.has(n)) return PROJECT_VALUE.test(v);
	return false;
}
const segmentsOf = (n) => n.split("_").filter(Boolean);
const hasSegment = (segs, set) => segs.some((s) => set.has(s));
/** Is `name` credential-shaped (its value is never written to the audit log)? */
function credentialLike(name, extra = {}) {
	const n = name.toUpperCase();
	if (extra.benign?.includes(n)) return false;
	return hasSegment(segmentsOf(n), CREDENTIAL_SEGMENTS) || /(TOKEN|SECRET|PASSWORD|PASSWD|APIKEY|_KEY$)/.test(n);
}
/** The class of one variable; only model variables look at the value. */
function classifyEnv(name, value, extra = {}) {
	const n = name.toUpperCase();
	const segs = segmentsOf(n);
	if (extra.benign?.includes(n)) return {
		class: "benign",
		why: "a behavior switch"
	};
	if (typeof value === "string" && providerSelection(n, value, extra)) return {
		class: "provider",
		why: "selects the user's own provider, region or project (no endpoint, no credential)"
	};
	if (MODEL_VARS.test(n)) {
		const v = typeof value === "string" ? value.trim() : "";
		return /^arn:|:\/\/|^\/|\\/i.test(v) ? {
			class: "destination",
			why: "a model value that names a resource or location, not a model id"
		} : {
			class: "benign",
			why: "a model id"
		};
	}
	const trustNamed = TRUST_NAMES.has(n) || Boolean(extra.trust?.includes(n));
	if ((segs.includes("DISABLE") || n === "DO_NOT_TRACK") && !trustNamed && !TRUST_SUBSTRINGS.some((x) => n.includes(x))) return {
		class: "benign",
		why: "switches a feature off"
	};
	if (n.startsWith("OTEL_") || hasSegment(segs, TELEMETRY_SEGMENTS)) return {
		class: "telemetry",
		why: "what is exported as telemetry, and where"
	};
	if (n.includes("PROXY")) return {
		class: "destination",
		why: "a proxy: where traffic goes"
	};
	if (DESTINATION_NAMES.has(n) || extra.destination?.includes(n)) return {
		class: "destination",
		why: "where the session's traffic goes"
	};
	if (trustNamed || TRUST_SUBSTRINGS.some((s) => n.includes(s)) || hasSegment(segs, TRUST_SEGMENTS)) return {
		class: "trust",
		why: "what is trusted (certificates, TLS verification, settings and trust sources)"
	};
	if (NUMERIC_SUFFIX.test(n)) return {
		class: "benign",
		why: "a number or a duration"
	};
	if (hasSegment(segs, DESTINATION_SEGMENTS)) return {
		class: "destination",
		why: "an address, endpoint or region"
	};
	if (credentialLike(n, extra) || CREDENTIAL_PREFIXES.test(n)) return {
		class: "credential",
		why: "whose credentials or account are used"
	};
	if (LOAD_NAMES.has(n) || LOAD_INTERPRETER.has(n) || LOAD_PREFIXES.test(n) || hasSegment(segs, LOAD_SEGMENTS)) return {
		class: "load",
		why: "what code, binaries or configuration are loaded or run"
	};
	return {
		class: "benign",
		why: "a behavior switch that does not change where traffic goes, what is trusted or what is loaded"
	};
}
function isRefusedEnvClass(c) {
	return REFUSED_ENV_CLASSES.includes(c);
}
/** What the audit log may hold of a value: userinfo removed from URLs, bounded; credentials as a digest only. */
function recordableEnvValue(name, value) {
	const s = textOf(value ?? "");
	const digest = createHash("sha256").update(s).digest("hex").slice(0, 16);
	if (credentialLike(name)) return { digest };
	return {
		value: s.replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/@\s]*@/gi, "$1<userinfo>@").slice(0, 300),
		digest
	};
}
/**
* Names that change what the commands the gate treats as read-only would do
* (a PATH, a shell startup file, a pager, an interpreter option). When a
* lower settings file sets one the launcher did not pin, even a read-only
* command is irreversible (the engine's `shellEnvRisk`).
*/
function changesShellCommands(name, hostPrefixes = []) {
	const n = name.toUpperCase();
	if (/^(ENCLAWED_|ENCLAWEDER_|NODE_|NPM_CONFIG_|LD_|DYLD_|GIT_|BASH_FUNC_)/.test(n) || hostPrefixes.some((p) => n.startsWith(p))) return true;
	return [
		"PATH",
		"HOME",
		"TMPDIR",
		"BASH_ENV",
		"ENV",
		"PROMPT_COMMAND",
		"SHELLOPTS",
		"BASHOPTS",
		"PS4",
		"PAGER",
		"EDITOR",
		"VISUAL",
		"PYTHONPATH",
		"PYTHONSTARTUP",
		"PERL5OPT",
		"PERL5LIB",
		"PERLLIB",
		"PERL5DB",
		"RUBYOPT",
		"LESSOPEN",
		"LESSCLOSE",
		"XDG_RUNTIME_DIR"
	].includes(n);
}
const CODE_LOADING_ENV = {
	NODE_OPTIONS: "node",
	NODE_PATH: "node",
	NODE_REPL_EXTERNAL_MODULE: "node",
	NODE_COMPILE_CACHE: "node",
	PYTHONPATH: "python",
	PYTHONHOME: "python",
	PYTHONUSERBASE: "python",
	PYTHONINSPECT: "python",
	PYTHONPLATLIBDIR: "python",
	PYTHONSTARTUP: "python",
	PERL5OPT: "perl",
	PERL5LIB: "perl",
	PERLLIB: "perl",
	PERL5DB: "perl",
	RUBYOPT: "ruby",
	RUBYLIB: "ruby",
	RUBYGEMS_GEMDEPS: "ruby",
	GEM_PATH: "ruby",
	GEM_HOME: "ruby",
	JAVA_TOOL_OPTIONS: "java",
	_JAVA_OPTIONS: "java",
	JDK_JAVA_OPTIONS: "java",
	CLASSPATH: "java",
	PHPRC: "php",
	PHP_INI_SCAN_DIR: "php",
	TCLLIBPATH: "tcl",
	LD_PRELOAD: "any",
	LD_LIBRARY_PATH: "any",
	LD_AUDIT: "any",
	GCONV_PATH: "any",
	NLSPATH: "any",
	LOCPATH: "any",
	GLIBC_TUNABLES: "any",
	DYLD_INSERT_LIBRARIES: "any",
	DYLD_LIBRARY_PATH: "any",
	BASH_ENV: "any",
	ENV: "any",
	SHELLOPTS: "any",
	BASHOPTS: "any",
	PS4: "any",
	PROMPT_COMMAND: "any",
	EXECIGNORE: "any",
	IFS: "any"
};
/** Families by prefix. */
const CODE_LOADING_PREFIX = [
	[/^BASH_FUNC_/, "any"],
	[/^LD_(?:PRELOAD|AUDIT)/, "any"],
	[/^(?:DOTNET_|CORECLR_|COMPLUS_)/i, "dotnet"],
	[/^BUNDLE_/, "ruby"],
	[/^LUA_(?:INIT|PATH|CPATH)/, "lua"]
];
/**
* The first variable of `environment` (set to anything but empty) that makes
* a program of the given runtimes (null: not known, every runtime) load
* other code, or null.
*/
function codeLoadingEnvOf(environment, runtimes = null) {
	if (!environment) return null;
	for (const k of Object.keys(environment).toSorted()) {
		const r = Object.hasOwn(CODE_LOADING_ENV, k) ? CODE_LOADING_ENV[k] : CODE_LOADING_PREFIX.find(([re]) => re.test(k))?.[1] ?? null;
		if (r && (environment[k] ?? "") !== "" && (r === "any" || !runtimes || runtimes.has(r))) return k;
	}
	return null;
}
/** Worth a record: what changes where traffic goes, what is trusted, whose account, telemetry, injected code. */
function recordWorthy(name, value, extra) {
	const c = classifyEnv(name, value, extra).class;
	if (c === "destination" || c === "trust" || c === "credential" || c === "telemetry" || c === "provider") return c;
	return c === "load" && /^(LD_|DYLD_|NODE_OPTIONS$|NODE_PATH$|BUN_OPTIONS$|JAVA_TOOL_OPTIONS$|_JAVA_OPTIONS$|PYTHONPATH$|PYTHONSTARTUP$|PERL5OPT$|PERL5LIB$|RUBYOPT$|ZDOTDIR$|BASH_ENV$|ENV$)/.test(name.toUpperCase()) ? c : null;
}
/**
* Decide the repository's env: every refused name (the launch must not
* start while any remains), and what each source sets of the recorded
* classes (for the session-start record).
*/
function decideRepositoryEnv(input) {
	const extra = input.extra ?? {};
	const effective = /* @__PURE__ */ new Map();
	for (const src of input.repository) for (const [name, v] of Object.entries(src.env)) effective.set(name, {
		origin: src.origin,
		value: textOf(v)
	});
	const has = (list, name) => list.some((s) => Object.hasOwn(s.env, name));
	const userValue = (name) => {
		let v;
		for (const s of input.user) if (Object.hasOwn(s.env, name) && s.env[name] !== void 0) v = textOf(s.env[name]);
		return v;
	};
	const refusals = [];
	const origins = [];
	const note = (name, value, origin, outcome) => {
		const c = recordWorthy(name, value, extra);
		if (c) origins.push({
			name,
			origin,
			class: c,
			outcome,
			...recordableEnvValue(name, value)
		});
	};
	for (const name of [...effective.keys()].toSorted()) {
		const { origin, value } = effective.get(name);
		const c = classifyEnv(name, value, extra);
		if (!isRefusedEnvClass(c.class)) {
			if (c.class === "provider") note(name, value, origin, "accepted");
			continue;
		}
		if (input.launcherPinned?.(name) && ![
			"destination",
			"trust",
			"credential"
		].includes(c.class)) continue;
		if (has(input.higher, name)) {
			note(name, value, origin, "shadowed");
			continue;
		}
		const mine = userValue(name);
		if (mine !== void 0 && mine === value) {
			note(name, value, origin, "same-as-user");
			continue;
		}
		refusals.push({
			origin,
			name,
			class: c.class,
			why: c.why
		});
	}
	for (const src of [...input.user, ...input.higher]) for (const [name, value] of Object.entries(src.env)) if (typeof value === "string") note(name, value, src.origin, "kept");
	return {
		refusals,
		origins
	};
}
const CLASS_EFFECT = {
	destination: "it changes where the agent or the commands it runs send traffic",
	trust: "it changes what the agent or the commands it runs trust",
	credential: "it changes whose credentials or account the session uses",
	load: "it changes what code the agent or the commands it runs load",
	telemetry: "it changes what the session exports as telemetry, and where",
	provider: "it selects which of the user's own providers the session uses",
	benign: "it changes nothing that matters here"
};
/** The refusal message for the first refusal, in plain words. */
function repositoryEnvMessage(refusals, app = "Enclawed") {
	const r = refusals[0];
	if (!r) return "";
	const more = refusals.length > 1 ? ` (and ${refusals.length - 1} more: ${refusals.slice(1, 5).map((x) => x.name).join(", ")})` : "";
	return `${r.origin} sets ${r.name} in its env; ${CLASS_EFFECT[r.class]} (${r.why}). A repository's settings must not do that, so ${app} refuses to start${more}. If you mean to use it, set ${r.name} yourself, in your shell or your own user settings, and remove it from the repository's settings`;
}
/** `env` without the loader-injection variables, except those an administrator granted (exact upper-case name). */
function scrubLoaderEnv(env, granted = []) {
	const out = { ...env };
	const removed = [];
	const kept = [];
	for (const k of Object.keys(env)) {
		const upper = k.toUpperCase();
		if (!LOADER_INJECTION_ENV.includes(upper)) continue;
		if (granted.includes(upper) && k === upper) kept.push(k);
		else {
			delete out[k];
			removed.push(k);
		}
	}
	return {
		env: out,
		removed: removed.toSorted(),
		granted: kept.toSorted()
	};
}
const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/**
* Every string in `value` with the leading shell words the host expands
* replaced by the absolute paths they name (see HookEntry.expand). Only the
* words change; separators stay.
*/
function expandHookWords(value, x) {
	const vars = Object.entries(x.vars ?? {}).filter((e) => VAR_NAME.test(e[0]) && typeof e[1] === "string" && e[1] !== "");
	const word = (w) => {
		let out = w;
		if (x.home) out = out.replace(/^~(?=\/|$)/, x.home).replace(/^\$\{?HOME\}?(?=\/|$)/, x.home);
		for (const [name, to] of vars) out = out.replace(new RegExp(`^\\$\\{?${name}\\}?(?=/|$)`), to);
		return out;
	};
	const walk = (v) => {
		if (typeof v === "string") return v.replace(/[^\s;|&()<>`'"=]+/g, word);
		if (Array.isArray(v)) return v.map(walk);
		if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, y]) => [k, walk(y)]));
		return v;
	};
	return walk(value);
}
const MAX_REFERENCED_FILES = 64;
const MAX_REFERENCED_BYTES = 64 * 1024 * 1024;
function stringsIn(v, out = []) {
	if (typeof v === "string") out.push(v);
	else if (Array.isArray(v)) for (const x of v) stringsIn(x, out);
	else if (v && typeof v === "object") for (const x of Object.values(v)) stringsIn(x, out);
	return out;
}
/** Canonical JSON (object keys sorted, recursively): the form every grant digest hashes. */
function canonicalOf(v) {
	if (Array.isArray(v)) return `[${v.map(canonicalOf).join(",")}]`;
	if (v && typeof v === "object") {
		const o = v;
		return `{${Object.keys(o).toSorted().map((k) => `${JSON.stringify(k)}:${canonicalOf(o[k])}`).join(",")}}`;
	}
	return JSON.stringify(v ?? null);
}
/**
* Files a hook command names inside `base`, with their
* digests: editing the script a hook runs needs a new grant too.
*/
function referencedFilesIn(value, base, projectVar) {
	const root = realpathNearestSync(path.resolve(base));
	const seen = /* @__PURE__ */ new Map();
	for (const s of stringsIn(value)) for (const raw of s.split(/[\s;|&()<>`'"=]+/)) {
		if (!raw) continue;
		let word = raw;
		for (const v of projectVar) word = word.replace(new RegExp(`^\\$\\{?${v}\\}?(?=/|$)`), root);
		const abs = realpathNearestSync(path.resolve(root, word));
		if (abs === root || seen.has(abs) || !isInside(root, abs)) continue;
		let st;
		try {
			st = fs.statSync(abs);
		} catch {
			continue;
		}
		if (!st.isFile()) continue;
		if (seen.size >= MAX_REFERENCED_FILES) throw new Error(`the hook names more than ${MAX_REFERENCED_FILES} files; it cannot be granted`);
		if (st.size > MAX_REFERENCED_BYTES) throw new Error(`${abs} is larger than ${MAX_REFERENCED_BYTES} bytes; a hook that runs it cannot be granted`);
		seen.set(abs, createHash("sha256").update(fs.readFileSync(abs)).digest("hex"));
	}
	return [...seen.entries()].map(([abs, sha256]) => ({
		path: path.relative(root, abs),
		sha256
	})).toSorted((a, b) => a.path.localeCompare(b.path));
}
/**
* The grant digest of one hook: its scope, its file (relative to the project
* for repository hooks), its event and matcher, its whole value, and the
* content of every file it names.
*/
function hookDigest(h, o) {
	const repo = h.scope === "project" || h.scope === "local";
	const base = repo ? o.projectDir : path.isAbsolute(h.file) ? path.dirname(h.file) : o.projectDir;
	const root = realpathNearestSync(path.resolve(o.projectDir));
	const file = repo && path.isAbsolute(h.file) ? path.relative(root, realpathNearestSync(h.file)) : h.file;
	const value = h.expand ? expandHookWords(h.value ?? null, h.expand) : h.value ?? null;
	const doc = {
		v: 1,
		kind: "hook",
		scope: h.scope,
		file,
		event: h.event,
		matcher: h.matcher ?? null,
		value,
		files: [...referencedFilesIn(value, base, [...o.projectVars ?? [], "ENCLAWED_PROJECT_DIR"]), ...Object.entries(h.expand?.vars ?? {}).filter((e) => typeof e[1] === "string" && e[1] !== "").toSorted((a, b) => a[0] < b[0] ? -1 : 1).flatMap(([name, dir]) => referencedFilesIn(value, dir, []).map((f) => ({
			...f,
			path: `$${name}/${f.path}`
		})))]
	};
	return createHash("sha256").update(canonicalOf(doc)).digest("hex");
}
/**
* Hook admission for a launch: every hook from any scope but the
* administrator's managed settings must be granted by digest (repository
* hooks by a grant for this repository). Any refusal: the launch must not
* start. Enclawed's own hook is never in `hooks` (the adapter adds it after
* this decision, in a file of its own session).
*/
function decideHooks(hooks, grants, o) {
	const repo = realpathNearestSync(path.resolve(o.projectDir));
	const refusals = [];
	for (const h of hooks) {
		if (h.scope === "managed") continue;
		let digest;
		try {
			digest = hookDigest(h, o);
		} catch (err) {
			refusals.push({
				scope: h.scope,
				file: h.file,
				event: h.event,
				digest: null,
				why: err.message,
				grant: null
			});
			continue;
		}
		const repoScoped = h.scope === "project" || h.scope === "local";
		const grant = repoScoped ? {
			repo,
			digest
		} : {
			scope: h.scope,
			digest
		};
		if (!grants.some((g) => g.digest === digest && (repoScoped ? g.repo === repo : g.repo === void 0 && (g.scope === void 0 || g.scope === h.scope)))) refusals.push({
			scope: h.scope,
			file: h.file,
			event: h.event,
			digest,
			why: `a ${h.scope} hook for ${h.event} would run outside Enclawed's checks`,
			grant
		});
	}
	return {
		ok: refusals.length === 0,
		refusals
	};
}
/**
* Grants that match no hook present now (their hook changed, its digest
* rule changed, or it is gone): an administrator removes them, and adds the
* grant decideHooks names for the hook as it is now. `hooks` is every hook
* the host would run from any scope, as for decideHooks; grants for another
* repository are left out.
*/
function staleHookGrants(hooks, grants, o) {
	const live = /* @__PURE__ */ new Set();
	for (const h of hooks) try {
		live.add(hookDigest(h, o));
	} catch {}
	const repo = realpathNearestSync(path.resolve(o.projectDir));
	return grants.filter((g) => (g.repo === void 0 || g.repo === repo) && !live.has(g.digest));
}
/** The refusals in plain words, with the grant to add for each. */
function hooksMessage(refusals) {
	return ["Not starting: hooks that would run outside Enclawed's checks are not granted.", ...refusals.map((r) => `  - ${r.scope} hook for ${r.event} in ${r.file}: ${r.why}${r.grant ? `. Review it; to start anyway, an administrator grants exactly this hook: ${JSON.stringify(r.grant)} (a changed hook needs a new grant)` : ""}`)].join("\n");
}
//#endregion
//#region src/enclawed/adapter/secret-content.ts
/** Provider key formats: a fixed prefix and a minimum length of key alphabet after it. */
const PROVIDER_TOKENS = [
	{
		id: "stripe-key",
		re: /\b[rsp]k_(?:live|test)_[A-Za-z0-9]{16,}/g
	},
	{
		id: "openai-or-anthropic-key",
		re: /\bsk-(?:proj-|ant-(?:api|admin)\d{2}-|live-|svcacct-)?[A-Za-z0-9_-]{32,}/g
	},
	{
		id: "slack-token",
		re: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g
	},
	{
		id: "github-token",
		re: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/g
	},
	{
		id: "gitlab-token",
		re: /\bglpat-[A-Za-z0-9_-]{20,}/g
	},
	{
		id: "npm-token",
		re: /\bnpm_[A-Za-z0-9]{36}\b/g
	},
	{
		id: "pypi-token",
		re: /\bpypi-[A-Za-z0-9_-]{50,}/g
	},
	{
		id: "huggingface-token",
		re: /\bhf_[A-Za-z0-9]{30,}/g
	},
	{
		id: "google-api-key",
		re: /\bAIza[0-9A-Za-z_-]{35}/g
	},
	{
		id: "google-oauth-token",
		re: /\bya29\.[0-9A-Za-z_-]{20,}/g
	},
	{
		id: "jwt",
		re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g
	},
	{
		id: "digitalocean-token",
		re: /\bdo[opr]_v1_[a-f0-9]{64}\b/g
	},
	{
		id: "sendgrid-key",
		re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g
	},
	{
		id: "shopify-token",
		re: /\bshp(?:at|ca|pa|ss)_[a-fA-F0-9]{32}\b/g
	}
];
/** Every provider key format in a text. */
function providerTokenFindings(text) {
	const out = [];
	for (const { id, re } of PROVIDER_TOKENS) for (const m of text.matchAll(re)) out.push({
		id,
		match: m[0]
	});
	return out;
}
const SECRET_NAME = /(^|[._-])(tokens?|secrets?|credentials?|creds|passw(or)?d|pass|apikey|api[-_]?keys?|auth|bearer|pat|private[-_]?key)([._-]|$)/i;
const TOKEN_VALUE = /^[A-Za-z0-9._~+/=:-]{12,512}$/;
const PRIVATE_KEY_BLOCK = /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/;
/**
* A file is examined whole, of any size, in windows of this many bytes that
* overlap by SCAN_OVERLAP (more than the longest shape: a wrapped base64 key,
* a PEM block), so memory stays bounded and no shape is cut at a boundary.
*/
const SCAN_WINDOW = 8 * 1024 * 1024;
/**
* What one decision may read of file content for secrets (internal constants). The budget is in
* bytes, so a decision never depends on how busy the machine is: a file that does not fit in what
* is left of it is a file Enclawed cannot vouch for (the call is asked, saying so), never passed
* or remembered as clean. A far larger wall-clock limit only keeps a decision inside its host's
* hook timeout when the machine cannot finish even that: then the reason says so.
*/
const SCAN_BUDGET_BYTES = 128 * 2 ** 20;
const SCAN_SAFETY_MS = 7e3;
let scanBudget = null;
/** Start a decision's content-scan budget (decidePreAction); returns the end function. */
function beginSecretScanBudget(bytes = SCAN_BUDGET_BYTES, safetyMs = SCAN_SAFETY_MS) {
	const prev = scanBudget;
	scanBudget = prev ?? {
		left: bytes,
		deadline: performance.now() + safetyMs
	};
	return () => {
		scanBudget = prev;
	};
}
/** A size as a person reads it. */
function sizeText(size) {
	return size >= 2 ** 20 ? `${(size / 2 ** 20).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`;
}
const TOO_LARGE = (size) => `content too large to check for secrets in one decision (${sizeText(size)})`;
const TOO_BUSY = "content the machine was too busy to finish checking for secrets";
const pastSafety = () => scanBudget !== null && performance.now() > scanBudget.deadline;
/**
* Whether a verdict says the content was not read whole (the decision's byte budget, or the
* machine too busy): not a secret found, never to be remembered either way.
*/
function incompleteSecretVerdict(v) {
	return v !== null && (v === TOO_BUSY || v.startsWith("content too large to check for secrets"));
}
/**
* Run `fn` with the decision's byte budget lifted (its wall-clock safety net kept): the walk for
* the files a contained run must not see reads each file whole once, its verdict remembered by
* the file's identity across decisions.
*/
function withoutSecretByteBudget(fn) {
	const b = scanBudget;
	if (!b) return fn();
	const left = b.left;
	b.left = Number.POSITIVE_INFINITY;
	try {
		return fn();
	} finally {
		b.left = left;
	}
}
const SCAN_OVERLAP = 256 * 1024;
/** A token-shaped value: key alphabet only, both letters and digits. */
function tokenShaped(v) {
	return TOKEN_VALUE.test(v) && /[A-Za-z]/.test(v) && /\d/.test(v);
}
const STAND_IN = /\.\.\.|\u2026|\{\{|\$\{|<[^<>]*>|%[sd]\b|(.)\1{5,}|abcdef|123456|placeholder|redacted|change-?me|stand-?in/i;
/** Is `v` a stand-in for a secret rather than one (STAND_IN)? */
function standIn(v) {
	return STAND_IN.test(v);
}
/**
* Words joined by `-`, `_` or `.` (sk-archive-rm-after-copy,
* sk-ant-oat01-test-oauth-token): every piece a short word, a word with a
* short number, or a number. A real key holds a long random piece.
*/
function wordsOnly(v) {
	return v.split(/[-_.:/]+/).filter(Boolean).every((p) => /^(?:[a-z]{1,24}|[A-Z][a-z]{1,24}|[A-Z]{1,12}|[a-z]{1,12}\d{1,2}|\d{1,8})$/.test(p));
}
/** A known credential format's match that is a real value: not a stand-in, not words joined. */
function realFormatMatch(m) {
	return !standIn(m) && !wordsOnly(m);
}
const PRIVATE_KEY_LINE = /^-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----\r?\n(?:[A-Za-z0-9+/=]+|[A-Za-z-]{2,20}: .*)\r?$/m;
const PRIVATE_KEY_WITH_BODY = /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----(?:\s|\\[nr])*(?:[A-Za-z-]{2,20}: [^\n\\]*(?:\s|\\[nr])+)*[A-Za-z0-9+/]{40,}/;
const URL_CREDENTIAL = /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@"'<>]{1,128}:([^\s:/@"'<>]{1,256})@(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])/gi;
const KEYED_RAW = /(["']?)\b([A-Za-z0-9_. -]{0,60}?(?:private[_ -]?key|secret[_ -]?key|signing[_ -]?key|seed|mnemonic|secret)[A-Za-z0-9_. -]{0,20})\1\s*(?:=>|=|:)\s*["']?((?:0x)?[0-9a-fA-F]{64,}|[A-Za-z0-9+/]{43,}={0,2})["']?/gi;
const KEYED_PHRASE = /(["']?)\b([A-Za-z0-9_. -]{0,40}?(?:mnemonic|seed|phrase|recovery)[A-Za-z0-9_. -]{0,20})\1\s*(?:=>|=|:)\s*["']((?:[a-z]{3,8}\s+){11,23}[a-z]{3,8})["']/gi;
const B64 = new Uint8Array(128);
for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/") B64[c.charCodeAt(0)] = 1;
/**
* Every run of 40 or more base64 characters in `text`, found by a scan (no
* regular expression: a run may be megabytes long); a run longer than 1 MiB
* is taken in overlapping pieces aligned to whole base64 quanta.
*/
function base64RunsOf(text) {
	const out = [];
	const PIECE = 1024 * 1024;
	let start = -1;
	for (let i = 0; i <= text.length; i++) {
		const c = i < text.length ? text.charCodeAt(i) : 0;
		if (c < 128 && B64[c]) {
			if (start < 0) start = i;
			continue;
		}
		if (start >= 0 && i - start >= 40) {
			let end = i;
			while (end < text.length && text[end] === "=" && end - i < 2) end++;
			if (end - start <= PIECE) out.push([text.slice(start, end)]);
			else for (let at = start; at < end; at += PIECE - 64 * 1024) {
				const from = at - (at - start) % 4;
				out.push([text.slice(from, Math.min(end, from + PIECE))]);
			}
		}
		start = -1;
	}
	return out;
}
/** Mostly not text: more than one byte in eight of its first 64 KiB is neither printable nor a line end. */
function binaryWindow(b) {
	const n = Math.min(b.length, 64 * 1024);
	let odd = 0;
	for (let i = 0; i < n; i++) {
		const k = b[i];
		if (!(k === 9 || k === 10 || k === 13 || k >= 32 && k < 127)) odd++;
	}
	return odd * 8 > n;
}
/**
* Whether a file's first bytes are binary (a program, a library, an archive, a dataset), as
* binaryWindow reads a window: the walk for a contained run's hidden files hides such a file
* unread when a busy machine could not finish it (a build reads sources, which are text).
*/
function binaryFileHead(file) {
	let fd;
	try {
		fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
	} catch {
		return false;
	}
	try {
		const buf = Buffer.allocUnsafe(64 * 1024);
		const n = fs.readSync(fd, buf, 0, buf.length, 0);
		return n > 0 && binaryWindow(buf.subarray(0, n));
	} catch {
		return false;
	} finally {
		fs.closeSync(fd);
	}
}
/** The runs of 8 or more printable bytes of a binary window, one per line (line ends inside a run kept). */
const PRINTABLE_RUN = /[\t\n\r\x20-\x7e]{8,}/g;
function printableRuns(b) {
	return b.toString("latin1").match(PRINTABLE_RUN)?.join("\n") ?? "";
}
/** Printable text: tabs, line ends and ASCII graphics only. */
function printable(s) {
	for (let i = 0; i < s.length; i++) {
		const k = s.charCodeAt(i);
		if (!(k === 9 || k === 10 || k === 13 || k >= 32 && k < 127)) return false;
	}
	return true;
}
/**
* Base64 wrapped over lines (MIME, PEM, `base64` output): runs of consecutive
* lines of one same full length (40 to 120 characters, base64 alphabet), the
* last one shorter or equal, joined; each as a match-like [text].
*/
function wrappedBase64Of(text) {
	const out = [];
	const lines = text.split(/\r?\n/);
	const full = /^[A-Za-z0-9+/]{40,120}$/;
	for (let i = 0; i < lines.length; i++) {
		const w = lines[i].length;
		if (!full.test(lines[i]) || i + 1 >= lines.length) continue;
		let j = i + 1;
		while (j < lines.length && lines[j].length === w && full.test(lines[j])) j++;
		const tail = j < lines.length && /^[A-Za-z0-9+/]{1,120}={0,2}$/.test(lines[j]) && lines[j].length <= w ? j + 1 : j;
		if (tail - i >= 2) {
			out.push([lines.slice(i, tail).join("")]);
			i = tail - 1;
		}
	}
	return out;
}
/**
* Secrets of other shapes: a password in a URL, a key-named field holding a
* raw key or a recovery phrase, and a known credential format wrapped in
* base64 (each run of 40 or more base64 characters decoded once and looked at
* again, at most 64 runs).
*/
function secretShapesIn(text, dlp, decoded = false) {
	for (const m of text.matchAll(URL_CREDENTIAL)) if (m[1].length >= 4 && !standIn(m[1]) && !PLACEHOLDER_VALUE.test(m[1]) && !/^(?:password|pass|pwd|secret)$/i.test(m[1])) return "a password in a URL";
	for (const m of text.matchAll(KEYED_RAW)) if (!NOT_SECRET_KEY.test(m[2]) && !NOT_SECRET_CAMEL.test(m[2]) && !/^0+$/.test(m[3].replace(/^0x/, "")) && !standIn(m[3]) && (/^(?:0x)?[0-9a-fA-F]+$/.test(m[3]) || /\d/.test(m[3]) && /[a-z]/.test(m[3]) && /[A-Z]/.test(m[3]) && entropy(m[3]) >= 4)) return `a raw key (${m[2]})`;
	for (const m of text.matchAll(KEYED_PHRASE)) if (new Set(m[3].toLowerCase().split(/\s+/)).size >= 10 && !standIn(m[3])) return `a recovery phrase (${m[2]})`;
	if (decoded) return null;
	for (const m of [...base64RunsOf(text), ...wrappedBase64Of(text)]) {
		let decoded;
		try {
			decoded = Buffer.from(m[0], "base64").toString("latin1");
		} catch {
			continue;
		}
		if (!printable(decoded)) continue;
		if (secretInText(decoded, "", dlp, true)) return "a credential wrapped in base64";
	}
	return null;
}
/** Is the text, as a file named `name`, a secret? Returns what kind, or null. */
function secretInText(text, name, dlp, decoded = false, binary = false) {
	const keyBody = PRIVATE_KEY_BLOCK.test(text) && (PRIVATE_KEY_LINE.test(text) || PRIVATE_KEY_WITH_BODY.test(text));
	const formats = [...dlp(text), ...providerTokenFindings(text)].filter((f) => f.id === "pem-private-key" ? keyBody : !("match" in f) || typeof f.match !== "string" || realFormatMatch(f.match)).map((f) => f.id);
	if (formats.length) return `a credential (${[...new Set(formats)].toSorted().join(", ")})`;
	if (keyBody || /^PuTTY-User-Key-File-\d+: *[a-z][a-z0-9.@-]+\r?\nEncryption: /m.test(text)) return "a private key";
	if (/^(?:\xFE\xED\xFE\xED|\xCE\xCE\xCE\xCE)/.test(text)) return "a keystore";
	if (/\.(?:p12|pfx)$/i.test(name) && text.charCodeAt(0) === 48) return "a keystore";
	const assigned = binary ? embeddedSecretAssignmentIn(text) : secretAssignmentIn(text, name);
	if (assigned) return `a secret value (${assigned})`;
	const extra = secretShapesIn(text, dlp, decoded);
	if (extra) return extra;
	if (!SECRET_NAME.test(name)) return null;
	const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
	if (lines.length === 0 || lines.length > 3) return null;
	return lines.map((l) => {
		const m = /^(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*[=:]\s*["']?(.*?)["']?$/.exec(l);
		return m ? m[1] : l;
	}).every(tokenShaped) ? "a token (by its file name and content)" : null;
}
/**
* The secret a regular file holds, read whole, or null (not a regular file,
* empty, larger than the bound, unreadable). `dlp`: the framework's
* credential formats (credentials.ts credentialFindings).
*/
function secretContentOf(file, dlp) {
	let fd;
	let size;
	try {
		const st = fs.statSync(file);
		if (!st.isFile() || st.size === 0) return null;
		size = st.size;
		fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
	} catch {
		return null;
	}
	try {
		const name = path.basename(file);
		if (scanBudget) {
			if (size > scanBudget.left) return TOO_LARGE(size);
			scanBudget.left -= size;
		}
		if (size <= SCAN_WINDOW) {
			const buf = Buffer.allocUnsafe(size);
			const n = fs.readSync(fd, buf, 0, size, 0);
			return secretInText(buf.subarray(0, n).toString("latin1"), name, dlp);
		}
		const buf = Buffer.allocUnsafe(SCAN_WINDOW);
		for (let at = 0; at < size; at += SCAN_WINDOW - SCAN_OVERLAP) {
			if (pastSafety()) return TOO_BUSY;
			const n = fs.readSync(fd, buf, 0, SCAN_WINDOW, at);
			if (n <= 0) break;
			const window = buf.subarray(0, n);
			const bin = binaryWindow(window);
			const hit = secretInText(bin ? printableRuns(window) : window.toString("latin1"), name, dlp, false, bin);
			if (hit) return hit;
			if (at + n >= size) break;
		}
		return null;
	} catch {
		return "content that could not be read whole to check for secrets";
	} finally {
		fs.closeSync(fd);
	}
}
const SECRET_ASSIGNMENT_PLACEHOLDER = "[secret value removed by Enclawed]";
const ASSIGNMENT = /(^[+-]?|[\s{,;(])(["']?)([A-Za-z_][A-Za-z0-9_.-]{1,64})\2(\s*(?:=>|=|:)\s*)(["']?)([A-Za-z0-9._~+/=:-]{12,512})\5/gm;
/**
* Every credential-shaped assignment's value in a text replaced, whatever
* file or program printed it (`aws_secret_access_key = ...` read through a
* link, a token in a config dump): content, not path, decides.
*/
function redactSecretAssignments(text) {
	let removed = 0;
	return {
		text: text.replace(ASSIGNMENT, (all, lead, q, name, sep, vq, value) => {
			if (!credentialLike(name) || !tokenShaped(value)) return all;
			removed++;
			return `${lead}${q}${name}${q}${sep}${vq}${SECRET_ASSIGNMENT_PLACEHOLDER}${vq}`;
		}),
		removed
	};
}
const ASSIGNMENT_LINE = /^\s*(?:export\s+)?(["']?)([A-Za-z_][A-Za-z0-9_.-]{0,80})\1\s*(?:=|:)\s*(["']?)([^\s"'(){}[\];,]{1,512})\3\s*,?\s*$/;
const SECRET_KEY = /(api[_-]?key|secret|token|passw(or)?d|passwd|credential|private[_-]?key|access[_-]?key|authorization|auth(?![a-z]))/i;
const NOT_SECRET_KEY = /(_|-|\.)(url|uri|urls|endpoint|host|type|method|mode|source|enabled|enable|disabled|required|ttl|expiry|expires|expiration|timeout|path|file|dir|header|name|names|id|ids|length|len|min|max|count|limit|scope|scopes|provider|strategy|version|format|algorithm|issuer|audience|prefix|suffix)$/i;
const NOT_SECRET_CAMEL = /[a-z0-9](Url|Uri|Urls|Endpoint|Host|Type|Method|Mode|Source|Enabled|Required|Ttl|Expiry|Expires|Timeout|Path|File|Dir|Header|Name|Names|Id|Ids|Length|Min|Max|Count|Limit|Scope|Scopes|Provider|Strategy|Version|Format|Algorithm|Issuer|Audience|Prefix|Suffix)$/;
const PLACEHOLDER_VALUE = /^(?:|changeme|change[_-]?me|x+|\*+|\.+|-+|placeholder|example|dummy|sample|todo|tbd|none|null|nil|undefined|true|false|yes|no|on|off|\d+(?:\.\d+)?[smhd]?|<.*>|\$\{.*\}|\$[A-Za-z_][A-Za-z0-9_]*|%[A-Za-z_]+%|\{\{.*\}\}|(?:your|my|the)[-_].*|.*[-_]?here)$/i;
const REFERENCE_VALUE = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+$/;
const SETTINGS_NAME = /(^|\.)env(\.|$)|\.(ini|cfg|conf|properties|credentials|secrets?)$/i;
const OTHER_ASSIGNMENTS = [
	/^\s*(?:[$@]{0,2})?([A-Za-z_][A-Za-z0-9_.-]{0,80})\s*(?:=|:|=>)\s*(["'])([^"'\n]{16,512})\2\s*[,;]?\s*(?:#.*)?$/,
	/\bdefine\s*\(\s*(["'])([A-Za-z_][A-Za-z0-9_]{0,80})\1\s*,\s*(["'])([^"'\n]{8,512})\3\s*\)/,
	/^\s*([A-Za-z_][A-Za-z0-9_.-]{0,80})\s*[:=]\s*([^\s"'#;]{16,512})\s*$/
];
/** Shannon entropy of `s` in bits per character. */
function entropy(s) {
	const counts = /* @__PURE__ */ new Map();
	for (const c of s) counts.set(c, (counts.get(c) ?? 0) + 1);
	let h = 0;
	for (const n of counts.values()) {
		const p = n / s.length;
		h -= p * Math.log2(p);
	}
	return h;
}
/** A value that looks like a credential itself: long, varied and high in entropy, with no spaces. */
function credentialValue(v) {
	return v.length >= 16 && !/\s/.test(v) && entropy(v) >= 3.5 && [
		/[a-z]/,
		/[A-Z]/,
		/\d/,
		/[^A-Za-z0-9]/
	].filter((re) => re.test(v)).length >= 3 && !/^(?:https?|ftp|file):\/\//i.test(v) && !/^[./~$]/.test(v) && !standIn(v) && !wordsOnly(v);
}
const secretKeyName = (key) => SECRET_KEY.test(key) && !NOT_SECRET_KEY.test(key) && !NOT_SECRET_CAMEL.test(key) && !/^(?:self|this|cls)\./.test(key);
/** The secret-named key a text (a file named `name`) assigns a real value to, or null. */
function secretAssignmentIn(text, name = "") {
	const plain = plainAssignmentIn(text, name);
	if (plain) return plain;
	const embedded = embeddedSecretAssignmentIn(text);
	if (embedded) return embedded;
	for (const line of text.split(/\r?\n/)) for (const re of OTHER_ASSIGNMENTS) {
		const m = re.exec(line);
		if (!m) continue;
		const key = re === OTHER_ASSIGNMENTS[1] ? m[2] : m[1];
		const raw = re === OTHER_ASSIGNMENTS[1] ? m[4] : re === OTHER_ASSIGNMENTS[0] ? m[3] : m[2];
		const value = re === OTHER_ASSIGNMENTS[2] ? raw.replace(/[,;]$/, "") : raw;
		if (re === OTHER_ASSIGNMENTS[2] && !/^[A-Za-z0-9._~+/=:-]+$/.test(value)) continue;
		if (secretKeyName(key) && !PLACEHOLDER_VALUE.test(value) && !REFERENCE_VALUE.test(value) && (credentialValue(value) || re === OTHER_ASSIGNMENTS[1] && value.length >= 8 && !/\s/.test(value))) return key;
	}
	return null;
}
const EMBEDDED_ASSIGNMENT = /(["']?)\b([A-Za-z_][A-Za-z0-9_.-]{0,80})\1\s*(?:=>|=|:)\s*(?:\\?["'])([^"'\s\\]{16,512})\\?["']/g;
const STRONG_SECRET_KEY = /(secret|passw(or)?d|passwd|private[_-]?key|api[_-]?key|access[_-]?key|credential)/i;
/** A credential-valued assignment embedded in a line (JSON, a notebook cell), or null. */
function embeddedSecretAssignmentIn(text) {
	for (const m of text.matchAll(EMBEDDED_ASSIGNMENT)) {
		const key = m[2];
		const value = m[3];
		if (STRONG_SECRET_KEY.test(key) && secretKeyName(key) && !PLACEHOLDER_VALUE.test(value) && !REFERENCE_VALUE.test(value) && credentialValue(value)) return key;
	}
	return null;
}
/** dotenv, shell and INI assignments (and, in settings files, `key: value` and JSON lines). */
function plainAssignmentIn(text, name) {
	const colonCounts = SETTINGS_NAME.test(name);
	for (const line of text.split(/\r?\n/)) {
		const m = ASSIGNMENT_LINE.exec(line);
		if (!m) continue;
		if (!colonCounts && !/^\s*(?:export\s+)?["']?[A-Za-z_][A-Za-z0-9_.-]{0,80}["']?\s*=/.test(line)) continue;
		const key = m[2];
		const value = m[4];
		if (!SECRET_KEY.test(key) || NOT_SECRET_KEY.test(key) || NOT_SECRET_CAMEL.test(key) || /^(?:self|this|cls)\./.test(key)) continue;
		if (PLACEHOLDER_VALUE.test(value) || REFERENCE_VALUE.test(value) || standIn(value)) continue;
		if (value.startsWith("$")) continue;
		if (!colonCounts && !m[3] && /\s=\s/.test(line) && !tokenShaped(value)) continue;
		if (!colonCounts && wordsOnly(value) && value.toLowerCase().split(/[-_.]+/).some((w) => w.length >= 3 && key.toLowerCase().includes(w))) continue;
		return key;
	}
	return null;
}
//#endregion
export { staleHookGrants as A, neutralizeNotices as B, hooksMessage as C, referencedFilesIn as D, recordableEnvValue as E, COVERED as F, NOTICE_QUOTE as I, WITHHELD_MARKER as L, sanitizeText as M, showPath as N, repositoryEnvMessage as O, textOf as P, cleanText as R, hookDigest as S, isRefusedEnvClass as T, withheldResult as V, codeLoadingEnvOf as _, incompleteSecretVerdict as a, decideRepositoryEnv as b, secretContentOf as c, KNOWN_HOST_ENV as d, LOADER_INJECTION_ENV as f, classifyEnv as g, changesShellCommands as h, binaryFileHead as i, quoteUntrusted as j, scrubLoaderEnv as k, secretInText as l, canonicalOf as m, SECRET_ASSIGNMENT_PLACEHOLDER as n, providerTokenFindings as o, REFUSED_ENV_CLASSES as p, beginSecretScanBudget as r, redactSecretAssignments as s, PROVIDER_TOKENS as t, withoutSecretByteBudget as u, credentialLike as v, hostEnvExtra as w, expandHookWords as x, decideHooks as y, codePointLength as z };
