import { o as isInside, p as realpathNearestSync } from "./fs-probe-DYTJuOtQ.js";
import { i as textOf } from "./untrusted-CVKPzaNH.js";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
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
const ASSIGNMENT = /(^|[\s{,;(])(["']?)([A-Za-z_][A-Za-z0-9_.-]{1,64})\2(\s*(?:=>|=|:)\s*)(["']?)([A-Za-z0-9._~+/=:-]{12,512})\5/gm;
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
export { hostEnvExtra as C, repositoryEnvMessage as D, referencedFilesIn as E, scrubLoaderEnv as O, hooksMessage as S, recordableEnvValue as T, credentialLike as _, incompleteSecretVerdict as a, expandHookWords as b, secretContentOf as c, LOADER_INJECTION_ENV as d, REFUSED_ENV_CLASSES as f, codeLoadingEnvOf as g, classifyEnv as h, binaryFileHead as i, staleHookGrants as k, withoutSecretByteBudget as l, changesShellCommands as m, SECRET_ASSIGNMENT_PLACEHOLDER as n, providerTokenFindings as o, canonicalOf as p, beginSecretScanBudget as r, redactSecretAssignments as s, PROVIDER_TOKENS as t, KNOWN_HOST_ENV as u, decideHooks as v, isRefusedEnvClass as w, hookDigest as x, decideRepositoryEnv as y };
