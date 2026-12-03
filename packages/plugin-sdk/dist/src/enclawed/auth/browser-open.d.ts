export type BrowserHost = "wsl" | "darwin" | "linux" | "win32" | "other";
export type OpenDeps = {
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
    readFile?: (p: string) => string | null;
    onPath?: (cmd: string) => boolean;
    spawnDetached?: (cmd: string, args: string[], cwd?: string) => boolean;
    run?: (cmd: string, args: string[], timeoutMs: number, cwd?: string) => string | null;
    /** Under WSL: can a Windows .exe be started from here (default: binfmt_misc). */
    interop?: () => WslInterop;
};
export type WslInterop = "on" | "off" | "unknown";
/**
 * Whether WSL's Windows interop is registered with the kernel: "on" when a
 * WSLInterop binfmt entry is enabled, "off" when binfmt_misc is mounted and
 * readable but no enabled entry exists (or binfmt_misc is disabled as a
 * whole), "unknown" when binfmt_misc cannot be read at all. Without it,
 * exec of a Windows .exe fails (ENOEXEC) and the C library's fallback hands
 * the file to /bin/sh, which exits with an error: nothing Windows-side runs.
 */
export declare function detectWslInterop(read?: (p: string) => string | null): WslInterop;
export declare function detectBrowserHost(deps?: OpenDeps): BrowserHost;
/** The command that opens `url` in the person's browser on this host, or null when none is known. */
export declare function browserCommand(host: BrowserHost, url: string, onPath: (cmd: string) => boolean): {
    cmd: string;
    args: string[];
    cwd?: string;
} | null;
/** Open `url`; returns how, or null when no opener is available (the caller prints the URL). */
export declare function openBrowser(url: string, deps?: OpenDeps): string | null;
export type WslReachability = "reachable" | "unreachable" | "unknown";
/**
 * Under WSL: can a Windows program connect to localhost:<port>? A TCP
 * connect from Windows PowerShell answers "reachable" when localhost
 * forwarding (or mirrored networking) carries it into this WSL instance,
 * "unreachable" when it does not, "unknown" when the check cannot run or
 * says nothing clear (Windows interop off, PowerShell missing, slow or
 * answering something else). Only "unreachable" is evidence the page cannot
 * load; "unknown" is no evidence either way.
 */
export declare function probeWslLocalhost(port: number, deps?: OpenDeps): WslReachability;
export declare const WSL_FORWARDING_HELP: string;
