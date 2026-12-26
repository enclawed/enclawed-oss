import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

type RootPackageManifest = {
  dependencies?: Record<string, string>;
  pnpm?: {
    overrides?: Record<string, string>;
  };
};

const PI_PACKAGE_NAMES = [
  "@mariozechner/pi-agent-core",
  "@mariozechner/pi-ai",
  "@mariozechner/pi-coding-agent",
  "@mariozechner/pi-tui",
] as const;

function readRootManifest(): RootPackageManifest {
  const manifestPath = path.resolve(process.cwd(), "package.json");
  return JSON.parse(fs.readFileSync(manifestPath, "utf8")) as RootPackageManifest;
}

/**
 * The version an alias actually pins.
 *
 * A dependency written as `npm:@scope/name@version` carries the package name
 * inside the spec string. Comparing whole specs therefore compares names, which
 * never agree across four differently-named packages, and the range check never
 * saw a leading `^` because the string begins with "npm:". Both checks below
 * were reading the alias envelope instead of the version inside it.
 */
function readSpecVersion(spec: string): string {
  const at = spec.lastIndexOf("@");
  return at > 0 ? spec.slice(at + 1) : spec;
}

/**
 * Enclawed's own repackagings of an upstream Pi release (scripts/forks/build-pi-forks.mjs).
 *
 * A fork is the upstream release of its line with only dependencies raised for advisories
 * (`@enclawed/pi-coding-agent` 1.6.3 is upstream 1.6.0 with cross-spawn, minimatch and semver
 * raised). Its patch number counts the fork's own releases, so it is deliberately ahead of the
 * upstream packages it is used with, and upstream publishes no matching version (there is no
 * `@earendil-works/pi-ai` 1.6.3). For a fork the graph is aligned when it is on the same
 * major.minor line as the upstream packages and the Pi packages it depends on, as the lockfile
 * resolves them, are exactly the root's: then the graph holds one copy of each.
 */
const PI_FORK_SCOPE = "@enclawed/";

function readSpecPackage(spec: string): string | undefined {
  if (!spec.startsWith("npm:")) {
    return undefined;
  }
  const body = spec.slice("npm:".length);
  const at = body.lastIndexOf("@");
  return at > 0 ? body.slice(0, at) : body;
}

function isForkSpec(spec: string): boolean {
  return readSpecPackage(spec)?.startsWith(PI_FORK_SCOPE) ?? false;
}

function versionLine(version: string): string {
  return version.split(".").slice(0, 2).join(".");
}

/** The upstream Pi packages a locked fork depends on, with the versions pnpm-lock.yaml resolves. */
function readLockedForkPiDependencies(forkPackage: string, version: string): Map<string, string> {
  const lock = fs.readFileSync(path.resolve(process.cwd(), "pnpm-lock.yaml"), "utf8");
  const snapshots = lock.slice(lock.indexOf("\nsnapshots:\n"));
  const head = `\n  '${forkPackage}@${version}`;
  const start = snapshots.indexOf(head);
  if (start < 0) {
    throw new Error(`pnpm-lock.yaml has no snapshot of ${forkPackage}@${version}`);
  }
  const rest = snapshots.slice(start + head.length);
  const end = rest.search(/\n {2}\S/u);
  const block = end < 0 ? rest : rest.slice(0, end);
  const deps = new Map<string, string>();
  for (const m of block.matchAll(/^ {6}'(@earendil-works\/pi-[^']+)': '?([^\s('"]+)/gmu)) {
    deps.set(m[1].replace("@earendil-works/", ""), m[2]);
  }
  return deps;
}

function isExactPinnedVersion(spec: string): boolean {
  const version = readSpecVersion(spec);
  return !version.startsWith("^") && !version.startsWith("~");
}

function isPiOverrideKey(key: string): boolean {
  return key.startsWith("@mariozechner/pi-") || key.includes("@mariozechner/pi-");
}

function readPiDependencySpecs() {
  const dependencies = readRootManifest().dependencies ?? {};
  return PI_PACKAGE_NAMES.map((name) => ({
    name,
    spec: dependencies[name],
  }));
}

function expectNoGraphViolations(violations: string[], message: string) {
  expect(violations, message).toEqual([]);
}

describe("pi package graph guardrails", () => {
  it("keeps root Pi packages aligned to the same exact version", () => {
    const specs = readPiDependencySpecs();

    const missing = specs.filter((entry) => !entry.spec).map((entry) => entry.name);
    expectNoGraphViolations(
      missing,
      `Missing required root Pi dependencies: ${missing.join(", ") || "<none>"}. Mixed or incomplete Pi root dependencies create an unsupported package graph.`,
    );

    const upstream = specs.filter((entry) => !isForkSpec(entry.spec));
    const uniqueSpecs = [...new Set(upstream.map((entry) => readSpecVersion(entry.spec)))];
    expect(
      uniqueSpecs,
      `Root upstream Pi dependencies must stay aligned to one exact version. Found: ${specs.map((entry) => `${entry.name}=${entry.spec}`).join(", ")}. Mixed Pi versions create an unsupported package graph.`,
    ).toHaveLength(1);

    // A fork stays on the upstream line and depends on exactly the root's upstream Pi packages.
    const rootVersions = new Map(
      upstream.map((entry) => [
        (readSpecPackage(entry.spec) ?? entry.name).replace(/^@[^/]+\//u, ""),
        readSpecVersion(entry.spec),
      ]),
    );
    const forkViolations: string[] = [];
    for (const entry of specs.filter((e) => isForkSpec(e.spec))) {
      const forkPackage = readSpecPackage(entry.spec) as string;
      const forkVersion = readSpecVersion(entry.spec);
      if (versionLine(forkVersion) !== versionLine(uniqueSpecs[0])) {
        forkViolations.push(
          `${entry.name}=${entry.spec} is not on the upstream ${versionLine(uniqueSpecs[0])} line`,
        );
      }
      const locked = readLockedForkPiDependencies(forkPackage, forkVersion);
      for (const [name, want] of rootVersions) {
        const got = locked.get(name);
        if (got !== want) {
          forkViolations.push(
            `${forkPackage}@${forkVersion} resolves @earendil-works/${name} ${got ?? "(none)"}, the root pins ${want}`,
          );
        }
      }
    }
    expectNoGraphViolations(
      forkViolations,
      "An Enclawed Pi fork must stay on the upstream line and use the root's own Pi packages, or the graph holds two copies of them.",
    );

    const inexact = specs.filter((entry) => !isExactPinnedVersion(entry.spec));
    expectNoGraphViolations(
      inexact.map((entry) => `${entry.name}=${entry.spec}`),
      `Root Pi dependencies must use exact pins, not ranges. Found: ${inexact.map((entry) => `${entry.name}=${entry.spec}`).join(", ") || "<none>"}. Range-based Pi specs can silently create an unsupported package graph.`,
    );
  });

  it("forbids pnpm overrides that target Pi packages", () => {
    const manifest = readRootManifest();
    const overrides = manifest.pnpm?.overrides ?? {};
    const piOverrides = Object.keys(overrides).filter(isPiOverrideKey);

    expectNoGraphViolations(
      piOverrides,
      `pnpm.overrides must not target Pi packages. Found: ${piOverrides.join(", ") || "<none>"}. Pi-specific overrides can silently create an unsupported package graph.`,
    );
  });
});
