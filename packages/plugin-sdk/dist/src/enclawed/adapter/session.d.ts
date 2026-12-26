import { type AuthContext, type DeviceSecondFactor, type SecondFactorResult } from "../auth/index.js";
import { type TicketBody } from "../auth/ticket.js";
import { grantUnlock, spendUnlock, verifyUnlockReceipt, type UnlockBody, type UnlockRecord } from "../hardware-root/device-factors.js";
import { hardwareRootInfo, hardwareRootTotpDevice } from "../hardware-root/index.js";
import { type HardwareRootMode } from "../hardware-root/root-mode.js";
import { deviceTotpEnrolled, deviceTotpVerdict, verifyVerdictRecord } from "../hardware-root/totp-verify.js";
import { type HardwareGateDecision } from "../hardware-tool-gate.js";
import type { ContainedLaunch, ContainmentOutcome, LaunchContainment } from "./types.js";
/**
 * The ENCLAWED_* / ENCLAWEDER_* variables that may reach the framework:
 * user-specific locations, the device path, and switches that can only
 * tighten. Every other one is dropped (for example a forensic webhook, an
 * audit path or a classification scheme from the shell: they move evidence
 * or change a guarantee, so they come only from an administrator).
 */
export declare const FRAMEWORK_ENV_ALLOW: ReadonlySet<string>;
export type Flavor = "open" | "enclaved";
/** The flavor a shell asks for: null when unset; anything but exactly "open" reads as "enclaved" (the strictest). */
export declare function shellFlavor(env: Readonly<Record<string, string | undefined>>): {
    flavor: Flavor | null;
    unknown: boolean;
};
export declare function stricterFlavor(a: Flavor | null, b: Flavor | null): Flavor;
export type HardwareRootModeDecision = Readonly<{
    ok: true;
    mode: HardwareRootMode;
}> | Readonly<{
    ok: false;
    reason: string;
}>;
/**
 * The hardware-root mode for a launch: the shell's ENCLAWEDER_ROOT (strict,
 * the framework's own parser), with "optional" (retiring a device) accepted
 * only as an administrator's grant, never from the shell. Strictest wins.
 */
export declare function resolveHardwareRootMode(env: Readonly<Record<string, string | undefined>>, opts?: {
    adminGrantedOptional?: boolean;
}): HardwareRootModeDecision;
/**
 * A copy of `env` whose framework variables are only the allowlisted ones,
 * with the resolved hardware-root mode and flavor, and without the
 * loader-injection variables (unless an administrator granted them).
 */
export declare function frameworkEnv(env: Readonly<Record<string, string | undefined>>, o: {
    hardwareRoot: HardwareRootMode;
    flavor?: Flavor | null;
    forensicWebhook?: string | null;
    loaderGranted?: readonly string[];
}): {
    env: Record<string, string | undefined>;
    dropped: string[];
    loaderRemoved: string[];
};
/** The device-counted unlock calls (command set 0.4), as the framework exposes them. */
export type DeviceUnlockSeam = Readonly<{
    grant: typeof grantUnlock;
    spend: typeof spendUnlock;
    verifyReceipt: typeof verifyUnlockReceipt;
}>;
/** The device-verified TOTP and unlock calls, as the framework exposes them (a seam, so tests can stand in a device). */
export type DeviceTotpSeam = Readonly<{
    access(): ReturnType<typeof hardwareRootTotpDevice>;
    enrolled: typeof deviceTotpEnrolled;
    verdict: typeof deviceTotpVerdict;
    verifyRecord: typeof verifyVerdictRecord;
    /** Absent: this device seam cannot count unlocks, so a headless launch with a device is refused. */
    unlock?: DeviceUnlockSeam;
}>;
export declare const frameworkDeviceTotp: DeviceTotpSeam;
/**
 * The bound Enclaweder as the auth gate's device second factor: the device
 * checks the code against a secret only it holds and signs its verdict over a
 * nonce chosen here, fresh per check; only a passing, correctly signed verdict
 * for the expected purpose and nonce, from the bound device, is accepted.
 * null when no CLEAN, certified device is bound (nothing is faked here).
 */
