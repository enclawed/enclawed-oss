import { n as inNonInitialUserNamespace } from "./userns-Om3FzFOv.js";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
//#region src/enclawed/adapter/git-programs.ts
const BOOLEAN = /^(true|false|yes|no|on|off|1|0)?$/i;
/** A pager value that runs nothing of its own: no pager, or `cat`. */
const INERT_PAGER = /^(?:|cat)$/;
/**
* Keys no read-only command acts on as a program (as `section.key`, or
* `section.*.key` with a subsection): data git reads, or settings only
* commands outside the read-only list consult (commit, merge, rebase, push,
* fetch and the network: credential helpers, ssh, http). Not here, so
* counted for every command: extensions.partialClone and remote.*.promisor
* (a missing object is fetched lazily, over the network, by any read),
* core.worktree (the work tree is elsewhere), core.fsmonitor = true (git
* starts its daemon), trace2.* (git writes its trace to a file or socket),
* and every key Enclawed does not know.
*/
const READ_INERT = new RegExp("^(?:" + [
	"core\\.(?:repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks|autocrlf|safecrlf|eol|quotepath|abbrev|compression|loosecompression|editor|excludesfile|attributesfile|whitespace|untrackedcache|checkstat|trustctime|preloadindex|commitgraph|multipackindex|splitindex|sparsecheckout|sparsecheckoutcone|longpaths|fscache|packedgitwindowsize|packedgitlimit|deltabasecachesize|bigfilethreshold|warnambiguousrefs|sharedrepository|protecthfs|protectntfs|checkroundtripencoding|fsync|fsyncmethod|fsyncobjectfiles|askpass|sshcommand|gitproxy|commentchar|commentstring|notesref|hookspath|pager)",
	"core\\.fsmonitor=(?:false|no|off|0|)",
	"(?:user|author|committer|init|color|advice|i18n|credential|pull|push|rebase|merge|mergetool|difftool|status|log|format|pretty|blame|grep|fetch|help|commit|tag|index|feature|pack|protocol|http|url|sendemail|am|apply|rerere|transfer|receive|uploadpack|lfs|alias|column|interactive|add|checkout|clone|reset|stash|worktree|notes|mailmap|versionsort|sequence|trailer|gc|maintenance|bundle|submodule|branch|remote|ssh)\\.(?!\\*\\.)[^=]+",
	"extensions\\.(?:objectformat|compatobjectformat|worktreeconfig|refstorage|noop|preciousobjects)",
	"safe\\.(?:directory|barerepository)",
	"remote\\.\\*\\.(?:url|pushurl|fetch|push|tagopt|mirror|prune|prunetags|skipdefaultupdate|skipfetchall|followremotehead|receivepack|uploadpack|proxy|proxyauthmethod)",
	"branch\\.\\*\\.(?:remote|merge|rebase|pushremote|description)",
	"submodule\\.\\*\\.(?:url|active|branch|ignore|shallow|fetchrecursesubmodules)",
	"(?:credential|http|url|color|pretty|mergetool|difftool|merge|lfs|trailer|alias|sendemail)\\.\\*\\.[^=]+",
	"diff\\.(?:tool|guitool|renames|renamelimit|algorithm|mnemonicprefix|noprefix|srcprefix|dstprefix|colormoved|colormovedws|context|interhunkcontext|indentheuristic|relative|statgraphwidth|statnamewidth|submodule|ignoresubmodules|wserrorhighlight|dirstat|suppressblankempty|orderfile|autorefreshindex|trustexitcode|statcount|colormovedws)",
	"diff\\.\\*\\.(?:xfuncname|funcname|binary|wordregex|cachetextconv)",
	"filter\\.\\*\\.required",
	"gpg\\.(?:format|mintrustlevel)",
	"gpg\\.\\*\\.(?:allowedsignersfile|revocationfile)"
].join("|") + ")$");
/** Is this key (with its value) one no read-only command acts on? */
function readInert(section, sub, key, value) {
	const name = sub === null ? `${section}.${key}` : `${section}.*.${key}`;
	if (section === "core" && key === "fsmonitor") return READ_INERT.test(`${name}=${value.toLowerCase()}`);
	if (section === "extensions" && key === "partialclone") return false;
	if (section === "remote" && sub !== null && (key === "promisor" || key === "partialclonefilter")) return false;
	return READ_INERT.test(name);
}
/** The kind a config entry counts as for read-only commands, or null (inert). */
function entryKind(section, sub, key, value) {
	return kindOf(section, sub, key, value) ?? (readInert(section, sub, key, value) ? null : "config");
}
/**
* Hooks only commands outside the read-only list run (commit, merge, rebase,
* checkout, switch, push, am, gc, send-email, p4). Any other name, known
* (post-index-change, reference-transaction, fsmonitor-watchman) or not,
* counts for every read-only command.
*/
const WRITE_ONLY_HOOKS = new Set([
	"applypatch-msg",
	"pre-applypatch",
	"post-applypatch",
	"pre-commit",
	"pre-merge-commit",
	"prepare-commit-msg",
	"commit-msg",
	"post-commit",
	"pre-rebase",
	"post-checkout",
	"post-merge",
	"pre-push",
	"pre-receive",
	"update",
	"proc-receive",
	"post-receive",
	"post-update",
	"push-to-checkout",
	"pre-auto-gc",
	"post-rewrite",
	"sendemail-validate",
	"p4-changelist",
	"p4-prepare-changelist",
	"p4-post-changelist",
	"p4-pre-submit"
]);
/** GIT_* variables of the session that change nothing a read-only command runs or reads. */
const READ_SAFE_GIT_ENV = new Set([
	"GIT_TERMINAL_PROMPT",
	"GIT_EDITOR",
	"GIT_SEQUENCE_EDITOR",
	"GIT_MERGE_AUTOEDIT",
	"GIT_OPTIONAL_LOCKS",
	"GIT_CONFIG_NOSYSTEM",
	"GIT_CONFIG_GLOBAL",
	"GIT_CONFIG_SYSTEM",
	"GIT_AUTHOR_NAME",
	"GIT_AUTHOR_EMAIL",
	"GIT_AUTHOR_DATE",
	"GIT_COMMITTER_NAME",
	"GIT_COMMITTER_EMAIL",
	"GIT_COMMITTER_DATE",
	"GIT_ASKPASS",
	"GIT_SSH",
	"GIT_SSH_COMMAND",
	"GIT_SSH_VARIANT",
	"GIT_NO_LAZY_FETCH",
	"GIT_ADVICE",
	"GIT_FLUSH",
	"GIT_CEILING_DIRECTORIES"
]);
/** The real path's file and every directory above it: root's, writable by no one else, no link. */
function systemOwnedProgram(real) {
	for (let d = real;; d = path.dirname(d)) {
		try {
			const st = fs.lstatSync(d);
			if (st.isSymbolicLink() || st.uid !== 0 || (st.mode & 18) !== 0) return false;
		} catch {
			return false;
		}
		if (d === path.dirname(d)) return true;
	}
}
/**
* Whether the git-lfs git starts for its filter is the system's own: the first
* git-lfs in the order git's filter shell finds it (git's exec directories,
* then PATH), with no relative PATH entry before it, and no shell start-up file
* the filter's shell would read (BASH_ENV, ENV); and the work tree's .lfsconfig,
* if any, configures no extension or transfer program.
*/
function lfsTrusted(env, top, systemProgram) {
	if ((env.BASH_ENV ?? "") !== "" || (env.ENV ?? "") !== "") return false;
	if (top !== null) try {
		if (/extension|transfer|standalone/i.test(fs.readFileSync(path.join(top, ".lfsconfig"), "utf8"))) return false;
	} catch (e) {
		if (e.code !== "ENOENT") return false;
	}
	const dirs = [
		...env.GIT_EXEC_PATH !== void 0 ? [env.GIT_EXEC_PATH] : [],
		"/usr/lib/git-core",
		"/usr/libexec/git-core",
		...(env.PATH ?? "").split(":")
	];
	for (const d of dirs) {
		if (!path.isAbsolute(d)) return false;
		const p = path.join(d, "git-lfs");
		let real;
		try {
			if (!fs.statSync(p).isFile()) return false;
			real = fs.realpathSync(p);
		} catch {
			continue;
		}
		return systemProgram(path.dirname(p)) && systemProgram(real);
	}
	return false;
}
/**
* The path a gitfile or a commondir file holds, read exactly as git reads it (setup.c
* read_gitfile_gently, get_common_dir_noenv): every trailing CR and LF removed and nothing
* else (a trailing blank or tab is part of the path: `gitdir: g ` names `g `, round 9), the
* path ending at a NUL byte, relative to `base` unless absolute. null: bytes that are not
* UTF-8 (a path Enclawed cannot name as git does).
*/
function gitPathOf(raw, base) {
	let end = raw.length;
	while (end > 0 && (raw[end - 1] === 10 || raw[end - 1] === 13)) end--;
	const nul = raw.subarray(0, end).indexOf(0);
	let text;
	try {
		text = new TextDecoder("utf-8", { fatal: true }).decode(raw.subarray(0, nul < 0 ? end : nul));
	} catch {
		return null;
	}
	return path.resolve(base, text);
}
/** A gitfile or commondir git reads and Enclawed cannot: the repository's configuration is not known. */
var UnreadableGitDir = class extends Error {};
/**
* A gitfile (`.git` that is a file) as git reads it (setup.c read_gitfile_gently): it must
* start with exactly `gitdir: ` and name a path after it (else git refuses the repository and
* runs nothing there: "invalid"); the path is relative to the gitfile's directory.
* "unreadable": git reads it but Enclawed cannot (a read error, a path that is not UTF-8).
*/
function readGitfile(dotgit) {
	let raw;
	try {
		raw = fs.readFileSync(dotgit);
	} catch (err) {
		return {
			kind: "unreadable",
			why: `${dotgit} could not be read (${err.message})`
		};
	}
	const head = Buffer.from("gitdir: ");
	if (raw.length < head.length || !raw.subarray(0, head.length).equals(head)) return { kind: "invalid" };
	let end = raw.length;
	while (end > 0 && (raw[end - 1] === 10 || raw[end - 1] === 13)) end--;
	if (end <= head.length) return { kind: "invalid" };
	const dir = gitPathOf(raw.subarray(head.length, end), path.dirname(dotgit));
	return dir === null ? {
		kind: "unreadable",
		why: `${dotgit} names a path that is not UTF-8`
	} : {
		kind: "dir",
		dir
	};
}
/**
* A git directory's commondir file as git reads it (setup.c get_common_dir_noenv), the common
* directory it names relative to `gitDir`; "none": no such file (not a linked worktree). A
* commondir git cannot read stops git (it dies): read as none, the git directory's own files
* still checked. "unreadable": a path that is not UTF-8.
*/
function readCommondir(gitDir) {
	const f = path.join(gitDir, "commondir");
	let raw;
	try {
		raw = fs.readFileSync(f);
	} catch {
		return { kind: "none" };
	}
	const dir = gitPathOf(raw, gitDir);
	return dir === null ? {
		kind: "unreadable",
		why: `${f} names a path that is not UTF-8`
	} : {
		kind: "dir",
		dir
	};
}
/**
* A directory git takes for a repository's git directory (setup.c is_git_directory): a HEAD that
* is a symbolic ref or an object name, an objects directory and a refs directory (or a commondir
* that has them). An empty or partial .git is no repository: git looks on (round 8: an empty
* vendor/x/.git beside a bare-style vendor/x whose config sets core.fsmonitor).
*/
function isGitDirectory(p) {
	let head;
	try {
		head = fs.readFileSync(path.join(p, "HEAD"), "utf8");
	} catch {
		return false;
	}
	if (!/^ref: refs\/|^[0-9a-f]{40}(?:[0-9a-f]{24})?\s*$/.test(head)) return false;
	const c = readCommondir(p);
	if (c.kind === "unreadable") return true;
	const common = c.kind === "dir" ? c.dir : p;
	const isDir = (d) => {
		try {
			return fs.statSync(d).isDirectory();
		} catch {
			return false;
		}
	};
	return isDir(path.join(common, "objects")) && isDir(path.join(common, "refs"));
}
/**
* The git directory git uses for a command run in `dir`, looked for as git does at this one
* level: DIR/.git (a gitfile's gitdir, or a directory that is a git directory), else DIR itself
* when it is a git directory (a bare repository, or a work tree's git directory set beside it);
* else null, and the caller looks in the parent (git's discovery).
*/
function gitDirOf(dir) {
	const dotgit = path.join(dir, ".git");
	let st = null;
	try {
		st = fs.statSync(dotgit);
	} catch {
		st = null;
	}
	if (st?.isFile()) {
		const g = readGitfile(dotgit);
		if (g.kind === "unreadable") throw new UnreadableGitDir(g.why);
		return g.kind === "dir" ? g.dir : dotgit;
	}
	if (st?.isDirectory() && isGitDirectory(dotgit)) return dotgit;
	return isGitDirectory(dir) ? dir : null;
}
/**
* git-lfs's filter as `git lfs install` (and `--skip-smudge`) writes it, git-lfs 2 and 3.
* Its clean runs on status, diff and the other index readers; it hashes a file into
* .git/lfs/objects and starts no other program unless an lfs.extension is configured.
*/
const LFS_FILTER = {
	clean: ["git-lfs clean -- %f"],
	smudge: ["git-lfs smudge -- %f", "git-lfs smudge --skip -- %f"],
	process: ["git-lfs filter-process", "git-lfs filter-process --skip"]
};
/** One config line's kind of program (section and key already lowercased), or null. */
function kindOf(section, sub, key, value) {
	if (section === "include" || section === "includeif") return key === "path" ? "include" : null;
	if (section === "hook") return "hook";
	if (section === "core") {
		if (key === "fsmonitor") return BOOLEAN.test(value) ? null : "fsmonitor";
		if (key === "pager") return INERT_PAGER.test(value) ? null : "pager";
		return null;
	}
	if (section === "pager") return BOOLEAN.test(value) || INERT_PAGER.test(value) ? null : "pager";
	if ((section === "pretty" || section === "format" && key === "pretty") && /%G/.test(value)) return "gpg";
	if (section === "filter" && sub !== null) {
		if (![
			"clean",
			"smudge",
			"process"
		].includes(key)) return null;
		return sub === "lfs" && (LFS_FILTER[key] ?? []).includes(value) ? "lfs" : "filter";
	}
	if (section === "lfs" && sub !== null && /^extension(?:\.|$)/i.test(sub)) return "filter";
	if (section === "diff") {
		if (sub === null) return key === "external" ? "diff-command" : null;
		if (key === "textconv") return "textconv";
		return key === "command" ? "diff-command" : null;
	}
	if (section === "gpg") return key === "program" || key === "defaultkeycommand" ? "gpg" : null;
	if (section === "log" && key === "showsignature") return BOOLEAN.test(value) && !/^(true|yes|on|1)$/i.test(value) ? null : "gpg";
	return null;
}
/**
* The entries of one config file, and its lines git could read in a way this
* parser does not (a continued line, a line that is not a key: risks).
* null: the file exists but could not be read. A missing file has none.
*/
function configFile(f) {
	let text;
	try {
		text = fs.readFileSync(f, "utf8");
	} catch (err) {
		const code = err.code;
		return code === "ENOENT" || code === "ENOTDIR" ? {
			entries: [],
			risks: []
		} : null;
	}
	const entries = [];
	const risks = [];
	let section = "";
	let sub = null;
	for (const raw of text.split(/\r?\n/)) {
		if (/\\\s*$/.test(raw.replace(/\s[#;].*$/, ""))) {
			risks.push(`${f}: ${raw.trim()}`);
			continue;
		}
		let l = raw.trim();
		if (l === "" || l.startsWith("#") || l.startsWith(";")) continue;
		const head = /^\[\s*([A-Za-z0-9.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\](.*)$/.exec(l);
		if (head) {
			const name = head[1].toLowerCase();
			const dot = name.indexOf(".");
			section = dot < 0 ? name : name.slice(0, dot);
			sub = head[2] !== void 0 ? head[2] : dot < 0 ? null : name.slice(dot + 1);
			l = head[3].trim();
			if (l === "" || l.startsWith("#") || l.startsWith(";")) continue;
		}
		const kv = /^([A-Za-z][A-Za-z0-9-]*)\s*(?:=\s*(.*))?$/.exec(l);
		if (!kv) {
			risks.push(`${f}: ${l}`);
			continue;
		}
		const value = (kv[2] ?? "").replace(/\s[#;].*$/, "").replace(/^"(.*)"$/, "$1").trim();
		entries.push({
			section,
			sub,
			key: kv[1].toLowerCase(),
			value,
			line: `${f}: ${l}`
		});
	}
	return {
		entries,
		risks
	};
}
/** A listed key (section[.sub].key, as git prints it) split; the subsection keeps its case. */
function splitKey(full) {
	const first = full.indexOf(".");
	const last = full.lastIndexOf(".");
	if (first < 0) return {
		section: full.toLowerCase(),
		sub: null,
		key: ""
	};
	return {
		section: full.slice(0, first).toLowerCase(),
		sub: last > first ? full.slice(first + 1, last) : null,
		key: full.slice(last + 1).toLowerCase()
	};
}
/** git's boolean environment variables (git_env_bool): a true value. */
function envTrue(v) {
	return v !== void 0 && /^(?:1|true|yes|on)$/i.test(v.trim());
}
/**
* The global and system configuration files git reads with `env` (git v2.53:
* GIT_CONFIG_SYSTEM or /etc/gitconfig unless GIT_CONFIG_NOSYSTEM;
* GIT_CONFIG_GLOBAL, or $XDG_CONFIG_HOME/git/config and ~/.gitconfig), read
* here without following an include (an include counts as a risk).
*/
function outerFromFiles(env) {
	const files = [];
	if (!envTrue(env.GIT_CONFIG_NOSYSTEM)) files.push({
		scope: "system",
		file: env.GIT_CONFIG_SYSTEM ?? (process.platform === "win32" ? "" : "/etc/gitconfig")
	});
	if (env.GIT_CONFIG_GLOBAL !== void 0) files.push({
		scope: "global",
		file: env.GIT_CONFIG_GLOBAL
	});
	else {
		const xdg = env.XDG_CONFIG_HOME || (env.HOME ? path.join(env.HOME, ".config") : "");
		if (xdg) files.push({
			scope: "global",
			file: path.join(xdg, "git", "config")
		});
		if (env.HOME) files.push({
			scope: "global",
			file: path.join(env.HOME, ".gitconfig")
		});
	}
	const out = [];
	for (const { scope, file } of files) {
		if (file === "" || file === "/dev/null") continue;
		const r = configFile(path.resolve(file));
		if (!r) return null;
		if (r.risks.length) out.push({
			scope,
			key: "include.path",
			value: r.risks[0]
		});
		for (const e of r.entries) out.push({
			scope,
			key: e.sub === null ? `${e.section}.${e.key}` : `${e.section}.${e.sub}.${e.key}`,
			value: e.value
		});
	}
	return out;
}
/**
* What the session's environment makes a git command start or read beyond
* what read-only git may (a pager, a GIT_* variable outside READ_SAFE_GIT_ENV
* but the shell prompt's GIT_PS1_*): one entry per variable.
*/
function sessionGitEnvPrograms(env) {
	const out = [];
	for (const name of Object.keys(env).toSorted()) {
		const value = env[name];
		if (value === void 0) continue;
		if (name === "GIT_PAGER" || name === "PAGER") {
			if (!INERT_PAGER.test(value.trim()) && !(name === "PAGER" && /^(?:less|more)$/.test(value.trim()))) out.push({
				kind: "pager",
				line: `the session's environment sets ${name}=${value}`
			});
		} else if (name.startsWith("GIT_") && !READ_SAFE_GIT_ENV.has(name) && !name.startsWith("GIT_PS1_")) out.push({
			kind: "config",
			line: `the session's environment sets ${name}`
		});
	}
	return out;
}
/**
* The programs git can start for a read-only command run in `cwd`, with the
* session's environment (opts.env): the session's GIT_* variables and pager,
* the global and system configuration git reads with it, the repository's
* own configuration files, its hooks (core.hooksPath from any scope, else
* the git and common directories' hooks), the same in each submodule. null:
* something could not be read (callers treat that as a risk).
*/
function gitProgramsOf(cwd, opts = {}) {
	const before = writeHooksRun;
	writeHooksRun = opts.runs ?? null;
	try {
		return gitProgramsOfInner(cwd, opts);
	} finally {
		writeHooksRun = before;
	}
}
function gitProgramsOfInner(cwd, opts = {}) {
	const env = opts.env ?? process.env;
	const out = [...sessionGitEnvPrograms(env)];
	let dir = path.resolve(cwd);
	let gitDir = null;
	for (;;) {
		try {
			gitDir = gitDirOf(dir);
		} catch (err) {
			if (err instanceof UnreadableGitDir) return null;
			throw err;
		}
		if (gitDir) break;
		const parent = path.dirname(dir);
		if (parent === dir) break;
		dir = parent;
	}
	const listed = opts.outer ? opts.outer(gitDir, env) : null;
	const outer = opts.outer ? listed : outerFromFiles(env);
	if (!outer) return null;
	const lfsOk = lfsTrusted(env, gitDir ? dir : null, opts.systemProgram ?? systemOwnedProgram);
	const decided = (k) => k === "lfs" && !lfsOk ? "filter" : k;
	let outerHooksPath = null;
	for (const e of outer) {
		if (![
			"system",
			"global",
			"command"
		].includes(e.scope)) continue;
		const { section, sub, key } = splitKey(e.key);
		if (writeHooksRun && section === "includeif" && /^onbranch:/i.test(sub ?? "")) {
			out.push({
				kind: "config",
				line: `${e.scope} config: ${e.key} (configuration that changes with the branch)`
			});
			continue;
		}
		if (opts.outer && (section === "include" || section === "includeif") && key === "path") continue;
		const value = (e.value ?? "").trim();
		if (section === "core" && key === "hookspath") outerHooksPath = value;
		const kind = decided(entryKind(section, sub, key, value));
		if (kind) out.push({
			kind,
			line: `${e.scope} config: ${e.key}=${value}`
		});
	}
	if (!gitDir) return out;
	const own = programsIn(gitDir, {
		top: gitDir === dir ? null : dir,
		cwd: path.resolve(cwd),
		outerHooksPath,
		home: env.HOME ?? null,
		isModule: false,
		decided
	});
	return own === null ? null : [...out, ...own];
}
/** The hooks in these directories a read-only command may run (see WRITE_ONLY_HOOKS). */
/** Set by gitProgramsOf for the length of one (synchronous) call: the hooks a writing command runs. */
let writeHooksRun = null;
function hooksIn(dirs, out) {
	for (const d of new Set(dirs)) {
		let names;
		try {
			names = fs.readdirSync(d);
		} catch (err) {
			const code = err.code;
			if (code !== "ENOENT" && code !== "ENOTDIR") out.push({
				kind: "hook",
				line: `${d}: a hooks directory Enclawed could not read`
			});
			continue;
		}
		for (const n of names.toSorted()) if (!n.endsWith(".sample") && (writeHooksRun?.(n.toLowerCase()) === true || !WRITE_ONLY_HOOKS.has(n.toLowerCase()))) out.push({
			kind: "hook",
			line: `${path.join(d, n)} (a hook git may run for ${writeHooksRun ? "this command" : "a read-only command"})`
		});
	}
}
function programsIn(gitDir, where) {
	const files = [path.join(gitDir, "config"), path.join(gitDir, "config.worktree")];
	let commonDir = gitDir;
	const common = readCommondir(gitDir);
	if (common.kind === "unreadable") return null;
	if (common.kind === "dir") {
		commonDir = common.dir;
		files.push(path.join(commonDir, "config"));
	}
	const out = [];
	let hooksPath = null;
	let worktree = null;
	for (const f of files) {
		const r = configFile(f);
		if (!r) return null;
		for (const line of r.risks) out.push({
			kind: "include",
			line
		});
		for (const e of r.entries) {
			if (e.section === "core" && e.key === "hookspath") hooksPath = e.value;
			if (e.section === "core" && e.key === "worktree") {
				worktree = e.value;
				if (where.isModule) continue;
			}
			const kind = where.decided(entryKind(e.section, e.sub, e.key, e.value));
			if (kind) out.push({
				kind,
				line: e.line
			});
		}
	}
	const hp = hooksPath ?? where.outerHooksPath;
	if (hp !== null && hp !== "") if (hp.startsWith("%(prefix)")) out.push({
		kind: "hook",
		line: `core.hooksPath ${hp}: a place Enclawed does not resolve`
	});
	else {
		const expanded = hp === "~" || hp.startsWith("~/") ? where.home ? path.join(where.home, hp.slice(1)) : null : hp.startsWith("~") ? null : hp;
		if (expanded === null) out.push({
			kind: "hook",
			line: `core.hooksPath ${hp}: a place Enclawed does not resolve`
		});
		else hooksIn([
			where.top,
			worktree === null ? null : path.resolve(gitDir, worktree),
			gitDir,
			path.dirname(gitDir),
			where.cwd
		].filter((b) => b !== null).map((b) => path.resolve(b, expanded)), out);
	}
	else hooksIn([path.join(gitDir, "hooks"), path.join(commonDir, "hooks")], out);
	if (!where.isModule) {
		const found = submoduleGitDirs(gitDir, worktree !== null ? path.resolve(gitDir, worktree) : where.top);
		if (typeof found === "string") out.push({
			kind: "include",
			line: `${gitDir}: ${found}`
		});
		for (const m of typeof found === "string" ? [] : found) {
			const inner = programsIn(m, {
				top: null,
				cwd: m,
				outerHooksPath: where.outerHooksPath,
				home: where.home,
				isModule: true,
				decided: where.decided
			});
			if (inner === null) return null;
			for (const p of inner) out.push({
				kind: "include",
				line: `submodule ${m}: ${p.line}`
			});
		}
	}
	return out;
}
const MAX_SUBMODULES = 512;
const MAX_SUBMODULE_DEPTH = 8;
/**
* Every git directory git may run in for a command of the repository at
* `gitDir` (work tree `top`, null: none): its absorbed submodules
* (.git/modules/**) and, recursively, each submodule of a work tree as git
* finds it. A reason string: a submodule whose git directory Enclawed cannot
* resolve as git does, or more than it reads (callers count that as a risk).
*/
function submoduleGitDirs(gitDir, top) {
	const seen = /* @__PURE__ */ new Set();
	const walked = /* @__PURE__ */ new Set();
	const out = [];
	const add = (d) => {
		let key = d;
		try {
			key = fs.realpathSync(d);
		} catch {}
		if (!seen.has(key)) {
			seen.add(key);
			out.push(d);
		}
		return out.length > MAX_SUBMODULES ? "more submodules than Enclawed reads" : null;
	};
	const walk = (g, t, depth) => {
		if (depth > MAX_SUBMODULE_DEPTH) return "submodules nested deeper than Enclawed reads";
		const absorbed = moduleDirsOf(g);
		if (!absorbed) return "more submodules than Enclawed reads";
		for (const m of absorbed) {
			const why = add(m);
			if (why) return why;
		}
		if (t === null) return null;
		const paths = workTreeSubmodulePaths(g, t);
		if (typeof paths === "string") return paths;
		for (const rel of paths) {
			const abs = path.resolve(t, rel);
			if (abs !== t && !abs.startsWith(t + path.sep)) return `the submodule path ${rel} leads outside the work tree`;
			const dotgit = path.join(abs, ".git");
			let st;
			try {
				st = fs.lstatSync(dotgit);
			} catch (err) {
				const code = err.code;
				if (code === "ENOENT" || code === "ENOTDIR") continue;
				return `the submodule ${rel} could not be read`;
			}
			let sub;
			if (st.isDirectory()) sub = dotgit;
			else if (st.isFile()) {
				const g = readGitfile(dotgit);
				if (g.kind === "unreadable") return `the submodule ${rel}'s .git file could not be read`;
				if (g.kind === "invalid") return `the submodule ${rel}'s .git file names no git directory`;
				sub = g.dir;
			} else return `the submodule ${rel}'s .git is neither a directory nor a file`;
			const why = add(sub);
			if (why) return why;
			if (!walked.has(abs)) {
				walked.add(abs);
				const inner = walk(sub, abs, depth + 1);
				if (inner) return inner;
			}
		}
		return null;
	};
	return walk(gitDir, top, 0) ?? out;
}
/** The submodule paths of a work tree: .gitmodules' `path` values and the index's gitlinks; a reason string when they cannot be read. */
function workTreeSubmodulePaths(gitDir, top) {
	const out = /* @__PURE__ */ new Set();
	try {
		const text = fs.readFileSync(path.join(top, ".gitmodules"), "utf8");
		for (const m of text.matchAll(/^\s*path\s*=\s*(.*?)\s*$/gim)) out.add(m[1].replace(/^"(.*)"$/, "$1"));
	} catch (err) {
		const code = err.code;
		if (code !== "ENOENT" && code !== "ENOTDIR") return ".gitmodules could not be read";
	}
	const links = indexGitlinks(gitDir);
	if (typeof links === "string") return links;
	for (const l of links) out.add(l);
	return [...out].toSorted();
}
/** The repository's object id length in bytes: 32 with extensions.objectFormat = sha256, else 20. */
function objectIdBytes(gitDir) {
	for (const f of [path.join(gitDir, "config"), path.join(gitDir, "commondir")]) {
		let file = f;
		if (f.endsWith("commondir")) {
			const c = readCommondir(gitDir);
			if (c.kind !== "dir") continue;
			file = path.join(c.dir, "config");
		}
		const e = configFile(file)?.entries.find((x) => x.section === "extensions" && x.key === "objectformat");
		if (e) return e.value.toLowerCase() === "sha256" ? 32 : 20;
	}
	return 20;
}
/**
* The gitlink paths (submodules, mode 160000) of the repository's index
* (index versions 2, 3, 4). A reason string: an index Enclawed does not read
* whole (a split index, a sparse directory entry, an unknown version, a
* malformed entry). No index: none.
*/
function indexGitlinks(gitDir) {
	let buf;
	try {
		buf = fs.readFileSync(path.join(gitDir, "index"));
	} catch (err) {
		const code = err.code;
		return code === "ENOENT" || code === "ENOTDIR" ? [] : "the index could not be read";
	}
	try {
		if (fs.readdirSync(gitDir).some((n) => n.startsWith("sharedindex."))) return "a split index, which Enclawed does not read";
	} catch {
		return "the git directory could not be read";
	}
	const bad = "an index Enclawed does not read";
	if (buf.length < 12 || buf.toString("latin1", 0, 4) !== "DIRC") return bad;
	const version = buf.readUInt32BE(4);
	const count = buf.readUInt32BE(8);
	if (version < 2 || version > 4) return bad;
	const idLen = objectIdBytes(gitDir);
	const out = [];
	let at = 12;
	let prev = "";
	for (let i = 0; i < count; i++) {
		const start = at;
		const fixed = 40 + idLen + 2;
		if (at + fixed > buf.length) return bad;
		const mode = buf.readUInt32BE(at + 24);
		const flags = buf.readUInt16BE(at + 40 + idLen);
		at += fixed;
		if (flags & 16384) {
			if (version < 3 || at + 2 > buf.length) return bad;
			at += 2;
		}
		let name;
		if (version === 4) {
			let c = buf[at++];
			let strip = c & 127;
			while (c & 128) {
				if (at >= buf.length) return bad;
				c = buf[at++];
				strip = strip + 1 << 7 | c & 127;
			}
			const end = buf.indexOf(0, at);
			if (end < 0 || strip > Buffer.byteLength(prev)) return bad;
			const base = Buffer.from(prev);
			name = Buffer.concat([base.subarray(0, base.length - strip), buf.subarray(at, end)]).toString("utf8");
			at = end + 1;
		} else {
			const end = buf.indexOf(0, at);
			if (end < 0) return bad;
			name = buf.toString("utf8", at, end);
			at = start + (end - start + 8 & -8);
		}
		prev = name;
		const type = mode >>> 12 & 15;
		if (type === 4) return "a sparse index (a directory entry may hold submodules)";
		if (type === 14) out.push(name);
	}
	return out;
}
/** The git directories of a repository's submodules (.git/modules/**), bounded; null past the bound. */
function moduleDirsOf(gitDir) {
	const out = [];
	const stack = [[path.join(gitDir, "modules"), 0]];
	let budget = 2e4;
	while (stack.length) {
		const [d, depth] = stack.pop();
		if (budget-- <= 0 || depth > 32) return null;
		let entries;
		try {
			entries = fs.readdirSync(d, { withFileTypes: true });
		} catch {
			continue;
		}
		if (entries.some((e) => e.name === "HEAD") && entries.some((e) => e.name === "config")) out.push(d);
		const inObjects = path.basename(d) === "objects";
		for (const e of entries) {
			if (inObjects && (/^[0-9a-f]{2}$/i.test(e.name) || e.name === "pack" || e.name === "info")) continue;
			if (e.isDirectory()) stack.push([path.join(d, e.name), depth + 1]);
		}
	}
	return out;
}
const PATCH_FLAG = /^(-p|-u|--patch|--patch-with-stat|--patch-with-raw|--cc|-c|-W|--function-context|--word-diff(=.*)?|--color-words(=.*)?|-U\d*|--unified(=.*)?|--textconv)$/;
const NO_PATCH = /^(-s|--no-patch)$/;
const STAT_LIKE = /^(--stat(=.*)?|--numstat|--shortstat|--name-only|--name-status|--raw|--summary|--dirstat(=.*)?|--compact-summary)$/;
/** Does this read-only git command produce a patch (where diff drivers and textconv run)? */
function makesPatch(sub, args) {
	const opts = args.slice(0, args.includes("--") ? args.indexOf("--") : args.length);
	if (opts.some((a) => NO_PATCH.test(a))) return false;
	const wants = opts.some((a) => PATCH_FLAG.test(a));
	if (sub === "diff" || sub === "show") return wants || !opts.some((a) => STAT_LIKE.test(a));
	return wants;
}
const SHOW_BLOB_FLAG = /^(?:-p|-u|--patch|-s|--no-patch|-W|--function-context|--no-color|--color(?:=.*)?|--no-textconv|--no-ext-diff|--word-diff(?:=.*)?|--color-words(?:=.*)?|-U\d+|--unified=\d+|--stat(?:=.*)?|--name-only|--name-status|--raw|--no-renames|--abbrev(?:=\d+)?|--format=.*|--pretty(?:=.*)?|--oneline|--no-pager)$/;
/**
* git show whose every argument before `--` is a blob or tree by name
* (REV:path, :path) with no --textconv: it prints the object as stored and
* runs no textconv (measured, git v2.53: show REV:path, -p, --stat, -W,
* --word-diff, several REV:path, :path and REV: ran none; --textconv did).
*/
function showsObjectsOnly(args) {
	const before = optionsOf(args);
	const named = before.filter((a) => !a.startsWith("-"));
	return named.length > 0 && named.every((a) => a.includes(":")) && before.every((a) => !a.startsWith("-") || SHOW_BLOB_FLAG.test(a)) && before.length === args.length;
}
/** The options of a command, before any `--`. */
function optionsOf(args) {
	return args.slice(0, args.includes("--") ? args.indexOf("--") : args.length);
}
/**
* A pickaxe search (-S<string>, -G<regex>, also clustered after other short
* flags, and --pickaxe-regex): git runs textconv on every blob it searches,
* with or without a patch in the output (measured, git v2.53).
*/
function pickaxe(args) {
	return optionsOf(args).some((a) => /^-[A-Za-z]*[SG]/.test(a) || a === "--pickaxe-regex");
}
/**
* git status -v / --verbose (also clustered, -sv): the diff of staged
* changes runs textconv. Counted whatever the output format (with --short or
* --porcelain git v2.53 did not run it), the wider set.
*/
function statusVerbose(args) {
	return optionsOf(args).some((a) => a === "--verbose" || /^-[a-z]*v/.test(a));
}
/**
* The first configured program this read-only git command would start, or
* null. `global`: the options before the subcommand (only -C and --no-pager
* pass the allowlist).
*/
function gitCommandStarts(call, programs) {
	const { sub, args } = call;
	const has = (re) => args.some((a) => re.test(a));
	const dirty = sub === "describe" && has(/^--(dirty|broken)(=.*)?$/);
	const readsIndex = [
		"status",
		"diff",
		"blame",
		"grep",
		"ls-files",
		"check-ignore",
		"clean",
		"add",
		"switch",
		"checkout",
		"rm",
		"mv",
		"restore",
		"branch"
	].includes(sub) || dirty;
	for (const p of programs) switch (p.kind) {
		case "include":
		case "config": return p;
		case "hook": return p;
		case "fsmonitor":
			if (readsIndex) return p;
			break;
		case "filter":
			if ([
				"status",
				"diff",
				"blame",
				"ls-files",
				"clean",
				"add",
				"rm",
				"mv",
				"switch",
				"checkout",
				"restore",
				"merge",
				"stash"
			].includes(sub) || dirty) return p;
			break;
		case "lfs":
			if ([
				"switch",
				"checkout",
				"restore",
				"merge",
				"stash"
			].includes(sub)) return p;
			break;
		case "textconv":
			if (!optionsOf(args).includes("--no-textconv") && (sub === "blame" || sub === "status" && statusVerbose(args) || [
				"diff",
				"show",
				"log",
				"whatchanged"
			].includes(sub) && !(sub === "show" && showsObjectsOnly(args)) && (makesPatch(sub, args) || pickaxe(args)))) return p;
			break;
		case "diff-command":
			if (sub === "diff" && !has(/^--no-ext-diff$/)) return p;
			break;
		case "gpg":
			if ([
				"log",
				"show",
				"whatchanged",
				"shortlog",
				"rev-list"
			].includes(sub)) return p;
			break;
		case "pager":
			if (!(call.global ?? []).includes("--no-pager")) return p;
			break;
	}
	return null;
}
//#endregion
//#region src/enclawed/adapter/fs-probe.ts
function comparablePath(p) {
	return path.resolve(p).normalize("NFC").toLowerCase();
}
/** Is `child` inside (or equal to) `dir`? Compared case-insensitively after NFC (macOS and Windows fold case). */
function isInside(dir, child) {
	const d = comparablePath(dir);
	const c = comparablePath(child);
	if (c === d) return true;
	const rel = path.relative(d, c);
	return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}
/** Exact containment, no case folding: an allowance never matches by folding. */
function isInsideExact(dir, child) {
	const rel = path.relative(dir, child);
	return rel === "" || !rel.startsWith("..") && !path.isAbsolute(rel);
}
const WINDOWS_SEMANTICS_FS = new Set([
	16914839,
	1397114950,
	4283649346,
	4266872130,
	20859,
	19780,
	538032816,
	1397118030,
	1936094318,
	1702057286
]);
/**
* Is `p` (or its nearest existing ancestor) on a file system with Windows
* name semantics? Always on Windows; on Linux by the mount's type; a type
* that cannot be read counts as no.
*/
function windowsSemanticsFs(p, platform = process.platform, typeOf = (q) => fs.statfsSync(q).type) {
	if (platform === "win32") return true;
	if (platform !== "linux") return false;
	for (let probe = p;; probe = path.dirname(probe)) try {
		return WINDOWS_SEMANTICS_FS.has(Number(BigInt.asUintN(32, BigInt(typeOf(probe)))));
	} catch {
		if (path.dirname(probe) === probe) return false;
	}
}
/**
* The real path of `abs`'s longest existing prefix, with the rest appended.
* On Windows the prefix is the final path the file system reports (its 8.3
* short names expanded to long names), and on Windows or on a Windows file
* system mounted elsewhere (windowsSemanticsFs) each appended component
* loses its trailing dots and spaces, as Windows drops them when it creates
* the file (`.mcp.json.` creates `.mcp.json`). A component that still cannot be named
* (an alternate data stream, `name:stream`) is kept as given, which the
* exec-config rules refuse (rule-decisions.ts, execConfigParts).
*/
function realpathNearestSync(abs, platform = process.platform === "win32" ? "win32" : "posix") {
	const resolve = platform === "win32" ? fs.realpathSync.native : fs.realpathSync;
	let probe = abs;
	const rest = [];
	for (;;) try {
		const real = resolve(probe);
		const win = rest.length > 0 && (platform === "win32" || windowsSemanticsFs(real));
		const tail = rest.toReversed().map((c) => win ? c.replace(/[. ]+$/, "") || c : c);
		return tail.length ? path.join(real, ...tail) : real;
	} catch {
		const parent = path.dirname(probe);
		if (parent === probe) return abs;
		rest.push(path.basename(probe));
		probe = parent;
	}
}
/** ~, $HOME and ${HOME} at the start of a path, expanded. */
function expandHome(p, home) {
	if (!home) return p;
	return p.replace(/^~(?=$|\/)/, home).replace(/^\$\{?HOME\}?(?=$|\/)/, home);
}
function isProtectedPath(prot, absPaths) {
	for (const p of absPaths) {
		if (!p) continue;
		if (prot.paths.some((q) => isInside(q, p))) return true;
		if (prot.prefixes.some((x) => comparablePath(path.dirname(p)) === comparablePath(x.dir) && path.basename(p).toLowerCase().startsWith(x.basename))) return true;
	}
	return false;
}
const SYSTEM_BIN_DIRS = [
	"/usr/bin",
	"/bin",
	"/usr/sbin",
	"/sbin"
];
function overflowUid() {
	try {
		const n = Number(fs.readFileSync("/proc/sys/kernel/overflowuid", "utf8").trim());
		return Number.isInteger(n) ? n : 65534;
	} catch {
		return 65534;
	}
}
function systemBinaryUids(extra = []) {
	const base = process.platform === "linux" && inNonInitialUserNamespace() ? [0, overflowUid()] : [0];
	return [...new Set([...base, ...extra])];
}
/** The Android facts of this process, or null off Android. */
function androidSystem() {
	if (process.platform !== "android" || typeof process.getuid !== "function") return null;
	const users = (() => {
		try {
			return fs.readdirSync("/data/user").filter((u) => /^\d+$/.test(u));
		} catch {
			return ["0"];
		}
	})();
	return {
		uid: process.getuid(),
		appDataRoots: ["/data/data", ...users.map((u) => `/data/user/${u}`)],
		ownerUids: [0, 1e3]
	};
}
/** Where `p` is in an app's data: "prefix" (files/usr and below), "above" (the package and files dirs), or null. */
function androidPlace(p, a) {
	for (const root of a.appDataRoots) {
		if (!p.startsWith(`${root}/`)) continue;
		const parts = p.slice(root.length + 1).split("/");
		if (!/^[A-Za-z][\w.]*$/.test(parts[0] ?? "")) return null;
		if (parts.length === 1 || parts.length === 2 && parts[1] === "files") return "above";
		return parts[1] === "files" && parts[2] === "usr" ? "prefix" : null;
	}
	return null;
}
/**
* One directory of a trusted chain on Android: in the app's own data (its
* package and files directories, its prefix), the app's own and writable by
* no one else; above that (Android's /data/data, /data, /), root's or Android's
* system user's, writable by no other (group write only for those owners'
* groups, as Android's own /data and /data/data are).
*/
function androidDirOk(d, st, a) {
	if (androidPlace(d, a) !== null) return st.uid === a.uid && (st.mode & 18) === 0;
	if (a.appDataRoots.some((r) => r === d || r.startsWith(`${d === "/" ? "" : d}/`))) return a.ownerUids.includes(st.uid) && (st.mode & 2) === 0 && ((st.mode & 16) === 0 || a.ownerUids.includes(st.gid));
	return false;
}
/**
* On Android, the bin directory of the app prefix this node runs from (Termux's
* $PREFIX/bin, found from node's own real path, never from the environment), or null.
*/
function androidPrefixBin(a = androidSystem(), exec = process.execPath) {
	if (!a) return null;
	let real;
	try {
		real = fs.realpathSync(exec);
	} catch {
		return null;
	}
	if (androidPlace(real, a) !== "prefix") return null;
	const root = a.appDataRoots.find((r) => real.startsWith(`${r}/`));
	const pkg = real.slice(root.length + 1).split("/")[0];
	return path.join(root, pkg, "files", "usr", "bin");
}
/** Every directory from `dir` up to the root owned by one of `uids` and not group/other-writable. */
function trustedChain(dir, uids, android = androidSystem()) {
	const viaApp = android !== null && androidPlace(dir, android) === "prefix";
	for (let d = dir;;) {
		let st;
		try {
			st = fs.statSync(d);
		} catch {
			return false;
		}
		if (!(viaApp ? androidDirOk(d, st, android) : uids.includes(st.uid) && (st.mode & 18) === 0)) return false;
		const up = path.dirname(d);
		if (up === d || viaApp && d === (android.top ?? "/")) return true;
		d = up;
	}
}
/**
* Why `file` is not a trusted system executable, or null when it is: the
* file it resolves to (symlinks followed) is a regular executable owned by a
* system uid and not group/other-writable, and every directory above both the
* link and its target is too.
*/
function untrustedBinaryReason(file, uids = systemBinaryUids(), android = androidSystem()) {
	let real;
	let st;
	let linkDir;
	try {
		real = fs.realpathSync(file);
		st = fs.statSync(real);
		linkDir = fs.realpathSync(path.dirname(file));
	} catch (err) {
		return err.code ?? "UNKNOWN";
	}
	if (!st.isFile() || (st.mode & 73) === 0) return `${real} is not an executable file`;
	const appOwn = android !== null && androidPlace(real, android) === "prefix" && st.uid === android.uid;
	if (!uids.includes(st.uid) && !appOwn || (st.mode & 18) !== 0) return `${real} is owned by uid ${st.uid} or writable by group or other`;
	if (!trustedChain(path.dirname(real), uids, android) || !trustedChain(linkDir, uids, android)) return `a directory above ${real} is not a system directory`;
	return null;
}
/**
* Does the file (on the host, as the host runs it) start with an ELF or Mach-O
* magic number: a native image, not a script.
*/
function nativeImage(file) {
	let fd = null;
	try {
		fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
		const b = Buffer.alloc(4);
		if (fs.readSync(fd, b, 0, 4, 0) !== 4) return false;
		const m = b.readUInt32BE(0);
		return m === 2135247942 || m === 4277009102 || m === 4277009103 || m === 3472551422 || m === 3489328638 || m === 3405691582;
	} catch {
		return false;
	} finally {
		if (fd !== null) fs.closeSync(fd);
	}
}
function trustedBinary(name, dirs = [...SYSTEM_BIN_DIRS, ...((p) => p ? [p] : [])(androidPrefixBin())], o = {}) {
	if (!/^[A-Za-z0-9._-]+$/.test(name)) return null;
	const uids = systemBinaryUids(o.testUids ?? []);
	for (const d of dirs) {
		const p = path.join(d, name);
		if (untrustedBinaryReason(p, uids) === null) return fs.realpathSync(p);
	}
	return null;
}
/**
* Whether git keeps a copy of the file. Repository config that could start a
* program during the lookup is neutralized, no GIT_* variable from the
* environment is passed on, and the name is matched literally, never as a
* pattern.
*/
function gitTrackingOf(realPath, opts = {}) {
	const run = opts.run ?? ((c, a, o) => spawnSync(c, [...a], {
		...o,
		encoding: "utf8"
	}));
	const dir = path.dirname(realPath);
	const base = path.basename(realPath);
	const env = {};
	for (const [k, v] of Object.entries(process.env)) if (!k.startsWith("GIT_") && typeof v === "string") env[k] = v;
	env.GIT_OPTIONAL_LOCKS = "0";
	const gitBin = opts.gitBin !== void 0 ? opts.gitBin : process.platform === "win32" ? "git" : trustedBinary("git");
	if (!gitBin) return "unknown";
	const git = (args) => run(gitBin, [
		"-c",
		"core.fsmonitor=false",
		"-c",
		"core.untrackedCache=false",
		"-C",
		dir,
		...args
	], {
		timeout: 5e3,
		env,
		windowsHide: true
	});
	let r = git([
		"--literal-pathspecs",
		"ls-files",
		"--error-unmatch",
		"--",
		base
	]);
	if (r.error || r.status === null) r = git([
		"--literal-pathspecs",
		"ls-files",
		"--error-unmatch",
		"--",
		base
	]);
	if (r.error || r.status === null) return "unknown";
	if (r.status === 0) return "tracked";
	if (r.status === 128 && /not a git repository/i.test(r.stderr)) return "no-repo";
	if (r.status !== 1) return "unknown";
	return git([
		"check-ignore",
		"-q",
		"--",
		base
	]).status === 0 ? "ignored" : "untracked";
}
/**
* HEAD's tree of the repository holding `dir`: path relative to the
* repository's top (with "/") -> blob id, or null when it cannot be read.
* Read with `git ls-tree` (no index, no working tree: no filter, fsmonitor
* or hook runs), the same system git and scrubbed environment as
* gitTrackingOf.
*/
function gitCommittedTreeOf(dir, opts = {}) {
	const gitBin = opts.gitBin !== void 0 ? opts.gitBin : process.platform === "win32" ? "git" : trustedBinary("git");
	if (!gitBin) return null;
	const env = {};
	for (const [k, v] of Object.entries(process.env)) if (!k.startsWith("GIT_") && typeof v === "string") env[k] = v;
	env.GIT_OPTIONAL_LOCKS = "0";
	const run = (args) => spawnSync(gitBin, [
		"-c",
		"core.fsmonitor=false",
		"-c",
		"core.untrackedCache=false",
		"-C",
		dir,
		...args
	], {
		timeout: 1e4,
		env,
		windowsHide: true,
		encoding: "utf8",
		maxBuffer: 64 * 1024 * 1024
	});
	const top = run(["rev-parse", "--show-toplevel"]);
	if (top.status !== 0 || typeof top.stdout !== "string") return null;
	const r = run([
		"ls-tree",
		"-r",
		"-z",
		"--full-tree",
		"HEAD"
	]);
	if (r.status !== 0 || typeof r.stdout !== "string") return null;
	const blobs = /* @__PURE__ */ new Map();
	for (const rec of r.stdout.split("\0")) {
		const m = /^\d+ blob ([0-9a-f]+)\t(.*)$/s.exec(rec);
		if (m) blobs.set(m[2], m[1]);
	}
	return {
		top: top.stdout.trim(),
		blobs
	};
}
/** Inodes of every file under the given roots, with a work budget; `complete` is false when it ran out. */
function inodeIndex(roots, budget) {
	const map = /* @__PURE__ */ new Map();
	let left = budget;
	for (const root of roots) {
		const stack = [root];
		while (stack.length) {
			if (left-- <= 0) return {
				map,
				complete: false
			};
			const p = stack.pop();
			let st;
			try {
				st = fs.lstatSync(p);
			} catch {
				continue;
			}
			if (st.isFile()) map.set(`${st.dev}:${st.ino}`, p);
			else if (st.isDirectory()) try {
				for (const n of fs.readdirSync(p)) stack.push(path.join(p, n));
			} catch {}
		}
	}
	return {
		map,
		complete: true
	};
}
const RISKY_GIT_SECTION = /^\s*\[\s*(include|includeif|filter|gpg|pager|(diff|merge)\s+")/i;
const RISKY_GIT_KEY = /^\s*(fsmonitor|pager|hookspath|sshcommand|askpass|editor|external|showsignature|textconv|command|program|process|clean|smudge|driver)\s*(=|$)/i;
/** The repository git config line (with its file) that could make a git command in `cwd` start a program, or null. */
function gitConfigRiskOf(cwd) {
	let dir = path.resolve(cwd);
	for (;;) {
		let gitDir;
		try {
			gitDir = gitDirOf(dir);
		} catch (err) {
			if (err instanceof UnreadableGitDir) return `${err.message}: the repository git uses is not known`;
			throw err;
		}
		if (gitDir) {
			const files = [path.join(gitDir, "config"), path.join(gitDir, "config.worktree")];
			const common = readCommondir(gitDir);
			if (common.kind === "unreadable") return `${common.why}: the repository git uses is not known`;
			if (common.kind === "dir") files.push(path.join(common.dir, "config"));
			for (const f of files) {
				let text;
				try {
					text = fs.readFileSync(f, "utf8");
				} catch {
					continue;
				}
				for (const line of text.split(/\r?\n/)) {
					const l = line.replace(/[#;].*$/, "");
					if (RISKY_GIT_SECTION.test(l) || RISKY_GIT_KEY.test(l)) return `${f}: ${l.trim()}`;
				}
			}
			return null;
		}
		const parent = path.dirname(dir);
		if (parent === dir) return null;
		dir = parent;
	}
}
const PROTECTED_WALK_BUDGET = 2e4;
const PRECOMPUTED_INDEX_BUDGET = 5e4;
const LIVE_INDEX_BUDGET = 1500;
const inodeKey = (st) => `${st.dev}:${st.ino}`;
/**
* Breadth-first over `roots` (shallowest entries first), up to `budget`
* entries, adding each file's and directory's inode to `map` (directories
* too: a bind-mounted protected directory has its inode under another path).
* Returns whether the walk finished.
*/
function protectedWalk(roots, budget, map) {
	let left = budget;
	let queue = [...roots];
	while (queue.length > 0) {
		const next = [];
		for (const p of queue) {
			if (--left < 0) return false;
			let st;
			try {
				st = fs.lstatSync(p);
			} catch {
				continue;
			}
			if (!map.has(inodeKey(st))) map.set(inodeKey(st), p);
			if (st.isDirectory()) try {
				for (const n of fs.readdirSync(p)) next.push(path.join(p, n));
			} catch {}
		}
		queue = next;
	}
	return true;
}
function protectedLatchFiles(prot) {
	const out = [];
	for (const x of prot.prefixes) try {
		for (const n of fs.readdirSync(x.dir)) if (n.toLowerCase().startsWith(x.basename)) out.push(path.join(x.dir, n));
	} catch {}
	return out;
}
/**
* Write the protected inode index once at launch into a file the agent may
* not write (the adapter's session directory); the adapter keeps the digest
* in its session record and passes both as ProtectedSet.inodeIndex.
*/
function writeProtectedInodeIndex(prot, file) {
	const map = /* @__PURE__ */ new Map();
	const complete = protectedWalk([
		...prot.statePaths ?? [],
		...prot.paths,
		...protectedLatchFiles(prot)
	], PRECOMPUTED_INDEX_BUDGET, map);
	const text = JSON.stringify({
		v: 1,
		complete,
		entries: [...map]
	});
	fs.writeFileSync(file, text, {
		mode: 384,
		flag: "wx"
	});
	return {
		file,
		digest: createHash("sha256").update(text).digest("hex"),
		entries: map.size,
		complete
	};
}
/**
* The inodes of the protected files and directories: the precomputed index
* (while its digest still matches) plus a live, bounded walk of the state
* paths first, which also covers files created after launch. With no
* precomputed index the walk gets `budget`.
*/
function protectedInodeIndex(prot, budget = PROTECTED_WALK_BUDGET) {
	const map = /* @__PURE__ */ new Map();
	let precomputed = false;
	let complete = false;
	const pre = prot.inodeIndex;
	if (pre?.file && pre.digest) try {
		const text = fs.readFileSync(pre.file, "utf8");
		if (createHash("sha256").update(text).digest("hex") === pre.digest) {
			const doc = JSON.parse(text);
			if (Array.isArray(doc.entries)) {
				for (const e of doc.entries) if (Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "string") map.set(e[0], e[1]);
				precomputed = true;
				complete = doc.complete === true;
			}
		}
	} catch {}
	const live = protectedWalk([
		...prot.statePaths ?? [],
		...protectedLatchFiles(prot),
		...prot.paths
	], precomputed ? LIVE_INDEX_BUDGET : budget, map);
	return {
		map,
		complete: complete || live,
		precomputed
	};
}
/** The protected file or directory `p` is (by inode), or one of its ancestors is (a bind-mounted protected directory). */
function boundProtected(ix, p) {
	const live = (hit, st) => {
		if (!hit) return null;
		try {
			const now = fs.lstatSync(hit);
			if (inodeKey(now) === inodeKey(st) && now.isDirectory() === st.isDirectory() && now.isFile() === st.isFile()) return hit;
		} catch {}
		ix.map.delete(inodeKey(st));
		return null;
	};
	try {
		const st = fs.lstatSync(p);
		const hit = live(ix.map.get(inodeKey(st)), st);
		if (hit) return hit;
	} catch {}
	for (let d = path.dirname(p);; d = path.dirname(d)) {
		try {
			const st = fs.statSync(d);
			const hit = st.isDirectory() ? live(ix.map.get(inodeKey(st)), st) : null;
			if (hit) return hit;
		} catch {}
		if (path.dirname(d) === d) return null;
	}
}
const PROJECT_WALK_BUDGET = 2e4;
/**
* The project's exec-config file with the same inode as `st`, walking the
* project on the target's filesystem with a work budget. node_modules and
* .git/objects are skipped: never exec-config, and often huge (git objects
* are hard-linked by `git clone --local`).
*/
function execConfigInodeMatch(scope, st, budget = PROJECT_WALK_BUDGET) {
	const want = `${st.dev}:${st.ino}`;
	let left = budget;
	const stack = [scope.projectDir];
	while (stack.length) {
		const p = stack.pop();
		let s;
		try {
			s = fs.lstatSync(p);
		} catch {
			continue;
		}
		if (--left < 0) return {
			match: null,
			complete: false
		};
		if (s.isFile()) {
			if (`${s.dev}:${s.ino}` === want && scope.isExecConfig(p)) return {
				match: p,
				complete: true
			};
		} else if (s.isDirectory() && s.dev === st.dev) {
			let names;
			try {
				names = fs.readdirSync(p);
			} catch {
				continue;
			}
			for (const n of names) if (!(n === "node_modules" || n === "objects" && path.basename(p).toLowerCase() === ".git")) stack.push(path.join(p, n));
		}
	}
	return {
		match: null,
		complete: true
	};
}
/** The real filesystem probe. Inode indexes are built once per protected set. */
function nodeFsProbe(opts = {}) {
	const budget = opts.budget ?? 2e4;
	const indexes = /* @__PURE__ */ new WeakMap();
	const indexOf = (prot) => {
		let ix = indexes.get(prot);
		if (!ix) {
			ix = protectedInodeIndex(prot, budget);
			indexes.set(prot, ix);
		}
		return ix;
	};
	return {
		realpathNearest: (abs) => realpathNearestSync(abs),
		fileMode(p) {
			try {
				const st = fs.lstatSync(p);
				return st.isFile() ? st.mode & 4095 : null;
			} catch {
				return null;
			}
		},
		hardLink(realPath, prot, execConfig) {
			let st;
			try {
				st = fs.lstatSync(realPath);
			} catch {
				st = null;
			}
			const ix = prot ? indexOf(prot) : null;
			const bound = ix ? boundProtected(ix, realPath) : null;
			if (bound !== null) return {
				kind: "protected",
				nlink: st?.nlink ?? 0,
				match: bound
			};
			if (!st || !st.isFile()) return null;
			const undecided = ix !== null && st.nlink > 1 && !ix.complete;
			if (st.nlink <= 1) return null;
			const e = execConfig ? execConfigInodeMatch(execConfig, st, opts.projectBudget) : {
				match: null,
				complete: true
			};
			if (undecided) return {
				kind: "protected-unknown",
				nlink: st.nlink,
				match: e.match
			};
			if (e.match) return {
				kind: "exec-config",
				nlink: st.nlink,
				match: e.match
			};
			return {
				kind: "multiply-linked",
				nlink: st.nlink,
				complete: e.complete
			};
		},
		sameInodeAs(realPath, candidates) {
			let st;
			try {
				st = fs.statSync(realPath);
			} catch {
				return null;
			}
			if (!st.isFile()) return null;
			return inodeIndex(candidates, 2e3 * Math.max(1, candidates.length)).map.get(`${st.dev}:${st.ino}`) ?? null;
		},
		gitTracking: (p) => gitTrackingOf(p),
		gitConfigRisk: opts.gitConfigRisk ?? gitConfigRiskOf,
		gitPrograms: opts.gitPrograms ?? (opts.gitConfigRisk ? void 0 : (cwd, env, runs) => gitProgramsOf(cwd, {
			env: env ?? process.env,
			...runs ? { runs } : {},
			outer: (gitDir, e) => gitConfigEntriesOf(gitDir ?? "/dev/null", e)
		})),
		committedTree: (dir) => gitCommittedTreeOf(dir),
		gitConfigEntries: (gitDir, env) => gitConfigEntriesOf(gitDir, env)
	};
}
/**
* The configuration git reads for `gitDir`, every scope, includes followed:
* `git --git-dir=DIR config --list --show-scope --includes -z`, run with the
* system git, no GIT_* variable but the three that name the global and system
* files (GIT_CONFIG_GLOBAL, GIT_CONFIG_SYSTEM, GIT_CONFIG_NOSYSTEM), and HOME /
* XDG_CONFIG_HOME from `env` (the
* environment the command being decided runs with). Listing reads files only:
* no program, hook or helper runs. null when git fails.
*/
function gitConfigEntriesOf(gitDir, env, opts = {}) {
	const gitBin = opts.gitBin !== void 0 ? opts.gitBin : process.platform === "win32" ? "git" : trustedBinary("git");
	if (!gitBin) return null;
	const runEnv = { PATH: process.env.PATH ?? "/usr/bin:/bin" };
	for (const k of [
		"HOME",
		"XDG_CONFIG_HOME",
		"USERPROFILE",
		"SystemRoot",
		"GIT_CONFIG_GLOBAL",
		"GIT_CONFIG_SYSTEM",
		"GIT_CONFIG_NOSYSTEM"
	]) if (typeof env[k] === "string") runEnv[k] = env[k];
	const list = (timeout) => spawnSync(gitBin, [
		`--git-dir=${gitDir}`,
		"config",
		"--list",
		"--show-scope",
		"--includes",
		"-z"
	], {
		timeout,
		env: runEnv,
		windowsHide: true,
		encoding: "utf8",
		maxBuffer: 8 * 1024 * 1024
	});
	let r = list(5e3);
	if (r.status === null && (r.signal !== null || r.error)) r = list(3e4);
	if (r.status !== 0 || typeof r.stdout !== "string") return null;
	const recs = r.stdout.split("\0");
	const out = [];
	for (let i = 0; i + 1 < recs.length; i += 2) {
		const nl = recs[i + 1].indexOf("\n");
		out.push({
			scope: recs[i],
			key: nl < 0 ? recs[i + 1] : recs[i + 1].slice(0, nl),
			value: nl < 0 ? null : recs[i + 1].slice(nl + 1)
		});
	}
	return out;
}
/** The words of a command that may be paths (quotes dropped, option values kept). */
function pathWords(command) {
	return command.replace(/['"]/g, "").split(/[\s;&|<>()`]+/).filter(Boolean).map((w) => w.startsWith("-") ? w.includes("=") ? w.slice(w.indexOf("=") + 1) : "" : w).filter((w) => w !== "");
}
/**
* The values a line's short option words may hold in the same word: an option word is
* letters (or digits) up to the one that takes a value, so each rest of the word after one
* or more of its leading letters may be a value (`-f$HOME/x` gives `$HOME/x`; `-bf.env`
* gives `f.env` and `.env`). Which letters take a value differs by program: every rest is
* given.
*/
function attachedOptionValues(command) {
	const out = /* @__PURE__ */ new Set();
	for (const w of command.replace(/['"]/g, "").split(/[\s;&|<>()`]+/)) {
		if (!/^-[^-]/.test(w)) continue;
		for (let j = 2; j < w.length && /[A-Za-z0-9]/.test(w[j - 1]); j++) out.add(w.slice(j));
	}
	return [...out];
}
//#endregion
export { moduleDirsOf as C, gitProgramsOf as S, sessionGitEnvPrograms as T, trustedChain as _, gitConfigRiskOf as a, writeProtectedInodeIndex as b, isInsideExact as c, nodeFsProbe as d, pathWords as f, trustedBinary as g, systemBinaryUids as h, expandHome as i, isProtectedPath as l, realpathNearestSync as m, comparablePath as n, gitTrackingOf as o, protectedInodeIndex as p, execConfigInodeMatch as r, isInside as s, attachedOptionValues as t, nativeImage as u, untrustedBinaryReason as v, readCommondir as w, gitCommandStarts as x, windowsSemanticsFs as y };
