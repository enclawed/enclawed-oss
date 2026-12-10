import { n as getRuntime } from "./runtime-Dt7e6nAN.js";
import { A as realStateWriteRefusal, E as verifyChallenge, T as verifyCert, t as ACC_STATE, u as DeviceTransientError, y as rawEd25519ToPem } from "./enclaweder-hid-B_ZViqzj.js";
import { t as hostUid } from "./userns-Om3FzFOv.js";
import { t as CLOCK_DISAGREES_TEXT } from "./clock-disagrees-text-B9EMsSXG.js";
import { i as verifyChain, r as fileHeadAnchor, t as AuditLogger } from "./audit-log-drXNkzV2.js";
import fs, { chmodSync, existsSync, lstatSync, mkdirSync, statSync, unlinkSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash, createHmac, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, pbkdf2Sync, randomBytes, verify } from "node:crypto";
import "node:readline";
import net from "node:net";
//#region src/enclawed/hardware-root/device-latch.ts
const LT = {
	AUTH_CHALLENGE: 18,
	LATCH_GET: 28,
	LATCH_HALT: 29,
	LATCH_OPEN: 30,
	LATCH_KEEPALIVE: 31,
	LATCH_CLOSE: 32,
	LATCH_CLEAR: 33,
	LATCH_CLEAR_2FA: 34,
	REISSUE_RECOVERY: 35,
	LATCH_LOG: 36,
	OPERATOR_HANDOVER: 37,
	CUSTODY_GET: 38,
	FIDO_CHALLENGE: 39,
	SET_HOST_TIME: 40,
	FAILLOG_GET: 41,
	LATCH_CHECKPOINT: 44
};
const ST = {
	OK: 0,
	BAD_ARG: 1,
	BAD_STATE: 2,
	NOT_ENROLLED: 3,
	AUTH: 5,
	BUSY: 7,
	UNSUPPORTED: 8,
	LOCKED: 9,
	TIME: 10
};
const TAG = (s) => Buffer.from(s, "latin1");
const TAG_RSET = TAG("ECW-RCODE-SET-01");
const TAG_GET = TAG("ECW-LATCH-GET-01");
const TAG_OPEN = TAG("ECW-LATCH-OPN-01");
const TAG_KDF = TAG("ECW-LATCH-KDF-01");
const TAG_KAL = TAG("ECW-LATCH-KAL-01");
const TAG_CLS = TAG("ECW-LATCH-CLS-01");
const TAG_HLT = TAG("ECW-LATCH-HLT-01");
const TAG_CKP = TAG("ECW-LATCH-CKP-01");
TAG("ECW-JOURNAL-CK-01");
TAG("ECW-LATCH-LOG-01");
const TAG_FLG = TAG("ECW-FAILLOG-GT01");
const TAG_CUS = TAG("ECW-CUSTODY-GET1");
const OPER_AUTH = TAG("ECW-OPER-AUTH-01");
const X25519_SPKI = Buffer.from("302a300506032b656e032100", "hex");
/** Lease the device grants a latch session; keep refreshing well inside it. */
const LATCH_LEASE_MS = 12e4;
const LATCH_KEEPALIVE_INTERVAL_MS = 3e4;
/** Host sub-reason codes sent in LATCH_HALT (opaque to the device; for the operator's eyes). */
const HOST_HALT_CODE = {
	GUARD_CHECK_FAILED: 1,
	HOST_MIRROR: 16,
	DISCONNECT_SEEN: 17,
	OPERATOR_REQUEST: 32
};
const LATCH_REASON = {
	0: "none",
	1: "host halt (latch session)",
	2: "host halt (anchor session)",
	3: "host halt (no session)",
	4: "host session lapsed without a clean close",
	5: "USB re-enumeration while the host session was open",
	6: "power loss / unplug while the host session was open",
	7: "tamper",
	8: "environmental failure",
	9: "attestation quorum failure",
	10: "entropy health failure",
	11: "operator zeroize",
	12: "self-test failure"
};
/** What a person reads for each refusal; the command and status stay on the error's fields. */
const LATCH_ERROR_TEXT = {
	unsupported: "the device's firmware is too old for the halt latch: update the Enclaweder firmware",
	"no-response": "the device did not answer",
	"bad-signature": "the device's answer did not verify under its certified key",
	"bad-record": "the device's answer was malformed",
	locked: "the device is locked: its halt state is set, or recovery is locked after repeated failures",
	busy: "the device is busy",
	auth: "the device refused: authentication failed",
	"not-enrolled": "not set up on the device",
	"bad-state": "the device refused in its current state",
	"clock-disagrees": CLOCK_DISAGREES_TEXT,
	rejected: "the device rejected the request"
};
var DeviceLatchError = class extends Error {
	constructor(op, code, status = null, waitMs = null) {
		super(`${LATCH_ERROR_TEXT[code]}${waitMs ? `; try again in ${Math.ceil(waitMs / 1e3)} s` : ""}`);
		this.name = "DeviceLatchError";
		this.op = op;
		this.code = code;
		this.status = status;
		this.waitMs = waitMs;
	}
};
function codeOf(status) {
	switch (status) {
		case ST.UNSUPPORTED: return "unsupported";
		case ST.LOCKED: return "locked";
		case ST.BUSY: return "busy";
		case ST.AUTH: return "auth";
		case ST.TIME: return "clock-disagrees";
		case ST.NOT_ENROLLED: return "not-enrolled";
		case ST.BAD_STATE: return "bad-state";
		default: return "rejected";
	}
}
function fail(op, p) {
	const wait = (p[0] === ST.BUSY || p[0] === ST.AUTH || p[0] === ST.TIME) && p.length >= 5 ? p.readUInt32LE(1) : null;
	throw new DeviceLatchError(op, codeOf(p[0]), p[0], wait);
}
function le64(v) {
	const b = Buffer.alloc(8);
	b.writeBigUInt64LE(v);
	return b;
}
function le32(v) {
	const b = Buffer.alloc(4);
	b.writeUInt32LE(v >>> 0);
	return b;
}
function verifyBy(devicePubRaw, msg, sig) {
	try {
		return verify(null, msg, createPublicKey(rawEd25519ToPem(devicePubRaw)), sig);
	} catch {
		return false;
	}
}
async function call(dev, op, type, payload, timeoutMs = 5e3) {
	const f = await dev.request(type, 1, payload, timeoutMs);
	if (!f) throw new DeviceLatchError(op, "no-response");
	return f.payload;
}
/**
* Whether `err` means "no answer" rather than a wrong answer: the device did not answer in time
* (no-response), or its node went away (gone; USB re-enumeration, usbipd re-attach). Anything
* else the device said, or a signature that did not verify, is a definite answer: null.
*/
function transientDeviceError(err) {
	if (err instanceof DeviceTransientError) return err.code;
	if (err instanceof DeviceLatchError && err.code === "no-response") return "no-answer";
	const errno = err?.code;
	if (errno === "ENODEV" || errno === "EIO" || errno === "ENOENT") return "gone";
	return null;
}
/** Parse + verify a LATCH_GET answer against the nonce we sent and the certified device key. */
function parseDeviceLatch(p, nonce, devicePubRaw, uid) {
	if (p[0] !== ST.OK) fail("LATCH_GET", p);
	if (p.length !== 129) throw new DeviceLatchError("LATCH_GET", "bad-record", p[0]);
	const b = p.subarray(1, 65);
	if (!verifyBy(devicePubRaw, Buffer.concat([
		TAG_GET,
		nonce,
		b
	]), p.subarray(65, 129))) throw new DeviceLatchError("LATCH_GET", "bad-signature");
	const devUid = Buffer.from(b.subarray(52, 64));
	if (uid && !devUid.equals(uid)) throw new DeviceLatchError("LATCH_GET", "bad-record");
	if (b[0] !== 1) throw new DeviceLatchError("LATCH_GET", "bad-record");
	const flags = b[4];
	const since = b.readUInt32LE(32);
	return {
		state: b[1] ? "SET" : "CLEAR",
		reason: b[2],
		reasonText: LATCH_REASON[b[2]] ?? `reason ${b[2]}`,
		hostCode: b[3],
		flags,
		operatorAuthority: Boolean(flags & 1),
		factorsValid: Boolean(flags & 2),
		twoFactorLocked: Boolean(flags & 4),
		armed: Boolean(flags & 8),
		sessionLive: Boolean(flags & 16),
		custodyHandedOver: Boolean(flags & 64),
		codesLeft: b[5],
		failedAttempts: b[6],
		lastEvent: b[7],
		seq: b.readBigUInt64LE(8),
		setSeq: b.readBigUInt64LE(16),
		sid: b.readBigUInt64LE(24),
		sinceMs: b[1] && flags & 32 ? since : null,
		codeEpoch: b.readUInt32LE(36),
		custody: b.readUInt32LE(40),
		codeWaitMs: b.readUInt32LE(44),
		factorKind: b[48] === 2 ? "authenticator-app" : b[48] === 1 ? "security-key" : "none",
		uid: devUid
	};
}
/** LATCH_GET with a fresh nonce. Throws DeviceLatchError("unsupported") on firmware < 0.3. */
async function readDeviceLatch(dev, devicePubRaw, uid, timeoutMs = 5e3) {
	const nonce = randomBytes(32);
	return parseDeviceLatch(await call(dev, "LATCH_GET", LT.LATCH_GET, nonce, timeoutMs), nonce, devicePubRaw, uid);
}
/**
* LATCH_GET over a caller's nonce, answer unverified (the broker relays it to clients, who
* verify it themselves against the certified key; finding H1). Throws only when nothing came.
*/
async function latchGetRaw(dev, nonce32, timeoutMs = 2e3) {
	if (nonce32.length !== 32) throw new DeviceLatchError("LATCH_GET", "rejected");
	return call(dev, "LATCH_GET", LT.LATCH_GET, Buffer.from(nonce32), timeoutMs);
}
/** Set the device latch with no session (set-only; always allowed). Idempotent. */
async function haltDeviceAnonymous(dev, hostCode) {
	const p = await call(dev, "LATCH_HALT", LT.LATCH_HALT, Buffer.from([0, hostCode & 255]));
	if (p[0] !== ST.OK) fail("LATCH_HALT", p);
}
/**
* The guard's host session ("dirty on start"). One per device; a second open is ERR_BUSY.
* K is derived from an X25519 exchange signed by the certified device key and lives only in a
* private field.
*/
var LatchSession = class LatchSession {
	#dev;
	#key;
	#ctr = 0n;
	#closed = false;
	#timer = null;
	constructor(dev, key, sid, uid) {
		this.#dev = dev;
		this.#key = key;
		this.sid = sid;
		this.uid = uid;
	}
	get isOpen() {
		return !this.#closed;
	}
	static async open(dev, devicePubRaw, timeoutMs = 1e4) {
		const eph = generateKeyPairSync("x25519");
		const hostPub = Buffer.from(eph.publicKey.export({
			format: "der",
			type: "spki"
		}).subarray(12));
		const hostNonce = randomBytes(16);
		const p = await call(dev, "LATCH_OPEN", LT.LATCH_OPEN, Buffer.concat([hostPub, hostNonce]), timeoutMs);
		if (p[0] !== ST.OK) fail("LATCH_OPEN", p);
		if (p.length !== 133) throw new DeviceLatchError("LATCH_OPEN", "bad-record");
		const sid = p.readBigUInt64LE(1);
		const devPub = Buffer.from(p.subarray(9, 41));
		const devNonce = Buffer.from(p.subarray(41, 57));
		const uid = Buffer.from(p.subarray(57, 69));
		if (!verifyBy(devicePubRaw, Buffer.concat([
			TAG_OPEN,
			uid,
			le64(sid),
			hostPub,
			devPub,
			hostNonce,
			devNonce
		]), p.subarray(69, 133))) throw new DeviceLatchError("LATCH_OPEN", "bad-signature");
		let shared;
		try {
			shared = diffieHellman({
				privateKey: eph.privateKey,
				publicKey: createPublicKey({
					key: Buffer.concat([X25519_SPKI, devPub]),
					format: "der",
					type: "spki"
				})
			});
		} catch {
			throw new DeviceLatchError("LATCH_OPEN", "bad-record");
		}
		const key = Buffer.from(hkdfSync("sha3-256", shared, Buffer.concat([hostNonce, devNonce]), Buffer.concat([
			TAG_KDF,
			uid,
			le64(sid),
			hostPub,
			devPub
		]), 32));
		shared.fill(0);
		return new LatchSession(dev, key, sid, uid);
	}
	#authed(tag, extra = Buffer.alloc(0)) {
		this.#ctr += 1n;
		const mac = createHmac("sha3-256", this.#key).update(Buffer.concat([
			tag,
			this.uid,
			le64(this.sid),
			le64(this.#ctr),
			extra
		])).digest();
		return Buffer.concat([
			le64(this.sid),
			le64(this.#ctr),
			extra,
			mac
		]);
	}
	/** Renew the lease. Returns the lease granted (ms). */
	async keepalive() {
		if (this.#closed) throw new DeviceLatchError("LATCH_KEEPALIVE", "bad-state");
		const p = await call(this.#dev, "LATCH_KEEPALIVE", LT.LATCH_KEEPALIVE, this.#authed(TAG_KAL));
		if (p[0] !== ST.OK) fail("LATCH_KEEPALIVE", p);
		return p.length >= 5 ? p.readUInt32LE(1) : LATCH_LEASE_MS;
	}
	/** Set the device latch under this session (reason HOST_HALT, `hostCode` recorded). */
	async halt(hostCode) {
		const body = this.#authed(TAG_HLT, Buffer.from([hostCode & 255]));
		const req = Buffer.concat([
			Buffer.from([1, hostCode & 255]),
			body.subarray(0, 16),
			body.subarray(17)
		]);
		const p = await call(this.#dev, "LATCH_HALT", LT.LATCH_HALT, req);
		this.#stop();
		this.#closed = true;
		if (p[0] !== ST.OK) fail("LATCH_HALT", p);
	}
	/** A journal checkpoint the device signs for this session only (finding H2). */
	async checkpoint(head32) {
		if (head32.length !== 32) throw new Error("journal checkpoint: head must be 32 bytes");
		const body = this.#authed(TAG_CKP, head32);
		const p = await call(this.#dev, "LATCH_CHECKPOINT", LT.LATCH_CHECKPOINT, body);
		if (p[0] !== ST.OK || p.length !== 81) fail("LATCH_CHECKPOINT", p);
		return {
			uid: this.uid,
			sid: p.readBigUInt64LE(1),
			ck: p.readBigUInt64LE(9),
			sig: Buffer.from(p.subarray(17, 81))
		};
	}
	/** The clean close: the only thing that disarms the device's dirty-on-start flag. */
	async close() {
		if (this.#closed) return;
		this.#stop();
		const p = await call(this.#dev, "LATCH_CLOSE", LT.LATCH_CLOSE, this.#authed(TAG_CLS));
		this.#closed = true;
		this.#key.fill(0);
		if (p[0] !== ST.OK) fail("LATCH_CLOSE", p);
	}
	/** Best effort at process exit, when nothing can be awaited. */
	closeSync() {
		if (this.#closed) return;
		this.#stop();
		this.#closed = true;
		try {
			this.#dev.sendNoWait?.(LT.LATCH_CLOSE, this.#authed(TAG_CLS));
		} catch {}
		this.#key.fill(0);
	}
	startKeepalive(intervalMs, onLost) {
		this.#stop();
		this.#timer = setInterval(() => {
			this.keepalive().then(() => void 0, (err) => {
				if (transientDeviceError(err)) return;
				this.#stop();
				onLost(err);
			});
		}, intervalMs);
		this.#timer.unref?.();
	}
	#stop() {
		if (this.#timer) {
			clearInterval(this.#timer);
			this.#timer = null;
		}
	}
};
/** The operator-quorum message for one AUTH_CHALLENGE nonce: what each operator signs. */
function operatorAuthMessage(nonce16, cmd, uid, args) {
	return Buffer.concat([
		OPER_AUTH,
		nonce16,
		Buffer.from([cmd]),
		uid,
		args
	]);
}
async function authChallenge(dev) {
	const p = await call(dev, "AUTH_CHALLENGE", LT.AUTH_CHALLENGE, Buffer.alloc(0));
	if (p[0] !== ST.OK || p.length < 17) fail("AUTH_CHALLENGE", p);
	return Buffer.from(p.subarray(1, 17));
}
/**
* Custodial clear by the operator quorum (lost factors). The signers see the exact message (the
* AUTH_CHALLENGE nonce, LATCH_CLEAR, this uid, the current latch seq) and should be off-host:
* hardware tokens, an air-gapped station, or a key on removable media.
*/
async function clearByOperatorQuorum(dev, devicePubRaw, uid, signers) {
	if (signers.length < 1 || signers.length > 8) throw new Error("operator recovery: needs 1..8 operator signatures");
	const cur = await readDeviceLatch(dev, devicePubRaw, uid);
	const nonce = await authChallenge(dev);
	const msg = operatorAuthMessage(nonce, LT.LATCH_CLEAR, uid, le64(cur.seq));
	const sigs = await Promise.all(signers.map(async (s) => Buffer.from(await s(msg))));
	if (sigs.some((s) => s.length !== 64)) throw new Error("operator recovery: an operator signature must be 64 bytes");
	const p = await call(dev, "LATCH_CLEAR", LT.LATCH_CLEAR, Buffer.concat([nonce, ...sigs]));
	if (p[0] !== ST.OK) fail("LATCH_CLEAR", p);
	return p.length >= 9 ? p.readBigUInt64LE(1) : 0n;
}
/** Two-factor clear. `recoveryCode` is the 16 raw bytes; the caller wipes it afterwards. */
async function clearByTwoFactors(dev, recoveryCode, factorA) {
	if (recoveryCode.length !== 16) throw new Error("a recovery code is 16 bytes");
	let req;
	if (factorA.kind === "totp") {
		const t = Buffer.alloc(8);
		t.writeBigUInt64LE(BigInt(Math.floor(factorA.hostTimeS)));
		req = Buffer.concat([
			recoveryCode,
			Buffer.from([2]),
			le32(factorA.code),
			t
		]);
	} else {
		const ad = factorA.authenticatorData;
		if (ad.length < 37 || ad.length > 96 || factorA.signature.length !== 64) throw new Error("FIDO2 assertion malformed");
		req = Buffer.concat([
			recoveryCode,
			Buffer.from([1, ad.length]),
			ad,
			factorA.signature
		]);
	}
	try {
		const p = await call(dev, "LATCH_CLEAR_2FA", LT.LATCH_CLEAR_2FA, req, 15e3);
		if (p[0] !== ST.OK) fail("LATCH_CLEAR_2FA", p);
		return {
			codeIndex: p[1],
			codesLeft: p[2],
			seq: p.readBigUInt64LE(3)
		};
	} finally {
		req.fill(0);
	}
}
/** FIDO2 factor: the device's one-shot clientDataHash and the registered credential id. */
async function fidoChallenge(dev) {
	const p = await call(dev, "FIDO_CHALLENGE", LT.FIDO_CHALLENGE, Buffer.alloc(0));
	if (p[0] !== ST.OK || p.length < 38) fail("FIDO_CHALLENGE", p);
	const n = p[37];
	return {
		clientDataHash: Buffer.from(p.subarray(1, 33)),
		counter: p.readUInt32LE(33),
		credentialId: Buffer.from(p.subarray(38, 38 + n))
	};
}
const FIDO_RP_ID = "enclaweder.local";
createHash("sha256").update(FIDO_RP_ID).digest();
const FAIL_OP = {
	1: "two-factor latch clear",
	2: "operator signature",
	3: "anchor-session MAC",
	4: "latch-session MAC",
	5: "TOTP enrollment"
};
const FAIL_REASON = {
	1: "did not verify",
	2: "malformed",
	3: "no/stale challenge",
	4: "locked out",
	5: "TOTP host time disagreed with the device's clock"
};
/** The device's signed failure log (newest first) and its never-resetting total. */
async function readFailLog(dev, devicePubRaw, uid) {
	const nonce = randomBytes(32);
	const p = await call(dev, "FAILLOG_GET", LT.FAILLOG_GET, nonce);
	if (p[0] !== ST.OK || p.length < 12) fail("FAILLOG_GET", p);
	const n = p[11];
	const bl = 11 + n * 40;
	if (p.length !== 1 + bl + 64) throw new DeviceLatchError("FAILLOG_GET", "bad-record");
	const body = p.subarray(1, 1 + bl);
	if (!verifyBy(devicePubRaw, Buffer.concat([
		TAG_FLG,
		nonce,
		uid,
		body
	]), p.subarray(1 + bl, 65 + bl))) throw new DeviceLatchError("FAILLOG_GET", "bad-signature");
	const entries = [];
	for (let i = 0; i < n; i++) {
		const e = body.subarray(11 + i * 40, 51 + i * 40);
		entries.push({
			seq: e.readBigUInt64LE(0),
			total: e.readBigUInt64LE(8),
			sid: e.readUInt32LE(16),
			hostTimeUntrusted: e.readUInt32LE(20),
			tickMs: e.readUInt32LE(24),
			op: e[28],
			opText: FAIL_OP[e[28]] ?? `op ${e[28]}`,
			reason: e[29],
			reasonText: FAIL_REASON[e[29]] ?? `reason ${e[29]}`,
			arg: e[30],
			count: e.readUInt16LE(32)
		});
	}
	return {
		total: body.readBigUInt64LE(0),
		pending: body.readUInt16LE(8),
		entries
	};
}
/** Who holds operator authority, as the device signs it. */
async function readCustody(dev, devicePubRaw, uid) {
	const nonce = randomBytes(32);
	const p = await call(dev, "CUSTODY_GET", LT.CUSTODY_GET, nonce);
	if (p[0] !== ST.OK || p.length < 7) fail("CUSTODY_GET", p);
	const N = p[6];
	const bl = 6 + N * 32;
	const body = p.subarray(1, 1 + bl);
	if (p.length !== 1 + bl + 64 || !verifyBy(devicePubRaw, Buffer.concat([
		TAG_CUS,
		nonce,
		uid,
		body
	]), p.subarray(1 + bl))) throw new DeviceLatchError("CUSTODY_GET", "bad-signature");
	const keys = [];
	for (let i = 0; i < N; i++) keys.push(Buffer.from(body.subarray(6 + i * 32, 38 + i * 32)));
	return {
		counter: body.readUInt32LE(0),
		m: body[4],
		keys
	};
}
/** AUTH_CHALLENGE: the device's one-shot operator nonce (any later challenge replaces it). */
async function operatorChallenge(dev) {
	return authChallenge(dev);
}
/** REISSUE_RECOVERY factor-A field: keep the authenticator already enrolled on the device. */
const FA_KEEP = 0;
/** The one-way verifiers the device keeps for `codes` (16 raw bytes each). */
function recoveryCodeVerifiers(codes, salt, iters) {
	return Buffer.concat(codes.map((c) => pbkdf2Sync(c, salt, iters, 32, "sha3-256")));
}
/**
* What the operator quorum authorizes for a REISSUE_RECOVERY: SHA3-256 over the whole set
* (epoch, flags, time, count, iterations, salt, verifiers, factor A kept). Each operator signs
* operatorAuthMessage(nonce, REISSUE_RECOVERY, uid, this digest).
*/
function recoveryCodeSetDigest(set) {
	const n = set.verifiers.length / 32;
	return createHash("sha3-256").update(recoverySetHeader(set, n)).update(set.verifiers).update(Buffer.from([FA_KEEP])).digest();
}
function recoverySetHeader(set, n) {
	const h = Buffer.alloc(34);
	h.writeUInt32LE(set.epoch >>> 0, 0);
	h[4] = set.flags & 255;
	h.writeBigUInt64LE(set.ts, 5);
	h[13] = n;
	h.writeUInt32LE(set.iters >>> 0, 14);
	set.salt.copy(h, 18);
	return Buffer.concat([TAG_RSET, h]);
}
function checkRecoverySet(set) {
	const n = set.verifiers.length / 32;
	if (!Number.isInteger(n) || n < 1 || n > 16) throw new Error(`REISSUE_RECOVERY: 1..16 verifiers of 32 bytes`);
	if (set.salt.length !== 16) throw new Error("REISSUE_RECOVERY: the salt is 16 bytes");
	return n;
}
/**
* REISSUE_RECOVERY under the operator quorum, with signatures the operators made elsewhere over
* operatorAuthMessage(nonce, REISSUE_RECOVERY, uid, recoveryCodeSetDigest(set)). `nonce` is the
* outstanding operatorChallenge(). The device replaces the whole verifier set (every earlier
* code is dead from that instant) and keeps the enrolled authenticator. Returns what the device
* installed.
*/
async function reissueRecoveryCodes(dev, nonce16, set, signatures) {
	const n = checkRecoverySet(set);
	if (nonce16.length !== 16) throw new Error("REISSUE_RECOVERY: the nonce is 16 bytes");
	if (signatures.length < 1 || signatures.length > 8 || signatures.some((s) => s.length !== 64)) throw new Error("REISSUE_RECOVERY: needs 1..8 operator signatures of 64 bytes");
	const req = Buffer.concat([
		nonce16,
		recoverySetHeader(set, n).subarray(TAG_RSET.length),
		set.verifiers,
		Buffer.from([FA_KEEP]),
		...signatures
	]);
	const p = await call(dev, "REISSUE_RECOVERY", LT.REISSUE_RECOVERY, req, 15e3);
	if (p[0] !== ST.OK) fail("REISSUE_RECOVERY", p);
	if (p.length < 6) throw new DeviceLatchError("REISSUE_RECOVERY", "bad-record");
	return {
		epoch: p.readUInt32LE(1),
		count: p[5]
	};
}
//#endregion
//#region src/enclawed/hardware-root/queue-journal.ts
const QUEUE_REQUEST = "device.request";
const QUEUE_SIGNED = "device.signed";
const QUEUE_REFUSED = "device.refused";
const QUEUE_CHECKPOINT = "device.checkpoint";
const CHECKPOINT_TAG = Buffer.from("ENCLAWED-ROOT-QUEUE-CHECKPOINT-01");
/** What the device signs at a checkpoint: the journal's head at that moment. */
function checkpointDigest(head) {
	return createHash("sha256").update(CHECKPOINT_TAG).update(Buffer.from([0])).update(head).digest();
}
/** Where the journal of a machine's device requests lives, beside its guard state. */
function queueJournalPath(statePath) {
	return process.env.ENCLAWEDER_QUEUE_LOG ?? `${statePath}.queue.jsonl`;
}
var QueueJournal = class {
	constructor(filePath) {
		this.filePath = filePath;
		this.head = null;
		this.owner = {
			pid: process.pid,
			since: Date.now()
		};
		const refusal = realStateWriteRefusal(filePath);
		if (refusal) throw new Error(refusal);
		this.log = new AuditLogger({
			filePath,
			headAnchor: fileHeadAnchor(filePath)
		});
	}
	async append(type, payload) {
		const rec = await this.log.append({
			type,
			actor: `hardware-root:${this.owner.pid}`,
			level: null,
			payload: {
				...payload,
				owner: this.owner
			}
		});
		this.head = rec.recordHash;
		return rec;
	}
	request(client, seq, digest, until) {
		return this.append(QUEUE_REQUEST, {
			client,
			seq,
			digest: digest.toString("hex"),
			until
		});
	}
	signed(client, seq, uid, sig) {
		return this.append(QUEUE_SIGNED, {
			client,
			seq,
			uid: uid.toString("hex"),
			sig: sig.toString("hex")
		});
	}
	refused(client, seq, reason) {
		return this.append(QUEUE_REFUSED, {
			client,
			seq,
			reason
		});
	}
	/** A checkpoint the device signed under the owner's latch session (LATCH_CHECKPOINT, H2). */
	checkpoint(covers, uid, sig, sid, ck) {
		return this.append(QUEUE_CHECKPOINT, {
			covers,
			uid: uid.toString("hex"),
			sig: sig.toString("hex"),
			sid: String(sid),
			ck: String(ck)
		});
	}
	/** The hash of the last record written, or null before the first. */
	currentHead() {
		return this.head;
	}
	close() {
		return this.log.close();
	}
};
//#endregion
//#region src/enclawed/hardware-root/broker.ts
/** Domain tag of the digest a batch of client nonces is attested under. */
const ATTEST_TAG = Buffer.from("ECW-BROKER-ATT-1", "latin1");
/** The most client nonces one device latch read covers. */
const MAX_ATTEST_BATCH = 256;
/**
* The nonce the device signs for a batch of client nonces: one LATCH_GET per member serves
* every client polling at once, and each client checks that its own nonce is in the batch.
*/
function attestDigest(nonces) {
	const h = createHash("sha256").update(ATTEST_TAG);
	for (const n of nonces) h.update(n);
	return h.digest();
}
/**
* The audit-anchor frames a client may relay, with each request's exact length: ANCHOR_SET
* (head, sid, counter, MAC), ANCHOR_GET (empty), ANCHOR_OPEN (the client's X25519 half and
* nonce; an operator takeover is never relayed), ANCHOR_CLOSE and ANCHOR_KEEPALIVE (sid,
* counter, MAC), and ANCHOR_READ (command set 0.5: the client's nonce).
*/
const ANCHOR_RELAY_LENGTHS = Object.freeze({
	23: 80,
	24: 0,
	25: 48,
	26: 48,
	27: 48,
	56: 32
});
/** Bounds of the broker's relay ops: frame sizes, and requests per client per second. */
const RELAY_LIMITS = Object.freeze({
	sealOpenLen: 48,
	sealedMinLen: 43,
	sealedMaxLen: 363,
	sealedPerSecond: 8,
	unlockUseLen: 80,
	unlockUsePerSecond: 4,
	entropyMaxBytes: 64,
	entropyPerSecond: 4,
	anchorPerSecond: 8
});
/**
* Checks one relay request against RELAY_LIMITS (shape only, nothing about the device). Returns
* the decoded frame, or a reason. Exported for the bounds tests.
*/
function checkRelayRequest(req) {
	if (req.op === "anchor") {
		const want = typeof req.type === "number" && Object.hasOwn(ANCHOR_RELAY_LENGTHS, req.type) ? ANCHOR_RELAY_LENGTHS[req.type] : void 0;
		if (want === void 0) return {
			ok: false,
			error: "anchor: only audit-anchor frames are relayed"
		};
		if (typeof req.frame !== "string" || req.frame.length !== want * 2 || !/^([0-9a-f]{2})*$/.test(req.frame)) return {
			ok: false,
			error: `anchor: frame must be ${want} bytes of hex`
		};
		return {
			ok: true,
			anchorType: req.type,
			frame: Buffer.from(req.frame, "hex")
		};
	}
	if (req.op === "unlock-use") {
		if (typeof req.frame !== "string" || req.frame.length !== RELAY_LIMITS.unlockUseLen * 2 || !/^[0-9a-f]+$/.test(req.frame)) return {
			ok: false,
			error: `unlock-use: frame must be ${RELAY_LIMITS.unlockUseLen} bytes of hex`
		};
		return {
			ok: true,
			frame: Buffer.from(req.frame, "hex")
		};
	}
	if (req.op === "entropy") {
		const n = req.n;
		if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > RELAY_LIMITS.entropyMaxBytes) return {
			ok: false,
			error: `entropy: 1..${RELAY_LIMITS.entropyMaxBytes} bytes`
		};
		return {
			ok: true,
			n
		};
	}
	if (req.type !== 53 && req.type !== 54) return {
		ok: false,
		error: "sealed: only sealed-factor frames are relayed"
	};
	if (typeof req.frame !== "string" || !/^([0-9a-f]{2})*$/.test(req.frame)) return {
		ok: false,
		error: "sealed: frame must be hex"
	};
	const frame = Buffer.from(req.frame, "hex");
	if (!(req.type === 53 ? frame.length === RELAY_LIMITS.sealOpenLen : frame.length >= RELAY_LIMITS.sealedMinLen && frame.length <= RELAY_LIMITS.sealedMaxLen)) return {
		ok: false,
		error: "sealed: frame length out of bounds"
	};
	return {
		ok: true,
		type: req.type,
		frame
	};
}
/** A per-client rate limit: at most `perSecond` requests in any one-second window. */
var RelayRateLimit = class {
	#times = [];
	constructor(perSecond, now = () => performance.now()) {
		this.perSecond = perSecond;
		this.now = now;
	}
	take() {
		const t = this.now();
		this.#times = this.#times.filter((x) => t - x < 1e3);
		if (this.#times.length >= this.perSecond) return false;
		this.#times.push(t);
		return true;
	}
};
/**
* The socket the machine's owner listens on, for this user: ONE path per host user (finding
* H11), never something the environment chooses between. On Linux it is
* `/run/user/<host uid>/enclawed/enclaweder.sock`, built from the HOST uid (finding N16: a
* process in `unshare -r` is uid 0 to itself, and must still find the host user's owner rather
* than become a second one). XDG_RUNTIME_DIR and TMPDIR are not consulted: a process with one
* and a process without would look for two different owners. Without /run/user/<uid> there is
* no broker path, and boot refuses (brokerPathError) instead of falling back. Elsewhere (no
* /run/user: macOS, Windows) the per-user temporary directory of the account is used.
* ENCLAWEDER_BROKER remains the operator's explicit override (an absolute path), or "off".
*/
function brokerSocketPath() {
	const explicit = process.env.ENCLAWEDER_BROKER;
	if (explicit && !brokerDisabled()) return explicit;
	if (process.platform === "linux") {
		const uid = hostUid();
		return path.join("/run/user", uid === null ? "unmapped" : String(uid), "enclawed", "enclaweder.sock");
	}
	return path.join(os.tmpdir(), "enclawed-broker", "enclaweder.sock");
}
/**
* Why the broker path cannot be used, or null: on Linux the host uid must be known and its
* runtime directory (/run/user/<uid>) must exist. Refusing is the point (finding H11): a
* fallback that depends on the environment splits one machine into two owners.
*/
function brokerPathError() {
	if (process.env.ENCLAWEDER_BROKER && !brokerDisabled()) return path.isAbsolute(process.env.ENCLAWEDER_BROKER) ? null : "ENCLAWEDER_BROKER must be an absolute path";
	if (process.platform !== "linux") return null;
	const uid = hostUid();
	if (uid === null) return "the host uid of this process is not mapped, so the hardware root broker cannot be found";
	try {
		if (!statSync(`/run/user/${uid}`).isDirectory()) return `/run/user/${uid} is not a directory`;
	} catch {
		return `no runtime directory /run/user/${uid} (log in through a session manager, or set ENCLAWEDER_BROKER to an absolute socket path)`;
	}
	return null;
}
/** True when sharing is turned off: every process binds the devices itself. */
function brokerDisabled() {
	const v = (process.env.ENCLAWEDER_BROKER ?? "").trim().toLowerCase();
	return v === "off" || v === "0" || v === "false";
}
/**
* Makes sure the socket's directory is this user's own, a real directory, and
* closed to everyone else; creates it so if absent. Throws otherwise: a
* directory another user controls could hold a socket that impersonates the
* owner.
*/
function secureSocketDir(socketPath) {
	if (Buffer.byteLength(socketPath) > 107) throw new Error(`hardware root broker: socket path is longer than 107 bytes: ${socketPath}`);
	const dir = path.dirname(socketPath);
	if (!existsSync(dir)) mkdirSync(dir, {
		recursive: true,
		mode: 448
	});
	const st = lstatSync(dir);
	if (!st.isDirectory() || st.isSymbolicLink()) throw new Error(`hardware root broker: ${dir} is not a directory`);
	const uid = process.getuid?.();
	if (uid !== void 0 && st.uid !== uid) throw new Error(`hardware root broker: ${dir} belongs to another user`);
	if ((st.mode & 63) !== 0) throw new Error(`hardware root broker: ${dir} is open to other users`);
}
/**
* The owner's scheduler for device work. Every process on the machine shares
* the devices, so their requests are scheduled, never raced:
*
*  - fair share: queues are per client and served round-robin, so one client
*    that floods the device cannot starve another's heartbeats;
*  - bounded: a client may have at most `maxQueued` requests waiting; more are
*    refused at once ("busy") without touching a device. A device does on the
*    order of ten operations a second, so a few waiting requests is already a
*    backlog of a heartbeat interval;
*  - deadlines: a request that waited longer than its deadline (its own, or
*    `maxWaitMs`, whichever is shorter) is answered "timed out" and never
*    sent: a heartbeat signed after its interval has passed is of no use;
*  - concurrency: at most `slots()` requests run at once, one per device (the
*    device itself takes one request on the wire at a time).
*/
var DeviceScheduler = class {
	constructor(exec, slots, opts = {
		maxQueued: 4,
		maxWaitMs: 1e3
	}, now = Date.now) {
		this.exec = exec;
		this.slots = slots;
		this.opts = opts;
		this.now = now;
		this.queues = /* @__PURE__ */ new Map();
		this.held = /* @__PURE__ */ new Map();
		this.order = [];
		this.lastServed = null;
		this.running = 0;
		this.seq = 0;
		this.gone = /* @__PURE__ */ new Set();
		this.timer = null;
		this.checkpointed = null;
		this.checkpointing = false;
		if (opts.journal) {
			this.timer = setInterval(() => void this.checkpoint(), opts.checkpointMs ?? 1e3);
			this.timer.unref();
		}
	}
	/** Requests waiting and running. */
	stats() {
		let queued = 0;
		for (const q of this.queues.values()) queued += q.length;
		return {
			queued,
			running: this.running,
			clients: this.queues.size
		};
	}
	submit(client, digest, deadlineMs) {
		return this.enqueue(client, digest, deadlineMs, false);
	}
	async enqueue(client, digest, deadlineMs, internal) {
		const seq = ++this.seq;
		const journal = internal ? void 0 : this.opts.journal;
		const d = Buffer.from(digest);
		if ((this.held.get(client) ?? 0) >= this.opts.maxQueued) {
			await journal?.refused(client, seq, "busy");
			throw new Error("busy: too many requests waiting from this process");
		}
		this.held.set(client, (this.held.get(client) ?? 0) + 1);
		const wait = Math.min(this.opts.maxWaitMs, deadlineMs ?? this.opts.maxWaitMs);
		const until = this.now() + Math.max(0, wait);
		try {
			await journal?.request(client, seq, d, until);
		} catch (err) {
			this.release(client);
			throw err;
		}
		return new Promise((resolve, reject) => {
			const job = Object.freeze({
				client,
				seq,
				digest: d,
				until,
				journal,
				resolve,
				reject
			});
			if (this.gone.has(client)) {
				this.release(client);
				this.finish(job, /* @__PURE__ */ new Error("client gone"));
				return;
			}
			let q = this.queues.get(client);
			if (!q) {
				q = [];
				this.queues.set(client, q);
				this.order.push(client);
			}
			q.push(job);
			this.pump();
		});
	}
	release(client) {
		const n = (this.held.get(client) ?? 1) - 1;
		if (n <= 0) this.held.delete(client);
		else this.held.set(client, n);
	}
	/** A client went away: its waiting requests are dropped, unsent. */
	forget(client) {
		this.gone.add(client);
		for (const job of this.queues.get(client) ?? []) {
			this.release(client);
			this.finish(job, /* @__PURE__ */ new Error("client gone"));
		}
		this.queues.delete(client);
		this.order = this.order.filter((c) => c !== client);
	}
	/** Stops the checkpoint timer. */
	stop() {
		if (this.timer) {
			clearInterval(this.timer);
			this.timer = null;
		}
	}
	/**
	* Has the device sign the journal's head, if it grew since the last
	* checkpoint. The checkpoint goes through the queue like any request, and
	* writes only its own record, so an idle journal is not checkpointed again.
	*/
	async checkpoint() {
		const journal = this.opts.journal;
		const head = journal?.currentHead();
		if (!journal || !head || head === this.checkpointed || this.checkpointing) return;
		const signer = this.opts.checkpointSigner;
		if (!signer) return;
		this.checkpointing = true;
		try {
			const r = await signer(checkpointDigest(head));
			await journal.checkpoint(head, r.uid, r.sig, r.sid, r.ck);
			this.checkpointed = journal.currentHead();
		} catch {} finally {
			this.checkpointing = false;
		}
	}
	/** Records the outcome, then hands it back: nothing leaves unrecorded. */
	async finish(job, result) {
		try {
			if (result instanceof Error) {
				await job.journal?.refused(job.client, job.seq, result.message);
				job.reject(result);
			} else {
				await job.journal?.signed(job.client, job.seq, result.uid, result.sig);
				job.resolve(result);
			}
		} catch (err) {
			job.reject(err);
		}
	}
	nextJob() {
		const n = this.order.length;
		const after = this.lastServed === null ? -1 : this.order.indexOf(this.lastServed);
		for (let tried = 0; tried < n; tried++) {
			const client = this.order[(after + 1 + tried) % n];
			const q = this.queues.get(client) ?? [];
			while (q.length > 0) {
				const job = q.shift();
				this.release(client);
				if (this.now() > job.until) {
					this.finish(job, /* @__PURE__ */ new Error("timed out waiting for the device"));
					continue;
				}
				this.lastServed = client;
				return job;
			}
		}
		return null;
	}
	pump() {
		while (this.running < Math.max(1, this.slots())) {
			const job = this.nextJob();
			if (!job) return;
			this.running++;
			this.exec(job.digest).then((r) => {
				this.running--;
				this.finish(job, r);
				this.pump();
			}, (err) => {
				this.running--;
				this.finish(job, err);
				this.pump();
			});
		}
	}
};
/** How long the owner waits for one batched latch read from its devices. */
const ATTEST_TIMEOUT_MS = 2500;
/**
* Coalesces the clients' attestation nonces: while one batch is being signed, new nonces wait
* for the next. So the device does one LATCH_GET per member per round, however many clients poll.
*/
var Attestor = class {
	constructor(svc) {
		this.svc = svc;
		this.waiting = [];
		this.running = false;
	}
	attest(nonce) {
		return new Promise((resolve, reject) => {
			this.waiting.push({
				nonce,
				done: (r) => r instanceof Error ? reject(r) : resolve(r)
			});
			this.pump();
		});
	}
	pump() {
		if (this.running || this.waiting.length === 0) return;
		this.running = true;
		setImmediate(() => void this.round());
	}
	async round() {
		const batch = this.waiting.splice(0, MAX_ATTEST_BATCH);
		const nonces = batch.map((b) => b.nonce);
		let out;
		try {
			if (!this.svc.attest) throw new Error("this owner offers no device attestation");
			let timer;
			const members = await Promise.race([this.svc.attest(attestDigest(nonces)), new Promise((_, rej) => {
				timer = setTimeout(() => rej(/* @__PURE__ */ new Error("the devices did not answer the attestation in time")), ATTEST_TIMEOUT_MS);
			})]).finally(() => clearTimeout(timer));
			out = {
				nonces: nonces.map((n) => n.toString("hex")),
				members
			};
		} catch (err) {
			out = err;
		}
		for (const b of batch) b.done(out);
		this.running = false;
		this.pump();
	}
};
const MAX_LINE = 65536;
/**
* Claims the owner's socket: listens on it and returns the server, or returns
* null when a live owner already answers there. A socket nobody listens on is
* stale (its owner died) and is replaced, but only that exact file: one that
* is merely busy, or was replaced meanwhile, is never removed.
*/
async function claimOwnership(socketPath) {
	secureSocketDir(socketPath);
	const deadline = Date.now() + 15e3;
	while (Date.now() < deadline) {
		const server = net.createServer();
		const ok = await new Promise((resolve) => {
			server.once("error", (err) => resolve(err.code === "EADDRINUSE" ? "in-use" : err));
			server.listen({
				path: socketPath,
				backlog: 511
			}, () => resolve(true));
		});
		if (ok === true) {
			try {
				chmodSync(socketPath, 384);
			} catch {
				await new Promise((r) => server.close(() => r()));
				continue;
			}
			return server;
		}
		if (ok instanceof Error) throw new Error(`hardware root broker: cannot listen on ${socketPath}: ${ok.message}`);
		let before;
		try {
			before = lstatSync(socketPath).ino;
		} catch {
			continue;
		}
		const state = await probeOwner(socketPath);
		if (state === "live") return null;
		if (state === "busy") {
			await new Promise((r) => setTimeout(r, 50 + Math.random() * 100));
			continue;
		}
		try {
			if (lstatSync(socketPath).ino === before) unlinkSync(socketPath);
		} catch {}
	}
	throw new Error("hardware root broker: the owner's socket stayed busy");
}
/**
* Whether an owner listens on the socket: "live" (it accepted), "stale"
* (nobody listens: refused, or no such file), or "busy" (any other failure,
* such as a full backlog; never a reason to remove the socket).
*/
function probeOwner(socketPath) {
	return new Promise((resolve) => {
		const s = net.connect(socketPath);
		s.once("connect", () => {
			s.destroy();
			resolve("live");
		});
		s.once("error", (err) => resolve(err.code === "ECONNREFUSED" || err.code === "ENOENT" ? "stale" : "busy"));
	});
}
/** True when a live owner answers on the socket. */
async function ownerAnswers(socketPath) {
	return await probeOwner(socketPath) === "live";
}
/**
* Serves `service` on a claimed socket. Requests that arrive before `ready`
* settles wait for it; if it rejects (the devices would not bind), every
* request is answered with that reason.
*/
/** The scheduler every device request on a machine goes through, the owner's own included. */
function schedulerFor(svc, journal, limits = {
	maxQueued: 4,
	maxWaitMs: 1e3
}) {
	return new DeviceScheduler((digest) => svc.run((dev) => dev.challenge(digest)), () => svc.members().length, {
		...limits,
		...journal ? {
			journal,
			checkpointMs: 1e3,
			checkpointSigner: svc.checkpoint?.bind(svc)
		} : {}
	});
}
function serveRoot(server, ready) {
	const clients = /* @__PURE__ */ new Set();
	let failure = null;
	let scheduler = null;
	let attestor = null;
	ready.then((r) => {
		scheduler = r.scheduler;
		attestor = new Attestor(r.svc);
	}, (err) => {
		failure = err.message;
	});
	server.unref();
	let nextClient = 1;
	server.on("connection", (sock) => {
		const client = nextClient++;
		clients.add(sock);
		sock.unref();
		let inFlight = 0;
		const sealedLimit = new RelayRateLimit(RELAY_LIMITS.sealedPerSecond);
		const entropyLimit = new RelayRateLimit(RELAY_LIMITS.entropyPerSecond);
		const unlockUseLimit = new RelayRateLimit(RELAY_LIMITS.unlockUsePerSecond);
		const anchorLimit = new RelayRateLimit(RELAY_LIMITS.anchorPerSecond);
		sock.on("close", () => {
			clients.delete(sock);
			scheduler?.forget(client);
		});
		sock.on("error", () => void 0);
		let buf = "";
		const reply = (o) => {
			if (!sock.destroyed) sock.write(JSON.stringify(o) + "\n");
		};
		const handle = async (req) => {
			let svc;
			try {
				svc = (await ready).svc;
			} catch {
				reply({
					id: req.id,
					ok: false,
					halt: true,
					error: failure ?? "the devices did not bind"
				});
				return;
			}
			if (req.op === "members") reply({
				id: req.id,
				ok: true,
				members: svc.members()
			});
			else if (req.op === "health") if (typeof req.nonce === "string" && /^[0-9a-f]{64}$/.test(req.nonce) && attestor) try {
				const att = await attestor.attest(Buffer.from(req.nonce, "hex"));
				reply({
					id: req.id,
					ok: true,
					health: svc.health(),
					att
				});
			} catch (err) {
				reply({
					id: req.id,
					ok: true,
					health: svc.health(),
					attError: err.message
				});
			}
			else reply({
				id: req.id,
				ok: true,
				health: svc.health()
			});
			else if (req.op === "sign" && /^[0-9a-f]{64}$/.test(req.digest)) try {
				const deadline = typeof req.deadlineMs === "number" && Number.isFinite(req.deadlineMs) ? req.deadlineMs : void 0;
				const r = await scheduler.submit(client, Buffer.from(req.digest, "hex"), deadline);
				reply({
					id: req.id,
					ok: true,
					uid: r.uid.toString("hex"),
					sig: r.sig.toString("hex")
				});
			} catch (err) {
				reply({
					id: req.id,
					ok: false,
					error: err.message
				});
			}
			else if (req.op === "anchor") {
				const c = checkRelayRequest(req);
				if (!c.ok) reply({
					id: req.id,
					ok: false,
					error: c.error
				});
				else if (svc.relayAnchor === void 0) reply({
					id: req.id,
					ok: false,
					error: "anchor: not offered by this owner"
				});
				else if (!anchorLimit.take()) reply({
					id: req.id,
					ok: false,
					error: "anchor: rate limited"
				});
				else try {
					const out = await svc.relayAnchor(c.anchorType, c.frame);
					reply({
						id: req.id,
						ok: true,
						payload: out.toString("hex")
					});
				} catch (err) {
					reply({
						id: req.id,
						ok: false,
						error: err.message
					});
				}
			} else if (req.op === "sealed" || req.op === "unlock-use" || req.op === "entropy") {
				const c = checkRelayRequest(req);
				const offered = req.op === "sealed" ? svc.relaySealed !== void 0 : req.op === "unlock-use" ? svc.relayUnlockUse !== void 0 : svc.entropy !== void 0;
				const limit = req.op === "sealed" ? sealedLimit : req.op === "unlock-use" ? unlockUseLimit : entropyLimit;
				if (!c.ok) reply({
					id: req.id,
					ok: false,
					error: c.error
				});
				else if (!offered) reply({
					id: req.id,
					ok: false,
					error: `${req.op}: not offered by this owner`
				});
				else if (!limit.take()) reply({
					id: req.id,
					ok: false,
					error: `${req.op}: rate limited`
				});
				else try {
					const out = req.op === "sealed" ? await svc.relaySealed(c.type, c.frame) : req.op === "unlock-use" ? await svc.relayUnlockUse(c.frame) : await svc.entropy(c.n);
					reply({
						id: req.id,
						ok: true,
						payload: out.toString("hex")
					});
				} catch (err) {
					reply({
						id: req.id,
						ok: false,
						error: err.message
					});
				}
			} else reply({
				id: req.id ?? null,
				ok: false,
				error: "bad request"
			});
		};
		sock.on("data", (chunk) => {
			buf += chunk.toString("utf8");
			if (buf.length > MAX_LINE) {
				sock.destroy();
				return;
			}
			for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
				const line = buf.slice(0, nl);
				buf = buf.slice(nl + 1);
				let req;
				try {
					req = JSON.parse(line);
				} catch {
					sock.destroy();
					return;
				}
				if (inFlight++ === 0) sock.ref();
				handle(req).finally(() => {
					if (--inFlight === 0) sock.unref();
				});
			}
		});
	});
	return { close: () => new Promise((resolve) => {
		server.close(() => resolve());
		for (const s of clients) s.destroy();
	}) };
}
var RootHaltError = class extends Error {};
/**
* The process answering on the broker socket did not prove a genuine device (finding H1): a
* member without a valid birth certificate, a latch read that does not verify, a signature from
* a key no member has.
*/
var RootAttestError = class extends Error {};
/**
* Checks an attestation round for `nonce` against `members` (finding H1). Returns the verified
* latch states per member uid, or throws RootAttestError naming what did not verify. Exported so
* any process holding the owner's raw answer can check it itself.
*/
function verifyRootAttestation(members, nonce, att) {
	if (!Array.isArray(att.nonces) || !Array.isArray(att.members)) throw new RootAttestError("the owner's attestation is malformed");
	const nonces = att.nonces.map((n) => typeof n === "string" && /^[0-9a-f]{64}$/.test(n) ? Buffer.from(n, "hex") : null);
	if (nonces.some((n) => n === null) || nonces.length > MAX_ATTEST_BATCH || !nonces.some((n) => n.equals(nonce))) throw new RootAttestError("the owner's attestation does not cover this process's nonce");
	const digest = attestDigest(nonces);
	const out = /* @__PURE__ */ new Map();
	for (const m of members) {
		const a = att.members.find((x) => x?.uid === m.uid);
		if (!a || typeof a.latch !== "string" || !/^([0-9a-f]{2})+$/.test(a.latch)) throw new RootAttestError(`member ${m.serial} gave no signed latch read`);
		try {
			const l = parseDeviceLatch(Buffer.from(a.latch, "hex"), digest, Buffer.from(m.pubkey, "hex"), Buffer.from(m.uid, "hex"));
			out.set(m.uid, {
				state: l.state,
				reason: l.reasonText,
				sessionLive: l.sessionLive,
				armed: l.armed,
				sid: l.sid
			});
		} catch (err) {
			throw new RootAttestError(`member ${m.serial}'s latch read does not verify (${err instanceof DeviceLatchError ? err.code : err.message})`);
		}
	}
	return out;
}
/** Checks every member's certificate; returns them with the model the certificate proves. */
function verifyRootMembers(raw, rootPubkey = null) {
	if (!Array.isArray(raw) || raw.length === 0) throw new RootAttestError("the owner reported no members");
	const seen = /* @__PURE__ */ new Set();
	return raw.map((m, i) => {
		const hex = (v, n) => typeof v === "string" && v.length === n * 2 && /^[0-9a-f]+$/.test(v);
		if (!hex(m?.uid, 12) || !hex(m?.pubkey, 32) || typeof m?.cert !== "string" || !/^([0-9a-f]{2})+$/.test(m.cert)) throw new RootAttestError(`member ${i} has no certificate (uncertified, counterfeit, or an owner without attestation)`);
		if (seen.has(m.uid)) throw new RootAttestError("the owner reported the same member twice");
		seen.add(m.uid);
		const c = verifyCert(Buffer.from(m.cert, "hex"), Buffer.from(m.uid, "hex"), Buffer.from(m.pubkey, "hex"), rootPubkey);
		if (!c?.sku) throw new RootAttestError(`member ${i}'s certificate does not chain to a pinned manufacturer root for its key and uid`);
		const serial = (c.sku === "pro" ? "ECPRO-" : "ENCLW-") + m.uid.toUpperCase();
		return {
			uid: m.uid,
			pubkey: m.pubkey,
			cert: m.cert,
			serial,
			sku: c.sku
		};
	});
}
/**
* Connects to the owner. Throws RootHaltError when the owner reports that the devices would not
* bind (not genuine, latched DIRTY, a session that may not continue): the client must refuse
* exactly as the owner did. Throws RootAttestError when whatever answers cannot prove a genuine
* device (finding H1). Returns null when nobody answers in time (the caller may retry).
*/
async function connectRoot(socketPath, healthMs = 500, opts = {}) {
	const askTimeoutMs = opts.askTimeoutMs ?? 3e3;
	const signTimeoutMs = opts.signTimeoutMs ?? 6e3;
	const staleMs = 2 * healthMs + askTimeoutMs;
	const sock = net.connect(socketPath);
	if (!await new Promise((resolve) => {
		sock.once("connect", () => resolve(true));
		sock.once("error", () => resolve(false));
	})) return null;
	let next = 1;
	const waiting = /* @__PURE__ */ new Map();
	let buf = "";
	let lostReason = null;
	let markLost = () => void 0;
	const lost = new Promise((resolve) => {
		markLost = resolve;
	});
	const drop = (why) => {
		if (lostReason) return;
		lostReason = why;
		for (const done of waiting.values()) done({
			ok: false,
			error: why
		});
		waiting.clear();
		markLost();
	};
	sock.on("data", (chunk) => {
		buf += chunk.toString("utf8");
		if (buf.length > MAX_LINE) {
			sock.destroy();
			return;
		}
		for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
			let r;
			try {
				r = JSON.parse(buf.slice(0, nl));
			} catch {
				sock.destroy();
				return;
			}
			buf = buf.slice(nl + 1);
			const done = waiting.get(r.id);
			waiting.delete(r.id);
			done?.(r);
		}
	});
	sock.on("error", () => drop("the hardware root's owner is gone"));
	sock.on("close", () => drop("the hardware root's owner is gone"));
	let held = 0;
	const ask = (req, timeoutMs, background = false) => new Promise((resolve) => {
		if (lostReason) {
			resolve({
				ok: false,
				error: lostReason
			});
			return;
		}
		const id = next++;
		const holds = !background;
		if (holds && held++ === 0) sock.ref();
		let settled = false;
		const settle = (r) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			waiting.delete(id);
			if (holds && --held === 0) sock.unref();
			resolve(r);
		};
		const timer = setTimeout(() => settle({
			ok: false,
			timedOut: true,
			error: `the hardware root's owner did not answer within ${timeoutMs} ms`
		}), timeoutMs);
		timer.unref();
		waiting.set(id, settle);
		sock.write(JSON.stringify({
			...req,
			id
		}) + "\n");
	});
	const m = await ask({ op: "members" }, askTimeoutMs);
	if (!m.ok) {
		sock.destroy();
		if (m.halt) throw new RootHaltError(typeof m.error === "string" ? m.error : "the devices did not bind");
		return null;
	}
	let members;
	try {
		members = verifyRootMembers(m.members, opts.rootPubkey ?? null);
	} catch (err) {
		sock.destroy();
		throw err;
	}
	const byUid = new Map(members.map((x) => [x.uid, x]));
	const sids = /* @__PURE__ */ new Map();
	let health = {
		status: "UNAVAILABLE",
		reason: "not yet attested"
	};
	let freshAt = -Infinity;
	let attestFailure = null;
	let polling = false;
	/** One health request with a fresh nonce; returns the verified latch states, or why not. */
	const attestRound = async (nonce, background) => {
		const h = await ask({
			op: "health",
			nonce: nonce.toString("hex")
		}, askTimeoutMs, background);
		if (!h.ok) return {
			ok: false,
			fatal: false,
			reason: typeof h.error === "string" ? h.error : "no answer"
		};
		if (!h.att) return {
			ok: false,
			fatal: false,
			reason: typeof h.attError === "string" ? `the owner could not attest its devices: ${h.attError}` : "the owner sent no device attestation"
		};
		const att = h.att;
		try {
			return {
				ok: true,
				owner: h.health,
				att,
				states: verifyRootAttestation(members, nonce, att)
			};
		} catch (err) {
			return {
				ok: false,
				fatal: true,
				reason: err.message
			};
		}
	};
	/** Folds one attestation round into this client's view. Returns a fatal reason, if any. */
	const apply = (r) => {
		if (health.status === "DIRTY") return null;
		if (!r.ok) {
			if (r.fatal) {
				attestFailure = `the hardware root's owner did not prove a genuine device: ${r.reason}`;
				return attestFailure;
			}
			health = {
				status: "UNAVAILABLE",
				reason: r.reason
			};
			return null;
		}
		for (const [uid, st] of r.states) {
			const mem = byUid.get(uid);
			if (st.state === "SET") {
				health = {
					status: "DIRTY",
					reason: `enclaweder ${mem.serial} holds a DIRTY latch (${st.reason})`
				};
				return null;
			}
			if (!st.sessionLive || !st.armed) {
				health = {
					status: "UNAVAILABLE",
					reason: `enclaweder ${mem.serial} has no live host session`
				};
				return null;
			}
			const pinned = sids.get(uid);
			if (pinned === void 0) sids.set(uid, st.sid);
			else if (pinned !== st.sid) {
				attestFailure = `enclaweder ${mem.serial}'s host session changed: another process holds it now`;
				return attestFailure;
			}
		}
		const o = r.owner;
		if (o?.status === "CHECKING") {
			health = {
				status: "CHECKING",
				reason: typeof o.reason === "string" ? o.reason : "the owner is checking its device"
			};
			return null;
		}
		if (o?.status === "DIRTY") {
			health = {
				status: "DIRTY",
				reason: typeof o.reason === "string" ? o.reason : "the owner reports DIRTY"
			};
			return null;
		}
		if (o?.status !== "CLEAN") {
			health = {
				status: "UNAVAILABLE",
				reason: o && "reason" in o && typeof o.reason === "string" ? o.reason : "the owner is not CLEAN"
			};
			return null;
		}
		health = { status: "CLEAN" };
		freshAt = performance.now();
		return null;
	};
	const first = await attestRound(randomBytes(32), false);
	const fatal = apply(first);
	if (fatal) {
		sock.destroy();
		throw new RootAttestError(fatal);
	}
	if (!first.ok) {
		sock.destroy();
		return null;
	}
	const poll = async () => {
		if (polling || health.status === "DIRTY" || attestFailure) return;
		polling = true;
		try {
			apply(await attestRound(randomBytes(32), true));
		} finally {
			polling = false;
		}
	};
	const timer = setInterval(() => void poll(), healthMs);
	timer.unref();
	lost.then(() => {
		clearInterval(timer);
		if (health.status !== "DIRTY") health = {
			status: "UNAVAILABLE",
			reason: lostReason ?? "the hardware root's owner is gone"
		};
	});
	/** This client's view now: CLEAN only while a device-signed answer is fresh. */
	const current = () => {
		if (health.status === "DIRTY") return health;
		if (attestFailure) return {
			status: "UNAVAILABLE",
			reason: attestFailure
		};
		if (health.status === "CLEAN" && performance.now() - freshAt > staleMs) return {
			status: "UNAVAILABLE",
			reason: `no device-signed answer from the hardware root's owner for ${Math.round(performance.now() - freshAt)} ms (limit ${staleMs} ms)`
		};
		return health;
	};
	const primary = members[0];
	const device = {
		getIdentity: async () => ({
			uid: Buffer.from(primary.uid, "hex"),
			pubkeyRaw: Buffer.from(primary.pubkey, "hex")
		}),
		getCert: async () => Buffer.from(primary.cert, "hex"),
		challenge: async (nonce32) => {
			const h = current();
			if (h.status !== "CLEAN") throw new Error(`hardware root ${h.status}: ${h.reason}`);
			const r = await ask({
				op: "sign",
				digest: nonce32.toString("hex"),
				deadlineMs: signTimeoutMs
			}, signTimeoutMs);
			if (!r.ok) throw new Error(typeof r.error === "string" ? r.error : "signing failed");
			const uid = Buffer.from(String(r.uid), "hex");
			const sig = Buffer.from(String(r.sig), "hex");
			const mem = byUid.get(uid.toString("hex"));
			if (!mem || sig.length !== 64 || !verifyChallenge(Buffer.from(mem.pubkey, "hex"), nonce32, uid, sig)) {
				attestFailure = "the hardware root's owner returned a signature that no attested member made";
				throw new RootAttestError(attestFailure);
			}
			return {
				uid,
				sig
			};
		}
	};
	return {
		members,
		health: current,
		device: () => device,
		attest: async (nonce32) => {
			const r = await attestRound(nonce32, false);
			if (!r.ok) throw r.fatal ? new RootAttestError(r.reason) : new Error(r.reason);
			const fatalNow = apply(r);
			if (fatalNow) throw new RootAttestError(fatalNow);
			return {
				nonce: nonce32.toString("hex"),
				nonces: r.att.nonces,
				members: members.map((mm) => ({
					uid: mm.uid,
					pubkey: mm.pubkey,
					cert: mm.cert,
					sku: mm.sku,
					latch: r.att.members.find((x) => x.uid === mm.uid).latch
				}))
			};
		},
		relaySealed: async (type, payload) => {
			const r = await ask({
				op: "sealed",
				type,
				frame: payload.toString("hex")
			}, signTimeoutMs * 3);
			if (!r.ok || typeof r.payload !== "string" || !/^([0-9a-f]{2})*$/.test(r.payload)) throw new Error(typeof r.error === "string" ? r.error : "the owner did not relay the sealed frame");
			return Buffer.from(r.payload, "hex");
		},
		relayUnlockUse: async (payload) => {
			const r = await ask({
				op: "unlock-use",
				frame: payload.toString("hex")
			}, signTimeoutMs * 2);
			if (!r.ok || typeof r.payload !== "string" || !/^([0-9a-f]{2})*$/.test(r.payload)) throw new Error(typeof r.error === "string" ? r.error : "the owner did not relay the unlock use");
			return Buffer.from(r.payload, "hex");
		},
		relayAnchor: async (type, payload) => {
			const r = await ask({
				op: "anchor",
				type,
				frame: payload.toString("hex")
			}, type === 25 ? Math.max(signTimeoutMs * 3, 12e3) : signTimeoutMs * 3);
			if (!r.ok || typeof r.payload !== "string" || !/^([0-9a-f]{2})*$/.test(r.payload)) throw new Error(typeof r.error === "string" ? r.error : "the owner did not relay the anchor frame");
			return Buffer.from(r.payload, "hex");
		},
		entropy: async (n) => {
			const r = await ask({
				op: "entropy",
				n
			}, askTimeoutMs);
			if (!r.ok || typeof r.payload !== "string" || r.payload.length !== n * 2 || !/^[0-9a-f]*$/.test(r.payload)) throw new Error(typeof r.error === "string" ? r.error : "the owner sent no entropy");
			return Buffer.from(r.payload, "hex");
		},
		lost,
		close: () => {
			clearInterval(timer);
			sock.destroy();
		}
	};
}
//#endregion
//#region src/enclawed/hardware-root/forensics.ts
function safe(f) {
	try {
		return f();
	} catch {
		return null;
	}
}
let forensicContext = {};
function setForensicContext(ctx) {
	forensicContext = {
		...forensicContext,
		...ctx
	};
}
function getForensicContext() {
	return { ...forensicContext };
}
const FORENSIC_ENV = [
	"USER",
	"LOGNAME",
	"SUDO_USER",
	"HOSTNAME",
	"SSH_CONNECTION",
	"SSH_CLIENT",
	"SSH_TTY",
	"DISPLAY",
	"TERM",
	"LANG",
	"PWD"
];
function machineId() {
	for (const p of ["/etc/machine-id", "/var/lib/dbus/machine-id"]) {
		const v = safe(() => fs.readFileSync(p, "utf8").trim());
		if (v) return v;
	}
	return null;
}
function forensicLogPath() {
	return process.env.ENCLAWEDER_FORENSIC_LOG ?? (process.env.ENCLAWEDER_STATE ? `${process.env.ENCLAWEDER_STATE}.forensics.jsonl` : void 0) ?? `${process.env.HOME ?? "/var/lib/enclawed"}/.enclawed-forensics.jsonl`;
}
function auditTail(n) {
	const p = forensicContext.auditPath ?? process.env.ENCLAWEDER_AUDIT_PATH;
	if (!p) return [];
	const raw = safe(() => fs.readFileSync(p, "utf8"));
	if (!raw) return [];
	return raw.trim().split("\n").filter(Boolean).slice(-n).map((l) => safe(() => JSON.parse(l)) ?? l);
}
function lastForensicHash() {
	const raw = safe(() => fs.readFileSync(forensicLogPath(), "utf8"));
	if (!raw) return null;
	const lines = raw.trim().split("\n").filter(Boolean);
	const last = lines[lines.length - 1];
	if (!last) return null;
	return safe(() => JSON.parse(last))?.hash ?? null;
}
/** Snapshot every identifying signal available at the moment of a tamper/DIRTY event. */
function captureForensics(trigger, device) {
	const interfaces = [];
	for (const [name, addrs] of Object.entries(os.networkInterfaces())) for (const a of addrs ?? []) interfaces.push({
		name,
		mac: a.mac,
		address: a.address,
		family: a.family,
		internal: a.internal
	});
	const env = {};
	for (const k of FORENSIC_ENV) {
		const v = process.env[k];
		if (v) env[k] = v;
	}
	const body = {
		schema: "enclaweder.forensics.v1",
		capturedAt: (/* @__PURE__ */ new Date()).toISOString(),
		trigger,
		device,
		session: Object.keys(forensicContext).length > 0 ? getForensicContext() : null,
		host: {
			hostname: os.hostname(),
			osUser: safe(() => os.userInfo().username),
			platform: process.platform,
			release: os.release(),
			arch: process.arch,
			machineId: machineId(),
			uptimeSec: Math.round(os.uptime()),
			pid: process.pid,
			ppid: process.ppid,
			execPath: process.execPath,
			argv: process.argv,
			cwd: safe(() => process.cwd()),
			nodeVersion: process.version,
			env
		},
		network: { interfaces },
		timeline: auditTail(20),
		prevHash: lastForensicHash()
	};
	const hash = createHash("sha256").update(JSON.stringify(body)).digest("hex");
	return {
		...body,
		hash
	};
}
let auditSink = null;
/** Registers (or, with null, removes) the audit chain every forensic snapshot is recorded in. */
function setForensicAuditSink(sink) {
	auditSink = sink;
}
/** The audit record type that carries a forensic snapshot's hash. */
const FORENSIC_AUDIT_TYPE = "hardware-root.forensics";
/** Persist a snapshot: append-only local log (survives the device wipe) + optional off-box webhook. */
async function recordForensics(snap) {
	try {
		const file = forensicLogPath();
		const refusal = realStateWriteRefusal(file);
		if (refusal) throw new Error(refusal);
		fs.appendFileSync(file, JSON.stringify(snap) + "\n");
	} catch (e) {
		try {
			console.error("[forensics] local write failed:", e.message);
		} catch {}
	}
	if (auditSink) try {
		await auditSink({
			type: FORENSIC_AUDIT_TYPE,
			actor: "hardware-root",
			level: null,
			payload: {
				hash: snap.hash,
				prevHash: snap.prevHash,
				trigger: snap.trigger.slice(0, 300),
				capturedAt: snap.capturedAt
			}
		});
	} catch (e) {
		try {
			console.error("[forensics] audit-chain record failed:", e.message);
		} catch {}
	}
	const hook = process.env.ENCLAWEDER_FORENSIC_WEBHOOK;
	if (hook) try {
		await fetch(hook, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(snap)
		});
	} catch {}
	try {
		const h = snap.host;
		console.error(`[forensics] tamper snapshot recorded (trigger="${snap.trigger}", host=${h.hostname}, session=${JSON.stringify(snap.session)}, hash=${snap.hash.slice(0, 12)}…)`);
	} catch {}
}
/** Capture + persist in one call. Fired by the guard when the hardware root goes DIRTY. */
async function captureAndRecordTamper(trigger, device) {
	const snap = captureForensics(trigger, device);
	await recordForensics(snap);
	return snap;
}
/**
* Checks the forensic log against the audit chain (finding H13): the log's own chain must be
* consistent; every forensic hash the audit chain recorded must still be in the log (a removed
* or rewritten snapshot is caught here); every snapshot in the log must be in the audit chain
* (one added afterwards is caught here); and the audit chain itself must verify, against its
* head anchor (the Enclaweder's, when the caller passes it).
*/
async function verifyForensicLog(forensicPath, auditPath, headAnchor) {
	const problems = [];
	let snaps = [];
	try {
		snaps = fs.readFileSync(forensicPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
	} catch (e) {
		if (e.code !== "ENOENT") problems.push(`forensic log unreadable: ${e.message}`);
	}
	let prev = null;
	snaps.forEach((s, i) => {
		const { hash, ...body } = s;
		if (createHash("sha256").update(JSON.stringify(body)).digest("hex") !== hash) problems.push(`snapshot ${i}: hash does not match its body`);
		if (body.prevHash !== prev) problems.push(`snapshot ${i}: prevHash does not link to the snapshot before it`);
		prev = hash;
	});
	const chain = await verifyChain(auditPath, headAnchor).catch((e) => ({
		ok: false,
		count: 0,
		brokenAt: 0,
		reason: e.message
	}));
	if (!chain.ok) problems.push(`audit chain does not verify: ${chain.reason} (record ${chain.brokenAt})`);
	const audited = [];
	try {
		for (const line of fs.readFileSync(auditPath, "utf8").split("\n")) {
			if (!line) continue;
			const r = JSON.parse(line);
			const h = r.payload?.hash;
			if (r.type === "hardware-root.forensics" && typeof h === "string") audited.push(h);
		}
	} catch (e) {
		problems.push(`audit log unreadable: ${e.message}`);
	}
	const inLog = new Set(snaps.map((s) => s.hash));
	const inAudit = new Set(audited);
	for (const h of audited) if (!inLog.has(h)) problems.push(`the audit chain records forensic snapshot ${h.slice(0, 16)}... that the log no longer holds (removed or rewritten)`);
	for (const s of snaps) if (!inAudit.has(s.hash)) problems.push(`forensic snapshot ${s.hash.slice(0, 16)}... is not in the audit chain`);
	return {
		ok: problems.length === 0,
		snapshots: snaps.length,
		audited: audited.length,
		problems
	};
}
//#endregion
//#region src/enclawed/hardware-root/failure-audit.ts
const SECRETISH = /\b[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}-|\b\d{6}\b|[0-9a-f]{64,}/i;
/** Where the host keeps which device failure entries it has seen (beside the latch cache). */
function failureMirrorPath(statePath) {
	return `${statePath}.failures.jsonl`;
}
/** Record one host-observed failure (audit log + forensic log). Best effort; never throws. */
async function recordHostAuthFailure(f) {
	const payload = {
		op: f.op,
		reason: f.reason.replace(SECRETISH, "[redacted]").slice(0, 120),
		serial: f.serial ?? null,
		deviceTotal: f.deviceTotal ?? null
	};
	try {
		await getRuntime()?.audit.append({
			type: "hardware.auth-failure",
			actor: "enclawed",
			level: null,
			payload
		});
	} catch {}
	await captureAndRecordTamper(`auth-failure:${f.op}:${payload.reason}`, null).catch(() => void 0);
}
/**
* Pull the device's signed failure log and reconcile it with what this host has recorded.
* Returns the device entries this host had NOT recorded (each now recorded, flagged).
*/
async function reconcileDeviceFailures(dev, devicePubRaw, uid, statePath, serial, ownRecent = 0) {
	const log = await readFailLog(dev, devicePubRaw, uid);
	const mirror = failureMirrorPath(statePath);
	const seen = /* @__PURE__ */ new Set();
	try {
		for (const line of fs.readFileSync(mirror, "utf8").split("\n")) if (line) seen.add(JSON.parse(line).seq);
	} catch {}
	const unseen = log.entries.filter((e) => !seen.has(String(e.seq)));
	const mine = new Set(unseen.slice(0, ownRecent));
	const unlogged = unseen.slice(ownRecent);
	for (const e of unseen.toReversed()) try {
		const refusal = realStateWriteRefusal(mirror);
		if (refusal) throw new Error(refusal);
		fs.appendFileSync(mirror, JSON.stringify({
			seq: String(e.seq),
			total: String(e.total),
			op: e.op,
			reason: e.reason,
			count: e.count,
			at: Date.now(),
			host: mine.has(e) ? "recorded" : "UNLOGGED"
		}) + "\n");
	} catch {}
	if (unlogged.length) await recordHostAuthFailure({
		op: "operator-tool",
		reason: `device failure log has ${unlogged.length} entr${unlogged.length === 1 ? "y" : "ies"} not recorded on this host (device total ${log.total})`,
		serial,
		deviceTotal: String(log.total)
	});
	return {
		total: log.total,
		unlogged
	};
}
var HaltError = class extends Error {
	constructor(reason) {
		super("HALT: " + reason);
		this.name = "HaltError";
		this.reason = reason;
	}
};
const CHECK_ATTEMPTS = 3;
const CHECK_WINDOW_MS = 1e4;
/** A device whose node is gone and not found again this long (monotonic) has been removed. */
const DEVICE_ABSENT_MS = 12e4;
/** The most the host's own measured scheduling delay extends the freshness limits by. */
const MAX_LAG_ALLOWANCE_MS = 1e4;
/** Pause between attempts, so a stalled host gets to drain what it owes before the next one. */
const CHECK_PAUSE_MS = 1e3;
/** How often a node that went away is looked for again, within the window. */
const REOPEN_POLL_MS = 500;
const pause = (ms) => new Promise((r) => {
	setTimeout(r, ms).unref?.();
});
/** Device states a guard may bind in: power-on (PROVISION), READY, ATTESTED (finding H6). */
const BINDABLE_STATES = new Set([
	ACC_STATE.PROVISION,
	ACC_STATE.READY,
	ACC_STATE.ATTESTED
]);
function stateName(n) {
	return (Object.entries(ACC_STATE).find(([, v]) => v === n)?.[0] ?? `state ${n}`).toUpperCase();
}
var HardwareRootGuard = class {
	constructor({ statePath = "./.hw-root.state", onHalt, rootPubkey, deviceStaleMs = 15e3, answerBudgetMs = 1500 } = {}) {
		this.timer = null;
		this.session = null;
		this.sessionDev = null;
		this.refused = null;
		this.deviceCheckedAt = 0;
		this.checking = false;
		this.checkStartedAt = 0;
		this.heartbeatStarted = false;
		this.absentSince = null;
		this.unansweredSince = null;
		this.lagMs = 0;
		this.heartbeatEpoch = 0;
		this.cert = null;
		this.lastFailureTotal = null;
		this.answerBudgetMs = answerBudgetMs;
		this.statePath = statePath;
		this.onHalt = onHalt ?? (() => {});
		this.rootPubkey = rootPubkey ?? null;
		this.deviceStaleMs = deviceStaleMs;
		this.state = this.loadState();
	}
	/**
	* The host cache. Missing means never bound. ANY other failure -- a directory, a permission
	* error, a truncated or corrupt file -- reads as DIRTY (finding H7): an attacker who can break
	* the file must not thereby make the host look clean.
	*/
	loadState() {
		let text;
		try {
			text = fs.readFileSync(this.statePath, "utf8");
		} catch (err) {
			if (err.code === "ENOENT") return { status: "UNBOUND" };
			return this.unreadable(`latch file unreadable (${err.code ?? "error"})`);
		}
		let parsed;
		try {
			parsed = JSON.parse(text);
		} catch {
			return this.unreadable("latch file corrupt (not JSON)");
		}
		const st = parsed;
		if (!st || typeof st !== "object" || ![
			"UNBOUND",
			"CLEAN",
			"DIRTY"
		].includes(st.status)) return this.unreadable("latch file corrupt (no valid status)");
		return st;
	}
	unreadable(reason) {
		const now = Date.now();
		return {
			status: "DIRTY",
			dirty: {
				reason,
				at: now,
				lastGoodAt: 0,
				source: "host"
			},
			history: [{
				at: now,
				kind: "halt",
				detail: reason
			}]
		};
	}
	/** Atomic write (temp + rename). Throws; callers decide what a failure means. */
	saveState() {
		const refusal = realStateWriteRefusal(this.statePath);
		if (refusal) throw new Error(refusal);
		const tmp = `${this.statePath}.${process.pid}.tmp`;
		fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2));
		fs.renameSync(tmp, this.statePath);
	}
	trySave() {
		try {
			this.saveState();
			return true;
		} catch {
			return false;
		}
	}
	log(e) {
		(this.state.history ??= []).push({
			at: Date.now(),
			...e
		});
	}
	get status() {
		return this.state.status;
	}
	/**
	* A recovery-code reissue the operator quorum authorized, recorded in this host's halt record
	* (which device, its counters, how many, the outcome). Never a code: the caller passes counts
	* and device counters only. Returns whether the record was saved.
	*/
	noteRecoveryReissue(e, issued) {
		this.log({
			kind: "recovery-reissued",
			via: "operator-quorum",
			...e
		});
		if (issued) this.state.recoveryCodes = {
			epoch: issued.epoch,
			count: issued.count,
			used: []
		};
		return this.trySave();
	}
	get bound() {
		return this.state.bound ?? null;
	}
	get history() {
		return this.state.history ?? [];
	}
	/** The bound device's birth certificate, as verified at boot (clients re-verify it; H1). */
	get certificate() {
		return this.cert;
	}
	/** Why the last boot was refused, if it was (finding H5). */
	get refusal() {
		return this.refused;
	}
	/** Gate every accredited operation. Throws HaltError unless CLEAN, unrefused and device-fresh. */
	assertClean() {
		const g = this.gate();
		if (g.kind !== "clean") throw new HaltError(g.reason);
	}
	/**
	* The gate as a closed union (assertClean() throws its reason). A stale latch read or a
	* heartbeat still waiting for its answer closes the gate as "checking", not as a latch: the
	* check either proves the device again or, past its window, latches DIRTY itself.
	*/
	gate() {
		if (this.refused) return {
			kind: "refused",
			reason: `hardware root boot was refused: ${this.refused}`
		};
		if (this.state.status === "DIRTY") return {
			kind: "dirty",
			reason: `hardware root DIRTY: ${this.state.dirty?.reason} -- two-factor recovery on the device required`
		};
		if (this.state.status !== "CLEAN") return {
			kind: "unbound",
			reason: `hardware root not bound (${this.state.status})`
		};
		if (this.session && this.heartbeatStarted && !this.timer) return {
			kind: "halted",
			reason: "hardware root: the device heartbeat is not running"
		};
		const now = performance.now();
		const lag = Math.min(Math.round(this.lagMs), MAX_LAG_ALLOWANCE_MS);
		const allowance = lag > 0 ? `, ${lag} ms of it allowed for this host's scheduling delay` : "";
		if (this.session && this.checking && now - this.checkStartedAt > this.answerBudgetMs + lag) return {
			kind: "checking",
			reason: `hardware root: checking the device -- its heartbeat has been unanswered for ${Math.round(now - this.checkStartedAt)} ms (limit ${this.answerBudgetMs + lag} ms${allowance})`
		};
		if (this.session && now - this.deviceCheckedAt > this.deviceStaleMs + lag) return {
			kind: "checking",
			reason: `hardware root: checking the device -- its latch was last verified ${Math.round(now - this.deviceCheckedAt)} ms ago (limit ${this.deviceStaleMs + lag} ms${allowance})`
		};
		return { kind: "clean" };
	}
	/** Bind at boot. Refuses unless the DEVICE says clean; opens the device's host session. */
	async boot(dev) {
		try {
			const bound = await this.bootInner(dev);
			this.refused = null;
			return bound;
		} catch (err) {
			this.refused = err instanceof Error ? err instanceof HaltError ? err.reason : err.message : String(err);
			this.log({
				kind: "refused-boot",
				detail: this.refused.slice(0, 300)
			});
			this.trySave();
			throw err instanceof HaltError ? err : new HaltError(this.refused);
		}
	}
	async bootInner(dev) {
		const id = await dev.getIdentity();
		const st = await dev.getStatus();
		if (!BINDABLE_STATES.has(st.state)) throw new HaltError(`device is ${stateName(st.state)} at boot; it may bind only in PROVISION, READY or ATTESTED`);
		const cert = await dev.getCert();
		const parsedCert = cert ? verifyCert(cert, id.uid, id.pubkeyRaw, this.rootPubkey) : null;
		if (!parsedCert) throw new HaltError("device not GENUINE -- no valid manufacturer certificate for this key (uncertified, counterfeit, or zeroized)");
		this.cert = Buffer.from(cert);
		const serial = (parsedCert.sku === "pro" ? "ECPRO-" : "ENCLW-") + id.uid.toString("hex").toUpperCase();
		if (!dev.request) throw new HaltError("device latch unsupported: update firmware (this driver offers no frame access)");
		const ldev = dev;
		let latch;
		try {
			latch = await readDeviceLatch(ldev, id.pubkeyRaw, id.uid);
		} catch (err) {
			if (err instanceof DeviceLatchError && err.code === "unsupported") throw new HaltError(`device latch unsupported: update firmware (enclaweder ${serial})`);
			throw new HaltError(`device latch unreadable: ${err.message}`);
		}
		this.mirrorDevice(latch);
		await this.warnOnFailures(ldev, id.pubkeyRaw, id.uid, serial);
		if (this.state.status === "DIRTY" && latch.state === "CLEAR") {
			await haltDeviceAnonymous(ldev, HOST_HALT_CODE.HOST_MIRROR).catch(() => void 0);
			this.log({
				kind: "pushed-to-device",
				detail: this.state.dirty?.reason,
				serial
			});
			this.trySave();
			throw new HaltError(`refusing to boot: hardware root was left DIRTY (${this.state.dirty?.reason}); the halt is now held by enclaweder ${serial} -- two-factor recovery required`);
		}
		if (latch.state === "SET") {
			this.adoptDeviceHalt(latch, serial);
			throw new HaltError(`refusing to boot: enclaweder ${serial} holds a DIRTY latch (${latch.reasonText}) -- two-factor recovery on the device required`);
		}
		const nonce = randomBytes(32);
		const chal = await dev.challenge(nonce);
		if (!verifyChallenge(id.pubkeyRaw, nonce, chal.uid, chal.sig)) throw new HaltError("boot challenge failed");
		let session;
		try {
			session = await LatchSession.open(ldev, id.pubkeyRaw);
		} catch (err) {
			if (err instanceof DeviceLatchError && err.code === "busy") throw new HaltError(`another process holds enclaweder ${serial}'s host session; one owner per device (its lease ends ${err.waitMs ?? "?"} ms after its last renewal, and if it does not close cleanly the device latches DIRTY)`);
			throw new HaltError(`could not open the device host session: ${err.message}`);
		}
		this.session = session;
		this.sessionDev = dev;
		this.deviceCheckedAt = performance.now();
		const prev = this.state;
		this.state = {
			status: "CLEAN",
			bound: {
				serial,
				pubkey: id.pubkeyRaw.toString("hex"),
				uid: id.uid.toString("hex"),
				sku: parsedCert.sku
			},
			boundAt: Date.now(),
			lastGoodAt: Date.now(),
			dirty: null,
			sessionOpen: true,
			recoveries: prev.recoveries ?? [],
			history: prev.history ?? [],
			device: prev.device ?? null,
			failureTotalAtLastClean: prev.failureTotalAtLastClean
		};
		this.log({
			kind: "bound",
			serial,
			deviceSeq: String(session.sid)
		});
		this.mirrorDevice(latch);
		this.trySave();
		session.startKeepalive(LATCH_KEEPALIVE_INTERVAL_MS, (err) => this.markDirty(`device host session lost: ${err.message}`));
		return this.bound;
	}
	async warnOnFailures(dev, pub, uid, serial) {
		try {
			const f = await readFailLog(dev, pub, uid);
			this.lastFailureTotal = f.total;
			const since = f.total - BigInt(this.state.failureTotalAtLastClean ?? "0");
			if (since >= BigInt(3)) console.error(`[enclawed] WARNING: enclaweder ${serial} logged ${since} failed authentication attempt(s) since the last clean session (device total ${f.total}). Inspect: enclawed hardware-root status`);
		} catch {}
	}
	mirrorDevice(l) {
		this.state.device = {
			state: l.state,
			reason: l.reasonText,
			seq: String(l.seq),
			checkedAt: Date.now()
		};
	}
	/** The device says DIRTY: mirror it here (cache + audit), never the other way round. */
	adoptDeviceHalt(l, serial) {
		if (!(this.state.status === "DIRTY" && this.state.dirty?.source === "device")) {
			this.state.status = "DIRTY";
			this.state.dirty = {
				reason: `device latch: ${l.reasonText}`,
				at: Date.now(),
				lastGoodAt: this.state.lastGoodAt ?? 0,
				source: "device"
			};
			this.log({
				kind: "device-latch-set",
				detail: l.reasonText,
				serial,
				deviceSeq: String(l.setSeq)
			});
		}
		this.mirrorDevice(l);
		this.trySave();
	}
	/**
	* End the hardware-accredited session deliberately: the authenticated clean close is what
	* disarms the device. Only the guard that opened a session closes it, and only that writes
	* sessionOpen = false (finding H4): a refused recovery or a per-call process never does.
	*/
	closeSession() {
		this.stopHeartbeat();
		const s = this.session;
		if (!s) return;
		this.session = null;
		s.closeSync();
		if (this.lastFailureTotal !== null) this.state.failureTotalAtLastClean = String(this.lastFailureTotal);
		if (this.state.sessionOpen !== false) {
			this.state.sessionOpen = false;
			this.log({
				kind: "session-closed",
				serial: this.state.bound?.serial
			});
			this.trySave();
		}
	}
	/** As closeSession(), awaiting the device's acknowledgement (graceful exit paths). */
	async closeSessionAsync() {
		this.stopHeartbeat();
		const s = this.session;
		if (!s) return;
		this.session = null;
		try {
			await s.close();
		} catch {
			s.closeSync();
		}
		if (this.lastFailureTotal !== null) this.state.failureTotalAtLastClean = String(this.lastFailureTotal);
		if (this.state.sessionOpen !== false) {
			this.state.sessionOpen = false;
			this.log({
				kind: "session-closed",
				serial: this.state.bound?.serial
			});
			this.trySave();
		}
	}
	/** A journal checkpoint signed under this guard's device host session (finding H2). */
	async checkpoint(head32) {
		if (!this.session || this.state.status !== "CLEAN") throw new HaltError("no clean device host session to checkpoint under");
		return this.session.checkpoint(head32);
	}
	/**
	* One liveness check. Never rejects (finding H7). A definite answer that is not CLEAN latches
	* DIRTY at once; NO answer is made again within the fixed window (see CHECK_ATTEMPTS), and
	* latches DIRTY only when the window runs out.
	*/
	async check(dev) {
		if (this.state.status === "DIRTY") return {
			ok: false,
			reason: this.state.dirty?.reason
		};
		const fail = (reason) => {
			this.markDirty(reason);
			return {
				ok: false,
				reason
			};
		};
		const epoch = this.heartbeatEpoch;
		const started = performance.now();
		const elapsed = () => Math.round(performance.now() - started);
		const stoodDown = {
			ok: false,
			reason: "the heartbeat was stopped while checking"
		};
		const unanswered = (reason) => {
			if (this.unansweredSince === null) {
				this.unansweredSince = performance.now();
				this.log({
					kind: "check-unanswered",
					detail: reason.slice(0, 300),
					serial: this.state.bound?.serial
				});
				this.trySave();
			}
			return {
				ok: false,
				reason,
				unanswered: true
			};
		};
		try {
			for (let attempt = 1;; attempt++) {
				const step = await this.checkOnce(dev);
				if (this.state.status === "DIRTY") return {
					ok: false,
					reason: this.state.dirty?.reason
				};
				if (step.kind === "ok") {
					this.deviceCheckedAt = performance.now();
					this.absentSince = null;
					if (this.unansweredSince !== null) {
						this.log({
							kind: "check-answered",
							detail: `answered again after ${Math.round(performance.now() - this.unansweredSince)} ms unanswered`,
							serial: this.state.bound?.serial
						});
						this.unansweredSince = null;
					}
					this.state.lastGoodAt = Date.now();
					this.mirrorDevice(step.latch);
					this.trySave();
					return { ok: true };
				}
				if (step.kind === "device-halt") {
					this.adoptDeviceHalt(step.latch, this.state.bound?.serial ?? "");
					this.stopHeartbeat();
					this.session = null;
					this.onHaltSafe(`device latch: ${step.latch.reasonText}`);
					return {
						ok: false,
						reason: `device latch: ${step.latch.reasonText}`
					};
				}
				if (step.kind === "definite") return fail(step.reason);
				if (epoch !== this.heartbeatEpoch) return stoodDown;
				if (step.code === "gone" && dev.reconnect) {
					const found = await this.findAgain(dev, started, epoch);
					if (found === "stopped") return stoodDown;
					if (found.kind === "different") return fail(`a different device answered in place of the bound enclaweder (on ${found.path}) -- device swapped`);
					if (found.kind === "absent") {
						this.absentSince ??= started;
						const gone = Math.round(performance.now() - this.absentSince);
						if (gone >= DEVICE_ABSENT_MS) return fail(`enclaweder disconnected: not found again within ${gone} ms`);
						return unanswered(`enclaweder not found (gone ${gone} ms; removed after ${DEVICE_ABSENT_MS} ms)`);
					}
					this.absentSince = null;
					if (performance.now() - started < CHECK_WINDOW_MS) continue;
					return unanswered(`${step.reason}: reopened, not proven again yet (${elapsed()} ms)`);
				}
				if (attempt >= CHECK_ATTEMPTS || performance.now() - started >= CHECK_WINDOW_MS) return unanswered(`${step.reason} (asked again; no answer within ${elapsed()} ms)`);
				await pause(CHECK_PAUSE_MS);
				if (epoch !== this.heartbeatEpoch) return stoodDown;
			}
		} catch (err) {
			return fail(`guard check error: ${err.message}`);
		}
	}
	/** Reopen a node that went away, polling within the check's window. */
	async findAgain(dev, started, epoch) {
		for (;;) {
			let found;
			try {
				found = await dev.reconnect();
			} catch {
				found = { kind: "absent" };
			}
			if (found.kind !== "absent" || performance.now() - started >= CHECK_WINDOW_MS) return found;
			await pause(REOPEN_POLL_MS);
			if (epoch !== this.heartbeatEpoch) return "stopped";
		}
	}
	/** One pass: identity, status, and the device's signed latch over a fresh nonce. */
	async checkOnce(dev) {
		const noAnswer = (err, reason) => {
			const code = transientDeviceError(err);
			return code ? {
				kind: "transient",
				code,
				reason
			} : null;
		};
		let id;
		try {
			id = await dev.getIdentity();
		} catch (err) {
			return noAnswer(err, "enclaweder disconnected (no response)") ?? {
				kind: "definite",
				reason: `enclaweder identity check failed: ${err.message}`
			};
		}
		if (id.pubkeyRaw.toString("hex") !== this.state.bound?.pubkey) return {
			kind: "definite",
			reason: "device key changed -- zeroized/re-minted or device swapped"
		};
		if (this.state.bound?.uid && id.uid.toString("hex") !== this.state.bound.uid) return {
			kind: "definite",
			reason: "device uid changed -- device swapped"
		};
		let st;
		try {
			st = await dev.getStatus();
		} catch (err) {
			return noAnswer(err, "enclaweder unresponsive") ?? {
				kind: "definite",
				reason: `enclaweder status check failed: ${err.message}`
			};
		}
		if (!BINDABLE_STATES.has(st.state)) return {
			kind: "definite",
			reason: `enclaweder reported ${stateName(st.state)}`
		};
		if (!dev.request) return {
			kind: "definite",
			reason: "device latch unsupported"
		};
		let latch;
		try {
			latch = await readDeviceLatch(dev, id.pubkeyRaw, id.uid);
		} catch (err) {
			const reason = `device latch check failed: ${err.message}`;
			return noAnswer(err, reason) ?? {
				kind: "definite",
				reason
			};
		}
		return latch.state === "SET" ? {
			kind: "device-halt",
			latch
		} : {
			kind: "ok",
			latch
		};
	}
	onHaltSafe(reason) {
		try {
			this.onHalt(reason);
		} catch {}
	}
	/**
	* Latch this unit because another unit of the same host latched (a fleet: "if one gets dirty,
	* all get dirty"): DIRTY here, recorded with the originating unit and its reason, and the halt
	* sent to this device under its session (else the set-only halt). Positive evidence on one
	* unit only: a unit that merely went unanswered never reaches here.
	*/
	latchForPeer(peerSerial, peerReason) {
		this.markDirty(`fleet: enclaweder ${peerSerial} latched (${peerReason})`.slice(0, 500));
	}
	markDirty(reason) {
		if (this.state.status === "DIRTY") return;
		this.state.status = "DIRTY";
		this.state.dirty = {
			reason,
			at: Date.now(),
			lastGoodAt: this.state.lastGoodAt ?? 0,
			source: "host"
		};
		this.log({
			kind: "halt",
			detail: reason,
			serial: this.state.bound?.serial
		});
		this.stopHeartbeat();
		this.onHaltSafe(reason);
		const s = this.session;
		const d = this.sessionDev;
		this.session = null;
		if (s) s.halt(HOST_HALT_CODE.GUARD_CHECK_FAILED).catch(() => d?.request ? haltDeviceAnonymous(d, HOST_HALT_CODE.GUARD_CHECK_FAILED).catch(() => void 0) : void 0);
		this.trySave();
	}
	startHeartbeat(dev, { intervalMs = 1e3 } = {}) {
		this.stopHeartbeat();
		this.deviceStaleMs = Math.min(this.deviceStaleMs, 2 * intervalMs + this.answerBudgetMs);
		this.heartbeatStarted = true;
		const epoch = this.heartbeatEpoch;
		let lastTick = performance.now();
		this.lagMs = 0;
		this.timer = setInterval(() => {
			const tick = performance.now();
			this.lagMs = Math.max(tick - lastTick - intervalMs, this.lagMs / 2, 0);
			lastTick = tick;
			if (this.checking) return;
			this.checking = true;
			this.checkStartedAt = performance.now();
			this.check(dev).then((r) => {
				if (!r.ok && !r.unanswered && epoch === this.heartbeatEpoch) this.stopHeartbeat();
			}).finally(() => {
				this.checking = false;
			});
		}, intervalMs);
		if (this.timer.unref) this.timer.unref();
	}
	stopHeartbeat() {
		this.heartbeatEpoch++;
		if (this.timer) {
			clearInterval(this.timer);
			this.timer = null;
		}
	}
	/**
	* Recovery. The DEVICE clears its latch, verifying the factors itself; this only relays them,
	* then accepts the outcome when a fresh signed LATCH_GET says CLEAR. There is no boolean
	* "confirmed" authority: a process of this user cannot clear anything by calling this.
	*/
	async recover(dev, auth = {}) {
		if (!auth || !("kind" in auth)) throw new HaltError("recovery: a 'humanConfirmed' flag is no longer an authority. The Enclaweder clears its own latch only with two factors it verifies (an authenticator code or security key AND a one-time recovery code) or with the operator quorum: run `enclawed hardware-root recover`");
		const id = await dev.getIdentity().catch(() => null);
		if (!id) throw new HaltError("recovery: no device present");
		const bound = this.state.bound;
		const keyChanged = !!bound?.pubkey && id.pubkeyRaw.toString("hex") !== bound.pubkey;
		if (keyChanged && (!bound?.uid || id.uid.toString("hex") !== bound.uid)) throw new HaltError("recovery: present device is NOT the bound root of trust");
		const cert = await dev.getCert();
		const parsedCert = cert ? verifyCert(cert, id.uid, id.pubkeyRaw, this.rootPubkey) : null;
		if (!parsedCert) throw new HaltError("recovery: present device is not GENUINE");
		if (keyChanged && bound?.sku && parsedCert.sku !== bound.sku) throw new HaltError("recovery: present device is NOT the bound root of trust (different SKU)");
		if (!dev.request) throw new HaltError("recovery: device latch unsupported: update firmware");
		const ldev = dev;
		const serial = (parsedCert.sku === "pro" ? "ECPRO-" : "ENCLW-") + id.uid.toString("hex").toUpperCase();
		let latch = await readDeviceLatch(ldev, id.pubkeyRaw, id.uid);
		if (latch.state === "CLEAR" && this.state.status !== "DIRTY") throw new Error("not DIRTY");
		if (latch.state === "CLEAR") {
			await haltDeviceAnonymous(ldev, HOST_HALT_CODE.HOST_MIRROR);
			this.log({
				kind: "pushed-to-device",
				detail: this.state.dirty?.reason,
				serial
			});
			latch = await readDeviceLatch(ldev, id.pubkeyRaw, id.uid);
		}
		const cleared = this.state.dirty ?? null;
		let via;
		try {
			if (auth.kind === "two-factor") {
				via = "two-factor";
				const r = await clearByTwoFactors(ldev, auth.recoveryCode, auth.factorA);
				const seen = this.state.recoveryCodes?.epoch === latch.codeEpoch ? this.state.recoveryCodes : {
					epoch: latch.codeEpoch,
					count: null,
					used: []
				};
				this.state.recoveryCodes = {
					...seen,
					used: [...new Set([...seen.used, r.codeIndex + 1])].toSorted((a, b) => a - b)
				};
			} else {
				via = "operator-quorum";
				await clearByOperatorQuorum(ldev, id.pubkeyRaw, id.uid, auth.signers);
			}
		} catch (err) {
			this.log({
				kind: "halt",
				detail: `recovery refused by the device: ${err.message}`.slice(0, 300),
				serial
			});
			this.trySave();
			await recordHostAuthFailure({
				op: auth.kind === "two-factor" ? "latch-clear-two-factor" : "latch-clear-operator",
				reason: err instanceof DeviceLatchError ? err.code : "error",
				serial
			});
			await reconcileDeviceFailures(ldev, id.pubkeyRaw, id.uid, this.statePath, serial, 1).catch(() => void 0);
			throw new HaltError(`recovery refused by the device: ${err.message}`);
		} finally {
			if (auth.kind === "two-factor") auth.recoveryCode.fill(0);
		}
		const after = await readDeviceLatch(ldev, id.pubkeyRaw, id.uid);
		if (after.state !== "CLEAR") throw new HaltError("recovery: the device still reports its latch SET");
		if (keyChanged) {
			this.log({
				kind: "rebound",
				serial,
				deviceSeq: String(after.seq),
				detail: `re-provisioned unit adopted after ${via} recovery: key ${bound?.pubkey?.slice(0, 16)}... -> ${id.pubkeyRaw.toString("hex").slice(0, 16)}...`
			});
			this.state.bound = {
				serial,
				pubkey: id.pubkeyRaw.toString("hex"),
				uid: id.uid.toString("hex"),
				sku: parsedCert.sku
			};
			this.state.boundAt = Date.now();
		}
		this.state.status = "CLEAN";
		this.state.dirty = null;
		this.state.lastGoodAt = Date.now();
		this.state.sessionOpen = false;
		this.state.recoveries = (this.state.recoveries ?? []).concat([{
			at: Date.now(),
			cleared,
			via,
			deviceSeq: String(after.seq)
		}]);
		this.log({
			kind: "recovered",
			via,
			serial,
			deviceSeq: String(after.seq),
			detail: cleared?.reason
		});
		this.mirrorDevice(after);
		this.saveState();
		return true;
	}
};
//#endregion
//#region src/enclawed/hardware-root/recovery-code.ts
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CHECK = ALPHABET + "*~$=U";
function toBig(b) {
	return BigInt(`0x${b.toString("hex") || "0"}`);
}
/** Render 16 bytes as the printed form (used by tests and the provisioning reference). */
function formatRecoveryCode(bytes) {
	if (bytes.length !== 16) throw new Error("a recovery code is 16 bytes");
	let v = toBig(bytes);
	const out = [];
	for (let i = 0; i < 26; i++) {
		out.unshift(ALPHABET[Number(v & 31n)]);
		v >>= 5n;
	}
	const check = CHECK[Number(toBig(bytes) % 37n)];
	const body = out.join("");
	return `${body.slice(0, 5)}-${body.slice(5, 10)}-${body.slice(10, 15)}-${body.slice(15, 20)}-${body.slice(20, 25)}-${body.slice(25)}-${check}`;
}
/** Parse what a person typed. Never throws; the closed `code` says what was wrong. */
function parseRecoveryCode(typed) {
	const s = typed.toUpperCase().replace(/[\s-]/g, "").replace(/[IL]/g, "1").replace(/O/g, "0");
	if (s.length !== 27) return {
		ok: false,
		code: "length"
	};
	let v = 0n;
	for (const ch of s.slice(0, 26)) {
		const d = ALPHABET.indexOf(ch);
		if (d < 0) return {
			ok: false,
			code: "character"
		};
		v = v << 5n | BigInt(d);
	}
	if (v >> 128n) return {
		ok: false,
		code: "range"
	};
	const ck = CHECK.indexOf(s[26]);
	if (ck < 0 || BigInt(ck) !== v % 37n) return {
		ok: false,
		code: "check"
	};
	return {
		ok: true,
		bytes: Buffer.from(v.toString(16).padStart(32, "0"), "hex")
	};
}
/** A TOTP code as typed (6 digits, spaces allowed). */
function parseTotp(typed) {
	const s = typed.replace(/\s/g, "");
	return /^\d{6}$/.test(s) ? Number(s) : null;
}
//#endregion
export { latchGetRaw as A, verifyRootMembers as C, FIDO_RP_ID as D, DeviceLatchError as E, readFailLog as F, recoveryCodeSetDigest as I, recoveryCodeVerifiers as L, operatorChallenge as M, readCustody as N, LT as O, readDeviceLatch as P, reissueRecoveryCodes as R, verifyRootAttestation as S, queueJournalPath as T, claimOwnership as _, HardwareRootGuard as a, schedulerFor as b, setForensicAuditSink as c, RootAttestError as d, RootHaltError as f, brokerSocketPath as g, brokerPathError as h, HaltError as i, operatorAuthMessage as j, fidoChallenge as k, setForensicContext as l, brokerDisabled as m, parseRecoveryCode as n, recordHostAuthFailure as o, attestDigest as p, parseTotp as r, captureAndRecordTamper as s, formatRecoveryCode as t, verifyForensicLog as u, connectRoot as v, QueueJournal as w, serveRoot as x, ownerAnswers as y };
