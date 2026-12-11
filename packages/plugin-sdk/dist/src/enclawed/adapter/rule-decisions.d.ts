import type { Policy } from "../policy.js";
import type { CapabilityToken } from "../skill-capabilities.js";
import { type Decision, type PreActionEvent, type ReasonCode } from "./types.js";
/** Extra exec-config names an operator adds (EngineOptions.execConfig). */
export type ExecConfigOption = Readonly<{
    segments?: readonly string[];
    files?: readonly string[];
}> | undefined;
/** Every exec-config name, as data (lower case, NFC). */
export declare const EXEC_CONFIG_NAMES: {
    /** A directory of this name anywhere on the path: everything below it. */
    readonly segments: readonly [".git", ".hg", ".sl", ".jj", ".github", ".husky", ".githooks", ".lefthook", ".lefthook-local", ".devcontainer", ".idx", ".direnv", ".mise", ".claude", ".codex", ".gemini", ".cursor", ".kiro", ".opencode", ".amp", ".clinerules", ".roo", ".windsurf", ".amazonq", ".continue", ".kilocode", ".junie", ".trae", ".qwen", ".crush", ".factory", ".augment", ".claude-plugin", ".vscode", ".idea", ".fleet", ".zed", ".theia"];
    /** A file of this name, anywhere. */
    readonly files: readonly [".mcp.json", ".lsp.json", ".worktreeinclude", "mcp.json", "mcp_config.json", "mcp_settings.json", "cline_mcp_settings.json", "opencode.json", "opencode.jsonc", "crush.json", ".crush.json", ".aider.conf.yml", ".aider.conf.yaml", ".envrc", ".autoenv.zsh", ".autoenv_leave.zsh", ".env.leave", "mise.toml", ".mise.toml", "rtx.toml", ".rtx.toml", ".gitmodules", ".gitattributes", ".npmrc", ".yarnrc", ".yarnrc.yml", ".pnpmfile.cjs", "package.json", "bunfig.toml", ".bunfig.toml", ".pre-commit-config.yaml", ".pre-commit-config.yml", ".overcommit.yml", ...string[], ".lintstagedrc", ".lintstagedrc.json", ".lintstagedrc.yaml", ".lintstagedrc.yml", ".lintstagedrc.js", ".lintstagedrc.mjs", ".lintstagedrc.cjs", "lint-staged.config.js", "lint-staged.config.mjs", "lint-staged.config.cjs", ".devcontainer.json", ".gitpod.yml", ".gitpod.yaml", ".replit", "replit.nix", ".exrc", ".nvimrc", ".nvim.lua", ".vimrc", ".gvimrc", ".lvimrc", ".lazy.lua", "sitecustomize.py", "usercustomize.py", "rust-toolchain", "rust-toolchain.toml", ".tool-versions", ".python-version", ".ruby-version", ".node-version", ".nvmrc", ".java-version", ".sdkmanrc", "pnpm-workspace.yaml", ".pnp.js", "gradle.properties", ".sbtopts", ".jvmopts", "global.json", "directory.build.props", "directory.build.targets", "directory.packages.props", "nuget.config", "go.work", ".irbrc", ".pryrc", ".pdbrc", ".user.ini", ".rprofile", ".renviron", "rprofile.site", ".octaverc", "startup.m", ".ghci", ".erlang", ".iex.exs", ".gdbinit", ".lldbinit"];
    /** A file whose name ends with this (and is longer than it). */
    readonly suffixes: readonly [".mcp.json", ".code-workspace", ".theia-workspace"];
    /**
     * A file ending with the second, below a directory named the first: Python
     * runs the import lines of every .pth file in a site directory at each
     * interpreter start (a project's virtual environment included). Elsewhere
     * .pth is also a model-weights file, which runs nothing.
     */
    readonly suffixesBelow: ReadonlyArray<readonly [string, string]>;
    /** A file whose name starts with the first and ends with the second (mise.<env>.toml). */
    readonly affixes: ReadonlyArray<readonly [string, string]>;
    /** Adjacent path components, anywhere on the path (the last may be the file). */
    readonly sequences: ReadonlyArray<readonly string[]>;
};
/** The platform whose path rules apply (injectable so the Windows rules are tested anywhere). */
export type PathPlatform = "posix" | "win32";
/** How a path was obtained, for isExecConfigPath. */
export type ExecConfigHow = Readonly<{
    platform?: PathPlatform;
    /**
     * The path is a final path (the real path of its existing part, as the
     * file system resolves it, with the new part appended): its short names,
     * if any, are literal names, not aliases.
     */
    resolved?: boolean;
}>;
/**
 * The components of `absPath` as the names a file system compares (lower
 * case, NFC), or null when a component cannot be named with certainty (the
 * caller then treats the path as exec-config). On every platform each
 * component is matched without its trailing dots and spaces: Windows, and a
 * Windows file system mounted elsewhere (WSL's /mnt/c, SMB, vfat, exFAT,
 * NTFS), opens `.mcp.json.` and `.github ` as `.mcp.json` and `.github`; on
 * another file system such a name is only an odd name, and asking for it
 * costs nothing. A name made only of dots and spaces (not `.` or `..`)
 * refuses. A `:` after the drive (an alternate data stream such as
 * `.mcp.json::$DATA`) refuses on Windows; elsewhere the name is matched as
 * what comes before its first `:` too. With Windows rules (`platform:
 * "win32"`, also for a path on a Windows file system), an unresolved short
 * name (`CLAUDE~1`) refuses.
 */
