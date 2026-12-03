/**
 * Implicit execution caches: what a later tool of the person runs, or prefers
 * to its source, without any decision. Python's bytecode (a __pycache__
 * entry, any .pyc or .pyo, a PEP 582 __pypackages__ tree: python imports a
 * .pyc whose header matches the source's size and mtime), and the caches of
 * transpilers and bundlers whose contents a dev server executes
 * (node_modules/.cache: babel-loader, webpack, terser; node_modules/.vite;
 * .parcel-cache; .turbo, whose outputs are restored in place). Never written
 * by a contained run but an install (pip compiles its packages' bytecode).
 * Data-only caches (.pytest_cache, .mypy_cache, .eslintcache) are not listed.
 */
export declare const IMPLICIT_EXEC_CACHES: {
    readonly dirs: readonly ["__pycache__", "__pypackages__", ".parcel-cache", ".turbo", "venv", ".venv", "conda-meta"];
    readonly suffixes: readonly [".pyc", ".pyo"];
    readonly pairs: [string, string][];
    readonly under: [string, string][];
    readonly files: readonly [".clangd", ".pnp.cjs", ".pnp.loader.mjs", ".pnp.data.json"];
};
/**
 * Package-manager state: what the next run of any tool loads as installed
 * code, structurally (not cache by cache). Written only by an install (or a
 * person): never by a build, a test, a script a person approved or an MCP
 * server.
 *
 *   node_modules/**: every installed package, a native addon's build
 *     outputs included (node-gyp and cmake-js rebuild through an install);
 *   dirs: yarn's state (.yarn: its cache zips PnP loads code from, unplugged,
 *     releases, plugins, sdks, patches, install-state), pnpm's store, Ruby's
 *     Bundler settings (.bundle), Maven's wrapper (.mvn), Cargo's
 *     configuration directory (.cargo);
 *   pairs: Bundler's installed gems (vendor/bundle), Gradle's wrapper
 *     (gradle/wrapper);
 *   prefixes: yarn's PnP loaders by any name (.pnp.js, .pnp.cjs, ...), pnpm's
 *     hooks (.pnpmfile.cjs, pnpmfile.js);
 *   files: JavaScript lockfiles (which package code an install fetches);
 *   a Composer project's vendor directory (vendor/autoload.php: every php run
 *     of the project loads it), found by its autoloader.
 *
 * Go's vendor/ (source an explicit go build reads) and Elixir's deps/ are not
 * listed: their contents are built by the explicit command, not loaded.
 */
export declare const PACKAGE_STATE: {
    readonly nodeModules: true;
    readonly dirs: readonly [".yarn", ".pnpm-store", ".bundle", ".mvn", ".cargo", ".terraform"];
    readonly pairs: [string, string][];
    readonly prefixes: readonly [".pnp.", ".pnpmfile.", "pnpmfile."];
    readonly files: readonly ["package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml", "bun.lock", "bun.lockb", ".terraform.lock.hcl"];
};
/**
 * Is writing `abs` writing package-manager state (PACKAGE_STATE)? `isComposerVendor`:
 * whether a directory named vendor holds Composer's autoloader.
 */
export declare function packageStateTarget(abs: string, isComposerVendor?: (dir: string) => boolean): boolean;
/**
 * The files a protected yarn configuration names to run: .yarnrc.yml's
 * yarnPath (berry) and .yarnrc's yarn-path (classic), each resolved against
 * its file's directory, from the configurations in `dirs`. yarn runs that
 * file in place of itself.
 */
export declare function yarnPathTargets(dirs: readonly string[], read: (file: string) => string | null): string[];
/**
 * A virtual environment's packages (lib/pythonX.Y/site-packages; Lib on
 * Windows), by name: a contained run of the environment's Python trusts them
 * as toolchain code, so no contained run but an install writes them (builds
 * and runs a person approved included). Every environment found at the start
 * (a directory holding pyvenv.cfg) is covered by path too (./name-guard.c).
 */
export declare const VENV_PACKAGE_PAIRS: readonly (readonly [string, string])[];
/**
 * Is writing `abs` (a file or directory to create or change) writing an
 * implicit execution cache or a virtual environment's entry points or
 * packages (the name guard's rules, ./name-guard.c)? `isVenv`: whether a
 * directory is a virtual environment found on disk (holding pyvenv.cfg or
 * conda-meta), for environments not named .venv or venv.
 */
export declare function implicitExecTarget(abs: string, isVenv?: (dir: string) => boolean): boolean;
