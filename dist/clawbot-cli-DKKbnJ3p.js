import { r as formatDocsLink } from "./links-Ch4QmX0o.js";
import { r as theme } from "./theme-B_0mJtw7.js";
import { t as registerQrCli } from "./qr-cli-C6Z2u34V.js";
//#region src/cli/clawbot-cli.ts
function registerClawbotCli(program) {
	registerQrCli(program.command("clawbot").description("Legacy clawbot command aliases").addHelpText("after", () => `\n${theme.muted("Docs:")} ${formatDocsLink("/cli/clawbot", "docs/cli/clawbot.md")}\n`));
}
//#endregion
export { registerClawbotCli };
