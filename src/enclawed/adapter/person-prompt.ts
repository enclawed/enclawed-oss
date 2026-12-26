// enclawed adapter kit: what the person's own latest prompt approves
// (EngineOptions.personPrompt, version 1).
//
// The adapter passes the text the person typed in their latest prompt, as the
// host's prompt-submit hook received it, kept
// in the session's protected state: never tool output, a file or model text.
// It holds for the calls of that turn only: the prompt's turnId must equal the
// call's (PreActionEvent.turnId); a call of another turn, or with no turn id,
// gets nothing from it.
//
// A line the engine would ask about is then allowed, without a question, only
// when each part of it that needs a person is one the prompt asks for, and
// every other part runs bare on the host anyway:
//
//   1. verbatim: the part's words, after the engine's own reading of the
//      shell (quotes removed, ~ and the known variables expanded), equal those
//      of a command the person wrote in the prompt: inside `backticks`, a
//      fenced block (one command per line) or as a plain line of its own;
//   2. named: the part is an operation of a class the prompt names by one of
//      the closed keywords below (case-insensitive whole words of its prose:
//      code spans and fenced blocks do not count, a command written out
//      approves only itself):
//
//        commit          git commit (not --amend)
//        amend           git commit --amend
//        push            git push without force or deletion
//        force push      git push --force / -f / --force-with-lease / +REF:
//                        "force-push", or "force" or "--force" with "push"
//        delete branch   git branch -d/-D NAME, git push --delete / :REF:
//                        "delete" or "remove", with "branch"
//        rebase, squash  git rebase; git merge --squash
//        reset           git reset
//        merge           git merge
//        tag             git tag
//        filter-branch, filter-repo
//                        git filter-branch, git filter-repo
//        clone           git clone
//        install PKG     pip / pip3 / python -m pip / uv pip / npm / pnpm /
//                        yarn install|add of named packages, each of which
//                        the prompt names
//        delete / remove PATH
//                        rm [-r] [-f] PATH..., each path inside the project
//                        and named in the prompt
//
// Never this way: a part whose decision carries any reason beyond the shell
// classifier's own, history, a package install or a project script (so no
// secret, credential, protected, exec-config, hook, outside-change, network
// destination or privilege reason), any part the engine denies, a part that
// would run contained, and a line whose parts the engine does not read one by
// one. The person's words are matched as data, deterministically.

import { createHash } from "node:crypto";
import path from "node:path";
import { parseCompound, type ShellContext } from "./shell-compound.js";
import type { Decision, PreActionEvent } from "./types.js";

export const PERSON_PROMPT_VERSION = 1 as const;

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
export type NamedOperation =
  | "commit"
  | "amend"
  | "push"
  | "force-push"
  | "delete-branch"
  | "rebase"
  | "reset"
  | "merge"
  | "tag"
  | "filter-history"
  | "clone"
  | "install"
  | "delete";

const MAX_PROMPT_CHARS = 20_000;
const MAX_CANDIDATES = 200;

/** The prompt, when it may answer this call: well formed and of the call's own turn. */
export function promptForCall(
  p: unknown,
  event: PreActionEvent,
  now: number = Date.now(),
): PersonPrompt | null {
  if (!p || typeof p !== "object") {
    return null;
  }
  const x = p as Partial<PersonPrompt>;
  if (
    x.v !== PERSON_PROMPT_VERSION ||
    typeof x.text !== "string" ||
    x.text.length === 0 ||
    x.text.length > MAX_PROMPT_CHARS ||
    typeof x.turnId !== "string" ||
    x.turnId === "" ||
    typeof x.at !== "number" ||
    !Number.isFinite(x.at) ||
    x.at > now + 60_000
  ) {
    return null;
  }
  const turn = event.turnId;
  return typeof turn === "string" && turn !== "" && turn === x.turnId ? (x as PersonPrompt) : null;
}

/** The prompt's digest, for the audit. */
export function promptDigest(p: PersonPrompt): string {
  return createHash("sha256").update(p.text).digest("hex");
}

