export type InspectCheck = Readonly<{
    ok: true;
}> | Readonly<{
    ok: false;
    detail: string;
}>;
/** Is an inline awk program read-only (see the header)? */
export declare function awkProgramReadOnly(src: string): InspectCheck;
/** awk, gawk, mawk, nawk: only -F FS, -v VAR=VALUE and one inline program (see the header). */
export declare function awkReadOnly(args: readonly string[]): InspectCheck;
/** nvidia-smi: only its query forms (see above). */
export declare function nvidiaSmiReadOnly(args: readonly string[]): InspectCheck;
export declare const MPI_WRAPPERS: ReadonlySet<string>;
/** An MPI compiler wrapper: one show or version argument only. */
export declare function mpiWrapperReadOnly(args: readonly string[]): InspectCheck;
/** A sed script that only prints or moves through its input (see the header). */
export declare function sedScriptReadOnly(t: string): InspectCheck;
/** sed / gsed: the print-only options and script forms (see the header). */
export declare function sedReadOnly(args: readonly string[]): InspectCheck;
/** perf: only the analysis subcommands, printing, with no program, script or output named. */
export declare function perfReadOnly(args: readonly string[]): InspectCheck;
export declare const BINARY_READERS: Set<string>;
/** An object-file reader that only prints (see above). */
export declare function binaryReaderReadOnly(cmd: string, args: readonly string[]): InspectCheck;
