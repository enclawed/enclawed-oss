import { n as getRuntime } from "./runtime-Dt7e6nAN.js";
import { t as getFlavor } from "./flavor-CPDBgn8D.js";
import { n as CAPABILITY } from "./skill-capabilities-C6IFXcog.js";
import { n as isFsWriteTool, t as classifyToolCall } from "./tool-capability-map-BsTugeOo.js";
import { It as storeFor, Pt as prepareFsWriteHistory, c as decideFsWrite, t as auditAppend, y as contextOf } from "./hardware-tool-gate-BxQ3gR8I.js";
import path from "node:path";
import os from "node:os";
//#region src/enclawed/gateway-fs-write.ts
/**
* The file-write decision for one gateway call, or null when no target maps
* to a host path (sandbox-only writes: the history alone decides).
*/
async function decideGatewayFsWrite(p) {
	let projectDir;
	let hostPaths;
	if (p.sandbox) {
		const sb = p.sandbox;
		const hostOf = (filePath) => {
			try {
				return sb.files.resolvePath({
					filePath,
					cwd: sb.root
				}).hostPath ?? null;
			} catch {
				return null;
			}
		};
		const root = hostOf(sb.root);
		hostPaths = p.targets.map((t) => t.absPath ? hostOf(t.absPath) : null);
		if (!root || hostPaths.some((h) => h === null)) return null;
		projectDir = root;
	} else if (p.fsRoot) {
		projectDir = path.resolve(p.fsRoot);
		hostPaths = p.targets.map((t) => t.absPath);
	} else return null;
	const event = {
		type: "pre-action",
		actor: {
			sessionId: p.sessionKey ?? null,
			subagentId: p.agentId ?? null
		},
		callId: p.toolCallId ?? null,
		tool: p.tool,
		policyIds: [p.tool],
		kind: "fs-write",
		params: {},
		cwd: projectDir,
		writes: p.targets.map((t, i) => ({
			path: hostPaths[i] ?? "",
			op: t.op
		})),
		approvalRoute: "person"
	};
	const prepare = (params) => prepareFsWriteHistory({
		...params,
		...p.sandbox ? {
			targets: p.targets,
			sandbox: p.sandbox,
			fsRoot: void 0
		} : { targets: params.targets.map((t, i) => ({
			...t,
			path: p.targets[i]?.path ?? t.path
		})) },
		gatewayTmpDir: p.gatewayTmpDir
	});
	return decideFsWrite(contextOf(event, {
		host: "gateway",
		policy: p.policy,
		projectDir,
		home: os.homedir(),
		history: {
			store: p.store ?? storeFor(p.policy),
			prepare
		}
	}));
}
//#endregion
//#region src/enclawed/agent-tool-guard.ts
const PERSON_EACH_TIME = new Set([
	"exec-config-path",
	"symlinked-path",
	"hardlinked-path",
	"protection-undecided"
]);
const sessionApprovals = /* @__PURE__ */ new Set();
const MAX_SESSION_APPROVALS = 4096;
function sessionApprovalKey(toolName, ctx) {
	if (!ctx.sessionKey) return null;
	return JSON.stringify([
		ctx.agentId ?? "",
		ctx.sessionKey,
		toolName
	]);
}
/**
* Decide whether a tool call needs a person before it runs. `hookApproved`
* is true when a before_tool_call plugin already obtained a person's approval
* for this exact call, so the person is not asked twice. `fs` carries the
* targets of a file tool call; file writes are reversible only per target.
*/
async function planIrreversibleToolCall(toolName, ctx = {}, opts = {}) {
	const runtime = getRuntime();
	if (!runtime) {
		if (getFlavor() === "enclaved") return {
			kind: "refused",
			reason: "the enclaved flavor is active but the enclawed runtime is not bootstrapped"
		};
		return {
			kind: "proceed",
			code: "no-runtime"
		};
	}
	if (runtime.flavor !== "enclaved") return {
		kind: "proceed",
		code: "open-flavor"
	};
	let classification = classifyToolCall(toolName);
	let fsTargets = null;
	let fsWhy = null;
	let personEachTime = false;
	if (isFsWriteTool(toolName)) {
		const decided = opts.fs?.targets ? await decideGatewayFsWrite({
			tool: toolName,
			targets: opts.fs.targets,
			fsRoot: opts.fs.fsRoot,
			sandbox: opts.fs.sandbox,
			policy: runtime.policy,
			toolCallId: ctx.toolCallId,
			agentId: ctx.agentId,
			sessionKey: ctx.sessionKey
		}) : null;
		if (decided?.outcome === "deny") {
			auditAppend("tool.fs-write.refused", ctx.agentId, {
				tool: toolName,
				toolCallId: ctx.toolCallId ?? null,
				sessionKey: ctx.sessionKey ?? null,
				codes: decided.codes,
				targets: decided.targets ?? []
			});
			return {
				kind: "refused",
				reason: decided.reason
			};
		}
		const outcome = decided ? {
			reversible: decided.reversible === true,
			targets: [...decided.targets ?? []]
		} : opts.fs?.targets ? await prepareFsWriteHistory({
			tool: toolName,
			targets: opts.fs.targets,
			fsRoot: opts.fs.fsRoot,
			sandbox: opts.fs.sandbox,
			policy: runtime.policy,
			toolCallId: ctx.toolCallId,
			agentId: ctx.agentId
		}) : null;
		fsTargets = outcome?.targets ?? null;
		if (decided && decided.outcome !== "allow") {
			fsWhy = decided.reason;
			personEachTime = decided.codes.some((c) => PERSON_EACH_TIME.has(c));
		}
		if (outcome?.reversible && outcome.targets.length > 0 && (decided === null || decided.outcome === "allow")) {
			classification = {
				capability: CAPABILITY.FS_WRITE_REV,
				reversible: true
			};
			auditAppend("tool.reversible.history", ctx.agentId, {
				tool: toolName,
				toolCallId: ctx.toolCallId ?? null,
				sessionKey: ctx.sessionKey ?? null,
				capability: classification.capability,
				targets: outcome.targets
			});
			return {
				kind: "proceed",
				code: "reversible-with-history",
				classification
			};
		}
	} else if (classification.reversible) return {
		kind: "proceed",
		code: "reversible",
		classification
	};
	const noHistory = fsTargets === null && isFsWriteTool(toolName) ? [{ code: opts.fs?.unresolved ?? "no-file-bridge" }] : (fsTargets ?? []).filter((t) => !t.reversible);
	if (fsWhy && noHistory.length === 0) noHistory.push({
		code: "decided",
		why: fsWhy
	});
	let code = null;
	if (runtime.policy.preApprovedIrreversibleTools.has(toolName)) code = "pre-approved";
	else if (opts.hookApproved) code = "approved-by-hook-approval";
	else if (!personEachTime) {
		const key = sessionApprovalKey(toolName, ctx);
		if (key && sessionApprovals.has(key)) code = "session-approved";
	}
	if (code) {
		recordDecision(toolName, ctx, classification, code, noHistory);
		return {
			kind: "proceed",
			code,
			classification
		};
	}
	auditAppend("tool.irreversible.request", ctx.agentId, {
		tool: toolName,
		toolCallId: ctx.toolCallId ?? null,
		sessionKey: ctx.sessionKey ?? null,
		capability: classification.capability,
		...noHistory.length > 0 ? { noHistory } : {}
	});
	return {
		kind: "approval-required",
		classification,
		title: `Approve irreversible action: ${toolName}`,
		description: `The agent wants to run "${toolName}" (capability ${classification.capability}), whose effect has no history to undo it (files changed for good, data sent off this machine, or settings that decide what runs). It runs only if you approve.` + (fsWhy ? `\n${fsWhy}` : "")
	};
}
/**
* Record a person's answer to an approval request. Returns true only when
* the call may run.
*/
function resolveIrreversibleApproval(toolName, ctx, classification, result) {
	if (result === "allow-always") {
		const key = sessionApprovalKey(toolName, ctx);
		if (key) {
			if (sessionApprovals.size >= MAX_SESSION_APPROVALS) {
				const oldest = sessionApprovals.values().next().value;
				if (oldest !== void 0) sessionApprovals.delete(oldest);
			}
			sessionApprovals.add(key);
		}
	}
	if (result === "allow-once" || result === "allow-always") {
		recordDecision(toolName, ctx, classification, `approved:${result}`);
		return true;
	}
	recordDecision(toolName, ctx, classification, `denied:${result}`);
	return false;
}
function recordDecision(toolName, ctx, classification, decision, noHistory = []) {
	auditAppend("tool.irreversible.decision", ctx.agentId, {
		tool: toolName,
		toolCallId: ctx.toolCallId ?? null,
		sessionKey: ctx.sessionKey ?? null,
		capability: classification.capability,
		decision,
		...noHistory.length > 0 ? { noHistory } : {}
	});
}
/**
* An approved call refused at execution because it is not the call the
* person approved (replayed, expired, other arguments, or a target that
* changed since; see ./approval-binding.ts).
*/
function recordApprovalBindingRefusal(toolName, ctx, code, reason) {
	auditAppend("tool.approval.refused", ctx.agentId, {
		tool: toolName,
		toolCallId: ctx.toolCallId ?? null,
		sessionKey: ctx.sessionKey ?? null,
		code,
		reason
	});
}
function resetAgentToolGuardForTest() {
	sessionApprovals.clear();
}
//#endregion
export { resolveIrreversibleApproval as i, recordApprovalBindingRefusal as n, resetAgentToolGuardForTest as r, planIrreversibleToolCall as t };
