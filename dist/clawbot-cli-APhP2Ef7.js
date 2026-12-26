import { r as formatDocsLink } from "./links-BZYSPUVf.js";
import { r as theme } from "./theme-DukQoyJM.js";
import { t as registerQrCli } from "./qr-cli-BC0H7UNd.js";
//#region src/cli/clawbot-cli.ts
function registerClawbotCli(program) {
	registerQrCli(program.command("clawbot").description("Legacy clawbot command aliases").addHelpText("after", () => `\n${theme.muted("Docs:")} ${formatDocsLink("/cli/clawbot", "docs/cli/clawbot.md")}\n`));
}
//#endregion
export { registerClawbotCli };
