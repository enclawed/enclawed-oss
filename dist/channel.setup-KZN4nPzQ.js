import { n as resolveWhatsAppGroupToolPolicy, r as resolveWhatsAppGroupIntroHint, t as resolveWhatsAppGroupRequireMention } from "./group-policy-DXuOeHvn.js";
import { m as readWebAuthState } from "./auth-store-OBd_LyK1.js";
import { r as whatsappSetupWizardProxy, t as createWhatsAppPluginBase } from "./shared-BRuv5CzC.js";
import { t as whatsappSetupAdapter } from "./setup-core-gkGwmIAw.js";
import { t as detectWhatsAppLegacyStateMigrations } from "./state-migrations-Bf-LZW9-.js";
//#region extensions/whatsapp/src/channel.setup.ts
const whatsappSetupPlugin = {
	...createWhatsAppPluginBase({
		groups: {
			resolveRequireMention: resolveWhatsAppGroupRequireMention,
			resolveToolPolicy: resolveWhatsAppGroupToolPolicy,
			resolveGroupIntroHint: resolveWhatsAppGroupIntroHint
		},
		setupWizard: whatsappSetupWizardProxy,
		setup: whatsappSetupAdapter,
		isConfigured: async (account) => await readWebAuthState(account.authDir) === "linked"
	}),
	lifecycle: { detectLegacyStateMigrations: ({ oauthDir }) => detectWhatsAppLegacyStateMigrations({ oauthDir }) }
};
//#endregion
export { whatsappSetupPlugin as t };
