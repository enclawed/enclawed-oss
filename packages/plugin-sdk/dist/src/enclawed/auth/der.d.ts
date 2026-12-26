export declare class DerError extends Error {
    constructor(message: string);
}
export declare const DER_CLASS: {
    readonly universal: 0;
    readonly application: 1;
    readonly context: 2;
    readonly private: 3;
};
export type Tlv = {
    cls: number;
    constructed: boolean;
    tag: number;
    /** Offset of the first content byte in `buf`. */
    start: number;
    /** Offset just past the last content byte. */
    end: number;
    buf: Uint8Array;
};
export declare function tlvContent(t: Tlv): Uint8Array;
/** Read one TLV at `at`, never past `limit`. */
export declare function readTlv(buf: Uint8Array, at?: number, limit?: number): Tlv;
/** Parse exactly one TLV filling `buf`. */
export declare function parseDer(buf: Uint8Array): Tlv;
/** The children of a constructed TLV, which must exactly fill it. */
export declare function children(t: Tlv): Tlv[];
export declare function expect(t: Tlv, cls: number, tag: number, what: string): Tlv;
export declare const isSeq: (t: Tlv) => boolean;
export declare const isSet: (t: Tlv) => boolean;
export declare function seq(t: Tlv, what: string): Tlv[];
/** A non-negative INTEGER or ENUMERATED that fits a safe integer. */
export declare function readUint(t: Tlv, what: string): number;
export declare function readOctets(t: Tlv, what: string): Uint8Array;
export declare function readBoolean(t: Tlv, what: string): boolean;
export declare function readOid(t: Tlv, what?: string): string;
export type CertExtension = {
    oid: string;
    critical: boolean;
    value: Uint8Array;
};
/** The extensions of an X.509 v3 certificate, in order. Duplicate OIDs are an error (RFC 5280 §4.2). */
export declare function certExtensions(certDer: Uint8Array): CertExtension[];
/** The certificate's version field (0 = v1, 2 = v3). */
export declare function certVersion(certDer: Uint8Array): number;
/** True when the certificate's subject is the empty Name (a SEQUENCE with no RDNs). */
export declare function certSubjectEmpty(certDer: Uint8Array): boolean;