/** What a device-verified session-start code activated: the verdict's TOTP step and latch counter. */
export type DeviceTotpFacts = Readonly<{
    step: number;
    counter: bigint;
}>;
/** The kit's device second factor: also hands over, once, what its last passing verdict was. */
export type KitDeviceSecondFactor = DeviceSecondFactor & Readonly<{
    /** The facts of the last passing verdict, once (then null): the launch's record names them. */
    takeVerified(): DeviceTotpFacts | null;
}>;
export declare function deviceSecondFactor(seam?: DeviceTotpSeam): KitDeviceSecondFactor | null;
/** The ticket a device unlock grant is bound to: its body digest and the credential that signed it. */
export type UnlockTicketBinding = Readonly<{
    digest: string;
    credentialId: string;
}>;
/** The binding of an unlock ticket as issued (`auth unlock` returns its body): what its grant is bound to. */
export declare function unlockTicketBinding(ticket: TicketBody): UnlockTicketBinding;
/**
 * What an unlock grant may unlock: 32 bytes the device binds into the grant
 * (and so into its signed nonce and every receipt). Bound to the host
 * adapter, to session starts, and to ONE ticket: the digest of its body and
 * the id of the credential that signed it. Spending computes the scope from
 * the ticket PRESENTED, so a replayed or edited ticket, or a ticket signed by
 * another credential (one written into this host's factor store), names
 * another scope and the device refuses it.
 */
export declare function unlockScope(host: string, ticket: UnlockTicketBinding, job?: UnlockJob | null): Buffer;
/**
 * The job an unlock is for. A large unlock (more than one use, or longer than
 * ten minutes) delegates many launches without a person, so it is bound to
 * exactly one job: its name, the approved measurement of the code that
 * decides, the approved policy, the project and the kind of launch. Spending
 * computes the job from the launch being started, so a launch of other code,
 * under another policy, in another project or of another kind names another
 * scope and the device refuses it, with uses left.
 */
export type UnlockJob = Readonly<{
    name: string;
    measurementDigest: string;
    policyDigest: string;
    /** sha256 (hex) of the project's real path (projectDigest). */
    projectDigest: string;
    /** The launch kind, as the adapter names it (for example headless print mode). */
    kind: string;
}>;
/** A one-use, ten-minute unlock may name no job; anything larger must. */
export declare const UNBOUND_UNLOCK_MAX_USES = 1;
export declare const UNBOUND_UNLOCK_MAX_LEASE_S = 600;
/** sha256 (hex) of a job's canonical encoding; the "no job" digest for null. */
export declare function unlockJobDigest(job: UnlockJob | null): string;
/** sha256 (hex) of a project's real path, for UnlockJob.projectDigest. */
export declare function projectDigest(realPath: string): string;
/**
 * A device unlock grant, as the adapter keeps it (in Enclawed's own state).
 * Nothing in it is secret and nothing in it is trusted: the DEVICE holds the
 * grant, counts its uses and ends it; this host only names it.
 */
export type DeviceUnlockGrant = Readonly<{
    v: 2;
    /** The ticket the grant is bound to (only names it; the device holds the binding in its scope). */
    ticket: UnlockTicketBinding;
    /** The job it is bound to (null: a one-use, ten-minute unlock for no particular job). */
    job: UnlockJob | null;
    host: string;
    /** The device's grant id (decimal). */
    gid: string;
    boot: string;
    uses: number;
    leaseMs: number;
    devicePub: string;
    deviceUid: string;
    scope: string;
    record: UnlockRecord;
}>;
export type UnlockRefusal = "no-device" | "no-unlock" | "not-enrolled" | "other-device" | "other-scope" | "malformed" | "rejected" | "clock-disagrees" | "no-grant" | "mismatch" | "bad-receipt" | "replayed" | "use-refused" | "device-error";
export type UnlockOutcome<T> = Readonly<{
    ok: true;
} & T> | Readonly<{
    ok: false;
    code: UnlockRefusal;
    message: string;
}>;
/**
 * Issue a device unlock (interactive: the person typed `code`, the current
 * authenticator code). The device checks the code and keeps the grant: `uses`
 * headless launches (1..64) within `leaseS` seconds (30..43 200). The adapter
 * stores the returned grant; spending it needs the device every time.
 */
export declare function issueDeviceUnlock(o: {
    host: string;
    /** The unlock ticket the person just signed: the grant is spendable only with it. */
    ticket: UnlockTicketBinding;
    /** The job: required for more than one use or more than ten minutes. */
    job?: UnlockJob | null;
    code: string;
    uses: number;
    leaseS: number;
    device?: DeviceTotpSeam;
}): Promise<UnlockOutcome<{
    grant: DeviceUnlockGrant;
}>>;
/**
 * Spend ONE use of a device unlock: the device counts it and signs a receipt
 * over a fresh nonce chosen here. Only a verified receipt, for this device,
 * this grant and this scope, counts; no receipt means no launch.
 */
