import { t as resolveCliArgvInvocation } from "./argv-invocation-CBWH8ntt.js";
import { i as registerCommandGroups, r as registerCommandGroupByName } from "./register-command-groups-DGeoZwBs.js";
import { n as shouldRegisterPrimaryCommandOnly } from "./command-registration-policy-B1BL99VL.js";
import { a as defineImportedCommandGroupSpec, i as buildCommandGroupEntries, o as defineImportedProgramCommandGroupSpecs } from "./register.subclis-core-D3E1wWiE.js";
import { n as getCoreCliCommandNames$1, t as getCoreCliCommandDescriptors } from "./core-command-descriptors-DacyjOyt.js";
//#region src/cli/program/command-registry-core.ts
function withProgramOnlySpecs(specs) {
	return specs.map((spec) => ({
		commandNames: spec.commandNames,
		register: async ({ program }) => {
			await spec.register(program);
		}
	}));
}
const coreEntrySpecs = [
	...withProgramOnlySpecs(defineImportedProgramCommandGroupSpecs([
		{
			commandNames: ["setup"],
			loadModule: () => import("./register.setup-PBOUcz81.js"),
			exportName: "registerSetupCommand"
		},
		{
			commandNames: ["onboard"],
			loadModule: () => import("./register.onboard-Dl-GMMDx.js"),
			exportName: "registerOnboardCommand"
		},
		{
			commandNames: ["configure"],
			loadModule: () => import("./register.configure-DYA8IHGK.js"),
			exportName: "registerConfigureCommand"
		},
		{
			commandNames: ["config"],
			loadModule: () => import("./config-cli-DK25Ull1.js"),
			exportName: "registerConfigCli"
		},
		{
			commandNames: ["backup"],
			loadModule: () => import("./register.backup-C7tWRVip.js"),
			exportName: "registerBackupCommand"
		},
		{
			commandNames: [
				"doctor",
				"dashboard",
				"reset",
				"uninstall"
			],
			loadModule: () => import("./register.maintenance-H13W5aoM.js"),
			exportName: "registerMaintenanceCommands"
		}
	])),
	defineImportedCommandGroupSpec(["message"], () => import("./register.message-rwY5uwYF.js"), (mod, { program, ctx }) => {
		mod.registerMessageCommands(program, ctx);
	}),
	...withProgramOnlySpecs(defineImportedProgramCommandGroupSpecs([{
		commandNames: ["mcp"],
		loadModule: () => import("./mcp-cli-CQcgLeTG.js"),
		exportName: "registerMcpCli"
	}])),
	defineImportedCommandGroupSpec(["agent", "agents"], () => import("./register.agent-CFEoTYBr.js"), (mod, { program, ctx }) => {
		mod.registerAgentCommands(program, { agentChannelOptions: ctx.agentChannelOptions });
	}),
	...withProgramOnlySpecs(defineImportedProgramCommandGroupSpecs([
		{
			commandNames: [
				"status",
				"health",
				"sessions",
				"tasks"
			],
			loadModule: () => import("./register.status-health-sessions-CmEDoN-_.js"),
			exportName: "registerStatusHealthSessionsCommands"
		},
		{
			commandNames: ["audit"],
			loadModule: () => import("./register.audit-LklAmV88.js"),
			exportName: "registerAuditCommand"
		},
		{
			commandNames: ["history"],
			loadModule: () => import("./register.history-k2AyGFtz.js"),
			exportName: "registerHistoryCommand"
		},
		{
			commandNames: ["trust"],
			loadModule: () => import("./register.trust-DuVBEv6t.js"),
			exportName: "registerTrustCommand"
		},
		{
			commandNames: ["auth"],
			loadModule: () => import("./register.auth-Cgoi7Wdw.js"),
			exportName: "registerAuthCommand"
		},
		{
			commandNames: ["policy"],
			loadModule: () => import("./register.policy-BfibF4Bb.js"),
			exportName: "registerPolicyCommand"
		},
		{
			commandNames: ["conformance"],
			loadModule: () => import("./register.conformance-B5um3vkd.js"),
			exportName: "registerConformanceCommand"
		},
		{
			commandNames: ["run"],
			loadModule: () => import("./register.run-aQa7OmOB.js"),
			exportName: "registerRunCommand"
		},
		{
			commandNames: ["swarm"],
			loadModule: () => import("./register.swarm-JWCkRCoo.js"),
			exportName: "registerSwarmCommand"
		},
		{
			commandNames: ["netcage"],
			loadModule: () => import("./register.netcage-fp4HM8hJ.js"),
			exportName: "registerNetcageCommand"
		}
	]))
];
function resolveCoreCommandGroups(ctx, argv) {
	return buildCommandGroupEntries(getCoreCliCommandDescriptors(), coreEntrySpecs, (register) => async (program) => {
		await register({
			program,
			ctx,
			argv
		});
	});
}
function getCoreCliCommandNames() {
	return getCoreCliCommandNames$1();
}
async function registerCoreCliByName(program, ctx, name, argv = process.argv) {
	return registerCommandGroupByName(program, resolveCoreCommandGroups(ctx, argv), name);
}
function registerCoreCliCommands(program, ctx, argv) {
	const { primary } = resolveCliArgvInvocation(argv);
	registerCommandGroups(program, resolveCoreCommandGroups(ctx, argv), {
		eager: false,
		primary,
		registerPrimaryOnly: Boolean(primary && shouldRegisterPrimaryCommandOnly(argv))
	});
}
//#endregion
export { registerCoreCliByName as n, registerCoreCliCommands as r, getCoreCliCommandNames as t };
