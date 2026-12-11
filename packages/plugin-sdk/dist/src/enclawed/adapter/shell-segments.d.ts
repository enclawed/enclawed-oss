export type HereDocBody = {
    body: string;
    expands: boolean;
    kind: "here-doc" | "here-string";
};
export type Segment = {
    words: string[];
    pipedFromPrev: boolean;
    /** The here-documents and here-strings the command reads, in order. */
    heredocs?: HereDocBody[];
};
export declare const WRAPPERS: Readonly<Record<string, number>>;
/** The program a simple command runs, and its arguments, after wrappers. */
export declare function programOf(words: readonly string[]): {
    prog: string;
    args: string[];
} | null;
export declare const INTERPRETERS: ReadonlySet<string>;
/** The simple commands of a line, with whether each reads the previous one's output. */
export declare function segments(command: string): Segment[];