export declare function spendDeviceUnlock(grant: DeviceUnlockGrant | null | undefined, o: {
    host: string;
    /** The ticket presented for this launch (the gate's result), never the one the grant names. */
    ticket: UnlockTicketBinding | null | undefined;
    /**
     * The job of THIS launch, computed by the launcher from what it is
     * starting (the grant's job only lends its name). Required when the
     * grant names a job.
     */
    job?: UnlockJob | null;
    device?: DeviceTotpSeam;
}): Promise<UnlockOutcome<{
    receipt: UnlockBody;
    record: UnlockRecord;
}>>;
export type ActivationResult = SecondFactorResult & Readonly<{
    /** How the bound Enclaweder took part: a code it verified, a use it counted, or no device bound. */
    device: "device-totp" | "device-unlock" | null;
    /** For a device-counted unlock: the receipt the device signed. */
    unlockReceipt?: UnlockRecord;
}>;
/**
 * Activation for one launch: the framework's two-factor gate for
 * "session-start" (FIDO2 assertion at a terminal, or an unlock ticket for a
 * headless start), and, with an Enclaweder bound, a factor this host cannot
 * produce:
 *
 *   interactive, FIDO2 passed   the person also types an authenticator code
 *                               the DEVICE verifies (three attempts);
 *   interactive, device code    the gate already took the device's verdict;
 *   headless (unlock ticket)    one use of a device unlock grant
 *                               (issueDeviceUnlock), counted BY THE DEVICE, with
 *                               its signed receipt. The ticket's own use count
 *                               lives on this host, so with a device it is not
 *                               the bound: the device's count is.
 *
 * Throws the framework's SecondFactorError on refusal: the launch must not start.
 */
export declare function activateSession(ctx: AuthContext, o?: {
    detail?: string;
    /**
     * What the second factor is asked for, recorded in the device-factor audit
     * and signed into the device's verdict: "session-start" (default) or
     * "policy-change" (a change of what the session may do without a person,
     * such as saving an approval rule). Only a session start may use an unlock
     * ticket or a device unlock grant.
     */
    purpose?: "session-start" | "policy-change";
    allowTicket?: boolean;
    device?: DeviceTotpSeam | null;
    /** The adapter's host id (the unlock scope). Default "agent-cli". */
    host?: string;
    /** The stored device unlock, for a headless launch with a device bound. */
    unlock?: DeviceUnlockGrant | null;
    /** The job of this launch (UnlockJob), for a grant bound to one. */
    job?: UnlockJob | null;
    /**
     * The adapter holds a bound Enclaweder for this launch. Then a device
     * that cannot be asked now refuses the launch (no-device) instead of
     * counting as "no device bound".
     */
    bound?: boolean;
}): Promise<ActivationResult>;
/**
 * The device's part of an activation, after the framework's gate passed with
 * result `r` (see activateSession). Exported for adapters that run the gate
 * themselves.
 */
export declare function deviceActivation(r: SecondFactorResult, ctx: AuthContext, o: {
    seam: DeviceTotpSeam | null;
    host?: string;
    unlock?: DeviceUnlockGrant | null;
    /** The job of this launch (UnlockJob), for a grant bound to one. */
    job?: UnlockJob | null;
    /** What the factor is asked for (activateSession's purpose). Default "session-start". */
    purpose?: "session-start" | "policy-change";
}): Promise<ActivationResult>;
export type HardwareBinding = Readonly<{
    /** What is bound (serial and key, never secrets), for the session-start record. */
    info: ReturnType<typeof hardwareRootInfo>;
    /** The per-call gate the engine uses (cached state only, never the device). */
    gate: (tool: string, actor: string) => HardwareGateDecision;
    close(): Promise<void>;
}>;
/** Bind the machine's hardware root for a launch (the framework's own boot), and give the engine its gate. */
export declare function bindHardwareRoot(): Promise<HardwareBinding>;
/**
 * The nets that keep every process the host session starts findable at a
 * halt. A process that double-forks with setsid leaves the host's process
 * tree, so the tree seen at the halt is not enough. The adapter (or a shared
 * launcher helper) implements them; this says which hold and what is lost.
 */
