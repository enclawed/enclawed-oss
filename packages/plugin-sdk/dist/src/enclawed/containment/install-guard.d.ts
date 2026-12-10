import { type InstallGuard } from "./plan.js";
/**
 * pyproject.toml tables an install may change (uv add, poetry add, pdm add):
 * dotted paths, "*" for any one key.
 */
export declare const PYPROJECT_DEPENDENCY_PATHS: string[];
/** Did only the dependency fields of manifest `name` change? */
export declare function onlyDependenciesChanged(name: string, before: Buffer, after: Buffer): boolean;
/** package.json fields an install may change. */
export declare const MANIFEST_DEPENDENCY_FIELDS: string[];
export type InstallBaseline = Readonly<{
    guard: InstallGuard;
    links: ReadonlyMap<string, string>;
    manifests: ReadonlyMap<string, Buffer>;
}>;
export type InstallViolation = Readonly<{
    path: string;
    what: "new-entry" | "link-changed" | "manifest-changed";
    quarantinedTo: string | null;
}>;
/** What the check compares against: taken just before the install starts. */
export declare function captureInstallBaseline(guard: InstallGuard): InstallBaseline;
/** Check the project after the install; quarantine and restore what the cage does not allow. */
export declare function checkInstall(base: InstallBaseline, quarantineDir: string): InstallViolation[];
