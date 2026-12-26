/** The filter for this machine's architecture, or null when it has none (strict mode then refuses). */
export declare function strictExecSeccompFilter(arch?: string): Buffer | null;
/**
 * The filter every contained run gets: no foreign ABI, no syscall that reaches
 * process memory past its protection, and in strict mode no memfd_create.
 * null: this architecture has none (containment is then refused).
 */
export declare function containedSeccompFilter(arch?: string, strict?: boolean, traceOwnChildren?: boolean): Buffer | null;
