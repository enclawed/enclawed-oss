import { n as getRuntime } from "./runtime-Dt7e6nAN.js";
import { n as HistoryTamperedError, o as executableKindOfFile, r as SNAPSHOT_HASH_RE } from "./history-store-BWaCsnkw.js";
import path from "node:path";
import fs from "node:fs/promises";
import { randomBytes } from "node:crypto";
//#region src/enclawed/history-restore.ts
var RestoreError = class extends Error {
	constructor(code, message) {
		super(message);
		this.code = code;
		this.name = "RestoreError";
	}
};
/**
* The first folder on the way to `to` (the nearest that exists, upward) that does not resolve to
* itself, or null. A folder of the recorded path replaced by a link since would send the restore
* through it, outside the project (red team round 9).
*/
async function linkOnTheWay(to) {
	let dir = path.dirname(to);
	for (;;) try {
		if ((await fs.lstat(dir)).isSymbolicLink()) return dir;
		return await fs.realpath(dir) === dir ? null : dir;
	} catch {
		const up = path.dirname(dir);
		if (up === dir) return null;
		dir = up;
	}
}
async function restoreSnapshot(opts) {
	const runtime = getRuntime();
	if (!runtime) throw new RestoreError("no-audit", "the audit log is not available; refusing to restore");
	const actor = opts.actor ?? "cli";
	const audit = async (outcome, extra) => {
		await runtime.audit.append({
			type: "history.restore",
			actor,
			level: null,
			payload: {
				hash: opts.hash,
				outcome,
				...extra
			}
		});
	};
	const fail = async (code, message, extra = {}) => {
		await audit("refused", {
			code,
			to: opts.to ?? null,
			...extra
		});
		throw new RestoreError(code, message);
	};
	if (!SNAPSHOT_HASH_RE.test(opts.hash)) return fail("bad-hash", `not a snapshot hash: ${opts.hash}`);
	let content;
	try {
		content = await opts.store.readVerified(opts.hash);
	} catch (err) {
		if (err instanceof HistoryTamperedError) return fail("tampered", err.message);
		return fail("unknown-snapshot", `no snapshot ${opts.hash} in ${opts.store.dir}`);
	}
	const last = (await opts.store.list()).findLast((e) => e.hash === opts.hash);
	if (last?.op === "context" && last.context) try {
		content = await opts.store.context(last.realPath, last.context.sha256);
	} catch (err) {
		return fail("unknown-snapshot", err.message);
	}
	if (last?.kind === "symlink" && !last.sandbox) return restoreLink(path.resolve(opts.to ?? last.realPath));
	if (opts.to) return restoreOnHost(path.resolve(opts.to));
	if (!last) return fail("no-target", `snapshot ${opts.hash} has no recorded path; pass --to <path>`);
	if (!last.sandbox) return restoreOnHost(last.realPath);
	const origin = last.sandbox;
	const sandboxInfo = {
		backendId: origin.backendId,
		runtimeId: origin.runtimeId
	};
	const access = opts.openSandbox ? await opts.openSandbox(origin).catch(() => null) : null;
	if (!access) return fail("sandbox-missing", `the ${origin.backendId} sandbox ${origin.runtimeId} this snapshot came from no longer exists; pass --to <host path> to restore it on the host instead`, {
		sandbox: sandboxInfo,
		containerPath: origin.containerPath
	});
	return restoreInSandbox(origin, access);
	async function keepReplaced(current, entry) {
		const put = await opts.store.put(current, { mandatory: !entry.sandbox && executableKindOfFile(entry.realPath) !== null });
		if (!put.ok) throw Object.assign(/* @__PURE__ */ new Error(`what is there now could not be kept in history (${put.code})`), { code: "keep-failed" });
		await opts.store.record({
			...entry,
			op: "restore",
			hash: put.hash,
			size: current.length,
			tool: "history.restore",
			toolCallId: null,
			agentId: null
		});
		return put.hash;
	}
	async function restoreOnHost(to) {
		if (await fs.lstat(to).then((st) => st.isSymbolicLink(), () => false)) return fail("write-failed", `${to} is now a link; the restore would replace it with nothing kept: not restored`);
		const linked = await linkOnTheWay(to);
		if (linked) return fail("write-failed", `${linked} is now a link; the restore would write through it: not restored`);
		let replacedSnapshot = null;
		try {
			if ((await fs.lstat(to)).isFile()) replacedSnapshot = await keepReplaced(await fs.readFile(to), {
				path: to,
				realPath: to
			});
		} catch (err) {
			if (err.code === "keep-failed") return fail("write-failed", `${err.message}: nothing was restored`);
		}
		try {
			await fs.mkdir(path.dirname(to), { recursive: true });
			const tmp = `${to}.${randomBytes(6).toString("hex")}.restore.tmp`;
			await fs.writeFile(tmp, content, { flag: "wx" });
			if (typeof last?.mode === "number") await fs.chmod(tmp, last.mode & 511);
			if (await linkOnTheWay(to)) {
				await fs.rm(tmp, { force: true });
				return fail("write-failed", `a folder on the way to ${to} became a link while restoring: not restored`);
			}
			await fs.rename(tmp, to);
		} catch (err) {
			return fail("write-failed", `could not write ${to}: ${String(err)}`);
		}
		await audit("restored", {
			to,
			sandbox: null,
			replacedSnapshot,
			size: content.length
		});
		return {
			hash: opts.hash,
			to,
			sandbox: null,
			replacedSnapshot
		};
	}
	/** A symbolic link made again with the text it had (the link itself; nothing is followed). */
	async function restoreLink(to) {
		const linked = await linkOnTheWay(to);
		if (linked) return fail("write-failed", `${linked} is now a link; the restore would write through it: not restored`);
		let replacedSnapshot = null;
		try {
			const st = await fs.lstat(to);
			if (st.isDirectory()) return fail("write-failed", `${to} is now a directory; not replaced by the link`);
			if (st.isFile()) replacedSnapshot = await keepReplaced(await fs.readFile(to), {
				path: to,
				realPath: to
			});
		} catch (err) {
			if (err.code === "keep-failed") return fail("write-failed", `${err.message}: nothing was restored`);
		}
		try {
			await fs.mkdir(path.dirname(to), { recursive: true });
			const tmp = `${to}.${randomBytes(6).toString("hex")}.restore.tmp`;
			await fs.symlink(content.toString("utf8"), tmp);
			if (await linkOnTheWay(to)) {
				await fs.rm(tmp, { force: true });
				return fail("write-failed", `a folder on the way to ${to} became a link while restoring: not restored`);
			}
			await fs.rename(tmp, to);
		} catch (err) {
			return fail("write-failed", `could not make the link ${to}: ${String(err)}`);
		}
		await audit("restored", {
			to,
			sandbox: null,
			replacedSnapshot,
			size: content.length,
			kind: "symlink"
		});
		return {
			hash: opts.hash,
			to,
			sandbox: null,
			replacedSnapshot
		};
	}
	async function restoreInSandbox(origin, access) {
		const where = {
			filePath: origin.bridgePath,
			cwd: origin.bridgeCwd
		};
		const sandbox = {
			backendId: origin.backendId,
			runtimeId: origin.runtimeId
		};
		let replacedSnapshot = null;
		try {
			if ((await access.stat(where))?.type === "file") replacedSnapshot = await keepReplaced(await access.readFile(where), {
				path: origin.containerPath,
				realPath: origin.containerPath,
				sandbox: origin
			});
		} catch (err) {
			if (err.code === "keep-failed") return fail("write-failed", `${err.message}: nothing was restored`);
		}
		try {
			await access.writeFile({
				...where,
				data: content,
				mkdir: true
			});
		} catch (err) {
			return fail("write-failed", `could not write ${origin.containerPath}: ${String(err)}`, { sandbox });
		}
		await audit("restored", {
			to: origin.containerPath,
			sandbox,
			replacedSnapshot,
			size: content.length
		});
		return {
			hash: opts.hash,
			to: origin.containerPath,
			sandbox,
			replacedSnapshot
		};
	}
}
//#endregion
export { restoreSnapshot as n, RestoreError as t };
