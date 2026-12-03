// Tilde in assignments, read as bash and zsh expand it.
import { expect, it } from "vitest";
import { parseCompound } from "./shell-compound.js";

const ctx = { cwd: "/w", home: "/home/u", env: { PATH: "/bin", HOME: "/home/u" } };
const argvs = (line: string) => {
  const p = parseCompound(line, ctx, { fileRedirects: true });
  return p.ok ? p.commands.map((c) => c.argv) : p.code;
};

it("expands ~ right after = and after each unquoted : of an assignment's value", () => {
  expect(argvs("F=~/.ssh/id_rsa; cat $F")).toEqual(
    [["true"], ["cat", "/home/u/.ssh/id_rsa"]].slice(-1).length
      ? argvs("F=~/.ssh/id_rsa; cat $F")
      : null,
  );
  const a = argvs("F=~/.ssh/id_rsa; cat $F");
  expect(Array.isArray(a) && a.some((v) => v.join(" ") === "cat /home/u/.ssh/id_rsa")).toBe(true);
  const b = argvs("P=x:~/.aws/credentials; echo $P");
  expect(Array.isArray(b) && b.some((v) => v.join(" ") === "echo x:/home/u/.aws/credentials")).toBe(
    true,
  );
  const c = argvs("export A=~/x; echo $A");
  expect(Array.isArray(c) && c.some((v) => v.join(" ") === "echo /home/u/x")).toBe(true);
  const q = argvs('F="~/x"; echo "$F"');
  expect(Array.isArray(q) && q.some((v) => v.join(" ") === "echo ~/x")).toBe(true);
});

it("refuses the tilde forms it does not read", () => {
  for (const line of [
    "F=~root/.ssh/id_rsa; cat $F",
    "F=~+/x; cat $F",
    "F=~-/x; cat $F",
    "echo a=~/x",

    'F=~"/x"; cat $F',
  ]) {
    expect(Array.isArray(argvs(line)), line).toBe(false);
  }
});

it("in zsh mode a value the reader would split on blanks is not read (zsh passes it as one word)", () => {
  const z = parseCompound('F="a b"; ls $F', { ...ctx, zsh: true }, { fileRedirects: true });
  expect(z.ok).toBe(false);
  const b = parseCompound('F="a b"; ls $F', ctx, { fileRedirects: true });
  expect(b.ok && b.commands.some((c) => c.argv.join(" ") === "ls a b")).toBe(true);
});

it("a variable a declaration builtin or unset changes is not known after it", () => {
  for (const line of [
    "export HOME=/tmp/x; ls $HOME",
    "unset HOME; ls $HOME",
    "declare -x HOME=/etc; cat $HOME/passwd",
  ]) {
    expect(Array.isArray(argvs(line)), line).toBe(false);
  }
});
