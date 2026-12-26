import { r as formatDocsLink } from "./links-BZYSPUVf.js";
import { r as theme } from "./theme-DukQoyJM.js";
import { t as addGatewayServiceCommands } from "./register-service-commands-1hEX9TPu.js";
import "./install-MuVEUtk2.js";
import "./lifecycle-CsI0Ltha.js";
import "./status-BIIPLHLl.js";
//#region src/cli/daemon-cli/register.ts
function registerDaemonCli(program) {
	addGatewayServiceCommands(program.command("daemon").description("Manage the Gateway service (launchd/systemd/schtasks)").addHelpText("after", () => `\n${theme.muted("Docs:")} ${formatDocsLink("/cli/gateway", "docs/cli/gateway.md")}\n`), { statusDescription: "Show service install status + probe the Gateway" });
}
//#endregion
export { registerDaemonCli as t };
