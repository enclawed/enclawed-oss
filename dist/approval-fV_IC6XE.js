import { _ as normalizeConfirmation, m as approvalConfirmation, p as approvalCode } from "./rule-decisions-BEPlGtzr.js";
import { n as canonicalJson } from "./mcp-tool-pins-Dy6KMKst.js";
import path from "node:path";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
//#region src/enclawed/adapter/approval.ts
/**
* How long a person has to answer an approval prompt. An internal constant,
* never a setting: an unanswered question denies, so a longer timeout only
* widens the window in which a call waits on an unattended terminal.
*/
const APPROVAL_TIMEOUT_MS = 300 * 1e3;
const sha256 = (s) => createHash("sha256").update(s).digest("hex");
/** Path keys whose value a host may rewrite to an absolute form before the hook sees it. */
const PATH_KEYS = [
	"file_path",
	"notebook_path",
	"path"
];
/** What a decision is bound to: a digest per top-level key, and the raw path keys. */
function bindingOf(params) {
	const keys = {};
	const paths = {};
	if (params && typeof params === "object" && !Array.isArray(params)) {
		const rec = params;
		for (const k of Object.keys(rec).toSorted()) {
			keys[k] = sha256(canonicalJson(rec[k]));
			const v = rec[k];
			if (PATH_KEYS.includes(k) && typeof v === "string") paths[k] = v.slice(0, 4096);
		}
	}
	return {
		keys,
		paths
	};
}
/** One digest over the tool and the whole input: what an approval is for. */
function callDigest(tool, params) {
	return sha256(canonicalJson({
		tool,
		params: params ?? {}
	}));
}
function isInside(dir, p) {
	const rel = path.relative(dir, p);
	return rel === "" || !rel.startsWith("..") && !path.isAbsolute(rel);
}
function sameCallPath(written, decided, ctx) {
	if (typeof written !== "string" || typeof decided !== "string") return false;
	if (written === decided) return true;
	if (!path.isAbsolute(decided)) return false;
	const norm = path.normalize(decided);
	if (path.isAbsolute(written)) return path.normalize(written) === norm;
	if (written === "~" || written.startsWith("~/")) return Boolean(ctx.home) && path.join(ctx.home, written.slice(1)) === norm;
	const bases = [];
	if (ctx.cwd && path.isAbsolute(ctx.cwd)) {
		bases.push(ctx.cwd);
		if (ctx.callCwd && path.isAbsolute(ctx.callCwd) && isInside(ctx.cwd, path.normalize(ctx.callCwd))) bases.push(path.normalize(ctx.callCwd));
	}
	return bases.some((b) => path.resolve(b, written) === norm);
}
/**
* Does a reported decision match the call the transcript shows? Every key the
* transcript's input has must be in the decided input with an equal value; a
* path key may instead be the absolute form of the transcript's path. Extra
* keys in the decided input are allowed (hosts add derived fields).
*/
function bindingMatches(reported, seen, ctx = {}) {
	if (reported.tool !== seen.name) return {
		ok: false,
		code: "tool-name-mismatch",
		reason: `the hook decided a ${reported.tool ?? "(no name)"} call, but the transcript's call is ${seen.name ?? "(no name)"}`
	};
	const want = seen.input && typeof seen.input === "object" && !Array.isArray(seen.input) ? seen.input : {};
	const got = reported.binding?.keys ?? {};
	for (const k of Object.keys(want)) {
		if (got[k] === sha256(canonicalJson(want[k]))) continue;
		if (PATH_KEYS.includes(k) && sameCallPath(want[k], reported.binding?.paths?.[k], {
			cwd: ctx.cwd ?? null,
			home: ctx.home ?? null,
			callCwd: seen.cwd ?? null
		})) continue;
		return {
			ok: false,
			code: "tool-input-mismatch",
			reason: `the input the hook decided on differs from the transcript's ${seen.name} call in ${JSON.stringify(k)}`
		};
	}
	return { ok: true };
}
/** Does the typed text approve? Letters and digits compared, case and separators ignored. */
function sameCode(typed, code) {
	const a = Buffer.from(normalizeConfirmation(typed), "utf8");
	const b = Buffer.from(normalizeConfirmation(code), "utf8");
	return b.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}
