export type GhVerdict = Readonly<{
    ok: true;
    repoScoped: boolean;
}> | Readonly<{
    ok: false;
    detail: string;
}>;
/** Is `gh ARGS` one of the read-only forms (see the header)? */
export declare function ghReadOnly(args: readonly string[]): GhVerdict;
