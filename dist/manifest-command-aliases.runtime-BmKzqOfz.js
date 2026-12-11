import { s as resolveManifestCommandAliasOwnerInRegistry } from "./manifest-Bsw6Ooth.js";
import { t as loadPluginManifestRegistry } from "./manifest-registry-H0Ufq8rx.js";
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
