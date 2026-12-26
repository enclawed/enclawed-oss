/** The order of a host's permission modes (host data). */
export type HostModeOrder = Readonly<{
    /**
     * Each mode's rank: a lower rank lets no more run without a person's
     * answer than a higher one. A mode missing here is compared by equality
     * only.
     */
    rank: Readonly<Record<string, number>>;
    /**
     * [mode, ceiling] pairs where mode, although ranked lower or equal, allows
     * something ceiling does not (for example a mode that accepts every edit
     * against a mode that puts edits to the host's classifier), so mode is
     * not within ceiling.
     */
    notWithin?: readonly (readonly [string, string])[];
    /** Modes narrower than the other modes of their rank (for example a mode that denies what the default mode asks). */
    narrowestOfRank?: readonly string[];
    /** The host's read-only planning mode, ranked lowest but entered through wider modes. */
    planMode?: string | null;
    /** The host's mode that skips its own prompts. */
    bypassMode?: string | null;
    /** The plan mode runs as the bypass mode when bypass is available (host data: some hosts do). */
    planIsBypassWhenAvailable?: boolean;
    /**
     * Modes in which no person answers an ask (the adapter decides them with
     * approvalRoute "no-person", which turns an ask into a denial). A mode
     * outside them is never a downgrade from one inside: it would turn the
     * kit's denial back into an ask.
     */
    noPersonModes?: readonly string[];
}>;
export type ModeComparison = "same" | "narrower" | "not-within";
/**
 * How `mode` compares with `ceiling`: the same mode, strictly narrower, or
 * not within it (wider, incomparable, or unknown). With bypass available, a
 * plan mode that runs as bypass compares as the bypass mode.
 */
export declare function compareHostMode(mode: string, ceiling: string, order: HostModeOrder, o: Readonly<{
    bypassAvailable: boolean;
}>): ModeComparison;
/**
 * Is `mode` one in which a pending ask waits for the person? It must be
 * declared (personModes) and, with an order, be the narrowest rank of the
 * modes other than the plan mode: a declared mode wider than another
 * prompting mode lets the host approve by itself what the narrower one
 * asks, and the plan mode is entered through wider modes.
 */
export declare function isPersonHeldMode(mode: string | null | undefined, personModes: readonly string[], order?: HostModeOrder | null): boolean;
/** The person-held modes of a declaration, in declared order (for messages). */
export declare function personHeldModes(personModes: readonly string[], order?: HostModeOrder | null): string[];
