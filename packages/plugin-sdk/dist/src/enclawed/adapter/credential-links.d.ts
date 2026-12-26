/** A secret a link reaches: the secret's path and what it is. */
export type LinkHit = Readonly<{
    path: string;
    what: string;
}>;
/** Where secret files are, and which files there are secret. */
export type SecretRoots = ReadonlyArray<Readonly<{
    path: string;
    include: (p: string) => boolean;
}>>;
export declare const LINK_WALK_BUDGET = 300000;
/**
 * Is the regular file at `real` another name (a hard link) of a secret file?
 * Only a file with more than one link can be. When the secret stores were too
 * large to index, a multiply-linked file is a hit: it cannot be ruled out.
 */
export declare function hardLinkedSecret(real: string, roots: SecretRoots, what: string): LinkHit | null;
/**
 * Does a recursive read of `dir` reach a secret through a link below it? A
 * symbolic link whose real target is a secret, or holds one (`classify`), is
 * a hit, and a link to a directory elsewhere is searched too (a reader that
 * follows links reads it); a regular file that is a hard link of a secret is
 * a hit. Hard links are looked for only when some secret file has more than
 * one name (or the secret stores could not all be indexed), so the common
 * case costs one directory listing per directory. Too large to walk: a hit.
 */
export declare function linkedSecretBelow(dir: string, roots: SecretRoots, classify: (real: string) => LinkHit | null, what: string, budget?: number): LinkHit | null;