export type ContainmentNets = Readonly<{
    /** The host is its own child subreaper: every orphan in its subtree stays its descendant. */
    subreaper: boolean;
    /** The host runs in its own cgroup scope: membership is inherited and cannot be left without privilege. */
    scope: boolean;
    /** A random marker in the host's environment (and scope): a halt also kills every process of this user carrying it. */
    marker: boolean;
    /** The launcher kills its own children that started after the host. */
    launcherChildren: boolean;
}>;
export type ContainmentAssessment = Readonly<{
    /** What the person must be told at the start of the session, in plain words (empty when nothing is lost). */
    warnings: readonly string[];
    /** A process that clears its environment after leaving the tree can escape a halt. */
    envClearingEscapes: boolean;
}>;
export declare function assessContainment(n: ContainmentNets): ContainmentAssessment;
export type HaltNetsDecision = Readonly<{
    action: "start";
}> | Readonly<{
    action: "start-reduced";
    message: string;
}> | Readonly<{
    action: "refuse";
    code: "no-containment";
    message: string;
}>;
/**
 * May a hardware-root session whose halt erases the host's login start with
 * the process nets it has? A halt kills every process of the session before it
 * erases the login; with none of a cgroup scope, a subreaper or process
 * tracking, a process that left the host's tree and cleared its environment is
 * not found, and could write the login back. Refused unless an administrator
 * accepted that (the root-owned reducedContainment grant); then it starts with
 * the warning. No hardware root, or no erase on a halt: nothing to decide.
 */
export declare function decideHaltNets(o: Readonly<{
    hardwareRoot: boolean;
    eraseOnHalt: boolean;
    nets: Readonly<{
        scope: boolean;
        subreaper: boolean;
        tracked: boolean;
    }>;
    reducedContainmentGranted: boolean;
}>): HaltNetsDecision;
/** The halt order. Each step must finish before the next; the login is erased only after `verify` found nothing left. */
export declare const HALT_SEQUENCE: readonly ["pause-host", "freeze-and-kill-subtree", "kill-scope", "kill-marked", "kill-late-launcher-children", "kill-host", "verify-nothing-left", "erase-credentials"];
export type HaltStep = (typeof HALT_SEQUENCE)[number];
/**
 * After the kill rounds: may the login be erased now? Only when nothing is
 * left (zombies cannot run). Otherwise the survivors are listed for the
 * record and the person is told the erase may be undone by one of them.
 */
export declare function haltOutcome(survivors: readonly {
    pid: number;
    zombie: boolean;
}[]): {
    eraseNow: boolean;
    survivors: number[];
    message: string | null;
};
/**
 * Where the host keeps its login (host specific: the adapter resolves it
 * from the LAUNCHER's environment, never from a settings file's env).
 */
export type CredentialLocations = Readonly<{
    files: readonly string[];
    /** Platform stores (a keychain item) the adapter erases itself. */
    platform?: Readonly<{
        erase(): {
            erased: string[];
            remaining: string[];
        };
    }>;
}>;
/**
 * Erase the host's login after a hardware halt, so only an authorized person
 * brings the session back, then verify. Limits, said plainly: an overwrite is
 * not guaranteed to reach old blocks on SSDs and copy-on-write filesystems,
 * and erasing the local copy does not revoke the token at the provider.
 */
export declare function eraseCredentials(loc: CredentialLocations): {
    erased: string[];
    remaining: string[];
};
/**
 * What an adapter's launcher does around the host process. The kit provides
 * every generic step above; the adapter fills in the host-specific ones.
 */
export interface LaunchServices {
    /** Host specific: write the host's settings/hook configuration for this one session (R3). */
    writeSessionSettings(sessionDir: string): Promise<{
        files: string[];
    }>;
    /** Host specific: start the host with the scrubbed environment and the containment nets. */
    spawnHost(env: Readonly<Record<string, string | undefined>>): Promise<{
        pid: number;
        nets: ContainmentNets;
    }>;
    /** Host specific: run the halt steps in HALT_SEQUENCE order; returns what survived. */
    haltHost(): Promise<readonly {
        pid: number;
        zombie: boolean;
    }[]>;
    /** Host specific: where the host keeps its login. */
    credentialLocations(): CredentialLocations;
}
/**
 * Launch an MCP server or a project script through the containment seam.
 * Absent containment (no seam, or the machine cannot contain): refused,
 * never started bare.
 */
export declare function launchContained(containment: LaunchContainment | null | undefined, spec: ContainedLaunch): Promise<ContainmentOutcome>;
