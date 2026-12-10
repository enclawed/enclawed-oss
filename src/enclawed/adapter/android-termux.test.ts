// Android (Termux): an app has no root, so no program was ever a system
// program there: git counted as missing and every edit of an existing file
// asked (refused unattended). The app's own prefix (<app data>/<package>/
// files/usr), owned by the app and writable by no one else, is now its system
// (./fs-probe.ts androidSystem). Never its home (files/home, where projects
// are), a link out of it or into it from elsewhere, a prefix anyone else can
// write, nor any of this off Android.
//
// Android's tree is built under a temporary directory: `top` stands for "/".

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { type AndroidSystem, androidPrefixBin, untrustedBinaryReason } from "./fs-probe.js";

const uid = process.getuid?.() ?? 0;
const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "enclawed-android-")));
const data = path.join(top, "data", "data");
const app = path.join(data, "com.termux");
const prefix = path.join(app, "files", "usr");
const bin = path.join(prefix, "bin");
const projBin = path.join(app, "files", "home", "proj", "bin");
const android = (o: Partial<AndroidSystem> = {}): AndroidSystem => ({
  uid,
  appDataRoots: [data],
  ownerUids: [0, 1000, uid],
  top,
  ...o,
});
const exe = (p: string) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, "#!/system/bin/sh\n", { mode: 0o755 });
  return p;
};

beforeEach(() => {
  fs.rmSync(path.join(top, "data"), { recursive: true, force: true });
  for (const d of [bin, projBin]) {
    fs.mkdirSync(d, { recursive: true, mode: 0o755 });
  }
  for (let d = bin; d !== top; d = path.dirname(d)) {
    fs.chmodSync(d, 0o755);
  }
  exe(path.join(bin, "git"));
});
afterAll(() => {
  fs.rmSync(top, { recursive: true, force: true });
});

describe("Termux's own programs are the system's on Android", () => {
  it("git in the app's prefix is a trusted program", () => {
    expect(untrustedBinaryReason(path.join(bin, "git"), [0], android())).toBe(null);
  });

  it("the prefix's bin is where node runs from, found from node's own path", () => {
    expect(androidPrefixBin(android(), exe(path.join(bin, "node")))).toBe(bin);
    expect(androidPrefixBin(android(), exe(path.join(projBin, "node")))).toBe(null);
    expect(androidPrefixBin(android(), exe(path.join(app, "files", "node")))).toBe(null);
    expect(androidPrefixBin(null, path.join(bin, "node"))).toBe(null);
  });
});

describe("attack: what is not the app's own prefix is not trusted", () => {
  it("off Android, the same tree is just a directory of this user's", () => {
    expect(untrustedBinaryReason(path.join(bin, "git"), [0], null)).not.toBe(null);
  });

  it("a program in the app's home (a project's), even named git", () => {
    expect(untrustedBinaryReason(exe(path.join(projBin, "git")), [0], android())).not.toBe(null);
  });

  it("a link in the prefix to the home, and a link in the home to the prefix", () => {
    const planted = exe(path.join(projBin, "real-git"));
    fs.rmSync(path.join(bin, "git"));
    fs.symlinkSync(planted, path.join(bin, "git"));
    expect(untrustedBinaryReason(path.join(bin, "git"), [0], android())).not.toBe(null);
    exe(path.join(bin, "git2"));
    fs.symlinkSync(path.join(bin, "git2"), path.join(projBin, "git2"));
    expect(untrustedBinaryReason(path.join(projBin, "git2"), [0], android())).not.toBe(null);
  });

  it("a prefix directory others can write, at any level, or the program itself", () => {
    for (const d of [bin, prefix, path.dirname(prefix), app]) {
      fs.chmodSync(d, 0o775);
      expect([d, untrustedBinaryReason(path.join(bin, "git"), [0], android())]).not.toEqual([
        d,
        null,
      ]);
      fs.chmodSync(d, 0o755);
    }
    fs.chmodSync(path.join(bin, "git"), 0o757);
    expect(untrustedBinaryReason(path.join(bin, "git"), [0], android())).not.toBe(null);
  });

  it("another app's prefix (not this process's uid)", () => {
    expect(untrustedBinaryReason(path.join(bin, "git"), [0], android({ uid: uid + 1 }))).not.toBe(
      null,
    );
  });

  it("Android's own directories above the app data that others can write", () => {
    fs.chmodSync(data, 0o757);
    expect(untrustedBinaryReason(path.join(bin, "git"), [0], android())).not.toBe(null);
    fs.chmodSync(data, 0o755);
    expect(
      untrustedBinaryReason(path.join(bin, "git"), [0], android({ ownerUids: [0, 1000] })),
    ).toBe(uid === 0 || uid === 1000 ? null : expect.any(String));
  });
});
