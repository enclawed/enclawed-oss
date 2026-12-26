import { n as resolveWhatsAppGroupToolPolicy, r as resolveWhatsAppGroupIntroHint, t as resolveWhatsAppGroupRequireMention } from "./group-policy-vEJZXUc1.js";
import { m as readWebAuthState } from "./auth-store-_ajCzL3T.js";
import { r as whatsappSetupWizardProxy, t as createWhatsAppPluginBase } from "./shared-BE-DSSTN.js";
import { t as whatsappSetupAdapter } from "./setup-core-AlGn_dEl.js";
import { t as detectWhatsAppLegacyStateMigrations } from "./state-migrations-CCzFbOIY.js";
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
