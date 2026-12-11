// enclawed containment, macOS: Seatbelt (sandbox-exec), the sandbox built into macOS.
//
// What a contained run may do on a Mac, enforced by the kernel for the run and every process it
// starts:
//   - no network, except this machine's own (localhost: a dev server a test starts and calls);
//   - writes only in the project, the session's scratch and temporary folders, and the build
//     caches under the home folder; never to a file or folder that configures what runs later
//     (the name guard's list, ./name-guard.ts guardedNames), wherever it is;
//   - no reads of credential stores (~/.ssh, ~/.aws, the keychains, ...) nor of the project's own
//     secret files.
// The run's environment loses its secret-named variables before the command starts.
//
// Installs need the network and are not contained here (the engine asks the person instead).
// Before the first use the profile is tried once against a throwaway folder (seatbeltWorks): an
// ordinary file must be writable and a configuring file must not. If not, nothing is contained
// this way and every such run is asked about, as before (fail safe).

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { guardedNames, NAME_GUARD_EXEMPT } from "./name-guard.js";

export const SANDBOX_EXEC = "/usr/bin/sandbox-exec";

/** Folders under the home folder whose content is a credential (never readable by a contained run). */
const HOME_SECRETS = [
  ".ssh",
  ".aws",
  ".gnupg",
  ".config/gh",
  ".config/gcloud",
  ".azure",
  ".kube",
  ".docker",
  ".netrc",
  ".npmrc",
  ".pypirc",
  ".git-credentials",
  ".enclawed",
  ".enclawed-code",
  ".claude/.credentials.json",
  "Library/Keychains",
  "Library/Application Support/com.apple.TCC",
];

/** Cache folders under the home folder a build or test run writes (writable, configuring names still refused). */
const HOME_CACHES = ["Library/Caches", ".cache", ".npm/_cacache", "go/pkg/mod", ".cargo/registry", ".gradle/caches"];

/** A string as a Seatbelt regex literal's body (POSIX extended), every special character escaped. */
function rx(s: string): string {
  return s.replace(/[.^$|?*+()[\]{}\\]/g, "\\$&");
}

/** A string as a Seatbelt string literal. */
function lit(s: string): string {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export type SeatbeltOptions = Readonly<{
  /** Real paths the run may write (the project, scratch, temporary folders). */
  writeRoots: readonly string[];
  home: string;
  /** Extra files the run may not read (the project's secret files), real paths. */
  secretFiles?: readonly string[];
}>;

/** The Seatbelt profile for a contained run. */
export function seatbeltProfile(o: SeatbeltOptions): string {
  const g = guardedNames();
  const deny: string[] = [];
  for (const d of g.dirs) {
    deny.push(`(regex #"/${rx(d)}(/|$)")`);
  }
  for (const f of g.files) {
    deny.push(`(regex #"/${rx(f)}$")`);
  }
  for (const [a, b] of g.pairs) {
    deny.push(`(regex #"/${rx(a)}/${rx(b)}(/|$)")`);
  }
  for (const s of g.suffixes) {
    deny.push(`(regex #"${rx(s)}$")`);
  }
  for (const [a, b] of g.affixes) {
    deny.push(`(regex #"/${rx(a)}[^/]*${rx(b)}$")`);
  }
  const roots = [...new Set(o.writeRoots.filter((r) => path.isAbsolute(r)))];
  const caches = HOME_CACHES.map((c) => path.join(o.home, c));
  const exempt = roots.flatMap((r) => NAME_GUARD_EXEMPT.map((n) => `(regex #"^${rx(r)}/(.*/)?${rx(n)}/")`));
  const secrets = [
    ...HOME_SECRETS.map((s) => `(subpath ${lit(path.join(o.home, s))})`),
    ...(o.secretFiles ?? []).map((f) => `(literal ${lit(f)})`),
  ];
  return [
    "(version 1)",
    "(allow default)",
    // The network: none but this machine's own.
    "(deny network*)",
    '(allow network* (local ip "localhost:*") (remote ip "localhost:*"))',
    // Writes: nowhere but the roots, the caches and the devices a shell needs.
    "(deny file-write*)",
    `(allow file-write* ${[...roots, ...caches].map((r) => `(subpath ${lit(r)})`).join(" ")} (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty") (regex #"^/dev/fd/") (regex #"^/dev/tty") (regex #"^/dev/pty"))`,
    // Never a file or folder that configures what runs later, wherever it is ...
    `(deny file-write* ${deny.join(" ")})`,
    // ... except inside a dependency tree nobody reads as configuration (node_modules, .venv).
    ...(exempt.length ? [`(allow file-write* ${exempt.join(" ")})`] : []),
    // No credential store, no secret file of the project.
    `(deny file-read* file-write* ${secrets.join(" ")})`,
    "",
  ].join("\n");
}

let works: boolean | null = null;

/**
 * Is this Mac's Seatbelt usable as Enclawed's containment? sandbox-exec exists, and the profile,
 * tried against a throwaway folder, lets an ordinary file be written there and refuses a
 * configuring file (.envrc). Probed once per process.
 */
export function seatbeltWorks(platform: string = process.platform): boolean {
  if (platform !== "darwin") {
    return false;
  }
  if (works !== null) {
    return works;
  }
  works = false;
  if (!fs.existsSync(SANDBOX_EXEC)) {
    return works;
  }
  let dir: string | null = null;
  try {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-seatbelt-")));
    const profile = seatbeltProfile({ writeRoots: [dir], home: os.homedir() });
    const r = spawnSync(
      SANDBOX_EXEC,
      [
        "-p",
        profile,
        "/bin/sh",
        "-c",
        // An ordinary file is written; a configuring file is refused; the network is off (an
        // outbound connection fails; offline, it fails too, which proves nothing but harms nothing).
        'touch "$1/ok" && { touch "$1/.envrc" 2>/dev/null && echo planted || echo refused; } && { /usr/bin/nc -z -G 3 1.1.1.1 443 >/dev/null 2>&1 && echo net || echo nonet; }',
        "sh",
        dir,
      ],
      { encoding: "utf8", timeout: 20_000, env: { PATH: "/usr/bin:/bin" } },
    );
    works =
      r.status === 0 &&
      r.stdout.trim() === "refused\nnonet" &&
      fs.existsSync(path.join(dir, "ok")) &&
      !fs.existsSync(path.join(dir, ".envrc"));
  } catch {
    works = false;
  } finally {
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  return works;
}

/** For tests: forget the probe. */
export function resetSeatbeltForTest(value: boolean | null = null): void {
  works = value;
}

/** A word in single quotes for /bin/sh. */
function sq(s: string): string {
  return `'${s.replace(/'/g, "'\\''")}'`;
}

/**
 * The command that runs `command` contained on this Mac: sandbox-exec with the profile, a shell
 * that first drops the secret-named variables, then runs the command in `cwd`.
 */
export function seatbeltCommand(
  command: string,
  o: SeatbeltOptions & Readonly<{ cwd: string }>,
): string {
  const profile = seatbeltProfile(o);
  const scrub =
    'for __v in $(/usr/bin/env | /usr/bin/sed -n "s/=.*//p"); do case "$__v" in *TOKEN*|*SECRET*|*PASSWORD*|*PASSWD*|*_KEY|*API_KEY*|*CREDENTIAL*|AWS_*|ANTHROPIC_*|OPENAI_*|GITHUB_*|GH_*|NPM_*) unset "$__v";; esac; done; unset __v';
  return `${SANDBOX_EXEC} -p ${sq(profile)} /bin/bash -c ${sq(`${scrub}; cd ${sq(o.cwd)} && ${command}`)}`;
}
