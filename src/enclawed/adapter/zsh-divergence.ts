// enclawed adapter kit: the constructs zsh reads differently from the POSIX
// and bash grammar the kit's command reader models (./shell-compound.ts).
//
// On a host whose shell is zsh (EngineOptions.hostShell), a line holding any
// of them is not one Enclawed reads exactly: it is asked, never allowed. The
// rest of zsh's grammar (quoting, ;, &&, ||, |, redirections, $(...), "...")
// is the reader's own, which the differential test against zsh 5.9 holds to.
//
//   - `=cmd` (EQUALS: the word becomes the program's path) and `=(...)`
//     (process substitution to a temporary file);
//   - glob qualifiers, `(...)` right after a pattern (`*(e:'cmd':)`, `*(+f)`
//     run code while globbing), `**/` and `***/` (recursive globbing), `<a-b>`
//     numeric ranges, and the extended_glob operators `^`, `~` and `#` inside
//     a word;
//   - parameter flags and forms `${(...)x}`, `${~x}`, `${=x}`, `${^x}`, `$=x`,
//     `$~x`, `$^x`;
//   - `&|` and `&!` (disown), and the reserved words and builtins of zsh's own
//     (`always`, `repeat`, `select`, `foreach`, `autoload`, `noglob`,
//     `nocorrect`, `zmodload`, `emulate`, `setopt`, `unsetopt`, `zcompile`,
//     `functions`, `zle`, `bindkey`, `zstyle`, `zparseopts`, `zformat`);
//   - an unquoted parameter whose value (as the session's environment gives
//     it) holds whitespace or a pattern character: bash splits and globs it,
//     zsh passes it as one word.

const ZSH_WORDS = new Set([
  "always",
  "repeat",
  "select",
  "foreach",
  "autoload",
  "noglob",
  "nocorrect",
  "zmodload",
  "emulate",
  "setopt",
  "unsetopt",
  "zcompile",
  "functions",
  "zle",
  "bindkey",
  "zstyle",
  "zparseopts",
  "zformat",
  "coproc",
]);