export declare function execConfigParts(absPath: string, how?: ExecConfigHow): string[] | null;
export declare function isExecConfigPath(absPath: string, extra?: ExecConfigOption, how?: ExecConfigHow): boolean;
/**
 * A write target given as the agent named it (`abs`) and as the file system
 * resolves it (`real`, realpathNearest: the final path of its existing part).
 * Either form naming exec-config makes it exec-config. A short name in `abs`
 * is left to `real`, which resolved it when it names an existing file (a new
 * component is created under its literal name).
 */
export declare function isExecConfigTarget(abs: string, real: string | null, extra?: ExecConfigOption, platform?: PathPlatform, 
/**
 * The target is on a Windows file system mounted on another platform
 * (fs-probe.ts, windowsSemanticsFs): Windows name rules apply, and its
 * real path does not resolve short names (the mount reports names as
 * given), so a short name in either form refuses.
 */
windowsFs?: boolean): boolean;
/**
 * A directory whose files configure what runs later: one named by an
 * exec-config segment (.git, .claude, ...), one inside it, or a directory on
 * the way to an exec-config sequence (.cargo, .config). Removing it removes
 * that configuration.
 */
export declare function isExecConfigDir(absDir: string, extra?: ExecConfigOption): boolean;
/**
 * An agent instruction file: text an agent CLI loads into its context on its
 * own at the start of every session in the project (CLAUDE.md, AGENTS.md,
 * GEMINI.md, .cursorrules, .windsurfrules, ...), at any depth. Derived from
 * the agent hosts' own names: `<HOST>.md` and `<HOST>.local.md` for each,
 * AGENTS.md (read by several), and `.<host>rules`. An agent's edit of one is
 * kept in history and named for review like a build file: it changes what a
 * future session is told, not what runs.
 */
export declare function isAgentInstructionPath(p: string): boolean;
/** A build file: what a build reads to know what to run (Makefile, CMakeLists.txt, pyproject.toml, ...). */
export declare function isBuildFilePath(p: string): boolean;
/**
 * Where a path's `.github` is when the path is a CI definition below it
 * (`.github/workflows/...`, `.github/actions/...`, a file, not the directory
 * itself), or -1. Path parts in lower case.
 */
export declare function ciDefinitionAt(parts: readonly string[]): number;
export declare function allow(codes: ReasonCode[], why: string, capability: CapabilityToken | null): Decision;
export declare function deny(codes: ReasonCode[], why: string, capability: CapabilityToken | null): Decision;
export declare const upperFirst: (s: string) => string;
/**
 * An irreversible action: pre-approved by the operator, refused where no
 * person can be asked, otherwise asked.
 */
export declare function irreversible(codes: ReasonCode[], why: string, capability: CapabilityToken | null, event: PreActionEvent, policy: Policy, 
/** What the call does, in plain words, when the caller can say it better than its codes ("creates ..."). */
plain?: string | null): Decision;
/**
 * An action only a person may approve, each time: never pre-approved by
 * policy, refused where no person can be asked, otherwise asked.
 */
export declare function personOnly(codes: ReasonCode[], why: string, capability: CapabilityToken | null, event: PreActionEvent, 
/** What the call does, in plain words, when the caller can say it better than its codes. */
plain?: string | null): Decision;
