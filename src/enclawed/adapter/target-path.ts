// What a path a tool call names reaches, as the kernel resolves it.
//
// Every path rule of the engine resolves a target textually (path.resolve:
// `..` removes the component before it) and then takes the real path of the
// result. The kernel instead follows each link first and applies `..` to where
// the link led: `/proc/<pid>/cwd/../home/x` is the parent of that process's
// working directory, not `/proc/<pid>/home/x`, and `link/../x` is next to the
// link's target, not next to the link. Two invariants make the textual
// resolution every rule uses the one the kernel uses:
//
//   1. no target lies in a process's view of the file system: a process's
//      /proc directory (/proc/<pid>, /proc/self, /proc/thread-self: their
//      task/<tid> entries, cwd, root, exe, fd, fdinfo, map_files, ns, environ,
//      mem, ...) and /dev/fd, /dev/stdin, /dev/stdout, /dev/stderr (links into
//      /proc/self/fd), reached directly or through any link (/proc/net and
//      /proc/mounts are links into /proc/self). Their links lead to another
//      process's files and open descriptors, and their files hold its
//      environment and memory. The rest of /proc (cpuinfo, meminfo, loadavg,
//      sys, pressure, ...) is system-wide and holds no such link, and a shell
//      line's own standard streams by their usual names are its pipes: kept;
//   2. a path whose physical resolution (links followed component by
//      component, `..` applied after them) differs from its textual one is
//      refused: what the rules checked is not what would be opened.

import fs from "node:fs";
import path from "node:path";
import { expandHome } from "./fs-probe.js";

/** A shell line's own standard streams (its input and output pipes), by the names scripts use for them. */
const OWN_STREAMS = new Set([
  "/dev/stdin",
  "/dev/stdout",
  "/dev/stderr",
  "/dev/fd/0",
  "/dev/fd/1",
  "/dev/fd/2",
]);

const MAX_LINKS = 40;

// A process's informational files, readable by a shell line (process
// debugging): no link, nothing of its files, descriptors, memory or
// environment. Its command line can carry secrets in its arguments: a person
// decides (process-cmdline). The rest of the directory (cwd, root, exe, fd,
// fdinfo, map_files, ns, environ, mem, ...) stays refused.
const PROC_INFO =
  /^\/proc\/(\d+|self|thread-self)(\/task\/\d+)?\/(status|stat|statm|comm|limits|io|sched|cgroup|wchan|cmdline)$/;

// A process's own directory in /proc: the only place there with links to files, descriptors and namespaces.
const PER_PROCESS = /^\/proc\/(\d+|self|thread-self)(\/|$)/;

function inMagic(p: string): boolean {
  return (
    PER_PROCESS.test(p) ||
    p === "/dev/fd" ||
    p.startsWith("/dev/fd/") ||
    p === "/dev/stdin" ||
    p === "/dev/stdout" ||
    p === "/dev/stderr"
  );
}

type Walk = Readonly<{ final: string; magic: string | null }>;

/**
 * `abs` (absolute, not normalized) resolved as the kernel does: each
 * component looked up from where the previous one led, a link followed
 * before the next component, `..` the parent of that. A missing component
 * ends the walk (the rest appended textually). `magic`: the first place in a
 * process's /proc directory or /dev/fd the walk entered, or null.
 */
function physicalWalk(abs: string): Walk {
  const todo = abs.split("/").filter((c) => c !== "");
  todo.reverse();
  let cur = "/";
  let links = 0;
  while (todo.length) {
    const c = todo.pop() as string;
    if (c === ".") {
      continue;
    }
    if (c === "..") {
      cur = path.dirname(cur);
      continue;
    }
    const next = path.join(cur, c);
    if (inMagic(next)) {
      return { final: next, magic: next };
    }
    let st: fs.Stats;
    try {
      st = fs.lstatSync(next);
    } catch {
      return { final: path.resolve(next, ...todo.toReversed()), magic: null };
    }
    if (!st.isSymbolicLink()) {
      cur = next;
      continue;
    }
    if (++links > MAX_LINKS) {
      // ELOOP: nothing is opened; checked as the text names it.
      return { final: path.resolve(next, ...todo.toReversed()), magic: null };
    }
    let target: string;
    try {
      target = fs.readlinkSync(next);
    } catch {
      return { final: path.resolve(next, ...todo.toReversed()), magic: null };
    }
    if (path.isAbsolute(target)) {
      cur = "/";
    }
    const parts = target.split("/").filter((x) => x !== "");
    for (let i = parts.length - 1; i >= 0; i--) {
      todo.push(parts[i]);
    }
  }
  return { final: cur, magic: null };
}

export type TargetPathRefusal = Readonly<{
  code: "process-view-path" | "path-dotdot-after-link" | "path-pattern-dotdot" | "process-cmdline";
  /** What the path reaches (for the reason). */
  reaches: string;
}>;

