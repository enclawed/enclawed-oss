type Identity = Readonly<{
    ino: string;
    size: string;
    mtimeNs: string;
    ctimeNs: string;
}>;
export type HostProgramPinEntry = Readonly<({
    kind: "file";
    mode: number;
    sha256: string;
} & Identity) | {
    kind: "link";
    target: string;
} | {
    kind: "dir";
    mode: number;
}>;
export type HostProgramPin = Readonly<{
    /** The real path of the installed package tree the manifest covers. */
    root: string;
    /** Every entry below `root` (relative path, "" for root itself). */
    entries: Readonly<Record<string, HostProgramPinEntry>>;
    /** The node binary the tree's programs run with, when it is not a system program. */
    node?: Readonly<{
        path: string;
        sha256: string;
    } & Identity> | null;
}>;
/**
 * The manifest of the tree at `root` (followed to its real path) and of
 * `node` (a real path; omitted when it is a system program). Made by the
 * adapter right after a decided install or update of its own package.
 */
export declare function buildHostProgramPin(root: string, node?: string | null): HostProgramPin;
/** Why the tree no longer holds exactly what `pin` recorded, or null when it does. */
export declare function hostProgramPinMismatch(pin: HostProgramPin): string | null;
/** Why the node binary at `node` (resolved) is neither a system program nor the pinned one, or null. */
export declare function pinnedNodeMismatch(pin: Pick<HostProgramPin, "node">, node: string | null): string | null;
export {};
