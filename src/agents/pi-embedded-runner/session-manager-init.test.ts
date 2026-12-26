import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SessionManager } from "@mariozechner/pi-coding-agent";
import { afterEach, describe, expect, it } from "vitest";
import { prepareSessionManagerForRun } from "./session-manager-init.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

function scratch(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "sm-init-"));
  dirs.push(d);
  return d;
}

const assistant = {
  role: "assistant",
  content: [{ type: "text", text: "OK" }],
  api: "openai-completions",
  provider: "ollama",
  model: "m",
  usage: {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  },
  stopReason: "stop",
  timestamp: Date.now(),
};

describe("prepareSessionManagerForRun", () => {
  it("a session file a run left without a reply (empty, from a run killed before it) does not fail the next run", async () => {
    const dir = scratch();
    const file = path.join(dir, "s1.jsonl");
    fs.writeFileSync(file, "");
    const sm = SessionManager.open(file);
    await prepareSessionManagerForRun({
      sessionManager: sm,
      sessionFile: file,
      hadSessionFile: true,
      sessionId: "s1",
      cwd: dir,
    });
    sm.appendMessage({
      role: "user",
      content: [{ type: "text", text: "hi" }],
      timestamp: Date.now(),
    } as never);
    expect(() => sm.appendMessage(assistant as never)).not.toThrow();
    const lines = fs
      .readFileSync(file, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(lines.map((l) => l.type)).toEqual(["session", "message", "message"]);
    expect(lines.slice(1).map((l) => l.message.role)).toEqual(["user", "assistant"]);
  });

  it("a session file with a header and a user message but no reply is started over in order", async () => {
    const dir = scratch();
    const file = path.join(dir, "s2.jsonl");
    const first = SessionManager.open(file);
    first.appendMessage({
      role: "user",
      content: [{ type: "text", text: "lost" }],
      timestamp: Date.now(),
    } as never);
    first.appendMessage(assistant as never);
    // A file holding only its header, as a run that wrote no reply leaves it.
    fs.writeFileSync(file, `${fs.readFileSync(file, "utf8").split("\n")[0]}\n`);
    const sm = SessionManager.open(file);
    await prepareSessionManagerForRun({
      sessionManager: sm,
      sessionFile: file,
      hadSessionFile: true,
      sessionId: "s2",
      cwd: dir,
    });
    sm.appendMessage({
      role: "user",
      content: [{ type: "text", text: "hi" }],
      timestamp: Date.now(),
    } as never);
    expect(() => sm.appendMessage(assistant as never)).not.toThrow();
    const roles = fs
      .readFileSync(file, "utf8")
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l))
      .filter((l) => l.type === "message")
      .map((l) => l.message.role);
    expect(roles).toEqual(["user", "assistant"]);
  });
});