/**
 * Why the path `raw` a tool call names (relative to `cwd`, `~` expanded)
 * may not be a target, or null. `shell`: a shell line's word or redirect, for
 * which the line's own standard streams are fine.
 */
export function targetPathRefusal(
  raw: string,
  cwd: string,
  home: string | null,
  o: { shell?: boolean; write?: boolean } = {},
): TargetPathRefusal | null {
  if (raw === "" || raw.includes("\u0000")) {
    return null;
  }
  const exp = expandHome(raw, home);
  const joined = path.isAbsolute(exp) ? exp : `${cwd}/${exp}`;
  const textual = path.resolve(joined);
  if (o.shell && OWN_STREAMS.has(textual) && !exp.split("/").includes("..")) {
    return null;
  }
  // Named directly (an absolute path with no `.`, `..` or repeated `/`): what it names is what opens.
  const info = o.shell && !o.write && exp === textual ? PROC_INFO.exec(textual) : null;
  if (info) {
    return info[3] === "cmdline" ? { code: "process-cmdline", reaches: textual } : null;
  }
  if (inMagic(textual)) {
    return { code: "process-view-path", reaches: textual };
  }
  const phys = physicalWalk(joined);
  if (phys.magic) {
    return { code: "process-view-path", reaches: phys.magic };
  }
  // No `..`: the text names nothing a link could move (the kernel's walk is the textual one).
  if (!/(^|\/)\.\.(\/|$)/.test(joined)) {
    return null;
  }
  const textPhys = physicalWalk(textual);
  if (textPhys.magic) {
    return { code: "process-view-path", reaches: textPhys.magic };
  }
  return textPhys.final === phys.final
    ? null
    : { code: "path-dotdot-after-link", reaches: phys.final };
}

/**
 * The candidate paths in a word of a shell line or a tool argument: the word
 * itself, and the value of an `--opt=VALUE` or `name=VALUE` word. Only words
 * that could name a path (a `/`, or `.`/`..`) are returned.
 */
