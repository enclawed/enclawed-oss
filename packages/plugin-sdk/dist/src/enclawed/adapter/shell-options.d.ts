export type Parsed = {
    positionals: string[];
    options: {
        name: string;
        value?: string;
    }[];
};
export type OptionSpec = Readonly<{
    flags: ReadonlySet<string>;
    args: ReadonlySet<string>;
    optArgs: ReadonlySet<string>;
    long: ReadonlySet<string>;
    longArgs: ReadonlySet<string>;
    longOpt: ReadonlySet<string>;
    numeric: boolean;
    maxPos: number;
    check: ((p: Parsed) => boolean) | null;
}>;
export type ParseResult = (Parsed & {
    ok: true;
}) | Readonly<{
    ok: false;
    detail: string;
}>;
export declare const words: (s: string) => string[];
export declare function spec(o?: {
    flags?: string;
    args?: string;
    optArgs?: string;
    long?: string;
    longArgs?: string;
    longOpt?: string;
    numeric?: boolean;
    maxPos?: number;
    check?: ((p: Parsed) => boolean) | null;
}): OptionSpec;
/** Parse `args` against `s`, getopt style, exact long-option names only. */
export declare function parseOptions(args: readonly string[], s: OptionSpec): ParseResult;
