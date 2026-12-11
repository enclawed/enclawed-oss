import { type EgressRelay, type RelayOptions } from "./relay-types.js";
export { MAX_REQUEST_BODY, replaceBytes, type EgressRelay, type InFlightCall, type Inspected, type Refusal, type RelayCore, type RelayEvent, type RelayOptions, type RelayRefusalCode, type RequestFacts, type UpstreamTarget, } from "./relay-types.js";
/**
 * The capacity ledger of each generic-profile destination (internal
 * constants, never settings): a burst of 16 Kibit of path choice, refilled at
 * 64 bit/s. A request whose bits of choice (./request-shape-profiles.ts) do
 * not fit is refused (request-shape-capacity), so no declared destination
 * carries more than this out of the process, whatever its paths spell.
 */
export declare const GENERIC_LEDGER_BURST_BITS: number;
export declare const GENERIC_LEDGER_REFILL_BITS_PER_S = 64;
export declare function createEgressRelay(opts: RelayOptions): EgressRelay;
