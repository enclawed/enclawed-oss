export type ContainerCa = {
    /** PEM of the CA certificate: the only trust anchor inside the container. */
    readonly certPem: string;
    /** The DNS names the CA is constrained to (the declared destinations). */
    readonly names: readonly string[];
    /** A TLS key and certificate for `hostname`, signed by this CA (cached per name); throws for an undeclared name. */
    leafFor(hostname: string): {
        keyPem: string;
        certPem: string;
    };
};
/**
 * Make a fresh CA for one container, constrained to `names` (the declared
 * destinations). Its private key exists only in this object.
 */
export declare function createContainerCa(label: string, names: readonly string[], now?: Date): ContainerCa;
/**
 * Tests only: the same CA together with its private key, so a test can sign
 * a leaf outside the constraints and prove a verifier rejects it. Production
 * code uses createContainerCa, which never exposes the key.
 */
export declare function createContainerCaWithKeyForTest(label: string, names: readonly string[]): {
    ca: ContainerCa;
    signLeaf: (hostname: string) => {
        keyPem: string;
        certPem: string;
    };
};
