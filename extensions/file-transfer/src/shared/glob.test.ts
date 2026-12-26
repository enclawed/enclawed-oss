import { describe, expect, it } from "vitest";
import { globMatch, UnsupportedGlobError } from "./glob.js";

// [target, pattern, minimatch 11.0.10 answer with { dot: true }]
const MINIMATCH: Array<[string, string, boolean]> = [
  ["/home/u/.ssh/id_ed25519", "**/.ssh/**", true],
  ["/home/u/.aws/credentials", "**/{.ssh,.aws}/**", true],
  ["/home/u/notes.txt", "**/{.ssh,.aws}/**", false],
  ["/home/u/Screenshots/a.png", "/home/u/Screenshots/**", true],
  ["/home/u/Screenshots/sub/a.png", "/home/u/Screenshots/**", true],
  ["/home/u/Screenshotsx/a.png", "/home/u/Screenshots/**", false],
  ["/tmp/a", "/tmp/*", true],
  ["/tmp/a/b", "/tmp/*", false],
  ["/tmp/.hidden", "/tmp/*", true],
  ["/tmp/a.js", "/tmp/*.{js,ts}", true],
  ["/tmp/a.ts", "/tmp/*.{js,ts}", true],
  ["/tmp/a.md", "/tmp/*.{js,ts}", false],
  ["/tmp/log1", "/tmp/log{1..3}", true],
  ["/tmp/log4", "/tmp/log{1..3}", false],
  ["/tmp/b", "/tmp/[a-c]", true],
  ["/tmp/d", "/tmp/[a-c]", false],
  ["/tmp/d", "/tmp/[!a-c]", true],
  ["/tmp/ab", "/tmp/a?", true],
  ["/tmp/a", "/tmp/a?", false],
  ["/tmp/*", "/tmp/\\*", true],
  ["/tmp/a", "/tmp/\\*", false],
  ["/tmp/{a}", "/tmp/{a}", true],
  ["/a/b", "!/a/**", false],
  ["/c/d", "!/a/**", true],
  ["/a/b", "#/a/**", false],
  ["C:/Users/u/x", "C:/Users/**", true],
  ["/", "/**", true],
  ["/a/b/c", "/a/**/c", true],
  ["/a/c", "/a/**/c", true],
  ["/a/x/y/c", "/a/**/c", true],
  ["/a/./b", "/a/*/b", false],
];

describe("globMatch", () => {
  it.each(MINIMATCH)("%s against %s is %s, as minimatch answers", (target, pattern, expected) => {
    expect(globMatch(target, pattern)).toBe(expected);
  });

  it("dir/** also matches dir itself (wider than minimatch, so a deny never matches less)", () => {
    expect(globMatch("/home/u/.ssh", "**/.ssh/**")).toBe(true);
    expect(globMatch("/srv/data", "/srv/data/**")).toBe(true);
  });

  it("normalizes the target: repeated slashes, a trailing slash and . segments", () => {
    expect(globMatch("/home//u/./.ssh/id", "**/.ssh/**")).toBe(true);
    expect(globMatch("/tmp/a/", "/tmp/*")).toBe(true);
  });

  it("never lets a wildcard take a .. segment", () => {
    expect(globMatch("/allowed/../etc/passwd", "/allowed/**")).toBe(false);
    expect(globMatch("/allowed/../etc", "/allowed/*/etc")).toBe(false);
  });

  it("refuses syntax it does not implement instead of reading it another way", () => {
    expect(() => globMatch("/a/b", "/a/+(b|c)")).toThrow(UnsupportedGlobError);
    expect(() => globMatch("/a/b", "/a/[[:alpha:]]")).toThrow(UnsupportedGlobError);
    expect(() => globMatch("/a", "/{1..9}{1..9}{1..9}{1..9}")).toThrow(UnsupportedGlobError);
  });
});
