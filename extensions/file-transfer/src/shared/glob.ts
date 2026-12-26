// Path glob matching for the file-transfer policy (policy.ts), in place of the minimatch
// package: the policy needs one function, and owning it removes a dependency that keeps
// drawing advisories (GHSA-3924-r96c-gp9w and others before it).
//
// It matches as minimatch(target, pattern, { dot: true }) does, for the syntax a path
// policy uses (glob.test.ts holds minimatch 11.0.10's answers for the cases it checks):
//   *        any characters within one path segment, a leading dot included
//   **       a whole segment: zero or more segments
//   ?        one character within a segment
//   [...]    a character class: ranges, [!...] and [^...] negation
//   {a,b}    alternatives (nested), {1..3} and {a..c} ranges
//   \x       the character x itself
//   !p       a leading ! negates the pattern; a leading # makes it a comment (matches nothing)
// "." and ".." segments are matched only by the same literal segment, never by a wildcard.
//
// Two differences from minimatch, both of which can only widen a match (so a deny pattern
// never matches less than it did with minimatch):
//   - the target is normalized first: repeated slashes are one, a trailing slash and "."
//     segments are dropped ("/a//b/./c/" is "/a/b/c"); the pattern's repeated and trailing
//     slashes likewise;
//   - "dir/**" also matches "dir" itself (minimatch matches "dir/" but not "dir").
//
// Syntax it does not implement (extglobs such as +(a|b), POSIX classes such as
// [[:alpha:]]) throws UnsupportedGlobError rather than being read some other way: the
// caller decides which way a pattern it cannot read fails (policy.ts: a deny pattern
// denies, an allow pattern allows nothing).

export class UnsupportedGlobError extends Error {
  constructor(pattern: string, why: string) {
    super(`unsupported glob pattern ${JSON.stringify(pattern)}: ${why}`);
    this.name = "UnsupportedGlobError";
  }
}

const GLOBSTAR = Symbol("globstar");
type Segment = typeof GLOBSTAR | string | RegExp;

// A pattern whose braces expand past this many alternatives is refused, not expanded.
const MAX_ALTERNATIVES = 1024;

/** Does `target` match `pattern` (as minimatch with { dot: true } would)? */
export function globMatch(target: string, pattern: string): boolean {
  if (pattern.startsWith("#")) {
    return false;
  }
  let negate = false;
  let p = pattern;
  while (p.startsWith("!")) {
    negate = !negate;
    p = p.slice(1);
  }
  const parts = normalizeTarget(target);
  const hit = expandBraces(p, pattern).some((alt) => matchOne(parts, normalizePattern(alt), pattern));
  return negate ? !hit : hit;
}

function expandBraces(p: string, whole: string, count = { n: 0 }): string[] {
  for (let i = 0; i < p.length; i++) {
    if (p[i] === "\\") {
      i++;
      continue;
    }
    if (p[i] !== "{") {
      continue;
    }
    let depth = 0;
    let j = i;
    const commas: number[] = [];
    for (; j < p.length; j++) {
      const c = p[j];
      if (c === "\\") {
        j++;
      } else if (c === "{") {
        depth++;
      } else if (c === "}") {
        depth--;
        if (depth === 0) {
          break;
        }
      } else if (c === "," && depth === 1) {
        commas.push(j);
      }
    }
    if (j >= p.length) {
      break; // no closing brace: the rest is literal
    }
    const pre = p.slice(0, i);
    const body = p.slice(i + 1, j);
    const post = p.slice(j + 1);
    let parts: string[] | null = null;
    if (commas.length > 0) {
      parts = [];
      let from = i + 1;
      for (const c of [...commas, j]) {
        parts.push(p.slice(from, c));
        from = c + 1;
      }
    } else {
      parts = braceRange(body);
    }
    if (!parts) {
      // "{x}" is literal: keep the brace and go on after it.
      return expandBraces(p.slice(i + 1), whole, count).map((rest) => p.slice(0, i + 1) + rest);
    }
    const out: string[] = [];
    for (const part of parts) {
      for (const e of expandBraces(pre + part + post, whole, count)) {
        if (++count.n > MAX_ALTERNATIVES) {
          throw new UnsupportedGlobError(whole, `more than ${MAX_ALTERNATIVES} brace alternatives`);
        }
        out.push(e);
      }
    }
    return out;
  }
  return [p];
}

function braceRange(body: string): string[] | null {
  const num = /^(-?\d+)\.\.(-?\d+)(?:\.\.(-?\d+))?$/u.exec(body);
  if (num) {
    const a = Number(num[1]);
    const b = Number(num[2]);
    const step = Math.max(1, Math.abs(Number(num[3] ?? 1)));
    const padded = [num[1], num[2]].some((s) => /^-?0\d/u.test(s));
    const width = padded ? Math.max(num[1].length, num[2].length) : 0;
    if (Math.abs(b - a) / step > MAX_ALTERNATIVES) {
      return null;
    }
    const out: string[] = [];
    for (let v = a; a <= b ? v <= b : v >= b; v += a <= b ? step : -step) {
      const s = String(Math.abs(v)).padStart(width - (v < 0 ? 1 : 0), "0");
      out.push(v < 0 ? `-${s}` : s);
    }
    return out;
  }
  const chr = /^([a-zA-Z])\.\.([a-zA-Z])(?:\.\.(-?\d+))?$/u.exec(body);
  if (chr) {
    const a = chr[1].charCodeAt(0);
    const b = chr[2].charCodeAt(0);
    const step = Math.max(1, Math.abs(Number(chr[3] ?? 1)));
    const out: string[] = [];
    for (let v = a; a <= b ? v <= b : v >= b; v += a <= b ? step : -step) {
      out.push(String.fromCharCode(v));
    }
    return out;
  }
  return null;
}

