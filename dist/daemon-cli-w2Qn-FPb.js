import { r as formatDocsLink } from "./links-BE0Ta5dJ.js";
import { r as theme } from "./theme-CjRVGwM2.js";
import { t as addGatewayServiceCommands } from "./register-service-commands-4KxoRQSN.js";
import "./install-Dm5IHDfQ.js";
import "./lifecycle-RdQFeWGB.js";
import "./status-Ffa8yB-Y.js";
//#region src/cli/daemon-cli/register.ts
function registerDaemonCli(program) {
	addGatewayServiceCommands(program.command("daemon").description("Manage the Gateway service (launchd/systemd/schtasks)").addHelpText("after", () => `\n${theme.muted("Docs:")} ${formatDocsLink("/cli/gateway", "docs/cli/gateway.md")}\n`), { statusDescription: "Show service install status + probe the Gateway" });
}
//#endregion
export { registerDaemonCli as t };
