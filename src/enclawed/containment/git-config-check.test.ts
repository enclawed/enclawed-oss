// The git configuration keys that make git (or a tool it starts) run a
// command: trailer.<k>.cmd and .command (git interpret-trailers), guitool.<n>.cmd
// (git gui), and any key named cmd, command or program.

import { describe, expect, it } from "vitest";
import { executionCapable } from "./git-config-check.js";

describe("git configuration that runs a command", () => {
  it.each([
    "trailer.sign.cmd",
    "trailer.sign.command",
    "guitool.deploy.cmd",
    "newtool.x.cmd",
    "something.program",
  ])("%s is execution-capable", (key) => {
    expect(executionCapable({ key, value: "touch pwned" } as never)).not.toBeNull();
  });

  it.each(["user.name", "core.autocrlf", "trailer.sign.key", "guitool.deploy.title"])(
    "%s is not",
    (key) => {
      expect(executionCapable({ key, value: "x" } as never)).toBeNull();
    },
  );
});