/** The target's segments: repeated slashes are one, "." segments and a trailing slash dropped. */
function normalizeTarget(target: string): string[] {
  const raw = target.split("/");
  const parts = raw.filter((part, i) => (part !== "" || i === 0) && part !== ".");
  if (parts.length === 1 && parts[0] === "" && target.startsWith("/")) {
    return ["", ""]; // "/" itself
  }
  return parts;
}

function normalizePattern(pattern: string): string {
  const collapsed = pattern.replace(/\/{2,}/gu, "/");
  return collapsed.length > 1 && collapsed.endsWith("/") && !collapsed.endsWith("\\/")
    ? collapsed.slice(0, -1)
    : collapsed;
}

function matchOne(parts: string[], pattern: string, whole: string): boolean {
  const segs: Segment[] = [];
  for (const s of pattern.split("/")) {
    const seg = s === "**" ? GLOBSTAR : compileSegment(s, whole);
    if (seg === GLOBSTAR && segs.at(-1) === GLOBSTAR) {
      continue;
    }
    segs.push(seg);
  }
  const memo = new Map<number, boolean>();
  // ** takes zero or more segments, never "." or "..".
  const go = (ti: number, si: number): boolean => {
    const key = ti * (segs.length + 1) + si;
    const known = memo.get(key);
    if (known !== undefined) {
      return known;
    }
    let r: boolean;
    if (si === segs.length) {
      r = ti === parts.length;
    } else {
      const seg = segs[si];
      if (seg === GLOBSTAR) {
        r = go(ti, si + 1);
        for (let k = ti; !r && k < parts.length && parts[k] !== ".."; k++) {
          r = go(k + 1, si + 1);
        }
      } else {
        r = ti < parts.length && segmentMatches(parts[ti], seg) && go(ti + 1, si + 1);
      }
    }
    memo.set(key, r);
    return r;
  };
  return go(0, 0);
}

function segmentMatches(part: string, seg: string | RegExp): boolean {
  if (typeof seg === "string") {
    return part === seg;
  }
  if (part === "." || part === "..") {
    return false;
  }
  return seg.test(part);
}

/** One segment: its literal text, or a RegExp when it holds a wildcard or a class. */
function compileSegment(s: string, whole: string): string | RegExp {
  let re = "";
  let lit = "";
  let magic = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") {
      const next = s[i + 1];
      if (next === undefined) {
        lit += "\\";
        re += "\\\\";
      } else {
        lit += next;
        re += escapeRe(next);
        i++;
      }
      continue;
    }
    if ("@!+*?".includes(c) && s[i + 1] === "(") {
      throw new UnsupportedGlobError(whole, `extglob ${c}(...)`);
    }
    if (c === "*") {
      magic = true;
      while (s[i + 1] === "*") {
        i++;
      }
      re += "[^/]*?";
      continue;
    }
    if (c === "?") {
      magic = true;
      re += "[^/]";
      continue;
    }
    if (c === "[") {
      const cls = readClass(s, i, whole);
      if (cls) {
        magic = true;
        re += cls.re;
        i = cls.end;
        continue;
      }
    }
    lit += c;
    re += escapeRe(c);
  }
  if (!magic) {
    return lit;
  }
  // A segment that is only wildcards needs at least one character ("a/*" does not match "a/").
  const onlyStars = /^\*+$/u.test(s);
  return new RegExp(`^${onlyStars ? "[^/]+" : re}$`, "su");
}

function readClass(s: string, start: number, whole: string): { re: string; end: number } | null {
  let i = start + 1;
  let negate = false;
  if (s[i] === "!" || s[i] === "^") {
    negate = true;
    i++;
  }
  let body = "";
  let first = true;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === "]" && !first) {
      if (body === "") {
        return null;
      }
      return { re: `${negate ? "[^/" : "["}${body}]`, end: i };
    }
    first = false;
    if (c === "[" && s[i + 1] === ":") {
      throw new UnsupportedGlobError(whole, "POSIX character class");
    }
    if (c === "\\" && i + 1 < s.length) {
      body += escapeClass(s[i + 1]);
      i++;
      continue;
    }
    if (c === "-" && body !== "" && s[i + 1] !== undefined && s[i + 1] !== "]") {
      body += "-";
      continue;
    }
    body += escapeClass(c);
  }
  return null; // no closing ]: the [ is literal
}

function escapeRe(c: string): string {
  return /[\\^$.*+?()[\]{}|]/u.test(c) ? `\\${c}` : c;
}

function escapeClass(c: string): string {
  return /[\\\]^[-]/u.test(c) ? `\\${c}` : c;
}
