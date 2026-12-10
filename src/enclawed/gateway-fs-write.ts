// The gateway agent's file writes (write, edit, apply_patch) decided by the
// same file-write decision the adapter kit applies to every host
// (./adapter/path-rules.ts decideFsWrite): Enclawed-owned roots, hard links,
// symbolic links, files that configure what runs later (exec-config), the
// implicit execution caches and virtual environments, package-manager
// state, the history, and overwriting a file git does not keep. One
// decision, not a second copy: a write whose file can be undone is not
// reversible when what it starts cannot be (a `.git/config` fsmonitor, an
// `.envrc`, a `.pth`, a planted `.pyc`).
//
// Targets of file tools that run in a sandbox are decided at their host
// path when the sandbox's bridge maps them to one (a bind-mounted
// workspace, which host programs read later); their history is still kept
// through the sandbox's bridge. A target with no host path never reaches a
// host program and keeps the history-only classification.

import os from "node:os";
import path from "node:path";
import { decideFsWrite } from "./adapter/path-rules.js";
import { contextOf, type EngineOptions } from "./adapter/rule-kit.js";
import type { Decision, PreActionEvent } from "./adapter/types.js";
import {
  prepareFsWriteHistory,
  storeFor,
  type FsWriteTarget,
  type PrepareFsHistoryParams,
  type SandboxTarget,
} from "./fs-reversibility.js";
import type { HistoryStore } from "./history-store.js";
import type { Policy } from "./policy.js";

export type GatewayFsWriteParams = Readonly<{
  tool: string;
  targets: readonly FsWriteTarget[];
  fsRoot?: string;
  sandbox?: SandboxTarget;
  policy: Policy;
  agentId?: string;
  sessionKey?: string;
  toolCallId?: string;
  /** Tests: the history store and the gateway temp dir override. */
  store?: HistoryStore;
  gatewayTmpDir?: string | null;
}>;

/**
 * The file-write decision for one gateway call, or null when no target maps
 * to a host path (sandbox-only writes: the history alone decides).
 */
export async function decideGatewayFsWrite(p: GatewayFsWriteParams): Promise<Decision | null> {
  let projectDir: string;
  let hostPaths: (string | null)[];
  if (p.sandbox) {
    const sb = p.sandbox;
    const hostOf = (filePath: string): string | null => {
      try {
        return sb.files.resolvePath({ filePath, cwd: sb.root }).hostPath ?? null;
      } catch {
        return null;
      }
    };
    const root = hostOf(sb.root);
    hostPaths = p.targets.map((t) => (t.absPath ? hostOf(t.absPath) : null));
    if (!root || hostPaths.some((h) => h === null)) {
      return null;
    }
    projectDir = root;
  } else if (p.fsRoot) {
    projectDir = path.resolve(p.fsRoot);
    hostPaths = p.targets.map((t) => t.absPath);
  } else {
    return null;
  }
  const event: PreActionEvent = {
    type: "pre-action",
    actor: { sessionId: p.sessionKey ?? null, subagentId: p.agentId ?? null },
    callId: p.toolCallId ?? null,
    tool: p.tool,
    policyIds: [p.tool],
    kind: "fs-write",
    params: {},
    cwd: projectDir,
    // A path that did not resolve stays empty: the decision refuses it.
    writes: p.targets.map((t, i) => ({ path: hostPaths[i] ?? "", op: t.op })),
    // The gateway asks through its own approval route; it says when there is none.
    approvalRoute: "person",
  };
  // The decision keeps history first. Through the sandbox's bridge when the
  // tools write there (its restore writes back into the same namespace);
  // otherwise on the host, with the gateway's own temp dir as scratch.
  const prepare = (params: PrepareFsHistoryParams) =>
    prepareFsWriteHistory({
      ...params,
      // The history names each path as the tool call gave it.
      ...(p.sandbox
        ? { targets: p.targets, sandbox: p.sandbox, fsRoot: undefined }
        : {
            targets: params.targets.map((t, i) => ({ ...t, path: p.targets[i]?.path ?? t.path })),
          }),
      gatewayTmpDir: p.gatewayTmpDir,
    });
  const opts: EngineOptions = {
    host: "gateway",
    policy: p.policy,
    projectDir,
    home: os.homedir(),
    history: { store: p.store ?? storeFor(p.policy), prepare },
  };
  return decideFsWrite(contextOf(event, opts));
}
