// A change to a package.json that decides nothing about what runs
// (./path-rules.ts): package.json is an exec-config file because its scripts,
// bin, config and the hook settings tools read from it start programs later.
// A write that changes only its description fields (name, version, keywords,
// license, ...) or its dependency lists (registry version ranges only) changes
// none of that: it is decided as any other project file (history kept).
//
// Both the content before and after must be one JSON object with no key twice
// at any depth (package managers differ on which duplicate wins), and every
// top-level key outside INERT_KEYS must be the same before and after: present
// in both or neither, with the same value. A dependency list that changes may
// name registry packages by version range or tag only: no file:, link:,
// workspace:, git or URL specifier (those reach code no registry pins).

/** Top-level keys whose change starts nothing. */
const INERT_KEYS = new Set([
  "name",
  "version",
  "description",
  "keywords",
  "homepage",
  "bugs",
  "license",
  "licenses",
  "author",
  "contributors",
  "maintainers",
  "funding",
  "repository",
  "private",
  "files",
  "engines",
  "os",
  "cpu",
]);

/** Dependency lists: their names and registry specifiers are checked when they change. */
const DEPENDENCY_KEYS = new Set([
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
]);

const PACKAGE_NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;
/** A version, range or tag: no ":", "/", "#" or "@" (file:, git, URLs, owner/repo, aliases). */
const REGISTRY_SPEC = /^[0-9A-Za-z.+~^<>=*| -]{1,128}$/;

type Json = null | boolean | number | string | Json[] | Map<string, Json>;

/** Strict JSON: one value, objects as Maps, null on any duplicate key or syntax error. */
export function parseStrictJson(text: string): Json | undefined {
  let i = 0;
  const ws = () => {
    while (i < text.length && " \t\n\r".includes(text[i])) {
      i++;
    }
  };
  const fail = (): never => {
    throw new Error("json");
  };
  const str = (): string => {
    if (text[i] !== '"') {
      fail();
    }
    const start = i;
    i++;
    while (i < text.length && text[i] !== '"') {
      if (text[i] === "\\") {
        i++;
      } else if (text.charCodeAt(i) < 0x20) {
        fail();
      }
      i++;
    }
    if (text[i] !== '"') {
      fail();
    }
    i++;
    return JSON.parse(text.slice(start, i)) as string;
  };
  const value = (depth: number): Json => {
    if (depth > 64) {
      fail();
    }
    ws();
    const c = text[i];
    if (c === "{") {
      i++;
      const m = new Map<string, Json>();
      ws();
      if (text[i] === "}") {
        i++;
        return m;
      }
      let more = true;
      while (more) {
        ws();
        const k = str();
        if (m.has(k)) {
          fail();
        }
        ws();
        if (text[i] !== ":") {
          fail();
        }
        i++;
        m.set(k, value(depth + 1));
        ws();
        more = text[i] === ",";
        if (more) {
          i++;
        }
      }
      if (text[i] !== "}") {
        fail();
      }
      i++;
      return m;
    }
    if (c === "[") {
      i++;
      const a: Json[] = [];
      ws();
      if (text[i] === "]") {
        i++;
        return a;
      }
      let more = true;
      while (more) {
        a.push(value(depth + 1));
        ws();
        more = text[i] === ",";
        if (more) {
          i++;
        }
      }
      if (text[i] !== "]") {
        fail();
      }
      i++;
      return a;
    }
    if (c === '"') {
      return str();
    }
    const m = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(
      text.slice(i),
    );
    if (!m) {
      fail();
    }
    i += (m as RegExpExecArray)[0].length;
    return JSON.parse((m as RegExpExecArray)[0]) as Json;
  };
  try {
    const v = value(0);
    ws();
    return i === text.length ? v : undefined;
  } catch {
    return undefined;
  }
}

function same(a: Json | undefined, b: Json | undefined): boolean {
  if (a instanceof Map || b instanceof Map) {
    if (!(a instanceof Map) || !(b instanceof Map) || a.size !== b.size) {
      return false;
    }
    for (const [k, v] of a) {
      if (!b.has(k) || !same(v, b.get(k))) {
        return false;
      }
    }
    return true;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((x, k) => same(x, b[k]))
    );
  }
  return a === b;
}

const registryDeps = (v: Json | undefined): boolean =>
  v === undefined ||
  (v instanceof Map &&
    [...v].every(
      ([name, spec]) =>
        PACKAGE_NAME.test(name) && typeof spec === "string" && REGISTRY_SPEC.test(spec),
    ));

/**
 * Whether writing `after` over `before` (null: no file yet) changes only what
 * starts nothing. False when either is not one strict JSON object.
 */
export function inertPackageJsonChange(before: string | null, after: string | null): boolean {
  if (after === null) {
    return false;
  }
  const a = before === null ? new Map<string, Json>() : parseStrictJson(before);
  const b = parseStrictJson(after);
  if (!(a instanceof Map) || !(b instanceof Map)) {
    return false;
  }
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    if (same(a.get(k), b.get(k))) {
      continue;
    }
    if (DEPENDENCY_KEYS.has(k)) {
      if (!registryDeps(b.get(k))) {
        return false;
      }
      continue;
    }
    if (!INERT_KEYS.has(k)) {
      return false;
    }
  }
  return true;
}
