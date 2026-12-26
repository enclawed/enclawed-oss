export declare class CborError extends Error {
    constructor(message: string);
}
export type CborValue = number | bigint | Uint8Array | string | boolean | null | CborValue[] | Map<CborKey, CborValue>;
export type CborKey = number | string;
export declare function decodeCborItem(buf: Uint8Array, offset?: number): {
    value: CborValue;
    end: number;
};
/** Decode exactly one item spanning the whole buffer. */
export declare function decodeCbor(buf: Uint8Array): CborValue;
/**
 * libfido2 prints authenticator data CBOR-wrapped (a byte string holding the
 * raw bytes). Unwrap it when it is exactly one byte string; return raw data
 * otherwise. Raw authenticator data starts with a 32-byte rpIdHash, so a
 * caller must say which form it expects; see `unwrapCborByteString`.
 */
export declare function unwrapCborByteString(buf: Uint8Array): Uint8Array;
