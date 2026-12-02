import { r as formatDocsLink } from "./links-Ch4QmX0o.js";
import { r as theme } from "./theme-B_0mJtw7.js";
import { t as addGatewayServiceCommands } from "./register-service-commands-DyumGZDL.js";
import "./install-D241Mi8n.js";
import "./lifecycle-2uOXdWye.js";
import "./status-BfgVI3yO.js";
//#region src/cli/daemon-cli/register.ts
function registerDaemonCli(program) {
	addGatewayServiceCommands(program.command("daemon").description("Manage the Gateway service (launchd/systemd/schtasks)").addHelpText("after", () => `\n${theme.muted("Docs:")} ${formatDocsLink("/cli/gateway", "docs/cli/gateway.md")}\n`), { statusDescription: "Show service install status + probe the Gateway" });
}
//#endregion
export { registerDaemonCli as t };
