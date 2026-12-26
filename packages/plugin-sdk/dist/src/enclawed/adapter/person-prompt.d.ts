import { type ShellContext } from "./shell-compound.js";
import type { Decision, PreActionEvent } from "./types.js";
export declare const PERSON_PROMPT_VERSION: 1;
/** The person's latest prompt (EngineOptions.personPrompt). */
export type PersonPrompt = Readonly<{
    v: 1;
    /** The prompt's text, as the person typed it. */
    text: string;
    /** When the prompt was submitted (milliseconds since the epoch). */
    at: number;
    /** The turn it opened: only a call of this turn (PreActionEvent.turnId) is answered by it. */
    turnId: string;
}>;
/** The named operation classes (keywords above). */
export type NamedOperation = "commit" | "amend" | "push" | "force-push" | "delete-branch" | "rebase" | "reset" | "merge" | "tag" | "filter-history" | "clone" | "install" | "delete";
/** The prompt, when it may answer this call: well formed and of the call's own turn. */
export declare function promptForCall(p: unknown, event: PreActionEvent, now?: number): PersonPrompt | null;
/** The prompt's digest, for the audit. */
export declare function promptDigest(p: PersonPrompt): string;
/** The commands the person wrote: code spans, fenced block lines and plain lines. */
export declare function promptCommandTexts(text: string): string[];
/** The argument vectors of the person's commands, read as the engine reads a line. */
export declare function promptArgvs(text: string, ctx: ShellContext): string[][];
/**
 * The prompt's prose words, lower-case (letters, digits and . _ / ~ @ + = :
 * -): code spans and fenced blocks left out, so a command written out
 * approves only itself (verbatim), never its operation class.
 */
export declare function promptWords(text: string): Set<string>;
/**
 * Whether the prompt's words name the operation this part is (the closed
 * keyword list above). `cwd`: where the part runs; `projectDir`: a deletion
 * is named only inside it.
 */
export declare function promptNamesOperation(argv: readonly string[], words: ReadonlySet<string>, cwd: string, projectDir: string): NamedOperation | null;
/** The reasons a part's decision may carry and still be answered by the person's prompt. */
export declare function promptAnswerable(d: Decision): boolean;
