type NumberBounds = {
    /** Inclusive lower bound. */
    min?: number;
    /** Exclusive lower bound. */
    above?: number;
    /** Inclusive upper bound. */
    max?: number;
    /** Exclusive upper bound. */
    below?: number;
    /** Require an integer. */
    integer?: boolean;
};
export type PluginConfigReader = {
    /** A boolean option, or `fallback` when omitted. */
    bool(key: string, fallback: boolean): boolean;
    /** A finite number within `bounds`, or `fallback` when omitted. */
    number(key: string, fallback: number, bounds?: NumberBounds): number;
    /** A finite number within `bounds`, or undefined when omitted. */
    optionalNumber(key: string, bounds?: NumberBounds): number | undefined;
    /** One of `values`, or `fallback` when omitted. */
    oneOf<T extends string>(key: string, values: readonly T[], fallback: T): T;
    /** A non-empty string (trimmed), or undefined when omitted. */
    optionalString(key: string): string | undefined;
    /** A list of non-empty strings, or `fallback` when omitted. */
    stringList(key: string, fallback: readonly string[]): readonly string[];
    /**
     * A nested object option, read with the same fail-closed rules: unknown
     * keys and wrong types inside it are refused. Omitted reads as empty.
     */
    section(key: string, knownKeys: readonly string[]): PluginConfigReader;
    /**
     * A map option (free keys, object values): each entry is returned as its
     * own reader over `knownKeys`. Omitted reads as an empty list.
     */
    entries(key: string, knownKeys: readonly string[]): Array<[string, PluginConfigReader]>;
    /** Whether the key is present (not undefined). */
    has(key: string): boolean;
    /** Throw a config error with the plugin id prefixed. */
    fail(message: string): never;
};
/**
 * Build a reader over a plugin's raw config. `knownKeys` lists every key the
 * plugin's manifest schema declares; any other key is refused, mirroring the
 * schema's `additionalProperties: false` for hosts that skip schema checks.
 */
export declare function createPluginConfigReader(pluginId: string, raw: unknown, knownKeys: readonly string[]): PluginConfigReader;
export {};