export function pathsInWord(word: string): string[] {
  const out: string[] = [];
  const add = (w: string) => {
    if (w.includes("/") || w === ".." || w === ".") {
      out.push(w);
    }
  };
  add(word);
  const eq = word.indexOf("=");
  if (eq >= 0) {
    add(word.slice(eq + 1));
  }
  // The literal part of a file pattern (what the shell or the tool starts its walk from).
  const glob = word.search(/[*?[{]/);
  if (glob > 0) {
    const lit = word.slice(0, glob);
    add(lit.slice(0, lit.lastIndexOf("/") + 1) || lit);
  }
  return out;
}

// ─── File patterns ──────────────────────────────────────────────────────
//
// A word the shell expands as a file pattern (or a glob tool's pattern) is
// decided by the pattern, not by what it expands to now (the run may see
// other names): it is refused when any of its forms could reach a process's
// /proc directory or /dev/fd (`/pro?/self`, `/*/self/cwd`, `/proc/[0-9]*`,
// `/de?/fd/3`), when a pattern component is followed by `..` (which name the
// `..` steps back from cannot be told), and when a name it matches here now
// leads there through a link.

/** Bash extglob forms and brace lists: may match anything (decided as such). */
const ANY_FORM = /[@!+*?]\(|\{[^}]*(,|\.\.)[^}]*\}/;

/** Does a component hold pattern syntax? */
export function isPatternComponent(c: string): boolean {
  return /[*?[]/.test(c) || ANY_FORM.test(c);
}

/** A component pattern as a case-insensitive regular expression (bash's matching; case folded, as a nocaseglob shell would). */
function componentRegex(c: string): RegExp {
  // Extglob forms, brace lists and POSIX classes ([[:alpha:]]): decided as matching anything.
  if (ANY_FORM.test(c) || c.includes("[:") || c.includes("[=") || c.includes("[.")) {
    return /^[\s\S]*$/;
  }
  let re = "";
  for (let i = 0; i < c.length; i++) {
    const ch = c[i];
    if (ch === "\\" && i + 1 < c.length) {
      re += c[++i].replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
    } else if (ch === "*") {
      re += "[\\s\\S]*";
    } else if (ch === "?") {
      re += "[\\s\\S]";
    } else if (ch === "[") {
      let j = i + 1;
      if (c[j] === "!" || c[j] === "^") {
        j++;
      }
      if (c[j] === "]") {
        j++;
      }
      const end = c.indexOf("]", j);
      if (end < 0) {
        re += "\\[";
        continue;
      }
      let body = c.slice(i + 1, end);
      const neg = body.startsWith("!") || body.startsWith("^");
      if (neg) {
        body = body.slice(1);
      }
      re += `[${neg ? "^" : ""}${body.replace(/[\\\]^]/g, "\\$&")}]`;
      i = end;
    } else {
      re += ch.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
    }
  }
  try {
    return new RegExp(`^${re}$`, "i");
  } catch {
    // A class the expression engine cannot build (an inverted range): decided as matching anything.
    return /^[\s\S]*$/;
  }
}

const matchesAny = (c: string, names: readonly string[]) =>
  isPatternComponent(c) ? names.some((n) => componentRegex(c).test(n)) : names.includes(c);

// Names that stand for every second-level entry of /proc and /dev a pattern could reach a process's view by.
const PROC_ENTRIES = ["self", "thread-self", "1", "12345", "net", "mounts"];
const DEV_ENTRIES = ["fd", "stdin", "stdout", "stderr"];
const MAX_MATCHES = 500_000;
// procfs's magic number (statfs f_type): a directory mounted from procfs is a process view by any name.
const PROC_SUPER_MAGIC = 0x9fa0;

/** The names `pattern` (one component) matches in `dir` now, or null past MAX_MATCHES. */
function matchesIn(dir: string, pattern: string, budget: { n: number }): string[] | null {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const re = componentRegex(pattern);
  const out: string[] = [];
  for (const n of names) {
    if (re.test(n)) {
      if (--budget.n < 0) {
        return null;
      }
      out.push(path.join(dir, n));
    }
  }
  return out;
}

/**
 * A name a pattern matched, in a directory already known to be no process
 * view: refused when it is a link that leads into one, or a directory mounted
 * from procfs; else where it leads (null: nothing below it to walk).
 */
function matchedName(
  p: string,
  parentDev: number,
  o: { shell?: boolean },
): { refusal: TargetPathRefusal } | { next: string; dev: number } | null {
  let st: fs.Stats;
  try {
    st = fs.lstatSync(p);
  } catch {
    return null;
  }
  if (st.isSymbolicLink()) {
    const r = targetPathRefusal(p, "/", null, o);
    if (r) {
      return { refusal: r };
    }
    const real = physicalWalk(p).final;
    try {
      return { next: real, dev: fs.statSync(real).dev };
    } catch {
      return null;
    }
  }
  if (!st.isDirectory()) {
    return null;
  }
  if (st.dev !== parentDev) {
    try {
      if (Number(fs.statfsSync(p).type) === PROC_SUPER_MAGIC) {
        return { refusal: { code: "process-view-path", reaches: p } };
      }
    } catch {
      return { refusal: { code: "process-view-path", reaches: p } };
    }
  }
  return { next: p, dev: st.dev };
}

/**
 * Why the file pattern `raw` (relative to `cwd`, `~` expanded) may not be a
 * target, or null when no component of it is a pattern (targetPathRefusal
 * decides that).
 */
export function patternRefusal(
  raw: string,
  cwd: string,
  home: string | null,
  o: { shell?: boolean } = {},
): TargetPathRefusal | null {
  const exp = expandHome(raw, home);
  const joined = path.isAbsolute(exp) ? exp : `${cwd}/${exp}`;
  const comps = joined.split("/").filter((c) => c !== "" && c !== ".");
  const first = comps.findIndex(isPatternComponent);
  if (first < 0) {
    return null;
  }
  if (comps.slice(first + 1).includes("..")) {
    return { code: "path-pattern-dotdot", reaches: joined };
  }
  // The literal part, as the kernel resolves it; then the pattern's components after it.
  const literal = `/${comps.slice(0, first).join("/")}`;
  const lit = targetPathRefusal(literal, "/", null, o);
  if (lit) {
    return lit;
  }
  const real = physicalWalk(literal).final;
  const all = [...real.split("/").filter((c) => c !== ""), ...comps.slice(first)];
  if (
    all.length >= 2 &&
    ((matchesAny(all[0], ["proc"]) && matchesAny(all[1], PROC_ENTRIES)) ||
      (matchesAny(all[0], ["dev"]) && matchesAny(all[1], DEV_ENTRIES)))
  ) {
    return { code: "process-view-path", reaches: joined };
  }
  // What it matches here now: each name, through its links and mounts.
  const budget = { n: MAX_MATCHES };
  let cur: { dir: string; dev: number }[] = [];
  try {
    cur = [{ dir: real, dev: fs.statSync(real).dev }];
  } catch {
    return null;
  }
  const rest = comps.slice(first);
  for (let k = 0; k < rest.length; k++) {
    const c = rest[k];
    const next: { dir: string; dev: number }[] = [];
    for (const d of cur) {
      const names = isPatternComponent(c) ? matchesIn(d.dir, c, budget) : [path.join(d.dir, c)];
      if (names === null) {
        return {
          code: "process-view-path",
          reaches: `${joined} (more names than Enclawed checks)`,
        };
      }
      for (const n of names) {
        const m = matchedName(n, d.dev, o);
        if (m && "refusal" in m) {
          return m.refusal;
        }
        if (m && k < rest.length - 1) {
          next.push({ dir: m.next, dev: m.dev });
        }
      }
    }
    cur = next;
  }
  return null;
}
