// The macOS Seatbelt backend: what can be checked off a Mac (the profile, the command's shell
// form, the engine's decision with the backend working). On a Mac, scripts/macos-seatbelt-check.sh.
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { resetSeatbeltForTest, seatbeltCommand, seatbeltProfile, seatbeltWorks } from "./seatbelt.js";

afterEach(() => resetSeatbeltForTest(null));

describe("seatbelt profile", () => {
  const p = seatbeltProfile({ writeRoots: ["/Users/me/proj", "/private/tmp"], home: "/Users/me", secretFiles: ["/Users/me/proj/.env"] });

  it("network off but localhost; writes only to the roots and caches; configuring names refused; credentials unreadable", () => {
    expect(p).toContain("(deny network*)");
    expect(p).toContain('(allow network* (local ip "localhost:*") (remote ip "localhost:*"))');
    expect(p).toContain("(deny file-write*)");
    expect(p).toContain('(subpath "/Users/me/proj")');
    expect(p).toContain('(subpath "/Users/me/Library/Caches")');
    expect(p).toMatch(/\(regex #"\/\\\.envrc\$"\)/);
    expect(p).toMatch(/\(regex #"\/\\\.git\/hooks\(\/\|\$\)"\)/);
    expect(p).toContain('(subpath "/Users/me/.ssh")');
    expect(p).toContain('(literal "/Users/me/proj/.env")');
    expect(p).toMatch(/node_modules/);
    // The order that makes it hold: the configuring names are refused after the roots are allowed.
    expect(p.indexOf("(deny file-write* (regex")).toBeGreaterThan(p.indexOf("(allow file-write* (subpath"));
  });

  it("the command is one shell word list a shell parses as intended, quotes in the command kept", () => {
    const cmd = seatbeltCommand(`python3 -c "print('a b')" && echo '$HOME'`, { writeRoots: ["/x"], home: "/h", cwd: "/x/dir with space" });
    expect(cmd.startsWith("/usr/bin/sandbox-exec -p '")).toBe(true);
    // Parsed by bash (not run): the last argument is the script with the command intact.
    const r = spawnSync("/bin/bash", ["-c", `set -- ${cmd.replace(/^\/usr\/bin\/sandbox-exec /, "")}; printf '%s\\n' "$1" "$5"`], { encoding: "utf8" });
    expect(r.status).toBe(0);
    const lines = r.stdout.split("\n");
    expect(lines[0]).toBe("-p");
    expect(r.stdout).toContain(`cd '/x/dir with space' && python3 -c "print('a b')" && echo '$HOME'`);
  });

  it("not a Mac: never used", () => {
    expect(seatbeltWorks("linux")).toBe(false);
  });
});
