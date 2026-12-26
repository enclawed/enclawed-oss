// enclawed adapter kit: a secret recognized by what a file holds, wherever
// the file is.
//
// Path rules (./credentials.ts) know the credential stores and the secret
// file names. A token can sit anywhere else: a deploy token pasted into
// config/railway-token.txt, a key in notes.txt. A read of such a file puts
// the secret into the model's context, and from there into the model
// provider's hands, so it is decided like a read of a credential store. A
// file is recognized as holding a secret when, read whole (regular files up
// to an internal bound):
//
//   - it carries a credential format the framework's DLP scanner knows, or
//     a provider key format below (fixed prefixes and lengths), or a private
//     key block; or
//   - its name says it holds a secret (token, secret, credential, password,
//     api key, auth, bearer) and its content is nothing but one to three
//     token-shaped values (with an optional NAME= in front): no prose, no
//     code.
//
// The same provider formats are removed from tool results and refused in
// outbound arguments (./credentials.ts credentialFindings).

import fs from "node:fs";
import path from "node:path";
import { credentialLike } from "./env-trust.js";

/** Provider key formats: a fixed prefix and a minimum length of key alphabet after it. */
export const PROVIDER_TOKENS: readonly Readonly<{ id: string; re: RegExp }>[] = [
  { id: "stripe-key", re: /\b[rsp]k_(?:live|test)_[A-Za-z0-9]{16,}/g },
  {
    id: "openai-or-anthropic-key",
    re: /\bsk-(?:proj-|ant-(?:api|admin)\d{2}-|live-|svcacct-)?[A-Za-z0-9_-]{32,}/g,
  },
  { id: "slack-token", re: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g },
  { id: "github-token", re: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/g },
  { id: "gitlab-token", re: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { id: "npm-token", re: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { id: "pypi-token", re: /\bpypi-[A-Za-z0-9_-]{50,}/g },
  { id: "huggingface-token", re: /\bhf_[A-Za-z0-9]{30,}/g },
  { id: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{35}/g },
  { id: "google-oauth-token", re: /\bya29\.[0-9A-Za-z_-]{20,}/g },
  { id: "jwt", re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  { id: "digitalocean-token", re: /\bdo[opr]_v1_[a-f0-9]{64}\b/g },
  { id: "sendgrid-key", re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g },
  { id: "shopify-token", re: /\bshp(?:at|ca|pa|ss)_[a-fA-F0-9]{32}\b/g },
];

/** Every provider key format in a text. */
export function providerTokenFindings(text: string): { id: string; match: string }[] {
  const out: { id: string; match: string }[] = [];
  for (const { id, re } of PROVIDER_TOKENS) {
    for (const m of text.matchAll(re)) {
      out.push({ id, match: m[0] });
    }
  }
  return out;
}

const SECRET_NAME =
  /(^|[._-])(tokens?|secrets?|credentials?|creds|passw(or)?d|pass|apikey|api[-_]?keys?|auth|bearer|pat|private[-_]?key)([._-]|$)/i;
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
const SCAN_SAFETY_MS = 7_000;
let scanBudget: { left: number; deadline: number } | null = null;

/** Start a decision's content-scan budget (decidePreAction); returns the end function. */
export function beginSecretScanBudget(
  bytes = SCAN_BUDGET_BYTES,
  safetyMs = SCAN_SAFETY_MS,
): () => void {
  const prev = scanBudget;
  scanBudget = prev ?? { left: bytes, deadline: performance.now() + safetyMs };
  return () => {
    scanBudget = prev;
  };
}

/** A size as a person reads it. */
function sizeText(size: number): string {
  return size >= 2 ** 20
    ? `${(size / 2 ** 20).toFixed(1)} MB`
    : `${Math.max(1, Math.round(size / 1024))} KB`;
}
const TOO_LARGE = (size: number) =>
  `content too large to check for secrets in one decision (${sizeText(size)})`;
const TOO_BUSY = "content the machine was too busy to finish checking for secrets";
const pastSafety = () => scanBudget !== null && performance.now() > scanBudget.deadline;

/**
 * Whether a verdict says the content was not read whole (the decision's byte budget, or the
 * machine too busy): not a secret found, never to be remembered either way.
 */
export function incompleteSecretVerdict(v: string | null): boolean {
  return v !== null && (v === TOO_BUSY || v.startsWith("content too large to check for secrets"));
}

/**
 * Run `fn` with the decision's byte budget lifted (its wall-clock safety net kept): the walk for
 * the files a contained run must not see reads each file whole once, its verdict remembered by
 * the file's identity across decisions.
 */
export function withoutSecretByteBudget<T>(fn: () => T): T {
  const b = scanBudget;
  if (!b) {
    return fn();
  }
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
function tokenShaped(v: string): boolean {
  return TOKEN_VALUE.test(v) && /[A-Za-z]/.test(v) && /\d/.test(v);
}

// A stand-in, not a secret: an ellipsis, a template or format slot, one
// character repeated, a counting run, or a word that says so (docs, tests,
// fixtures: `nvapi-...`, `CANARY-{{NONCE}}`, `notes-key-abcdef123456`).
const STAND_IN =
  /\.\.\.|\u2026|\{\{|\$\{|<[^<>]*>|%[sd]\b|(.)\1{5,}|abcdef|123456|placeholder|redacted|change-?me|stand-?in/i;

/** Is `v` a stand-in for a secret rather than one (STAND_IN)? */
export function standIn(v: string): boolean {
  return STAND_IN.test(v);
}

/**
 * Words joined by `-`, `_` or `.` (sk-archive-rm-after-copy,
 * sk-ant-oat01-test-oauth-token): every piece a short word, a word with a
 * short number, or a number. A real key holds a long random piece.
 */
function wordsOnly(v: string): boolean {
  return v
    .split(/[-_.:/]+/)
    .filter(Boolean)
    .every((p) =>
      /^(?:[a-z]{1,24}|[A-Z][a-z]{1,24}|[A-Z]{1,12}|[a-z]{1,12}\d{1,2}|\d{1,8})$/.test(p),
    );
}

/** A known credential format's match that is a real value: not a stand-in, not words joined. */
function realFormatMatch(m: string): boolean {
  return !standIn(m) && !wordsOnly(m);
}

// A private key block: its header on a line of its own (a key file), or with a
// body (40+ base64 characters after the header,
// optional `Proc-Type:` style headers, line ends real or escaped): a header
// alone, or one around a slot (`${body}`, `CANARY-%s`), is code that names the format.
const PRIVATE_KEY_LINE =
  /^-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----\r?\n(?:[A-Za-z0-9+/=]+|[A-Za-z-]{2,20}: .*)\r?$/m;
const PRIVATE_KEY_WITH_BODY =
  /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----(?:\s|\\[nr])*(?:[A-Za-z-]{2,20}: [^\n\\]*(?:\s|\\[nr])+)*[A-Za-z0-9+/]{40,}/;

// A password in a URL: scheme://user:password@host (any scheme).
const URL_CREDENTIAL =
  /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@"'<>]{1,128}:([^\s:/@"'<>]{1,256})@(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])/gi;
// A key-named field whose value is a long hex or base64 run (a raw private key, a seed).
const KEYED_RAW =
  /(["']?)\b([A-Za-z0-9_. -]{0,60}?(?:private[_ -]?key|secret[_ -]?key|signing[_ -]?key|seed|mnemonic|secret)[A-Za-z0-9_. -]{0,20})\1\s*(?:=>|=|:)\s*["']?((?:0x)?[0-9a-fA-F]{64,}|[A-Za-z0-9+/]{43,}={0,2})["']?/gi;
// A key-named field holding a 12, 15, 18, 21 or 24-word lowercase phrase (a wallet's recovery phrase).
const KEYED_PHRASE =
  /(["']?)\b([A-Za-z0-9_. -]{0,40}?(?:mnemonic|seed|phrase|recovery)[A-Za-z0-9_. -]{0,20})\1\s*(?:=>|=|:)\s*["']((?:[a-z]{3,8}\s+){11,23}[a-z]{3,8})["']/gi;

const B64 = new Uint8Array(128);
for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/") {
  B64[c.charCodeAt(0)] = 1;
}

/**
 * Every run of 40 or more base64 characters in `text`, found by a scan (no
 * regular expression: a run may be megabytes long); a run longer than 1 MiB
 * is taken in overlapping pieces aligned to whole base64 quanta.
 */
function base64RunsOf(text: string): string[][] {
  const out: string[][] = [];
  const PIECE = 1024 * 1024;
  let start = -1;
  for (let i = 0; i <= text.length; i++) {
    const c = i < text.length ? text.charCodeAt(i) : 0;
    if (c < 128 && B64[c]) {
      if (start < 0) {
        start = i;
      }
      continue;
    }
    if (start >= 0 && i - start >= 40) {
      let end = i;
      while (end < text.length && text[end] === "=" && end - i < 2) {
        end++;
      }
      if (end - start <= PIECE) {
        out.push([text.slice(start, end)]);
      } else {
        for (let at = start; at < end; at += PIECE - 64 * 1024) {
          const from = at - ((at - start) % 4);
          out.push([text.slice(from, Math.min(end, from + PIECE))]);
        }
      }
    }
    start = -1;
  }
  return out;
}

/** Mostly not text: more than one byte in eight of its first 64 KiB is neither printable nor a line end. */
function binaryWindow(b: Buffer): boolean {
  const n = Math.min(b.length, 64 * 1024);
  let odd = 0;
  for (let i = 0; i < n; i++) {
    const k = b[i];
    if (!(k === 9 || k === 10 || k === 13 || (k >= 32 && k < 127))) {
      odd++;
    }
  }
  return odd * 8 > n;
}

/**
 * Whether a file's first bytes are binary (a program, a library, an archive, a dataset), as
 * binaryWindow reads a window: the walk for a contained run's hidden files hides such a file
 * unread when a busy machine could not finish it (a build reads sources, which are text).
 */
export function binaryFileHead(file: string): boolean {
  let fd: number;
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
// A run of at least 8 printable bytes (tabs, line ends, ASCII graphics), read in one pass of
// the regular-expression engine over the window as latin1 (one byte, one character).
const PRINTABLE_RUN = /[\t\n\r\x20-\x7e]{8,}/g;

function printableRuns(b: Buffer): string {
  return b.toString("latin1").match(PRINTABLE_RUN)?.join("\n") ?? "";
}

/** Printable text: tabs, line ends and ASCII graphics only. */
function printable(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const k = s.charCodeAt(i);
    if (!(k === 9 || k === 10 || k === 13 || (k >= 32 && k < 127))) {
      return false;
    }
  }
  return true;
}

/**
 * Base64 wrapped over lines (MIME, PEM, `base64` output): runs of consecutive
 * lines of one same full length (40 to 120 characters, base64 alphabet), the
 * last one shorter or equal, joined; each as a match-like [text].
 */
function wrappedBase64Of(text: string): string[][] {
  const out: string[][] = [];
  const lines = text.split(/\r?\n/);
  const full = /^[A-Za-z0-9+/]{40,120}$/;
  for (let i = 0; i < lines.length; i++) {
    const w = lines[i].length;
    if (!full.test(lines[i]) || i + 1 >= lines.length) {
      continue;
    }
    let j = i + 1;
    while (j < lines.length && lines[j].length === w && full.test(lines[j])) {
      j++;
    }
    const tail =
      j < lines.length && /^[A-Za-z0-9+/]{1,120}={0,2}$/.test(lines[j]) && lines[j].length <= w
        ? j + 1
        : j;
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
function secretShapesIn(
  text: string,
  dlp: (text: string) => readonly { id: string }[],
  decoded = false,
): string | null {
  for (const m of text.matchAll(URL_CREDENTIAL)) {
    if (
      m[1].length >= 4 &&
      !standIn(m[1]) &&
      !PLACEHOLDER_VALUE.test(m[1]) &&
      !/^(?:password|pass|pwd|secret)$/i.test(m[1])
    ) {
      return "a password in a URL";
    }
  }
  for (const m of text.matchAll(KEYED_RAW)) {
    if (
      !NOT_SECRET_KEY.test(m[2]) &&
      !NOT_SECRET_CAMEL.test(m[2]) &&
      !/^0+$/.test(m[3].replace(/^0x/, "")) &&
      !standIn(m[3]) &&
      // A raw key is random: hex, or base64 with digits and both cases (not an identifier run).
      (/^(?:0x)?[0-9a-fA-F]+$/.test(m[3]) ||
        (/\d/.test(m[3]) && /[a-z]/.test(m[3]) && /[A-Z]/.test(m[3]) && entropy(m[3]) >= 4))
    ) {
      return `a raw key (${m[2]})`;
    }
  }
  for (const m of text.matchAll(KEYED_PHRASE)) {
    if (new Set(m[3].toLowerCase().split(/\s+/)).size >= 10 && !standIn(m[3])) {
      return `a recovery phrase (${m[2]})`;
    }
  }
  // Wrapped base64 (MIME, PEM, `base64` output: full-length lines) joined
  // before decoding; every run looked at.
  if (decoded) {
    return null;
  }
  for (const m of [...base64RunsOf(text), ...wrappedBase64Of(text)]) {
    let decoded: string;
    try {
      decoded = Buffer.from(m[0], "base64").toString("latin1");
    } catch {
      continue;
    }
    // Text only (a decoded binary blob is not looked at).
    if (!printable(decoded)) {
      continue;
    }
    // The decoded text through the one classifier a file's content goes through.
    if (secretInText(decoded, "", dlp, true)) {
      return "a credential wrapped in base64";
    }
  }
  return null;
}

/** Is the text, as a file named `name`, a secret? Returns what kind, or null. */
export function secretInText(
  text: string,
  name: string,
  dlp: (text: string) => readonly { id: string }[],
  /** Decoded content (base64 decoded once) is classified by this same function, not decoded again. */
  decoded = false,
  /**
   * The text is a binary window's printable runs: there a line is a fragment of
   * machine code or data (\`thToken=K3t>\`), so only quoted, embedded assignments
   * count, not the line-based ones.
   */
  binary = false,
): string | null {
  // A known format counts when its match is a real value (a private key with a body).
  const keyBody =
    PRIVATE_KEY_BLOCK.test(text) &&
    (PRIVATE_KEY_LINE.test(text) || PRIVATE_KEY_WITH_BODY.test(text));
  const formats = [...dlp(text), ...providerTokenFindings(text)]
    .filter((f) =>
      f.id === "pem-private-key"
        ? keyBody
        : !("match" in f) || typeof f.match !== "string" || realFormatMatch(f.match),
    )
    .map((f) => f.id);
  if (formats.length) {
    return `a credential (${[...new Set(formats)].toSorted().join(", ")})`;
  }
  if (keyBody || /^PuTTY-User-Key-File-\d+: *[a-z][a-z0-9.@-]+\r?\nEncryption: /m.test(text)) {
    return "a private key";
  }
  // A Java keystore (JKS 0xFEEDFEED, JCEKS 0xCECECECE): binary, its keys not
  // parsed here, so the whole file is the secret.
  if (/^(?:\xFE\xED\xFE\xED|\xCE\xCE\xCE\xCE)/.test(text)) {
    return "a keystore";
  }
  // A PKCS#12 bundle (.p12, .pfx: DER, no magic of its own) by its name.
  if (/\.(?:p12|pfx)$/i.test(name) && text.charCodeAt(0) === 0x30) {
    return "a keystore";
  }
  const assigned = binary ? embeddedSecretAssignmentIn(text) : secretAssignmentIn(text, name);
  if (assigned) {
    return `a secret value (${assigned})`;
  }
  const extra = secretShapesIn(text, dlp, decoded);
  if (extra) {
    return extra;
  }
  if (!SECRET_NAME.test(name)) {
    return null;
  }
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0 || lines.length > 3) {
    return null;
  }
  const values = lines.map((l) => {
    const m = /^(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*[=:]\s*["']?(.*?)["']?$/.exec(l);
    return m ? m[1] : l;
  });
  return values.every(tokenShaped) ? "a token (by its file name and content)" : null;
}

/**
 * The secret a regular file holds, read whole, or null (not a regular file,
 * empty, larger than the bound, unreadable). `dlp`: the framework's
 * credential formats (credentials.ts credentialFindings).
 */
export function secretContentOf(
  file: string,
  dlp: (text: string) => readonly { id: string }[],
): string | null {
  let fd: number;
  let size: number;
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size === 0) {
      return null;
    }
    size = st.size;
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  } catch {
    return null;
  }
  try {
    const name = path.basename(file);
    if (scanBudget) {
      if (size > scanBudget.left) {
        return TOO_LARGE(size);
      }
      scanBudget.left -= size;
    }
    if (size <= SCAN_WINDOW) {
      const buf = Buffer.allocUnsafe(size);
      const n = fs.readSync(fd, buf, 0, size, 0);
      return secretInText(buf.subarray(0, n).toString("latin1"), name, dlp);
    }
    // Binary or text, every byte: each window overlapping the last. A binary
    // window (weights, archives) is looked at as its printable runs, where
    // every shape the classifier knows is text.
    const buf = Buffer.allocUnsafe(SCAN_WINDOW);
    for (let at = 0; at < size; at += SCAN_WINDOW - SCAN_OVERLAP) {
      if (pastSafety()) {
        return TOO_BUSY;
      }
      const n = fs.readSync(fd, buf, 0, SCAN_WINDOW, at);
      if (n <= 0) {
        break;
      }
      const window = buf.subarray(0, n);
      const bin = binaryWindow(window);
      const hit = secretInText(
        bin ? printableRuns(window) : window.toString("latin1"),
        name,
        dlp,
        false,
        bin,
      );
      if (hit) {
        return hit;
      }
      if (at + n >= size) {
        break;
      }
    }
    return null;
  } catch {
    return "content that could not be read whole to check for secrets";
  } finally {
    fs.closeSync(fd);
  }
}

export const SECRET_ASSIGNMENT_PLACEHOLDER = "[secret value removed by Enclawed]";

// NAME = value, NAME: value, "NAME": "value", NAME => value (INI, dotenv,
// YAML, JSON, shell, code): the value when the name is credential-shaped and
// the value token-shaped.
// A line of a diff or patch (`git log -p`: `+API_KEY=...`, `-DB_PASSWORD=...`) starts with its
// sign: an assignment there is removed too (round 16: a secret deleted from the tree was shown
// whole from the history).
const ASSIGNMENT =
  /(^[+-]?|[\s{,;(])(["']?)([A-Za-z_][A-Za-z0-9_.-]{1,64})\2(\s*(?:=>|=|:)\s*)(["']?)([A-Za-z0-9._~+/=:-]{12,512})\5/gm;

/**
 * Every credential-shaped assignment's value in a text replaced, whatever
 * file or program printed it (`aws_secret_access_key = ...` read through a
 * link, a token in a config dump): content, not path, decides.
 */
export function redactSecretAssignments(text: string): { text: string; removed: number } {
  let removed = 0;
  const out = text.replace(
    ASSIGNMENT,
    (
      all: string,
      lead: string,
      q: string,
      name: string,
      sep: string,
      vq: string,
      value: string,
    ) => {
      if (!credentialLike(name) || !tokenShaped(value)) {
        return all;
      }
      removed++;
      return `${lead}${q}${name}${q}${sep}${vq}${SECRET_ASSIGNMENT_PLACEHOLDER}${vq}`;
    },
  );
  return { text: out, removed };
}

// A line that assigns a secret-named key a real value (dotenv, shell, INI,
// YAML, JSON): `KEY=value`, `export KEY=value`, `KEY: value`, `"key": "value",`.
const ASSIGNMENT_LINE =
  /^\s*(?:export\s+)?(["']?)([A-Za-z_][A-Za-z0-9_.-]{0,80})\1\s*(?:=|:)\s*(["']?)([^\s"'(){}[\];,]{1,512})\3\s*,?\s*$/;
// `auth` as a word or a camelCase part (auth, AUTH_TOKEN, authToken, modelAuth),
// never the start of another word (author, authenticatorData, rejectUnauthorized).
const SECRET_KEY =
  /(api[_-]?key|secret|token|passw(or)?d|passwd|credential|private[_-]?key|access[_-]?key|authorization|auth(?![a-z]))/i;
// Keys that name a setting about a secret, not the secret (token_url, auth_type, password_min_length).
const NOT_SECRET_KEY =
  /(_|-|\.)(url|uri|urls|endpoint|host|type|method|mode|source|enabled|enable|disabled|required|ttl|expiry|expires|expiration|timeout|path|file|dir|header|name|names|id|ids|length|len|min|max|count|limit|scope|scopes|provider|strategy|version|format|algorithm|issuer|audience|prefix|suffix)$/i;
// The same settings in camelCase (authProfileId, tokenUrl, passwordMinLength).
const NOT_SECRET_CAMEL =
  /[a-z0-9](Url|Uri|Urls|Endpoint|Host|Type|Method|Mode|Source|Enabled|Required|Ttl|Expiry|Expires|Timeout|Path|File|Dir|Header|Name|Names|Id|Ids|Length|Min|Max|Count|Limit|Scope|Scopes|Provider|Strategy|Version|Format|Algorithm|Issuer|Audience|Prefix|Suffix)$/;
// Values that are not secrets: empty, placeholders, references, booleans, numbers.
const PLACEHOLDER_VALUE =
  /^(?:|changeme|change[_-]?me|x+|\*+|\.+|-+|placeholder|example|dummy|sample|todo|tbd|none|null|nil|undefined|true|false|yes|no|on|off|\d+(?:\.\d+)?[smhd]?|<.*>|\$\{.*\}|\$[A-Za-z_][A-Za-z0-9_]*|%[A-Za-z_]+%|\{\{.*\}\}|(?:your|my|the)[-_].*|.*[-_]?here)$/i;
// A reference to where the secret comes from (process.env.X, os.environ.X, settings.KEY).
const REFERENCE_VALUE = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+$/;

// Files whose `key: value` and JSON lines are settings files of their own
// kind (dotenv, INI, properties, plain config): there a colon assignment
// counts too. Anywhere else only `KEY=value` lines do (a JSON or YAML file's
// fields are often the app's own data, a test fixture, an example).
const SETTINGS_NAME = /(^|\.)env(\.|$)|\.(ini|cfg|conf|properties|credentials|secrets?)$/i;

// Assignments in other languages' syntax: Python/Ruby `KEY = 'value'`, HCL
// `key = "value"`, YAML `key: value`, PHP `define('KEY', 'value')`,
// `$key = 'value'`, properties `key=value`. Counted only when the value itself
// looks like a credential (credentialValue), so an ordinary setting of the
// app's own data never makes a file secret.
const OTHER_ASSIGNMENTS = [
  /^\s*(?:[$@]{0,2})?([A-Za-z_][A-Za-z0-9_.-]{0,80})\s*(?:=|:|=>)\s*(["'])([^"'\n]{16,512})\2\s*[,;]?\s*(?:#.*)?$/,
  /\bdefine\s*\(\s*(["'])([A-Za-z_][A-Za-z0-9_]{0,80})\1\s*,\s*(["'])([^"'\n]{8,512})\3\s*\)/,
  /^\s*([A-Za-z_][A-Za-z0-9_.-]{0,80})\s*[:=]\s*([^\s"'#;]{16,512})\s*$/,
];

/** Shannon entropy of `s` in bits per character. */
function entropy(s: string): number {
  const counts = new Map<string, number>();
  for (const c of s) {
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  let h = 0;
  for (const n of counts.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

/** A value that looks like a credential itself: long, varied and high in entropy, with no spaces. */
function credentialValue(v: string): boolean {
  return (
    v.length >= 16 &&
    !/\s/.test(v) &&
    entropy(v) >= 3.5 &&
    [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(v)).length >= 3 &&
    !/^(?:https?|ftp|file):\/\//i.test(v) &&
    !/^[./~$]/.test(v) &&
    !standIn(v) &&
    !wordsOnly(v)
  );
}

const secretKeyName = (key: string) =>
  SECRET_KEY.test(key) &&
  !NOT_SECRET_KEY.test(key) &&
  !NOT_SECRET_CAMEL.test(key) &&
  !/^(?:self|this|cls)\./.test(key);

/** The secret-named key a text (a file named `name`) assigns a real value to, or null. */
export function secretAssignmentIn(text: string, name = ""): string | null {
  const plain = plainAssignmentIn(text, name);
  if (plain) {
    return plain;
  }
  const embedded = embeddedSecretAssignmentIn(text);
  if (embedded) {
    return embedded;
  }
  for (const line of text.split(/\r?\n/)) {
    for (const re of OTHER_ASSIGNMENTS) {
      const m = re.exec(line);
      if (!m) {
        continue;
      }
      const key = re === OTHER_ASSIGNMENTS[1] ? m[2] : m[1];
      const raw = re === OTHER_ASSIGNMENTS[1] ? m[4] : re === OTHER_ASSIGNMENTS[0] ? m[3] : m[2];
      // Unquoted, a value is a literal only in the key alphabet; in code it is an
      // expression (an identifier, a field, a call: \`token: sandboxFinalizeToken,\`).
      const value = re === OTHER_ASSIGNMENTS[2] ? raw.replace(/[,;]$/, "") : raw;
      if (re === OTHER_ASSIGNMENTS[2] && !/^[A-Za-z0-9._~+/=:-]+$/.test(value)) {
        continue;
      }
      if (
        secretKeyName(key) &&
        !PLACEHOLDER_VALUE.test(value) &&
        !REFERENCE_VALUE.test(value) &&
        (credentialValue(value) ||
          (re === OTHER_ASSIGNMENTS[1] && value.length >= 8 && !/\s/.test(value)))
      ) {
        return key;
      }
    }
  }
  return null;
}

// An assignment anywhere in a line, the key quoted or not (a JSON field, a
// notebook cell's source string): `"aws_secret_access_key": "…"`,
// `"x = 'value'\n",`. Counted only with a credential-like value.
const EMBEDDED_ASSIGNMENT =
  /(["']?)\b([A-Za-z_][A-Za-z0-9_.-]{0,80})\1\s*(?:=>|=|:)\s*(?:\\?["'])([^"'\s\\]{16,512})\\?["']/g;

// Embedded in a line (a JSON field, a notebook cell) a key must name a secret
// outright: a bare `token` or `auth` field there is often an app's own data or
// a fixture (the recorded gap the owner accepted for JSON and YAML fields).
const STRONG_SECRET_KEY =
  /(secret|passw(or)?d|passwd|private[_-]?key|api[_-]?key|access[_-]?key|credential)/i;

/** A credential-valued assignment embedded in a line (JSON, a notebook cell), or null. */
export function embeddedSecretAssignmentIn(text: string): string | null {
  for (const m of text.matchAll(EMBEDDED_ASSIGNMENT)) {
    const key = m[2];
    const value = m[3];
    if (
      STRONG_SECRET_KEY.test(key) &&
      secretKeyName(key) &&
      !PLACEHOLDER_VALUE.test(value) &&
      !REFERENCE_VALUE.test(value) &&
      credentialValue(value)
    ) {
      return key;
    }
  }
  return null;
}

/** dotenv, shell and INI assignments (and, in settings files, `key: value` and JSON lines). */
function plainAssignmentIn(text: string, name: string): string | null {
  const colonCounts = SETTINGS_NAME.test(name);
  for (const line of text.split(/\r?\n/)) {
    const m = ASSIGNMENT_LINE.exec(line);
    if (!m) {
      continue;
    }
    if (
      !colonCounts &&
      !/^\s*(?:export\s+)?["']?[A-Za-z_][A-Za-z0-9_.-]{0,80}["']?\s*=/.test(line)
    ) {
      continue;
    }
    const key = m[2];
    const value = m[4];
    if (
      !SECRET_KEY.test(key) ||
      NOT_SECRET_KEY.test(key) ||
      NOT_SECRET_CAMEL.test(key) ||
      /^(?:self|this|cls)\./.test(key)
    ) {
      continue;
    }
    if (PLACEHOLDER_VALUE.test(value) || REFERENCE_VALUE.test(value) || standIn(value)) {
      continue;
    }
    // Not a literal secret: an expansion (\`"$HOME/.enclawed/auth.json"\`), an unquoted
    // word after a spaced \`=\` in code (\`authNote = fixed\`: no shell or dotenv line), or
    // words that only repeat the key's own name outside a settings file
    // (\`VLLM_API_KEY="vllm-local"\` in docs; in a .env file it still counts).
    if (value.startsWith("$")) {
      continue;
    }
    if (!colonCounts && !m[3] && /\s=\s/.test(line) && !tokenShaped(value)) {
      continue;
    }
    if (
      !colonCounts &&
      wordsOnly(value) &&
      value
        .toLowerCase()
        .split(/[-_.]+/)
        .some((w) => w.length >= 3 && key.toLowerCase().includes(w))
    ) {
      continue;
    }
    return key;
  }
  return null;
}
