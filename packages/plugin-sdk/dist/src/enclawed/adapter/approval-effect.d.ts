import type { ApprovalEffect, ApprovalTarget, Decision, PreActionEvent } from "./types.js";
export type { ApprovalEffect, ApprovalTarget };
/** A random approval code (three letters). */
export declare function approvalCode(): string;
export type ApprovalConfirmation = Readonly<{
    /** The word taken from the target's name. */
    word: string;
    /** The random part, shown next to the effect. */
    code: string;
    /** What approves (compared with separators and case ignored): word + code. */
    answer: string;
    /** The instruction line for the prompt. */
    prompt: string;
}>;
/** The confirmation word of a target: letters and digits of its name, lowercase, at most 8. */
export declare function effectWord(target: ApprovalTarget | null): string;
/** Normalize what a person typed (or an answer) for comparison: letters and digits, lowercase. */
export declare function normalizeConfirmation(s: string): string;
/** The confirmation for an effect: its word and a fresh random code. */
export declare function approvalConfirmation(effect: ApprovalEffect, code?: string): ApprovalConfirmation;
/**
 * Why a call needs a person, as its consequence (owner policy 2026-11-27: a
 * prompt never gives "it cannot be undone" as the reason by itself). Each
 * lead reads after "it " and has no colon (Enclawed Code shows it as "Why it
 * matters: it <lead>."), at most 40 characters.
 */
export declare const CONSEQUENCE: {
    readonly fileLost: "changes files with no copy kept";
    readonly fileMaybeLost: "may change files with no copy kept";
    readonly fileKept: "can be undone (a copy is kept)";
    readonly configures: "changes settings that decide what runs";
    readonly network: "can send data off this machine";
    readonly secret: "can put a secret in the conversation";
    readonly install: "installs code from the network";
    readonly projectCode: "runs project code Enclawed can't read";
    readonly startsProgram: "starts a program the repo configures";
    readonly agent: "starts an agent nothing here checks";
    readonly outside: "acts outside this machine";
    readonly unknown: "runs code Enclawed can't check";
};
/** The consequence the decision's codes name, or null when they name none. */
export declare function consequenceOf(codes: readonly string[]): string | null;
/**
 * The effect of a call, in plain words, from the call and the decision made
 * for it: the files it changes (and whether each change can be taken back),
 * the host it reaches, the program it runs, or the tool it calls, led by the
 * consequence that makes it a person's decision (CONSEQUENCE).
 */
export declare function approvalEffect(event: Pick<PreActionEvent, "tool" | "kind" | "params" | "writes" | "command" | "url" | "mcp" | "skill">, decision?: (Pick<Decision, "reversible" | "targets" | "consequence"> & {
    codes?: readonly string[];
}) | null): ApprovalEffect;
