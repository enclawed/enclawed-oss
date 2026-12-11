import { r as guardedNames, t as NAME_GUARD_EXEMPT } from "./name-guard-D8HWDZqO.js";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import os from "node:os";
//#region src/enclawed/containment/seatbelt.ts
const SANDBOX_EXEC = "/usr/bin/sandbox-exec";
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
	"Library/Application Support/com.apple.TCC"
];
/** Cache folders under the home folder a build or test run writes (writable, configuring names still refused). */
const HOME_CACHES = [
	"Library/Caches",
	".cache",
	".npm/_cacache",
	"go/pkg/mod",
	".cargo/registry",
	".gradle/caches"
];
/** A string as a Seatbelt regex literal's body (POSIX extended), every special character escaped. */
function rx(s) {
	return s.replace(/[.^$|?*+()[\]{}\\]/g, "\\$&");
}
/** A string as a Seatbelt string literal. */
function lit(s) {
	return `"${s.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`;
}
/** The Seatbelt profile for a contained run. */
function seatbeltProfile(o) {
	const g = guardedNames();
	const deny = [];
	for (const d of g.dirs) deny.push(`(regex #"/${rx(d)}(/|$)")`);
	for (const f of g.files) deny.push(`(regex #"/${rx(f)}$")`);
	for (const [a, b] of g.pairs) deny.push(`(regex #"/${rx(a)}/${rx(b)}(/|$)")`);
	for (const s of g.suffixes) deny.push(`(regex #"${rx(s)}$")`);
	for (const [a, b] of g.affixes) deny.push(`(regex #"/${rx(a)}[^/]*${rx(b)}$")`);
	const roots = [...new Set(o.writeRoots.filter((r) => path.isAbsolute(r)))];
	const caches = HOME_CACHES.map((c) => path.join(o.home, c));
	const exempt = roots.flatMap((r) => NAME_GUARD_EXEMPT.map((n) => `(regex #"^${rx(r)}/(.*/)?${rx(n)}/")`));
	const secrets = [...HOME_SECRETS.map((s) => `(subpath ${lit(path.join(o.home, s))})`), ...(o.secretFiles ?? []).map((f) => `(literal ${lit(f)})`)];
	return [
		"(version 1)",
		"(allow default)",
		"(deny network*)",
		"(allow network* (local ip \"localhost:*\") (remote ip \"localhost:*\"))",
		"(deny file-write*)",
		`(allow file-write* ${[...roots, ...caches].map((r) => `(subpath ${lit(r)})`).join(" ")} (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty") (regex #"^/dev/fd/") (regex #"^/dev/tty") (regex #"^/dev/pty"))`,
		`(deny file-write* ${deny.join(" ")})`,
		...exempt.length ? [`(allow file-write* ${exempt.join(" ")})`] : [],
		`(deny file-read* file-write* ${secrets.join(" ")})`,
		""
	].join("\n");
}
let works = null;
/**
* Is this Mac's Seatbelt usable as Enclawed's containment? sandbox-exec exists, and the profile,
* tried against a throwaway folder, lets an ordinary file be written there and refuses a
* configuring file (.envrc). Probed once per process.
*/
function seatbeltWorks(platform = process.platform) {
	if (platform !== "darwin") return false;
	if (works !== null) return works;
	works = false;
	if (!fs.existsSync("/usr/bin/sandbox-exec")) return works;
	let dir = null;
	try {
		dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-seatbelt-")));
		const r = spawnSync(SANDBOX_EXEC, [
			"-p",
			seatbeltProfile({
				writeRoots: [dir],
				home: os.homedir()
			}),
			"/bin/sh",
			"-c",
			"touch \"$1/ok\" && { touch \"$1/.envrc\" 2>/dev/null && echo planted || echo refused; } && { /usr/bin/nc -z -G 3 1.1.1.1 443 >/dev/null 2>&1 && echo net || echo nonet; }",
			"sh",
			dir
		], {
			encoding: "utf8",
			timeout: 2e4,
			env: { PATH: "/usr/bin:/bin" }
		});
		works = r.status === 0 && r.stdout.trim() === "refused\nnonet" && fs.existsSync(path.join(dir, "ok")) && !fs.existsSync(path.join(dir, ".envrc"));
	} catch {
		works = false;
	} finally {
		if (dir) fs.rmSync(dir, {
			recursive: true,
			force: true
		});
	}
	return works;
}
/** A word in single quotes for /bin/sh. */
function sq(s) {
	return `'${s.replace(/'/g, "'\\''")}'`;
}
/**
* The command that runs `command` contained on this Mac: sandbox-exec with the profile, a shell
* that first drops the secret-named variables, then runs the command in `cwd`.
*/
function seatbeltCommand(command, o) {
	return `${SANDBOX_EXEC} -p ${sq(seatbeltProfile(o))} /bin/bash -c ${sq(`for __v in \$(/usr/bin/env | /usr/bin/sed -n "s/=.*//p"); do case "\$__v" in *TOKEN*|*SECRET*|*PASSWORD*|*PASSWD*|*_KEY|*API_KEY*|*CREDENTIAL*|AWS_*|ANTHROPIC_*|OPENAI_*|GITHUB_*|GH_*|NPM_*) unset "\$__v";; esac; done; unset __v; cd ${sq(o.cwd)} && ${command}`)}`;
}
//#endregion
export { seatbeltWorks as i, seatbeltCommand as n, seatbeltProfile as r, SANDBOX_EXEC as t };
