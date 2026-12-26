// enclawed adapter kit: the shape of inline Python a person approved "always".
//
// Inline code (`python -c`, a here-document on `python -`) has no file to pin
// and its text changes from one call to the next, so an "always" approval of
// it remembers its shape, never its words: the trusted environment's resolved
// interpreter, how the code is given (-c or standard input), the project it
// runs in and the directories the line writes into by redirection. A later
// inline program of that shape the reader cannot verify statically runs as a
// contained build (no network, the project read-write with its snapshot, the
// data it names read-only), and every other rule still applies: code that
// reaches the network, credentials or paths outside the project and the data
// it names is asked or refused as before, whatever rule exists.

import { createHash } from "node:crypto";
import path from "node:path";
import { sanitizeText } from "./untrusted.js";

/** One approved shape of inline Python (Decision.inlineShape, EngineOptions.pythonInlineShapes). */
export type PythonInlineMatch = Readonly<{
  kind: "python-inline";
  tool: "Bash";
  /** The environment's interpreter, as the containment starts it (real path). */
  interpreter: string;
  /** The trusted virtual environment it runs as (real path). */
  venv: string;
  /** -c: the code is an argument; stdin: a here-document on standard input. */
  code: "-c" | "stdin";
  /** The project it runs in (real path). */
  projectDir: string;
  /** Directories the line writes into by redirection (real paths, sorted). */
  writeDirs: readonly string[];
}>;

/**
 * One approved project script by its content: a later run of that interpreter
 * on that script, with exactly the bytes of the script and every project
 * module it imports (`digest`), with any data arguments, in this project,
 * writing by redirection into these directories, runs contained. An edit to
 * any of those files changes the digest: asked again.
 */
export type PythonScriptMatch = Readonly<{
  kind: "python-script";
  tool: "Bash";
  interpreter: string;
  venv: string;
  /** The script (real path). */
  script: string;
  /** pythonFilesDigest of the script and the project modules it imports. */
  digest: string;
  projectDir: string;
  writeDirs: readonly string[];
}>;

export type PythonRunMatch = PythonInlineMatch | PythonScriptMatch;

/** SHA-256 (hex) over the files read for a run, by real path and content digest, sorted. */
export function pythonFilesDigest(files: readonly (readonly [string, string])[]): string {
  const h = createHash("sha256").update("enclawed.python-files.v1\0");
  for (const [p, sha] of [...new Map(files.map(([a, b]) => [a, b])).entries()].toSorted(
    ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0),
  )) {
    h.update(`${p}\0${sha}\n`);
  }
  return h.digest("hex");
}

const abs = (v: unknown) =>
  typeof v === "string" &&
  v.length > 0 &&
  v.length <= 4096 &&
  path.isAbsolute(v) &&
  !v.includes("\u0000") &&
  !/[\r\n]/.test(v);

/** Is `m` a well-formed inline-Python shape or approved script? */
export function validPythonInlineMatch(m: unknown): m is PythonRunMatch {
  if (!m || typeof m !== "object") {
    return false;
  }
  const x = m as Record<string, unknown>;
  const dirs = (v: unknown) =>
    Array.isArray(v) &&
    v.length <= 16 &&
    v.every(abs) &&
    v.every((d, i, a) => i === 0 || (a[i - 1] as string) < (d as string));
  if (x.kind === "python-script") {
    return (
      x.tool === "Bash" &&
      abs(x.interpreter) &&
      abs(x.venv) &&
      abs(x.script) &&
      typeof x.digest === "string" &&
      /^[0-9a-f]{64}$/.test(x.digest) &&
      abs(x.projectDir) &&
      dirs(x.writeDirs) &&
      Object.keys(x).length === 8
    );
  }
  return (
    x.kind === "python-inline" &&
    x.tool === "Bash" &&
    abs(x.interpreter) &&
    abs(x.venv) &&
    (x.code === "-c" || x.code === "stdin") &&
    abs(x.projectDir) &&
    Array.isArray(x.writeDirs) &&
    x.writeDirs.length <= 16 &&
    x.writeDirs.every(abs) &&
    x.writeDirs.every((d, i, a) => i === 0 || (a[i - 1] as string) < (d as string)) &&
    Object.keys(x).length === 7
  );
}

/** Whether two shapes are the same rule (every field equal). */
export function samePythonInlineMatch(a: PythonRunMatch, b: PythonRunMatch): boolean {
  if (a.kind === "python-script" || b.kind === "python-script") {
    return (
      a.kind === "python-script" &&
      b.kind === "python-script" &&
      a.interpreter === b.interpreter &&
      a.venv === b.venv &&
      a.script === b.script &&
      a.digest === b.digest &&
      a.projectDir === b.projectDir &&
      a.writeDirs.length === b.writeDirs.length &&
      a.writeDirs.every((d, i) => d === b.writeDirs[i])
    );
  }
  return (
    a.kind === b.kind &&
    a.tool === b.tool &&
    a.interpreter === b.interpreter &&
    a.venv === b.venv &&
    a.code === b.code &&
    a.projectDir === b.projectDir &&
    a.writeDirs.length === b.writeDirs.length &&
    a.writeDirs.every((d, i) => d === b.writeDirs[i])
  );
}

const t = (s: string, max = 400) => sanitizeText(s, { max });

/** The rule's scope as the person reads it at the prompt and in the listing. */
export function describePythonInlineMatch(m: PythonRunMatch): string {
  if (m.kind === "python-script") {
    return `Bash running ${t(path.relative(m.projectDir, m.script) || m.script)} (this exact content, and the project modules it imports, sha256 ${m.digest.slice(0, 16)}) with any data arguments, by ${t(m.interpreter)} of the trusted environment ${t(m.venv)} in the project ${t(m.projectDir)}${m.writeDirs.length ? `, writing by redirection only into ${m.writeDirs.map((d) => t(d)).join(", ")}` : ", writing nothing by redirection"}: it runs contained (no network, the project read-write with its snapshot); an edit to the script or a module it imports asks again, as does code that reaches the network, credentials or paths outside the project`;
  }
  return `inline Python (${m.code === "-c" ? "python -c" : "a here-document on python's standard input"}, any code) run by ${t(m.interpreter)} of the trusted environment ${t(m.venv)} in the project ${t(m.projectDir)}${m.writeDirs.length ? `, writing by redirection only into ${m.writeDirs.map((d) => t(d)).join(", ")}` : ", writing nothing by redirection"}: it runs contained (no network, the project read-write with its snapshot, the data it names read-only); code that reaches the network, credentials or paths outside the project is still asked`;
}
