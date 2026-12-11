import { n as resolveWhatsAppGroupToolPolicy, r as resolveWhatsAppGroupIntroHint, t as resolveWhatsAppGroupRequireMention } from "./group-policy-Cq6bvCwe.js";
import { m as readWebAuthState } from "./auth-store-eoz7yMYz.js";
import { r as whatsappSetupWizardProxy, t as createWhatsAppPluginBase } from "./shared-Bto-jKUi.js";
import { t as whatsappSetupAdapter } from "./setup-core-CLWq0H8D.js";
import { t as detectWhatsAppLegacyStateMigrations } from "./state-migrations-Cmm5m_4S.js";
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