/**
* The approvals of one session: each request is answered at most once, by
* its code, for the call it was issued for, before it expires.
*/
var ApprovalLedger = class {
	constructor(opts = {}) {
		this.opts = opts;
		this.open = /* @__PURE__ */ new Map();
		this.answered = /* @__PURE__ */ new Set();
	}
	/**
	* Issue a request for a call the engine decided "ask". The answer is
	* derived from the call's effect (./approval-effect.ts): the word of what it
	* acts on, then a random code; with no effect given, the tool is what it
	* acts on.
	*/
	request(call) {
		const now = (this.opts.now ?? Date.now)();
		const effect = call.effect ?? {
			summary: `runs code Enclawed can't check: runs the tool ${call.tool.slice(0, 120)}`,
			irreversible: null,
			target: {
				kind: "tool",
				name: call.tool
			}
		};
		const confirmation = approvalConfirmation(effect, (this.opts.code ?? approvalCode)());
		const req = {
			type: "approval-request",
			id: randomBytes(16).toString("hex"),
			callId: call.callId,
			tool: call.tool,
			reason: call.reason,
			effect,
			...call.codes?.length ? { codes: [...call.codes] } : {},
			confirm: confirmation.prompt,
			code: confirmation.answer,
			bindingDigest: callDigest(call.tool, call.params),
			issuedAt: now,
			expiresAt: now + APPROVAL_TIMEOUT_MS
		};
		this.open.set(req.id, req);
		return req;
	}
	/** Check an answer. The request is spent whatever the verdict (one try per prompt). */
	answer(a) {
		if (this.answered.has(a.requestId)) return {
			approved: false,
			code: "already-answered",
			reason: "this approval was already answered"
		};
		const req = this.open.get(a.requestId);
		if (!req) return {
			approved: false,
			code: "unknown-request",
			reason: "no such approval was asked"
		};
		this.open.delete(a.requestId);
		this.answered.add(a.requestId);
		if ((this.opts.now ?? Date.now)() > req.expiresAt) return {
			approved: false,
			code: "expired",
			reason: "no answer in time"
		};
		if (a.typed === null) return {
			approved: false,
			code: "no-answer",
			reason: "no answer was given"
		};
		if (!sameCode(a.typed, req.code)) return {
			approved: false,
			code: "wrong-code",
			reason: "the code typed was not the one shown"
		};
		if (a.callId !== req.callId) return {
			approved: false,
			code: "other-call",
			reason: "the answer is for another call"
		};
		if (a.tool !== req.tool) return {
			approved: false,
			code: "other-tool",
			reason: "the answer is for another tool"
		};
		if (callDigest(a.tool, a.params) !== req.bindingDigest) return {
			approved: false,
			code: "input-changed",
			reason: "the call's input changed after the question was asked"
		};
		return {
			approved: true,
			code: "approved",
			reason: "approved by a person at Enclawed's prompt"
		};
	}
	/** Requests still waiting for an answer. */
	pending() {
		return [...this.open.values()];
	}
};
/**
* The pre-tool hook timeout the adapter writes into the host's settings when
* the hook waits for the launcher's prompt: at least the host's own minimum,
* and longer than the approval timeout, so the prompt's deny (not the host's
* hook timeout) ends an unanswered question.
*/
function approvalHookTimeoutS(hostMinimumS) {
	return Math.max(Number.isFinite(hostMinimumS) && hostMinimumS > 0 ? Math.ceil(hostMinimumS) : 0, Math.ceil(APPROVAL_TIMEOUT_MS / 1e3) + 30);
}
/**
* Ask once, with the kit's timeout: only `code` (trimmed, any case) approves;
* no answer within APPROVAL_TIMEOUT_MS, no terminal, a prompt that throws, or
* any other text denies. A late answer never approves: the verdict is final at
* the deadline. `read` is the adapter's prompt (it gets an AbortSignal that
* fires at the deadline so it can close its terminal). `setTimer` is a seam
* for tests; it gets the constant's milliseconds.
*/
function askWithinTimeout(o) {
	const abort = new AbortController();
	return new Promise((resolve) => {
		let done = false;
		let cancelTimer = () => {};
		const finish = (v) => {
			if (done) return;
			done = true;
			cancelTimer();
			abort.abort();
			resolve(v);
		};
		cancelTimer = (o.setTimer ?? ((fn, ms) => {
			const t = setTimeout(fn, ms);
			return () => clearTimeout(t);
		}))(() => finish({
			approved: false,
			code: "timeout",
			reason: "no answer in time"
		}), APPROVAL_TIMEOUT_MS);
		let pending;
		try {
			pending = o.read(abort.signal);
		} catch (err) {
			pending = Promise.reject(err);
		}
		pending.then((r) => {
			if (r === null || typeof r !== "object" || typeof r.answer !== "string") {
				finish({
					approved: false,
					code: "no-answer",
					reason: (r && typeof r === "object" && typeof r.reason === "string" ? r.reason : null) ?? "no answer was given"
				});
				return;
			}
			if (typeof o.code !== "string" || o.code === "" || !sameCode(r.answer, o.code)) {
				finish({
					approved: false,
					code: "wrong-code",
					reason: r.reason ?? "the code typed was not the one shown"
				});
				return;
			}
			finish({
				approved: true,
				code: "approved",
				reason: "approved at Enclawed's prompt"
			});
		}, (err) => finish({
			approved: false,
			code: "prompt-failed",
			reason: `the prompt failed (${err instanceof Error ? err.message : String(err)})`
		}));
	});
}
/**
* Did a call that ran break the decision made for it? null: no; "wait": not
* decidable yet; otherwise what it ran against. `final` turns "wait" into a
* verdict (the session is ending).
*/
function decisionViolation(decision, o) {
	if (decision === "allow") return null;
	if (decision === "deny") return "deny";
	if (decision === "ask") {
		if (!o.personReachable) return "ask-without-person";
		if (o.approvalByEnclawedPrompt) return o.approved ? null : o.final ? "ask" : "wait";
		return o.approved ? null : o.final ? "ask" : "wait";
	}
	return o.final ? "no-decision" : "wait";
}
//#endregion
export { bindingMatches as a, decisionViolation as c, askWithinTimeout as i, ApprovalLedger as n, bindingOf as o, approvalHookTimeoutS as r, callDigest as s, APPROVAL_TIMEOUT_MS as t };
