import { type Emit } from "../netcage/cage-init.js";
import { type InstallGuard, type MaskCheck, type MountOp } from "./plan.js";
import { type Anchor, type WatchedPath } from "./view-guard.js";
export type ContainInitConfig = {
    sockDir: string;
    eventSock: string;
    relaySock: string;
    /** Ports of declared destinations; their connections go to the relay. */
    relayPorts: number[];
    /** Where the view's tmpfs root is mounted (inside sockDir). */
    viewRoot: string;
    ops: MountOp[];
    /** The secret files found again right before the masks are mounted. */
    maskCheck?: MaskCheck;
    /** An empty directory and an empty file in sockDir, used as mask sources. */
    emptyDir: string;
    emptyFile: string;
    bwrap: string;
    mount: string;
    uid: number;
    gid: number;
    command: string;
    args: string[];
    cwd: string;
    env: Record<string, string>;
    strictExec: boolean;
    /** ptrace kept for the run's own descendants (planned only where Yama ptrace_scope is 1). */
    traceOwnChildren?: boolean;
    /** Protected paths and anchors with their identity at start (watched on the host). */
    protect: WatchedPath[];
    anchors: Anchor[];
    /** Where anything found on a protected path after a host-side change is moved. */
    quarantineDir: string;
    /** Package installs: the cage checked after the run. */
    installGuards: InstallGuard[];
    /** The name guard (./name-guard.c): the supervisor started here, the shim as the command. */
    nameGuard: {
        binary: string;
        sha256: string;
        socket: string;
        config: string;
        journal: string;
    };
    /** A contained build's notice, printed to standard error when the run fails (no GPU granted). */
    failureNotice?: string;
    /** The read-write roots (real paths): their dependency trees are checked after the run. */
    rwRoots?: string[];
    /**
     * Enclawed's record of trusted virtual environments (../adapter/venv-trust.ts):
     * a decided install's environments are recorded there as it left them.
     */
    venvTrustFile?: string;
    /**
     * New read-write roots of a run that was only the system python's own
     * `python -m venv` (plan.trustedNewRoots): an environment there that this
     * run alone made is trusted as it leaves it, not marked as changed.
     */
    trustedNewRoots?: string[];
};
export declare const NAME_BASE = "198.18.0.";
/** Per-name DNS answers: 198.18.0.2 .. .254; the shared sinkhole after that. */
export declare function createNameAllocator(): {
    answer(name: string): string;
    nameOf(ip: string): string | null;
};
/** Build the view. Throws ViewError on any failure (the caller then refuses to start). */
export declare function buildView(cfg: ContainInitConfig): void;
/** Mount points at or below `root`, from /proc/self/mountinfo text. */
export declare function mountPointsUnder(mountinfo: string, root: string): Set<string>;
export declare function bwrapArgs(cfg: ContainInitConfig, seccompFd: number | null): string[];
export declare function containInit(cfg: ContainInitConfig): Promise<{
    code: number;
    emit: Emit;
    close: () => Promise<void>;
}>;
