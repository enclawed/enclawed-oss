import { s as resolveManifestCommandAliasOwnerInRegistry } from "./manifest-C32e7YiE.js";
import { t as loadPluginManifestRegistry } from "./manifest-registry-DuA3g7AC.js";
//#region src/plugins/manifest-command-aliases.runtime.ts
function resolveManifestCommandAliasOwner(params) {
	const registry = params.registry ?? loadPluginManifestRegistry({
		config: params.config,
		workspaceDir: params.workspaceDir,
		env: params.env
	});
	return resolveManifestCommandAliasOwnerInRegistry({
		command: params.command,
		registry
	});
}
//#endregion
export { resolveManifestCommandAliasOwner as t };
