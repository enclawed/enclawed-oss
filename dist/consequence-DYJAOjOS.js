//#region src/enclawed/adapter/consequence.ts
/**
* Why a call needs a person, as its consequence (owner policy 2026-11-27: a
* prompt never gives "it cannot be undone" as the reason by itself). Each
* lead reads after "it " and has no colon (Enclawed Code shows it as "Why it
* matters: it <lead>."), at most 40 characters.
*/
const CONSEQUENCE = {
	fileLost: "changes files with no copy kept",
	fileMaybeLost: "may change files with no copy kept",
	fileLocalOnly: "replaces a file only this machine has",
	fileKept: "can be undone (a copy is kept)",
	configures: "changes settings that decide what runs",
	network: "can send data off this machine",
	secret: "can put a secret in the conversation",
	install: "installs code from the network",
	projectCode: "runs project code Enclawed can't read",
	startsProgram: "starts a program the repo configures",
	agent: "starts an agent nothing here checks",
	outside: "acts outside this machine",
	redirect: "writes a file through the shell",
	envProgram: "runs a program with changed settings",
	maybeWrites: "runs a command that may change files",
	unknown: "runs code Enclawed can't check"
};
/** The consequence the decision's codes name, or null when they name none. */
function consequenceOf(codes) {
	const has = (re) => codes.some((c) => re.test(c));
	if (has(/^(?:credential-path|environment-dump|secret-in-arguments|credential-handle|secret-path)$/)) return CONSEQUENCE.secret;
	if (has(/^package-install$/)) return CONSEQUENCE.install;
	if (has(/^(?:exec-config-path|settings-env-overrides|skill-changed)$|^fs:exec-config/)) return CONSEQUENCE.configures;
	if (has(/^(?:host-not-allowlisted|egress-host-not-allowlisted|credential-destination|git-fetch-configured-remote|download-and-execute)$|network|egress|push|publish/)) return CONSEQUENCE.network;
	if (has(/^git-config-runs-programs$/)) return CONSEQUENCE.startsProgram;
	if (has(/^nested-agent$/)) return CONSEQUENCE.agent;
	if (has(/^project-script$/)) return CONSEQUENCE.projectCode;
	if (has(/^fs:runs-later$/)) return CONSEQUENCE.configures;
	if (has(/^untracked-overwrite$/)) return CONSEQUENCE.fileLocalOnly;
	if (has(/^(?:git-untracked|git-ignored|no-history|secret-file-change)$|^fs:/)) return CONSEQUENCE.fileLost;
	if (has(/^git-state-unknown$/)) return CONSEQUENCE.fileMaybeLost;
	if (has(/^shell:network-redirect$/)) return CONSEQUENCE.network;
	if (has(/^shell:redirect$/)) return CONSEQUENCE.redirect;
	if (has(/^shell:env-assignment$/)) return CONSEQUENCE.envProgram;
	if (has(/^shell:argument-not-read-only$/)) return CONSEQUENCE.maybeWrites;
	return null;
}
//#endregion
export { consequenceOf as n, CONSEQUENCE as t };
