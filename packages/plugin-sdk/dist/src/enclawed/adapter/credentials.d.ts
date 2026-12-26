import { type FsProbe } from "./fs-probe.js";
/** Credential stores below the home directory: a directory means everything inside it. */
export declare const HOME_CREDENTIAL_PATHS: readonly string[];
/** Secret files by name, anywhere (the project's own included). */
export declare const SECRET_FILE_NAMES: ReadonlySet<string>;
/** Key and keystore files by extension (extensions no other common format uses). */
export declare const SECRET_FILE_EXT: RegExp;
/**
 * Extensions shared with ordinary documents (`.key` is also a Keynote
 * document, `.asc` also a detached signature or a public key): a credential
 * only when the content has a private key's shape, or in a known key location.
 */
export declare const SHAPE_CHECKED_EXT: RegExp;
/** Directories that hold private keys whatever their files are called. */
export declare const KEY_DIRECTORIES: readonly string[];
/**
 * Does the file at `p` look like a private key: PEM / OpenSSH / PGP / PuTTY
 * private-key text, or DER PKCS#8 (SEQUENCE, version 0, AlgorithmIdentifier)?
 * A missing file, a directory (a Keynote bundle) or an unreadable file is not.
 */
export declare function privateKeyShaped(p: string): boolean;
/**
 * A dotenv-convention name: `.env`, `.env.<x>`, `<x>.env`, `<x>.env.<y>`
 * (prod.env, secret.env, .env.local), but the data-only templates
 * (`.env.example`, `.env.sample`, `.env.template`, ...) and source files.
 */
export declare function envFileName(base: string): boolean;
export type CredentialHit = Readonly<{
    path: string;
    what: string;
}>;
/** Is `abs` (absolute, resolved) one of the user's credential stores? */
export declare function credentialPathOf(abs: string, home: string | null): CredentialHit | null;
/** A credential store inside `dir` (a recursive search of `dir` reaches it), or null. */
export declare function credentialBelow(dir: string, home: string | null): CredentialHit | null;
/**
 * The credential store `dir` is (or lies inside): a home credential store,
 * ~/.ssh, a private-key directory. A listing of it shows the names of what it
 * holds, which are themselves sensitive.
 */
export declare function credentialStoreOf(dir: string, home: string | null): CredentialHit | null;
/** The credential stores that exist below (or at) `dir`: home stores, ~/.ssh, private-key directories. */
export declare function credentialStoresBelow(dir: string, home: string | null): string[];
/** A regular file that is another name (hard link) of one of the user's credential files, or null. */
export declare function hardLinkedCredential(real: string, home: string | null): CredentialHit | null;
/** A link below `dir` (symbolic or hard) that a recursive read follows into a credential, or null. */
export declare function linkedCredentialBelow(dir: string, home: string | null): CredentialHit | null;
/**
 * Does a target the agent names reach a credential store? `recursive`: the
 * tool also reads below it. A glob reaches what it matches now (each match read as if
 * named; too many to check is a hit), and below its static prefix when recursive.
 */
/** The probe a credential check reads through: its realpath and, when it has one, its secret-verdict cache. */
type VerdictFs = Pick<FsProbe, "realpathNearest"> & Partial<Pick<FsProbe, "secretVerdict">>;
export declare function readReachesCredential(fs: VerdictFs, abs: string, home: string | null, recursive: boolean, listOnly?: boolean, 
/** Whether a glob here is one the shell expands (a whole word); else only its names are checked. */
expandGlob?: boolean, 
/**
 * Whether what reads the file can show its content (emitsFileContent): when it cannot
 * (cp, cmp, sha256sum, ...), the file's content is not read for secrets; a credential by
 * its name, its store or another name of it (a hard link) still is.
 */
contentShown?: boolean): CredentialHit | null;
/**
 * The word a line of wrappers finally runs as a program (`timeout 300 ./bin/app ARGS` gives
 * `./bin/app`), or null: none, or a wrapper read otherwise. Only a program named by a path counts
 * (a bare name is found on PATH, never a project file read here).
 */
export declare function wrappedProgram(toks: readonly string[]): string | null;
/** Whether a command's output can carry the content of a file it reads (see NO_CONTENT_PROGRAMS). */
export declare function emitsFileContent(argv: readonly string[]): boolean;
/**
 * A simple command that prints only the variable names of the files it
 * reads, never a value: `cut -d= -f1 FILE...` over files whose every line is
 * an assignment or blank (a line without `=` would print whole; a missing
 * file prints nothing), or `grep -o PATTERN FILE...` whose pattern matches
 * only name characters and `=`. Anything else: false.
 */
export declare function printsNamesOnly(argv: readonly string[], cwd: string): boolean;
/** A credential store a shell command reaches by one of its words (literal, ~, $HOME, relative, symlink). */
export declare function commandReachesCredential(fs: VerdictFs, command: string, cwd: string, home: string | null, 
/**
 * Nothing on the line before this command can create a file: a credential
 * path under `cwd` or the home directory that does not exist (no file, no
 * link; ENOENT) shows nothing and is skipped.
 */
absentShowsNothing?: boolean): CredentialHit | null;
/**
 * Does a command print the session's environment (where credentials live)?
 * Checked on every simple command of a compound line.
 */
export declare function dumpsEnvironment(command: string, dialect: "posix" | "powershell"): boolean;
/** The framework's strict credential formats (no loose shapes, no personal data). */
export declare const CREDENTIAL_FORMATS: ReadonlySet<string>;
export declare const CREDENTIAL_PLACEHOLDER = "[credential removed by Enclawed]";
/** The credential formats in a text (every chunk scanned, so a large text has no unscanned tail). */
export declare function credentialFindings(text: string): {
    id: string;
    match: string;
}[];
/** A text with every credential format replaced (a private key with its whole body). */
export declare function redactCredentials(text: string): {
    text: string;
    kinds: string[];
    removed: number;
};
/** Every string of a value (an object's keys and values, arrays), depth bounded. */
export declare function stringsOf(v: unknown, out?: string[], depth?: number): string[];
/** What stands in for a part of a value nested deeper than Enclawed reads. */
export declare const TOO_DEEP = "[withheld by Enclawed: nested too deeply to check]";
/** The value with credential formats removed from every string, in the same shape. */
export declare function redactCredentialsIn(v: unknown): {
    value: unknown;
    removed: number;
    kinds: string[];
};
/**
 * Other processes' command lines (ps, pgrep -a) with the values that may be secrets
 * masked: the value of an option whose name says it is one (`--password X`,
 * `--token=X`, `-pX` is not read), a NAME=VALUE whose name is credential-shaped, a
 * URL's user and password, an Authorization header's credentials. The credential
 * formats are removed after this (redactCredentials).
 */
export declare function maskProcessListing(text: string): {
    text: string;
    removed: number;
};
export {};
