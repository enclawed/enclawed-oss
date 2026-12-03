// The constructs zsh reads differently from the reader's grammar ask on a zsh
// host; ordinary lines read the same in both.
import { expect, it } from "vitest";
import { zshDivergence } from "./zsh-divergence.js";

it("finds every zsh-only construct the reader does not model", () => {
  for (const line of [
    "ls =ls",
    "cat =(ls)",
    "ls *(e:'touch x':)",
    "print -l **/*.ts",
    "ls *(+f)",
    "echo ${(e)x}",
    "echo ${(P)x}",
    "echo ${~x}",
    "echo $=x",
    "ls <1-10>",
    "sleep 1 &|",
    "sleep 1 &!",
    "{ ls } always { echo x }",
    "repeat 3 echo x",
    "autoload -U compinit",
    "noglob echo *",
    "setopt extendedglob",
    "ls ^foo",
    "ls a#b",
    'cat "${(e)x}"',
  ]) {
    expect(
      zshDivergence(line, null, () => true),
      line,
    ).not.toBeNull();
  }
  expect(zshDivergence("cat $F", { F: "a b" })).toMatch(/unquoted parameter/);
  expect(zshDivergence("cat .env~x", null, (w) => w === ".env")).toMatch(/extended_glob/);
});

it("ordinary lines are not flagged", () => {
  for (const line of [
    "git status",
    "git diff HEAD~1",
    "ls -la ~/src",
    "cat 'a=b' \"$HOME/x\"",
    "echo 'x ^ y # z'",
    "npm test -- --watch=false",
    "grep -rn 'TODO' src",
    "FOO=1 node a.js",
    "cd /tmp && ls",
    "echo a # comment",
    "x=$(date +%F); echo $x",
  ]) {
    expect(
      zshDivergence(line, { HOME: "/home/u" }, () => false),
      line,
    ).toBeNull();
  }
});