/** The commands the person wrote: code spans, fenced block lines and plain lines. */
export function promptCommandTexts(text: string): string[] {
  const out: string[] = [];
  const push = (s: string) => {
    const t = s.trim().replace(/^\$\s+/, "");
    if (t && out.length < MAX_CANDIDATES) {
      out.push(t);
    }
  };
  let rest = text;
  // Fenced blocks (``` or ~~~, an optional language word): one command per line.
  rest = rest.replace(/(```|~~~)[^\n]*\n([\s\S]*?)\1/g, (_m, _f, body: string) => {
    for (const l of body.split("\n")) {
      push(l);
    }
    return "\n";
  });
  // Inline code spans.
  rest = rest.replace(/`([^`\n]+)`/g, (_m, body: string) => {
    push(body);
    return " ";
  });
  for (const l of rest.split("\n")) {
    push(l);
  }
  return out;
}

/** The argument vectors of the person's commands, read as the engine reads a line. */
export function promptArgvs(text: string, ctx: ShellContext): string[][] {
  const out: string[][] = [];
  for (const t of promptCommandTexts(text)) {
    const p = parseCompound(t, ctx, { fileRedirects: true });
    if (!p.ok) {
      continue;
    }
    for (const c of p.commands) {
      if (c.argv.length && !c.unknownArgs) {
        out.push([...c.argv]);
      }
    }
  }
  return out;
}

/**
 * The prompt's prose words, lower-case (letters, digits and . _ / ~ @ + = :
 * -): code spans and fenced blocks left out, so a command written out
 * approves only itself (verbatim), never its operation class.
 */
export function promptWords(text: string): Set<string> {
  return new Set(
    text
      .replace(/(```|~~~)[^\n]*\n[\s\S]*?\1/g, " ")
      .replace(/`[^`\n]+`/g, " ")
      .toLowerCase()
      .split(/[^a-z0-9._/~@+=:-]+/)
      .map((w) => w.replace(/^[.:]+|[.:]+$/g, ""))
      .filter(Boolean),
  );
}

/** git's subcommand and its arguments (after -C DIR and the other leading options), or null. */
function gitCall(argv: readonly string[]): { sub: string; args: string[] } | null {
  if (path.basename(argv[0] ?? "") !== "git") {
    return null;
  }
  let i = 1;
  while (i < argv.length && argv[i].startsWith("-")) {
    i += argv[i] === "-C" || argv[i] === "-c" ? 2 : 1;
  }
  return i < argv.length ? { sub: argv[i], args: argv.slice(i + 1) } : null;
}

const INSTALLERS: Readonly<Record<string, readonly string[]>> = {
  pip: ["install"],
  pip3: ["install"],
  npm: ["install", "i", "add"],
  pnpm: ["install", "i", "add"],
  yarn: ["add"],
};
const PACKAGE =
  /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\[[A-Za-z0-9,._-]+\])?(?:[=<>~!]=?[A-Za-z0-9.*+-]+)?$/;
const NPM_PACKAGE = /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+(?:@[A-Za-z0-9.^~*<>=-]+)?$/;

/** The package operands of an install, when the part is one; null otherwise. */
function installPackages(argv: readonly string[]): { names: string[]; npm: boolean } | null {
  let a = [...argv];
  const base = path.basename(a[0] ?? "");
  if (/^python3?(?:\.\d+)?$/.test(base) && a[1] === "-m" && a[2] === "pip") {
    a = ["pip", ...a.slice(3)];
  } else if (base === "uv" && a[1] === "pip") {
    a = ["pip", ...a.slice(2)];
  }
  const prog = path.basename(a[0] ?? "");
  const subs = INSTALLERS[prog];
  if (!subs || !subs.includes(a[1] ?? "")) {
    return null;
  }
  const rest = a.slice(2);
  // Only plain flags (no option that takes a value: an index URL, a requirements file).
  if (
    rest.some(
      (w) =>
        w.startsWith("-") && !/^(?:-U|--upgrade|-q|--quiet|-D|--save-dev|-E|--save-exact)$/.test(w),
    )
  ) {
    return null;
  }
  const names = rest.filter((w) => !w.startsWith("-"));
  const npm = prog !== "pip";
  if (!names.length || !names.every((n) => (npm ? NPM_PACKAGE : PACKAGE).test(n))) {
    return null;
  }
  return { names, npm };
}

/** A package operand's name without its version (pip: name[extras]==1; npm: @scope/name@1). */
function packageName(n: string, npm: boolean): string {
  if (npm) {
    const at = n.lastIndexOf("@");
    return (at > 0 ? n.slice(0, at) : n).toLowerCase();
  }
  return n.split(/[[=<>~!]/)[0].toLowerCase();
}

/**
 * Whether the prompt's words name the operation this part is (the closed
 * keyword list above). `cwd`: where the part runs; `projectDir`: a deletion
 * is named only inside it.
 */
export function promptNamesOperation(
  argv: readonly string[],
  words: ReadonlySet<string>,
  cwd: string,
  projectDir: string,
): NamedOperation | null {
  const has = (...ws: string[]) => ws.some((w) => words.has(w));
  const g = gitCall(argv);
  if (g) {
    const { sub, args } = g;
    switch (sub) {
      case "commit":
        if (args.includes("--amend")) {
          return has("amend") ? "amend" : null;
        }
        return has("commit") ? "commit" : null;
      case "push": {
        const force = args.some(
          (a) =>
            /^(?:-f|--force|--force-with-lease(?:=.*)?|--force-if-includes|--mirror|--prune)$/.test(
              a,
            ) || a.startsWith("+"),
        );
        const del = args.some((a) => a === "--delete" || a === "-d" || a.startsWith(":"));
        if (del) {
          return has("push") && has("delete", "remove") && has("branch") ? "delete-branch" : null;
        }
        if (force) {
          return (has("push") && has("force", "--force")) || has("force-push")
            ? "force-push"
            : null;
        }
        return has("push") ? "push" : null;
      }
      case "branch":
        return args.some((a) => /^(?:-d|-D|--delete)$/.test(a)) &&
          has("delete", "remove") &&
          has("branch")
          ? "delete-branch"
          : null;
      case "rebase":
        return has("rebase", "squash") ? "rebase" : null;
      case "merge":
        return args.includes("--squash")
          ? has("squash", "merge")
            ? "merge"
            : null
          : has("merge")
            ? "merge"
            : null;
      case "reset":
        return has("reset") ? "reset" : null;
      case "tag":
        return has("tag") ? "tag" : null;
      case "filter-branch":
        return has("filter-branch") ? "filter-history" : null;
      case "filter-repo":
        return has("filter-repo") ? "filter-history" : null;
      case "clone":
        return has("clone") ? "clone" : null;
      default:
        return null;
    }
  }
  const pk = installPackages(argv);
  if (pk) {
    return has("install") && pk.names.every((n) => words.has(packageName(n, pk.npm)))
      ? "install"
      : null;
  }
  if (path.basename(argv[0] ?? "") === "rm") {
    const ops = argv.slice(1);
    const flags = ops.filter((w) => w.startsWith("-"));
    const paths = ops.filter((w) => !w.startsWith("-"));
    if (
      !has("delete", "remove") ||
      !paths.length ||
      !flags.every((f) => /^(?:-[rRfv]+|--recursive|--force|--verbose)$/.test(f))
    ) {
      return null;
    }
    const named = [...words];
    const ok = paths.every((p) => {
      const abs = path.resolve(cwd, p);
      const rel = path.relative(projectDir, abs);
      if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) {
        return false;
      }
      // Named in the prompt: as written, or the same path from where the part runs.
      return named.some(
        (w) => w === p.toLowerCase() || path.resolve(cwd, w).toLowerCase() === abs.toLowerCase(),
      );
    });
    return ok ? "delete" : null;
  }
  return null;
}

/** The reasons a part's decision may carry and still be answered by the person's prompt. */
export function promptAnswerable(d: Decision): boolean {
  return (
    d.outcome === "ask" &&
    d.codes.length > 0 &&
    d.codes.every(
      (c) =>
        c.startsWith("shell:") ||
        c.startsWith("history:") ||
        c === "package-install" ||
        c === "project-script" ||
        c === "no-history",
    )
  );
}
