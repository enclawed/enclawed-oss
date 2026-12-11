import { t as resolveCliArgvInvocation } from "./argv-invocation-CBWH8ntt.js";
import { i as registerCommandGroups, r as registerCommandGroupByName } from "./register-command-groups-dBLm0AZ_.js";
import { n as shouldRegisterPrimaryCommandOnly } from "./command-registration-policy-GNXwNJ07.js";
import { a as defineImportedCommandGroupSpec, i as buildCommandGroupEntries, o as defineImportedProgramCommandGroupSpecs } from "./register.subclis-core-CjkDJM-g.js";
import { n as getCoreCliCommandNames$1, t as getCoreCliCommandDescriptors } from "./core-command-descriptors-CbAlHwfG.js";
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
			loadModule: () => import("./register.setup-B4OvUsQ1.js"),
			exportName: "registerSetupCommand"
		},
		{
			commandNames: ["onboard"],
			loadModule: () => import("./register.onboard-Bh45fJe4.js"),
			exportName: "registerOnboardCommand"
		},
		{
			commandNames: ["configure"],
			loadModule: () => import("./register.configure-C_c1_b7C.js"),
			exportName: "registerConfigureCommand"
		},
		{
			commandNames: ["config"],
			loadModule: () => import("./config-cli-CWc5Bw6T.js"),
			exportName: "registerConfigCli"
		},
		{
			commandNames: ["backup"],
			loadModule: () => import("./register.backup-DrjexZ2n.js"),
			exportName: "registerBackupCommand"
		},
		{
			commandNames: [
				"doctor",
				"dashboard",
				"reset",
				"uninstall"
			],
			loadModule: () => import("./register.maintenance-Ba7p5RzL.js"),
			exportName: "registerMaintenanceCommands"
		}
	])),
	defineImportedCommandGroupSpec(["message"], () => import("./register.message-LoGPVX30.js"), (mod, { program, ctx }) => {
		mod.registerMessageCommands(program, ctx);
	}),
	...withProgramOnlySpecs(defineImportedProgramCommandGroupSpecs([{
		commandNames: ["mcp"],
		loadModule: () => import("./mcp-cli-D9ezAVlg.js"),
		exportName: "registerMcpCli"
	}])),
	defineImportedCommandGroupSpec(["agent", "agents"], () => import("./register.agent-Bkzvszxg.js"), (mod, { program, ctx }) => {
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
			loadModule: () => import("./register.status-health-sessions-4eGNshPu.js"),
			exportName: "registerStatusHealthSessionsCommands"
		},
		{
			commandNames: ["audit"],
			loadModule: () => import("./register.audit-B_BLPobh.js"),
			exportName: "registerAuditCommand"
		},
		{
			commandNames: ["history"],
			loadModule: () => import("./register.history-BTOslUPl.js"),
			exportName: "registerHistoryCommand"
		},
		{
			commandNames: ["trust"],
			loadModule: () => import("./register.trust-CvD4RXdB.js"),
			exportName: "registerTrustCommand"
		},
		{
			commandNames: ["auth"],
			loadModule: () => import("./register.auth-LIi48DYt.js"),
			exportName: "registerAuthCommand"
		},
		{
			commandNames: ["policy"],
			loadModule: () => import("./register.policy-BHXhf6AD.js"),
			exportName: "registerPolicyCommand"
		},
		{
			commandNames: ["conformance"],
			loadModule: () => import("./register.conformance-C2viG3m0.js"),
			exportName: "registerConformanceCommand"
		},
		{
			commandNames: ["run"],
			loadModule: () => import("./register.run-k1XYGJPT.js"),
			exportName: "registerRunCommand"
		},
		{
			commandNames: ["swarm"],
			loadModule: () => import("./register.swarm-F66hAjrG.js"),
			exportName: "registerSwarmCommand"
		},
		{
			commandNames: ["netcage"],
			loadModule: () => import("./register.netcage-BH0iVkKc.js"),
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
