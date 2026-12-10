/** A number, boolean or date, as its normalized source text. */
export declare class TomlScalar {
    readonly raw: string;
    constructor(raw: string);
}
export type TomlValue = string | TomlScalar | TomlValue[] | TomlTable;
export type TomlTable = {
    [k: string]: TomlValue;
};
/** Parse a TOML document. Throws on anything it cannot read. */
export declare function parseToml(text: string): TomlTable;
