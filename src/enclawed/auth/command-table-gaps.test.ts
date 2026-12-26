// Commands that changed security state with no second factor (internal audit,
// 2026-12-10), each with the read-only form next to it that stays ungated.
import { describe, expect, it } from "vitest";
import { gatedPurposeForCommand } from "./command-table.js";

const gate = (argv: string[]) => {
  const path = argv.filter((a) => !a.startsWith("-")).slice(0, 3);
  // The CLI passes the command path it resolved and the full argv ([node, script, ...]).
  // As the CLI resolves it: the deepest command, down to its group (never the bare group for a subcommand).
  for (let n = path.length; n >= Math.min(2, path.length); n--) {
    const p = gatedPurposeForCommand(path.slice(0, n), ["node", "enclawed", ...argv]);
    if (p) {
      return p;
    }
  }
  return null;
};

describe("the second factor on commands that change security state", () => {
  it("attack: `gateway call` reaches the config and approval writers only with the factor", () => {
    for (const m of [
      "config.set",
      "config.patch",
      "config.apply",
      "exec.approvals.set",
      "some.plugin.method",
    ]) {
      expect(gate(["gateway", "call", m, "--params", "{}"])).toBe("policy-change");
    }
    expect(gate(["gateway", "call", "--params", "{}", "config.apply"])).toBe("policy-change");
    expect(gate(["gateway", "call", "health"])).toBeNull();
    expect(gate(["gateway", "call", "status", "--json"])).toBeNull();
  });

  it("attack: `update --tag status` installs, so it is gated; `update status` reads", () => {
    expect(gate(["update", "--tag", "status"])).toBe("admin");
    expect(gate(["update"])).toBe("admin");
    expect(gate(["update", "status"])).toBeNull();
  });

  it("the configuration wizard and the writing doctor flags; reading forms stay open", () => {
    expect(gate(["config"])).toBe("policy-change");
    expect(gate(["config", "--section", "gateway"])).toBe("policy-change");
    expect(gate(["config", "get", "agents"])).toBeNull();
    for (const f of ["--generate-gateway-token", "--force", "--non-interactive", "--fix"]) {
      expect(gate(["doctor", f])).toBe("policy-change");
    }
    expect(gate(["doctor"])).toBeNull();
  });

  it("channels, scheduled runs, identity, secrets, DNS, nodes, and deleting records", () => {
    for (const c of [
      ["channels", "add"],
      ["channels", "login"],
      ["channels", "remove"],
      ["channels", "logout"],
      ["cron", "add"],
      ["cron", "edit"],
      ["cron", "rm"],
      ["agents", "set-identity"],
      ["secrets", "reload"],
      ["dns", "setup"],
      ["webhooks", "gmail", "setup"],
    ]) {
      expect(gate(c)).toBe("policy-change");
    }
    expect(gate(["cron", "run"])).toBe("session-start");
    expect(gate(["nodes", "rename"])).toBe("admin");
    expect(gate(["nodes", "invoke"])).toBe("admin");
    expect(gate(["security", "audit", "--fix"])).toBe("policy-change");
    expect(gate(["security", "audit"])).toBeNull();
    expect(gate(["sessions", "cleanup", "--enforce"])).toBe("history-restore");
    expect(gate(["sessions", "cleanup"])).toBeNull();
    expect(gate(["proxy", "purge"])).toBe("history-restore");
    expect(gate(["channels", "list"])).toBeNull();
    expect(gate(["cron", "list"])).toBeNull();
  });

  it("stopping the gateway needs no factor (it ends the agents too)", () => {
    expect(gate(["gateway", "stop"])).toBeNull();
    expect(gate(["daemon", "stop"])).toBeNull();
  });
});

describe("red team round 1 (rt-A): the gates read the command line as the CLI does", () => {
  const g = (commandPath: string[], args: string[]) =>
    gatedPurposeForCommand(commandPath, ["node", "enclawed", ...args]);
  it("bare `gateway` runs the gateway: it needs the factor and starts a session", () => {
    expect(g(["gateway"], ["gateway", "--port", "18799", "--allow-unconfigured"])).toBe(
      "session-start",
    );
    expect(g(["gateway", "status"], ["gateway", "status"])).toBeNull();
  });
  it("attack: an option's value is not the method", () => {
    expect(g(["gateway", "call"], ["gateway", "call", "--timeout", "health", "config.apply"])).toBe(
      "policy-change",
    );
    expect(g(["gateway", "call"], ["gateway", "call", "--url", "status", "config.patch"])).toBe(
      "policy-change",
    );
    expect(g(["gateway", "call"], ["gateway", "call", "--timeout", "5", "health"])).toBeNull();
    expect(g(["gateway", "call"], ["gateway", "call", "--json", "health"])).toBeNull();
    expect(g(["gateway", "call"], ["gateway", "call", "health", "config.apply"])).toBe(
      "policy-change",
    );
  });
  it("attack: a global option before the command does not move the arguments a gate reads", () => {
    expect(g(["config"], ["--log-level", "debug", "config"])).toBe("policy-change");
    expect(g(["config"], ["--no-color", "config", "--section", "gateway"])).toBe("policy-change");
    expect(g(["config", "get"], ["--no-color", "config", "get", "agents"])).toBeNull();
    expect(g(["update"], ["--no-color", "update", "status"])).toBeNull();
    expect(g(["update"], ["--no-color", "update", "--tag", "status"])).toBe("admin");
  });
  it("reaching out needs the factor: messages, a node's tools, a proxy, a browser, exported sessions", () => {
    expect(g(["message", "send"], ["message", "send", "--channel", "telegram"])).toBe("admin");
    expect(g(["nodes", "canvas"], ["nodes", "canvas", "eval"])).toBe("admin");
    expect(g(["nodes", "camera"], ["nodes", "camera", "snap"])).toBe("admin");
    expect(g(["nodes", "list"], ["nodes", "list"])).toBeNull();
    expect(g(["proxy", "start"], ["proxy", "start"])).toBe("admin");
    expect(g(["sessions", "export"], ["sessions", "export", "x"])).toBe("history-restore");
  });
});