/** The first construct of `line` zsh reads differently from the kit's reader, or null. */
export function zshDivergence(
  line: string,
  env: Readonly<Record<string, string | undefined>> | null = null,
  /** Whether a word names an existing file (where the line runs): `HEAD~1` is a pattern only then matters. */
  exists: (word: string) => boolean = () => true,
  /** Every command of the line only reads: `**` is then read as the recursive glob it is (the path rules match it at any depth). */
  recursiveGlobRead = false,
  /**
   * Whether the session's zsh sets EXTENDED_GLOB (from its snapshot), under which `^` and
   * `#` in a word are pattern operators; without it they are plain characters. Not
   * known: read as set.
   */
  extendedGlob = true,
): string | null {
  // An arithmetic number with a leading zero: octal to bash, decimal to zsh (no OCTAL_ZEROES);
  // and a loop variable's value could carry one (for i in 01 02; $((i))): any variable too.
  for (const m of line.matchAll(/\$\(\(([^)]*(?:\([^)]*\)[^)]*)*)\)\)/g)) {
    if (
      /(^|[^0-9#A-Za-z_])0[0-9]/.test(m[1]) ||
      /[A-Za-z_]/.test(
        m[1].replace(/[0-9]+#(?:\$\{?[A-Za-z_][A-Za-z0-9_]*\}?|[0-9A-Za-z@_]+)/g, ""),
      )
    ) {
      return "a number or variable in arithmetic (zsh does not read a leading zero as octal)";
    }
  }
  let quote: '"' | "'" | null = null;
  let wordStart = true; // at the start of a word
  let cmdPos = true; // at the start of a simple command
  let word = "";
  let prev = "";
  const endWord = (): string | null => {
    if ((cmdPos && word && ZSH_WORDS.has(word)) || (word === "always" && prev === "}")) {
      return `the zsh word ${word}`;
    }
    if (word) {
      prev = word;
    }
    if (word) {
      cmdPos = /^[A-Za-z_][A-Za-z0-9_]*=/.test(word) ? cmdPos : false;
    }
    word = "";
    return null;
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    const next = line[i + 1] ?? "";
    if (quote === "'") {
      if (c === "'") {
        quote = null;
      }
      word += c;
      continue;
    }
    if (c === "\\") {
      word += c + next;
      i++;
      wordStart = false;
      continue;
    }
    if (quote === '"') {
      if (c === '"') {
        quote = null;
      } else if (c === "$" && /[({~=^]/.test(next) && line[i + 2] !== undefined) {
        if (next === "{" && /[(~=^]/.test(line[i + 2])) {
          return "a zsh parameter flag or form (${(…)}, ${~…}, ${=…}, ${^…})";
        }
      }
      word += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      word += c;
      wordStart = false;
      continue;
    }
    if (
      /\s/.test(c) ||
      c === ";" ||
      c === "|" ||
      c === "&" ||
      c === "(" ||
      c === ")" ||
      c === "<" ||
      c === ">"
    ) {
      if (c === "&" && (next === "|" || next === "!")) {
        return "zsh's &| or &! (disown)";
      }
      if (c === "(" && word && /[*?\]]$/.test(word)) {
        return "a zsh glob qualifier (…) after a pattern";
      }
      if (c === "(" && word === "=") {
        return "zsh's =(…) process substitution";
      }
      if (c === "<" && /^\d*-\d*>/.test(line.slice(i + 1))) {
        return "a zsh numeric range <a-b>";
      }
      const w = endWord();
      if (w) {
        return w;
      }
      if (c === ";" || c === "|" || c === "&" || c === "(" || c === ")" || c === "\n") {
        cmdPos = true;
      }
      wordStart = true;
      continue;
    }
    if (wordStart && c === "=" && /[A-Za-z0-9_./(-]/.test(next)) {
      return "zsh's =word expansion (a program's path)";
    }
    // ${NAME#PAT} ${NAME##PAT} ${NAME%PAT} ${NAME%%PAT} ${#NAME}: the same in
    // zsh, when the pattern holds none of extended_glob's #, ^ or ~.
    if (c === "$" && next === "{") {
      const pe =
        /^\$\{(?:#[A-Za-z_][A-Za-z0-9_]*|[A-Za-z_][A-Za-z0-9_]*(?:%%|%|##|#)[^}$`\\"'{[\]#^~]*)\}/.exec(
          line.slice(i),
        );
      if (pe) {
        word += pe[0];
        i += pe[0].length - 1;
        wordStart = false;
        continue;
      }
    }
    if (c === "#" && !wordStart && extendedGlob) {
      return "a # inside a word (zsh's extended_glob)";
    }
    if (c === "^" && extendedGlob) {
      return "a ^ in a word (zsh's extended_glob)";
    }
    // `x~y` under extended_glob: the files x matches but y; a plain x that
    // names no file matches nothing (git's HEAD~1, a version~suffix).
    if (c === "~" && !wordStart) {
      const before = word.replace(/["']/g, "");
      if (/[*?[]/.test(before) || exists(before)) {
        return "a ~ in a word naming files (zsh's extended_glob)";
      }
    }
    if (
      !recursiveGlobRead &&
      c === "*" &&
      next === "*" &&
      (line[i + 2] === "/" || (line[i + 2] === "*" && line[i + 3] === "/"))
    ) {
      return "zsh's recursive **/ glob";
    }
    if (c === "$") {
      if (/[=~^]/.test(next)) {
        return "a zsh parameter form ($=…, $~…, $^…)";
      }
      if (next === "{" && /[(~=^]/.test(line[i + 2] ?? "")) {
        return "a zsh parameter flag or form (${(…)}, ${~…}, ${=…}, ${^…})";
      }
      // An unquoted parameter: zsh neither splits nor globs its value.
      const m = /^\$(?:\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))/.exec(line.slice(i));
      if (m) {
        const v = env?.[m[1] ?? m[2]];
        if (v !== undefined && /[\s*?[\]]/.test(v)) {
          return `the unquoted parameter $${m[1] ?? m[2]}, whose value zsh does not split or glob`;
        }
      }
    }
    word += c;
    wordStart = false;
  }
  return endWord();
}
