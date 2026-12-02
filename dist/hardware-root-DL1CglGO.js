import { D as pinnedPathRefusal, E as verifyChallenge, T as verifyCert, _ as findAllEnclaweders, a as ANCHOR_OPEN_TIMEOUT_MS, l as AnchorSession, m as Enclaweder, y as rawEd25519ToPem } from "./enclaweder-hid-B_ZViqzj.js";
import { a as noteActivation, c as proveCommandSet05, l as spendActivation, r as bindingNames, s as peekActivation, t as CS05 } from "./activation-CjSFhqw4.js";
import { t as CLOCK_DISAGREES_TEXT } from "./clock-disagrees-text-B9EMsSXG.js";
import { n as checkVerdictAnswer, t as TOTP_PURPOSE } from "./totp-verify-Dcx-evp7.js";
import { n as hardwareRootMode } from "./root-mode-Clzyc9YG.js";
import { n as raiseForDeviceWork } from "./process-priority-ClWX0if1.js";
import { A as latchGetRaw, E as DeviceLatchError, F as readFailLog, N as readCustody, P as readDeviceLatch, T as queueJournalPath, _ as claimOwnership, a as HardwareRootGuard, b as schedulerFor, d as RootAttestError, f as RootHaltError, g as brokerSocketPath, h as brokerPathError, i as HaltError, m as brokerDisabled, p as attestDigest, s as captureAndRecordTamper, v as connectRoot, w as QueueJournal, x as serveRoot, y as ownerAnswers } from "./recovery-code-B80W-BAe.js";
import fs, { readFileSync, readdirSync } from "node:fs";
import path, { dirname, join } from "node:path";
import { createHash, createHmac, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, timingSafeEqual, verify } from "node:crypto";
//#region src/enclawed/hardware-root/latches.ts
/** The file name of one device's latch when several devices are bound. */
function memberLatchName(uid) {
	return `.enclawed-hw-root.${uid.toLowerCase()}.state`;
}
const MEMBER = /^\.enclawed-hw-root\.[0-9a-f]{24}\.state$/;
const LEGACY = /^\.enclawed-hw-root\.\d+\.state$/;
/**
* One latch file. Absent means nothing was latched there. ANYTHING else that stops it being read
* -- a directory, a permission error, a truncated or corrupt file -- reads as DIRTY (finding H7):
* breaking the file must never be a way to make the host look clean. (The device holds the
* authoritative latch; these files are only its cache.)
*/
function read(p) {
	let text;
	try {
		text = readFileSync(p, "utf8");
	} catch (err) {
		if (err.code === "ENOENT") return null;
		return {
			path: p,
			status: "DIRTY",
			dirty: { reason: `latch file unreadable (${err.code ?? "error"})` }
		};
	}
	try {
		const v = JSON.parse(text);
		if (!v || typeof v !== "object" || ![
			"UNBOUND",
			"CLEAN",
			"DIRTY"
		].includes(v.status)) throw new Error("no status");
		return {
			...v,
			path: p
		};
	} catch {
		return {
			path: p,
			status: "DIRTY",
			dirty: { reason: "latch file corrupt" }
		};
	}
}
function matching(dir, re) {
	try {
		return readdirSync(dir).filter((n) => re.test(n)).toSorted().map((n) => path.join(dir, n));
	} catch {
		return [];
	}
}
/**
* Every latch on this host: the single-device one at `statePath`, each
* device's own beside it, and any an earlier version left in `legacyDir`.
*/
function hostLatches(statePath, legacyDir) {
	const paths = new Set([statePath, ...matching(path.dirname(statePath), MEMBER)]);
	if (legacyDir) for (const p of matching(legacyDir, LEGACY)) paths.add(p);
	return [...paths].map(read).filter((l) => l !== null);
}
/** The first latch left DIRTY, or null. */
function dirtyLatch(latches) {
	return latches.find((l) => l.status === "DIRTY") ?? null;
}
//#endregion
//#region src/enclawed/hardware-root/fleet.ts
const SERIAL_PREFIX = {
	base: "ENCLW-",
	pro: "ECPRO-"
};
/** Full product names, keyed by the AUTHENTICATED model in the birth certificate. */
const SKU_NAME = {
	base: "Enclaweder Base",
	pro: "Enclaweder Pro"
};
/** The product name for a SKU, so single-device callers render it identically. */
function skuDisplayName(sku) {
	return SKU_NAME[sku];
}
/** Refuse to start a fleet that cannot hold its own file descriptors. */
function assertDescriptorBudget(count) {
	let limit = 0;
	try {
		const m = /Max open files\s+(\d+)/.exec(fs.readFileSync("/proc/self/limits", "utf8"));
		if (m) limit = Number(m[1]);
	} catch {}
	if (!limit) return;
	const headroom = 64;
	if (count + headroom > limit) throw new HaltError(`hardware root fleet: ${count} devices need more file descriptors than this process has (soft limit ${limit}). Raise it (ulimit -n ${count + headroom * 4}) before binding.`);
}
var HardwareRootFleet = class HardwareRootFleet {
	constructor(onHalt) {
		this.slots = [];
		this.pending = [];
		this.pendingHead = 0;
		this.idle = [];
		this.notClean = 0;
		this.halted = null;
		this.onHalt = onHalt;
	}
	/**
	* Detect, verify and bind every connected enclaweder. Each member is verified independently and
	* against ITS OWN trust domain, so a base unit and a Pro unit both bind, each proving genuineness
	* to the root that actually signed it. A member that fails to verify is fatal: booting a fleet
	* while ignoring a device that claims to be an enclaweder but cannot prove it is precisely the
	* situation the guard exists to refuse.
	*/
	static async boot(opts = {}) {
		const paths = opts.paths ?? findAllEnclaweders();
		const minMembers = opts.minMembers ?? 1;
		const fleet = new HardwareRootFleet(opts.onHalt ?? (() => {}));
		if (paths.length < minMembers) throw new HaltError(`hardware root fleet: ${paths.length} device(s) detected, ${minMembers} required`);
		const stateDir = opts.stateDir ?? process.env.HOME ?? "/var/lib/enclawed";
		const open = opts.openDevice ?? ((p) => new Enclaweder(p));
		assertDescriptorBudget(paths.length);
		const width = Math.max(1, Math.min(opts.bootConcurrency ?? 32, paths.length));
		const built = Array.from({ length: paths.length });
		let nextIndex = 0;
		const bindOne = async (i) => {
			const path = paths[i];
			const dev = open(path);
			const id = await dev.getIdentity();
			const guard = new HardwareRootGuard({
				statePath: join(stateDir, memberLatchName(id.uid.toString("hex"))),
				rootPubkey: opts.rootPubkey,
				onHalt: (r) => fleet.memberHalted(i, r)
			});
			const bound = await guard.boot(dev);
			const cert = await dev.getCert();
			const sku = (cert ? verifyCertSku(cert, id.uid, id.pubkeyRaw, opts.rootPubkey) : null) ?? "base";
			const serial = SERIAL_PREFIX[sku] + Buffer.from(id.uid).toString("hex").toUpperCase();
			const view = {
				index: i,
				...cert ? { cert: Buffer.from(cert).toString("hex") } : {},
				path,
				serial,
				uid: bound.uid,
				pubkey: bound.pubkey,
				sku,
				skuName: SKU_NAME[sku],
				status: "CLEAN",
				attestReady: false,
				inFlight: 0,
				completed: 0
			};
			built[i] = {
				index: i,
				path,
				dev,
				guard,
				sku,
				serial,
				uid: bound.uid,
				pubkey: bound.pubkey,
				attestReady: false,
				inFlight: 0,
				completed: 0,
				queue: Promise.resolve(),
				view,
				idle: false,
				halted: false,
				hbTimer: null
			};
		};
		await Promise.all(Array.from({ length: width }, async () => {
			for (let i = nextIndex++; i < paths.length; i = nextIndex++) await bindOne(i);
		}));
		fleet.slots = built;
		if (new Set(fleet.slots.map((s) => s.uid)).size !== fleet.slots.length) throw new HaltError("hardware root fleet: the same device was bound twice");
		for (const slot of fleet.slots) {
			slot.idle = true;
			fleet.idle.push(slot);
		}
		return fleet;
	}
	memberHalted(index, reason) {
		const slot = this.slots.find((s) => s.index === index);
		if (slot && !slot.halted) {
			slot.halted = true;
			this.notClean++;
		}
		this.halted = this.halted ?? `member ${index}: ${reason}`;
		this.onHalt(reason, slot ? {
			...slot.view,
			status: slot.guard.status
		} : null);
		if (slot && !reason.startsWith("fleet: ")) {
			for (const other of this.slots) if (other !== slot && other.guard.status !== "DIRTY") other.guard.latchForPeer(slot.serial, reason);
		}
	}
	get size() {
		return this.slots.length;
	}
	/** Member 0's guard and device. The single-device API reuses these rather than opening a SECOND
	*  fd to the same hidraw node: two fds on one device means two interleaved request streams and
	*  two heartbeat timers, and the device rejects the interleaved frames. */
	get primary() {
		const s = this.slots[0];
		return s ? {
			guard: s.guard,
			dev: s.dev
		} : null;
	}
	/** Close the accredited session on every member. See closeHardwareRootSession(). */
	closeSession() {
		for (const s of this.slots) s.guard.closeSession();
	}
	/** As closeSession(), awaiting each device's acknowledgement of the clean close. */
	async closeSessionAsync() {
		await Promise.all(this.slots.map((s) => s.guard.closeSessionAsync().catch(() => void 0)));
	}
	/** CLEAN only while every member is CLEAN. */
	get status() {
		return this.halted || this.notClean > 0 ? "DIRTY" : "CLEAN";
	}
	/**
	* Snapshot of every member. Each slot owns ONE view object mutated in place, so this is a
	* shallow copy rather than N fresh allocations. It used to be called once per dispatched job,
	* making every job O(N) in allocations: at 4096 devices that alone cost 85 us of bookkeeping per
	* job and made the fleet, not the hardware, the ceiling. Nothing on the hot path calls it now.
	*/
	get members() {
		return this.slots.map((s) => {
			const v = s.view;
			v.status = s.guard.status;
			v.attestReady = s.attestReady;
			v.inFlight = s.inFlight;
			v.completed = s.completed;
			return { ...v };
		});
	}
	/** How many of each SKU are bound -- for the audit trail, not for trust decisions. */
	get composition() {
		const c = {
			base: 0,
			pro: 0
		};
		for (const s of this.slots) c[s.sku]++;
		return c;
	}
	/** Throws unless EVERY member is present and CLEAN. */
	assertClean() {
		if (this.halted) throw new HaltError(this.halted);
		if (this.notClean > 0) {
			const bad = this.slots.find((s) => s.guard.status !== "CLEAN");
			throw new HaltError(`hardware root fleet: member ${bad?.index} (${bad?.serial}) is ${bad?.guard.status}`);
		}
	}
	/**
	* Heartbeat every member, with start times STAGGERED across the interval: 4096 guards polling on
	* the same tick would put 4096 USB round trips into one moment and starve real work, while
	* spreading them keeps each device on its own cadence at a steady aggregate rate.
	*/
	startHeartbeat(opts = {}) {
		const interval = opts.intervalMs ?? 1e3;
		const n = this.slots.length || 1;
		this.slots.forEach((s, i) => {
			const delay = Math.floor(interval * i / n);
			s.hbTimer = setTimeout(() => {
				s.hbTimer = null;
				s.guard.startHeartbeat(s.dev, {
					...opts,
					intervalMs: interval
				});
			}, delay);
			s.hbTimer.unref?.();
		});
	}
	stopHeartbeat() {
		for (const s of this.slots) {
			if (s.hbTimer) {
				clearTimeout(s.hbTimer);
				s.hbTimer = null;
			}
			s.guard.stopHeartbeat();
		}
	}
	/**
	* Submit one job to the fleet. Devices PULL work as they go idle rather than the caller assigning
	* it up front, which is what makes a MIXED fleet actually faster: submit a batch and the Pro
	* members -- roughly 2x the signing rate of a base member -- simply take more of it. Measured on
	* a real base+Pro pair: 20 signatures split 14/6, 31.6 sig/s against 21.9 for the Pro alone.
	* Assigning by least-in-flight at submission time degenerates to round-robin, because when a
	* caller submits a batch nothing has completed yet and every device looks equally idle.
	*/
	async run(fn) {
		this.assertClean();
		if (this.slots.length === 0) throw new HaltError("hardware root fleet: no CLEAN member available");
		return new Promise((resolve, reject) => {
			this.pending.push({
				fn,
				resolve,
				reject
			});
			this.pump();
		});
	}
	/**
	* Hand queued work to idle devices. Both sides are O(1) per job: idle slots are popped off a
	* stack instead of rescanning all N, and the pending queue is consumed with a head index instead
	* of shift(). At 4096 members the scan-everything version cost 85 us per job; this is flat.
	*/
	pump() {
		while (this.idle.length > 0 && this.pendingHead < this.pending.length) {
			const slot = this.idle.pop();
			slot.idle = false;
			if (slot.guard.status !== "CLEAN") continue;
			const job = this.pending[this.pendingHead];
			this.pending[this.pendingHead++] = void 0;
			if (this.pendingHead > 1024 && this.pendingHead * 2 >= this.pending.length) {
				this.pending = this.pending.slice(this.pendingHead);
				this.pendingHead = 0;
			}
			this.enqueue(slot, job.fn).then(job.resolve, job.reject).finally(() => {
				this.markIdle(slot);
				this.pump();
			});
		}
	}
	markIdle(slot) {
		if (!slot.idle && slot.inFlight === 0 && slot.guard.status === "CLEAN") {
			slot.idle = true;
			this.idle.push(slot);
		}
	}
	enqueue(slot, fn) {
		slot.inFlight++;
		const member = slot.view;
		member.inFlight = slot.inFlight;
		member.completed = slot.completed;
		member.status = slot.guard.status;
		const next = slot.queue.then(() => fn(slot.dev, member), () => fn(slot.dev, member));
		slot.queue = next.then(() => {
			slot.inFlight--;
			slot.completed++;
		}, () => {
			slot.inFlight--;
			slot.completed++;
		});
		return next;
	}
	/**
	* Run one job on a SPECIFIC member, still queued behind that device's other work. Needed for
	* per-device measurement and diagnostics: run() deliberately picks by load, so it cannot time a
	* single device. Throws if the member does not exist or is not CLEAN.
	*/
	async runOn(index, fn) {
		this.assertClean();
		const slot = this.slots.find((s) => s.index === index);
		if (!slot) throw new HaltError(`hardware root fleet: no member ${index}`);
		if (slot.guard.status !== "CLEAN") throw new HaltError(`hardware root fleet: member ${index} is ${slot.guard.status}`);
		return this.enqueue(slot, fn);
	}
	/** Run the same job on EVERY member, in parallel. Used for corroboration, not throughput. */
	async all(fn) {
		this.assertClean();
		return Promise.all(this.slots.map(async (s) => {
			const member = s.view;
			try {
				return {
					member,
					value: await this.enqueue(s, fn),
					error: null
				};
			} catch (e) {
				return {
					member,
					value: null,
					error: e
				};
			}
		}));
	}
	/**
	* Enrol every member on one measurement so the fleet can attest it.
	*
	* Returns the members that are attest-ready. A member whose enrolment is refused is NOT made
	* ready: it is already holding a genesis (immutable until power cycle) that we cannot read back,
	* and attesting a mismatched measurement would fail-secure ZEROIZE it. `adoptExisting` is the
	* caller asserting that an already-enrolled member holds THIS measurement -- an assertion only a
	* human who provisioned it can make, which is why it is never the default.
	*/
	async enrollAll(meas32, { adoptExisting = false } = {}) {
		const results = await this.all(async (dev, member) => attesting(dev, member).enroll(meas32));
		for (const r of results) {
			const slot = this.slots[r.member.index];
			slot.attestReady = r.value === 0 || adoptExisting && r.error === null;
		}
		return this.members.filter((m) => m.attestReady);
	}
	/** Attest on the least-loaded attest-ready member. */
	async attest(meas32, nonce32) {
		this.assertClean();
		const ready = this.slots.filter((s) => s.attestReady && s.guard.status === "CLEAN");
		if (ready.length === 0) throw new HaltError("hardware root fleet: no member is enrolled for this measurement -- call enrollAll() first. Attesting an unenrolled measurement would fail-secure zeroize the device.");
		ready.sort((a, b) => a.inFlight - b.inFlight || a.completed - b.completed);
		const slot = ready[0];
		return {
			member: slot.view,
			result: await this.enqueue(slot, (dev, member) => attesting(dev, member).attest(meas32, nonce32))
		};
	}
	close() {
		this.stopHeartbeat();
		for (const s of this.slots) try {
			s.dev.close();
		} catch {}
	}
};
/**
* Narrow a bound device to one that can enrol and attest.
*
* Not every device object reaching the fleet implements those: the wire
* opcodes for them are not in this tree, so the Enclaweder class does not.
* Without this check the first call lands as "dev.enroll is not a function"
* from inside a worker, naming neither the device nor the reason. Fail with
* both, through the same HaltError path as every other fleet refusal.
*/
function attesting(dev, member) {
	const d = dev;
	if (typeof d.enroll !== "function" || typeof d.attest !== "function") throw new HaltError(`hardware root fleet: member ${member.index} (${member.skuName} ${member.serial}) does not implement enroll/attest -- this build cannot enrol a measurement on it`);
	return dev;
}
/** Resolve a cert's SKU through the pinned domains; null if it does not verify. */
function verifyCertSku(cert, uid, pubkeyRaw, rootPubRaw) {
	return verifyCert(cert, uid, pubkeyRaw, rootPubRaw ?? null)?.sku ?? null;
}
//#endregion
//#region src/enclawed/hardware-root/device-factors.ts
const CS04 = {
	STREAM_ENTROPY: 9,
	FIDO_CHALLENGE: 39,
	TOTP_VERIFY: 45,
	FACTOR_TAKEOVER: 47,
	UNLOCK_GRANT: 48,
	UNLOCK_USE: 49,
	UNLOCK_GET: 50,
	UNLOCK_REVOKE: 51,
	IDLOG_GET: 52,
	SEAL_OPEN: 53,
	SEALED: 54
};
const ST = {
	OK: 0,
	BAD_ARG: 1,
	BAD_STATE: 2,
	NOT_ENROLLED: 3,
	AUTH: 5,
	ZEROIZED: 6,
	BUSY: 7,
	UNSUPPORTED: 8,
	LOCKED: 9,
	TIME: 10
};
const T$1 = (s) => Buffer.from(s, "latin1");
const X25519_SPKI = Buffer.from("302a300506032b656e032100", "hex");
function failureOf(status) {
	switch (status) {
		case ST.UNSUPPORTED: return "unsupported";
		case ST.BAD_ARG: return "malformed";
		case ST.NOT_ENROLLED: return "not-enrolled";
		case ST.LOCKED: return "locked";
		case ST.BUSY: return "backoff";
		case ST.AUTH: return "rejected";
		case ST.TIME: return "clock-disagrees";
		case ST.ZEROIZED: return "zeroized";
		default: return "device-error";
	}
}
const waitOf = (p) => (p[0] === ST.BUSY || p[0] === ST.AUTH || p[0] === ST.TIME) && p.length >= 5 ? p.readUInt32LE(1) : void 0;
const le16 = (v) => {
	const b = Buffer.alloc(2);
	b.writeUInt16LE(v);
	return b;
};
const le32 = (v) => {
	const b = Buffer.alloc(4);
	b.writeUInt32LE(v >>> 0);
	return b;
};
const le64$1 = (v) => {
	const b = Buffer.alloc(8);
	b.writeBigUInt64LE(BigInt(v));
	return b;
};
function verifyBy(pub, msg, sig) {
	try {
		return verify(null, msg, createPublicKey(rawEd25519ToPem(pub)), sig);
	} catch {
		return false;
	}
}
async function call(dev, type, payload, timeoutMs = 5e3) {
	return (await dev.request(type, 1, payload, timeoutMs))?.payload ?? Buffer.alloc(0);
}
/** Seconds since the epoch, this host's clock. */
const nowS = () => Math.floor(Date.now() / 1e3);
/** Opens a seal: a fresh X25519 exchange with the device, verified against its certified key. */
async function openSeal(relay, devicePubRaw, uid) {
	const eph = generateKeyPairSync("x25519");
	const pub = Buffer.from(eph.publicKey.export({
		format: "der",
		type: "spki"
	}).subarray(12));
	const cn = randomBytes(16);
	const p = await relay(CS04.SEAL_OPEN, Buffer.concat([pub, cn]));
	if (p.length === 0) throw new FactorError("SEAL_OPEN", "no-response");
	if (p[0] !== ST.OK) throw new FactorError("SEAL_OPEN", failureOf(p[0]));
	if (p.length !== 133) throw new FactorError("SEAL_OPEN", "bad-record");
	const id = p.readBigUInt64LE(1);
	const dp = Buffer.from(p.subarray(9, 41));
	const dn = p.subarray(41, 57);
	if (!p.subarray(57, 69).equals(uid) || !verifyBy(devicePubRaw, Buffer.concat([
		T$1("ECW-SEAL-OPEN-01"),
		uid,
		le64$1(id),
		pub,
		dp,
		cn,
		dn
	]), p.subarray(69, 133))) throw new FactorError("SEAL_OPEN", "bad-signature");
	let shared;
	try {
		shared = diffieHellman({
			privateKey: eph.privateKey,
			publicKey: createPublicKey({
				key: Buffer.concat([X25519_SPKI, dp]),
				format: "der",
				type: "spki"
			})
		});
	} catch {
		throw new FactorError("SEAL_OPEN", "bad-record");
	}
	const salt = Buffer.concat([cn, dn]);
	const tail = Buffer.concat([
		uid,
		le64$1(id),
		pub,
		dp
	]);
	const kEnc = Buffer.from(hkdfSync("sha3-256", shared, salt, Buffer.concat([T$1("ECW-SEAL-KENC-01"), tail]), 32));
	const kMac = Buffer.from(hkdfSync("sha3-256", shared, salt, Buffer.concat([T$1("ECW-SEAL-KMAC-01"), tail]), 32));
	shared.fill(0);
	return {
		id,
		uid: Buffer.from(uid),
		kEnc,
		kMac
	};
}
/** The sealed frame for `op` carrying `inner` (that operation's plaintext request). Wipes the seal's keys. */
function sealFrame(s, op, inner) {
	if (inner.length > 320) throw new Error("a sealed request carries at most 320 bytes");
	const ct = Buffer.from(inner);
	for (let off = 0, i = 0; off < ct.length; off += 32, i++) {
		const ks = createHmac("sha3-256", s.kEnc).update(Buffer.concat([T$1("ECW-SEAL-KSTR-01"), Buffer.from([i])])).digest();
		for (let j = 0; j < 32 && off + j < ct.length; j++) ct[off + j] ^= ks[j];
	}
	const tag = createHmac("sha3-256", s.kMac).update(Buffer.concat([
		T$1("ECW-SEAL-MACT-01"),
		s.uid,
		le64$1(s.id),
		Buffer.from([op]),
		le16(ct.length),
		ct
	])).digest();
	s.kEnc.fill(0);
	s.kMac.fill(0);
	return Buffer.concat([
		le64$1(s.id),
		Buffer.from([op]),
		le16(ct.length),
		ct,
		tag
	]);
}
/** Send one factor-carrying request (`inner` is wiped afterwards) and return the device's answer. */
async function factorRequest(t, devicePubRaw, uid, op, inner, timeoutMs = 15e3) {
	try {
		if (t.kind === "direct") return await call(t.dev, op, inner, timeoutMs);
		const s = await openSeal(t.relay, devicePubRaw, uid);
		const p = await t.relay(CS04.SEALED, sealFrame(s, op, inner));
		if (p.length === 1 && p[0] === ST.AUTH) throw new FactorError("SEALED", "seal-refused");
		return p;
	} finally {
		inner.fill(0);
	}
}
/** What a person reads for each refusal; the device operation stays on the error's `op` field. */
const FACTOR_ERROR_TEXT = {
	unsupported: "the device's firmware is too old for this: update the Enclaweder firmware",
	malformed: "the request was malformed",
	"no-session": "there is no session to take over: open one normally",
	"not-enrolled": "the authenticator or recovery codes are not set up on the device",
	locked: "the device is locked: its halt state is set, or recovery is locked after repeated failures",
	backoff: "too many recent attempts",
	rejected: "the device refused the code",
	"clock-disagrees": CLOCK_DISAGREES_TEXT,
	"no-grant": "there is no live unlock grant",
	mismatch: "the unlock does not match the live grant",
	zeroized: "the device was zeroized and must be recovered first",
	"bad-signature": "the device's answer did not verify under its certified key",
	"bad-record": "the device's answer was malformed",
	"seal-refused": "the device refused the sealed request (altered, replayed or expired)",
	"use-refused": "the device refused this unlock use: it does not match the live unlock (another job, project, launch kind, ticket or credential), or its sealed request did not verify; no use was spent",
	"sealed-required": "the device (or the hardware root's owner relaying for it) refused this request sealed, and with the hardware root required it is never relayed in the clear: update the Enclaweder firmware to command set 0.5 (firmware 0.3.3)",
	"no-response": "the device did not answer",
	"device-error": "the device could not complete the request"
};
var FactorError = class extends Error {
	constructor(op, code, waitMs = null) {
		super(`${FACTOR_ERROR_TEXT[code]}${waitMs ? `; try again in ${Math.ceil(waitMs / 1e3)} s` : ""}`);
		this.name = "FactorError";
		this.op = op;
		this.code = code;
		this.waitMs = waitMs;
	}
};
/** An authenticator-code verdict sealed to the device through a relay, checked as deviceTotpVerify does. */
async function sealedTotpVerdict(relay, devicePubRaw, uid, p) {
	if (typeof p.code !== "string" || !/^\d{6}$/.test(p.code)) return {
		ok: false,
		code: "malformed-code"
	};
	const purpose = Object.hasOwn(TOTP_PURPOSE, p.purpose) ? TOTP_PURPOSE[p.purpose] : void 0;
	if (purpose === void 0) return {
		ok: false,
		code: "unknown-purpose"
	};
	const nonce = p.nonce ?? randomBytes(32);
	const t = p.nowS ?? nowS();
	let ans;
	try {
		ans = await factorRequest({
			kind: "sealed",
			relay
		}, devicePubRaw, uid, CS04.TOTP_VERIFY, Buffer.concat([
			nonce,
			le32(Number(p.code)),
			le64$1(t),
			Buffer.from([purpose])
		]));
	} catch (err) {
		if (err instanceof FactorError) return {
			ok: false,
			code: err.code
		};
		throw err;
	}
	const r = checkVerdictAnswer(ans, {
		nonce,
		pubkeyRaw: devicePubRaw,
		uid,
		purpose,
		nowS: t
	});
	if (r.ok) return {
		ok: true,
		body: r.body,
		rawBody: r.rawBody,
		sig: r.sig,
		nonce
	};
	return {
		ok: false,
		code: r.code,
		...r.waitMs === void 0 ? {} : { waitMs: r.waitMs }
	};
}
/** A session obtained by a takeover: its id, and keepalive / close under its key. */
var TakenSession = class {
	#dev;
	#key;
	#ctr = 0n;
	constructor(channel, sid, counter, uid, key, dev) {
		this.channel = channel;
		this.sid = sid;
		this.counter = counter;
		this.uid = uid;
		this.#key = key;
		this.#dev = dev;
	}
	/** The next authenticated request body `sid | ctr | HMAC(K, tag | uid | sid | ctr)`. */
	authed(kind) {
		const tag = this.channel === "latch" ? kind === "keepalive" ? "ECW-LATCH-KAL-01" : "ECW-LATCH-CLS-01" : kind === "keepalive" ? "ECW-ANCHOR-KAL-1" : "ECW-ANCHOR-CLS-1";
		this.#ctr += 1n;
		const mac = createHmac("sha3-256", this.#key).update(Buffer.concat([
			T$1(tag),
			this.uid,
			le64$1(this.sid),
			le64$1(this.#ctr)
		])).digest();
		return Buffer.concat([
			le64$1(this.sid),
			le64$1(this.#ctr),
			mac
		]);
	}
	async keepalive() {
		await this.#send(this.channel === "latch" ? 31 : 27, "keepalive");
	}
	async close() {
		await this.#send(this.channel === "latch" ? 32 : 26, "close");
		this.#key.fill(0);
	}
	async #send(type, kind) {
		if (!this.#dev) throw new Error("this session was taken over through a relay: its owner sends keepalives");
		const p = await call(this.#dev, type, this.authed(kind));
		if (p[0] !== ST.OK) throw new FactorError(kind === "close" ? "CLOSE" : "KEEPALIVE", failureOf(p[0] ?? 255), waitOf(p) ?? null);
	}
};
/** The FIDO2 challenge for a takeover (purpose 2), and the registered credential id. */
async function takeoverFidoChallenge(dev) {
	const p = await call(dev, CS04.FIDO_CHALLENGE, Buffer.from([2]));
	if (p[0] !== ST.OK || p.length < 38) throw new FactorError("FIDO_CHALLENGE", p.length ? failureOf(p[0]) : "no-response");
	return {
		clientDataHash: Buffer.from(p.subarray(1, 33)),
		counter: p.readUInt32LE(33),
		credentialId: Buffer.from(p.subarray(38, 38 + p[37]))
	};
}
function factorTail(recoveryCode, f) {
	if (recoveryCode.length !== 16) throw new Error("a recovery code is 16 bytes");
	if (f.kind === "totp") return Buffer.concat([
		recoveryCode,
		Buffer.from([2]),
		le32(f.code),
		le64$1(Math.floor(f.hostTimeS))
	]);
	const ad = f.authenticatorData;
	if (ad.length < 37 || ad.length > 96 || f.signature.length !== 64) throw new Error("FIDO2 assertion malformed");
	return Buffer.concat([
		recoveryCode,
		Buffer.from([1, ad.length]),
		ad,
		f.signature
	]);
}
/**
* Takeover: end the live session on `channel` and open this host's in its place, authorised
* by both of the person's factors (the device's two-factor rules: one-time recovery code, failure
* counter, backoff, lockout). Never on a set latch, never while the two-factor path is locked, and
* never a latch clear. Throws FactorError with the device's refusal; a refused attempt that the
* device evaluated is counted on the device. `recoveryCode` is wiped.
*/
async function takeoverByFactors(t, devicePubRaw, uid, p) {
	const eph = generateKeyPairSync("x25519");
	const hostPub = Buffer.from(eph.publicKey.export({
		format: "der",
		type: "spki"
	}).subarray(12));
	const hostNonce = randomBytes(16);
	const ch = p.channel === "latch" ? 1 : 2;
	const inner = Buffer.concat([
		Buffer.from([ch]),
		hostPub,
		hostNonce,
		factorTail(p.recoveryCode, p.factor)
	]);
	p.recoveryCode.fill(0);
	const r = await factorRequest(t, devicePubRaw, uid, CS04.FACTOR_TAKEOVER, inner);
	if (r.length === 0) throw new FactorError("FACTOR_TAKEOVER", "no-response");
	if (r[0] !== ST.OK) throw new FactorError("FACTOR_TAKEOVER", r[0] === ST.BAD_STATE ? "no-session" : failureOf(r[0]), waitOf(r) ?? null);
	const isLatch = p.channel === "latch";
	if (r.length !== (isLatch ? 133 : 141)) throw new FactorError("FACTOR_TAKEOVER", "bad-record");
	const sid = r.readBigUInt64LE(1);
	const counter = isLatch ? 0n : r.readBigUInt64LE(9);
	const o = isLatch ? 9 : 17;
	const dp = Buffer.from(r.subarray(o, o + 32));
	const dn = Buffer.from(r.subarray(o + 32, o + 48));
	const ruid = r.subarray(o + 48, o + 60);
	const transcript = isLatch ? Buffer.concat([
		T$1("ECW-LATCH-OPN-01"),
		ruid,
		le64$1(sid),
		hostPub,
		dp,
		hostNonce,
		dn
	]) : Buffer.concat([
		T$1("ECW-ANCHOR-OPN-1"),
		ruid,
		le64$1(sid),
		le64$1(counter),
		hostPub,
		dp,
		hostNonce,
		dn
	]);
	if (!ruid.equals(uid) || !verifyBy(devicePubRaw, transcript, r.subarray(o + 60, o + 124))) throw new FactorError("FACTOR_TAKEOVER", "bad-signature");
	const shared = diffieHellman({
		privateKey: eph.privateKey,
		publicKey: createPublicKey({
			key: Buffer.concat([X25519_SPKI, dp]),
			format: "der",
			type: "spki"
		})
	});
	const key = Buffer.from(hkdfSync("sha3-256", shared, Buffer.concat([hostNonce, dn]), Buffer.concat([
		T$1(isLatch ? "ECW-LATCH-KDF-01" : "ECW-ANCHOR-KDF-1"),
		uid,
		le64$1(sid),
		hostPub,
		dp
	]), 32));
	shared.fill(0);
	return new TakenSession(p.channel, sid, counter, Buffer.from(uid), key, t.kind === "direct" ? t.dev : null);
}
const TAG_UNLOCK_GRANT = T$1("enclaweder.unlock-grant.v1");
const TAG_UNLOCK_USE = T$1("enclaweder.unlock-use.v1");
const TAG_UNLOCK_STATE = T$1("enclaweder.unlock-state.v1");
const UNLOCK_STATE = [
	"none",
	"active",
	"exhausted",
	"expired",
	"revoked",
	"reset"
];
const UNLOCK_WHY = [
	"",
	"host",
	"latch",
	"zeroize",
	"replaced"
];
function parseUnlockBody(b) {
	if (b.length !== 100 || b[0] !== 1) throw new FactorError("UNLOCK", "bad-record");
	return {
		state: UNLOCK_STATE[b[1]] ?? `state ${b[1]}`,
		why: UNLOCK_WHY[b[2]] ?? `why ${b[2]}`,
		kind: [
			"",
			"grant",
			"use",
			"state",
			"revoke"
		][b[3]] || `kind ${b[3]}`,
		uses: b.readUInt16LE(4),
		used: b.readUInt16LE(6),
		gid: b.readBigUInt64LE(8),
		boot: b.readBigUInt64LE(16),
		leaseMs: b.readUInt32LE(24),
		leaseLeftMs: b.readUInt32LE(28),
		grantHostTimeS: b.readBigUInt64LE(32),
		hostTimeS: b.readBigUInt64LE(40),
		step: b.readUInt32LE(48),
		useIndex: b.readUInt16LE(52),
		uid: Buffer.from(b.subarray(56, 68)),
		scope: Buffer.from(b.subarray(68, 100))
	};
}
function unlockAnswer(p, tag, nonce, pub, uid) {
	if (p.length !== 165) throw new FactorError("UNLOCK", "bad-record");
	const raw = p.subarray(1, 101);
	const sig = p.subarray(101, 165);
	if (!verifyBy(pub, Buffer.concat([
		tag,
		nonce,
		raw
	]), sig)) throw new FactorError("UNLOCK", "bad-signature");
	const body = parseUnlockBody(Buffer.from(raw));
	if (!body.uid.equals(uid)) throw new FactorError("UNLOCK", "bad-record");
	return {
		body,
		record: {
			v: 1,
			tag: tag.equals(TAG_UNLOCK_GRANT) ? "grant" : tag.equals(TAG_UNLOCK_USE) ? "use" : "state",
			uid: uid.toString("hex"),
			pubkey: pub.toString("hex"),
			nonce: nonce.toString("hex"),
			body: raw.toString("hex"),
			sig: sig.toString("hex")
		}
	};
}
/**
* Unlock grant: the person's current authenticator code (6 digits) buys a grant of `uses` uses
* (1..65 535) inside `leaseS` seconds (30..129 600, 36 h), for `scope` (32 bytes: what is being
* unlocked). Each use's host time is checked by the device, not here.
* Send it `{ kind: "sealed", relay }` when another process owns the device, so the code never
* crosses that process in the clear.
*/
async function grantUnlock(t, devicePubRaw, uid, p) {
	if (!/^\d{6}$/.test(p.code) || p.scope.length !== 32 || !Number.isInteger(p.uses) || p.uses < 1 || p.uses > 65535 || !Number.isInteger(p.leaseS) || p.leaseS < 30 || p.leaseS > 129600) return {
		ok: false,
		code: "malformed"
	};
	const nonce = randomBytes(32);
	const inner = Buffer.concat([
		nonce,
		le32(Number(p.code)),
		le64$1(p.hostTimeS ?? nowS()),
		le16(p.uses),
		le32(p.leaseS),
		p.scope
	]);
	let r;
	try {
		r = await factorRequest(t, devicePubRaw, uid, CS04.UNLOCK_GRANT, inner);
	} catch (err) {
		if (err instanceof FactorError) return {
			ok: false,
			code: err.code
		};
		throw err;
	}
	if (r.length === 0) return {
		ok: false,
		code: "no-response"
	};
	if (r[0] !== ST.OK) {
		const w = r.length === 5 ? r.readUInt32LE(1) : r.length === 97 ? r.readUInt32LE(17) : void 0;
		return {
			ok: false,
			code: failureOf(r[0]),
			...w === void 0 ? {} : { waitMs: w }
		};
	}
	try {
		const a = unlockAnswer(r, TAG_UNLOCK_GRANT, nonce, devicePubRaw, uid);
		if (a.body.kind !== "grant" || a.body.state !== "active" || !a.body.scope.equals(p.scope)) return {
			ok: false,
			code: "bad-record"
		};
		return {
			ok: true,
			grant: a.body,
			record: a.record
		};
	} catch (err) {
		return {
			ok: false,
			code: err.code ?? "bad-record"
		};
	}
}
/**
* Unlock use: spend ONE use of grant `gid` on the device; returns the receipt the device signed
* over this call's fresh nonce. No receipt means no use: never act on an unlock without one.
*/
async function spendUnlock(dev, devicePubRaw, uid, p) {
	const nonce = p.nonce ?? randomBytes(32);
	if (nonce.length !== 32 || p.scope.length !== 32) return {
		ok: false,
		code: "malformed"
	};
	const r = await call(dev, CS04.UNLOCK_USE, Buffer.concat([
		nonce,
		le64$1(p.gid),
		le64$1(p.hostTimeS ?? nowS()),
		p.scope
	]));
	if (r.length === 0) return {
		ok: false,
		code: "no-response"
	};
	try {
		if (r[0] === ST.OK) {
			const a = unlockAnswer(r, TAG_UNLOCK_USE, nonce, devicePubRaw, uid);
			if (a.body.kind !== "use" || a.body.gid !== p.gid || !a.body.scope.equals(p.scope)) return {
				ok: false,
				code: "bad-record"
			};
			noteActivation(devicePubRaw.toString("hex"), nonce, {
				kind: "unlock-use",
				gid: a.body.gid,
				useIndex: a.body.useIndex,
				boot: a.body.boot
			});
			return {
				ok: true,
				receipt: a.body,
				record: a.record
			};
		}
		if (r[0] === ST.BAD_STATE && r.length === 165) return {
			ok: false,
			code: "no-grant",
			state: unlockAnswer(r, TAG_UNLOCK_STATE, nonce, devicePubRaw, uid).body
		};
	} catch (err) {
		return {
			ok: false,
			code: err.code ?? "bad-record"
		};
	}
	return {
		ok: false,
		code: r[0] === ST.AUTH ? "mismatch" : failureOf(r[0])
	};
}
/** The grant's state, signed over a fresh nonce. */
async function readUnlock(dev, devicePubRaw, uid) {
	const nonce = randomBytes(32);
	const r = await call(dev, CS04.UNLOCK_GET, nonce);
	if (r[0] !== ST.OK) throw new FactorError("UNLOCK_GET", r.length ? failureOf(r[0]) : "no-response");
	return unlockAnswer(r, TAG_UNLOCK_STATE, nonce, devicePubRaw, uid).body;
}
/** Ends grant `gid` (0n = whatever is live). Returns the signed state after. */
async function revokeUnlock(dev, devicePubRaw, uid, gid = 0n) {
	const nonce = randomBytes(32);
	const r = await call(dev, CS04.UNLOCK_REVOKE, Buffer.concat([nonce, le64$1(gid)]));
	if (r[0] !== ST.OK) throw new FactorError("UNLOCK_REVOKE", r.length ? failureOf(r[0]) : "no-response");
	return unlockAnswer(r, TAG_UNLOCK_STATE, nonce, devicePubRaw, uid).body;
}
/**
* Verifies a receipt offline: signed by `devicePubRaw` under the use tag over `nonce` (the
* verifier's own), for `uid` and `scope`, with a host time within `skewS` of `nowS`. Returns the
* body, or null. A verifier must also refuse a (boot, gid, useIndex) it has already seen.
*/
function verifyUnlockReceipt(rec, expect) {
	try {
		if (rec.v !== 1 || rec.tag !== "use" || rec.nonce !== expect.nonce.toString("hex")) return null;
		const raw = Buffer.from(rec.body, "hex");
		if (!verifyBy(expect.pubkeyRaw, Buffer.concat([
			TAG_UNLOCK_USE,
			expect.nonce,
			raw
		]), Buffer.from(rec.sig, "hex"))) return null;
		const b = parseUnlockBody(raw);
		const now = expect.nowS ?? nowS();
		if (b.kind !== "use" || !b.uid.equals(expect.uid) || !b.scope.equals(expect.scope) || Math.abs(Number(b.hostTimeS) - now) > (expect.skewS ?? 120)) return null;
		return b;
	} catch {
		return null;
	}
}
const TAG_IDENTITY_LOG = T$1("enclaweder.identity-log.v1");
const LOAD_REASON = {
	1: "magic missing",
	2: "CRC mismatch",
	3: "other"
};
const Z_REASON = {
	1: "tamper",
	2: "environmental failure",
	3: "host zeroize",
	4: "quorum failure",
	5: "entropy failure",
	6: "self-test failure"
};
/** The device's identity events (newest first) and its boot counter, signed over a fresh nonce. */
async function readIdentityLog(dev, devicePubRaw, uid) {
	const nonce = randomBytes(32);
	return parseIdentityLog(await call(dev, CS04.IDLOG_GET, nonce), nonce, devicePubRaw, uid);
}
/** Checks one identity-log answer against the nonce that was sent and the certified key. */
function parseIdentityLog(p, nonce, devicePubRaw, uid) {
	if (p.length === 0) throw new FactorError("IDLOG_GET", "no-response");
	if (p[0] !== ST.OK || p.length < 18) throw new FactorError("IDLOG_GET", failureOf(p[0]));
	const n = p[17];
	const bl = 17 + n * 40;
	if (p.length !== 1 + bl + 64) throw new FactorError("IDLOG_GET", "bad-record");
	const body = p.subarray(1, 1 + bl);
	if (!verifyBy(devicePubRaw, Buffer.concat([
		TAG_IDENTITY_LOG,
		nonce,
		uid,
		body
	]), p.subarray(1 + bl))) throw new FactorError("IDLOG_GET", "bad-signature");
	const events = [];
	for (let i = 0; i < n; i++) {
		const e = body.subarray(17 + i * 40, 57 + i * 40);
		const k = e[16];
		events.push({
			seq: e.readBigUInt64LE(0),
			boot: e.readBigUInt64LE(8),
			kind: k === 1 ? "mint" : k === 2 ? "load-failure" : k === 3 ? "zeroize" : `kind ${k}`,
			reason: e[17],
			reasonText: k === 2 ? LOAD_REASON[e[17]] ?? `reason ${e[17]}` : k === 3 ? Z_REASON[e[17]] ?? `reason ${e[17]}` : "",
			ctx: e[18],
			flags: e[19] & 127,
			arg: e.readUInt32LE(20),
			fingerprint: Buffer.from(e.subarray(24, 32)),
			tickMs: e.readUInt32LE(32),
			bootUnsaved: (e[19] & 128) !== 0
		});
	}
	return {
		boot: body.readBigUInt64LE(0),
		total: body.readBigUInt64LE(8),
		events
	};
}
/** SHA3-256(pubkey)[0..8]: how a MINT event names the key it minted. */
function identityFingerprint(pubkeyRaw) {
	return createHash("sha3-256").update(pubkeyRaw).digest().subarray(0, 8);
}
/** `n` (1..256) bytes of optional extra entropy from the hardware root: mix them in, never use them alone. */
async function readDeviceEntropy(dev, n, timeoutMs = 1e3) {
	if (!Number.isInteger(n) || n < 1 || n > 256) throw new RangeError(`device entropy: 1..256 bytes`);
	const p = await call(dev, CS04.STREAM_ENTROPY, le16(n), timeoutMs);
	if (p.length === 0) throw new FactorError("STREAM_ENTROPY", "no-response");
	if (p[0] !== ST.OK || p.length < 3 || p.readUInt16LE(1) !== n || p.length !== 3 + n) throw new FactorError("STREAM_ENTROPY", p[0] !== ST.OK ? failureOf(p[0]) : "bad-record");
	return Buffer.from(p.subarray(3));
}
//#endregion
//#region src/enclawed/hardware-root/key-derive.ts
const T = (s) => Buffer.from(s, "latin1");
const le64 = (v) => {
	const b = Buffer.alloc(8);
	b.writeBigUInt64LE(v);
	return b;
};
/**
* KEY_DERIVE for `label32` (what the key is for, e.g. SHA3-256 of a purpose string and the uid).
* `relay` carries SEAL_OPEN / SEALED to the device (directly, or through the owner); `devicePubRaw`
* is the CERTIFIED device key and `uid` its uid. Uses the newest activation this process holds for
* the device unless one is given, and spends it for key derivation only when the device answered.
*/
async function deriveDeviceKey(relay, devicePubRaw, uid, label32, activation = null) {
	if (label32.length !== 32) throw new Error("a key-derivation label is 32 bytes");
	const pubHex = devicePubRaw.toString("hex");
	const act = activation ?? peekActivation(pubHex, "key");
	if (!act) return {
		ok: false,
		code: "no-activation"
	};
	const seal = await openSeal(relay, devicePubRaw, uid);
	const kEnc = Buffer.from(seal.kEnc);
	const kMac = Buffer.from(seal.kMac);
	const id = seal.id;
	try {
		const inner = Buffer.concat([act.nonce, label32]);
		const ans = await relay(CS04.SEALED, sealFrame(seal, CS05.KEY_DERIVE, inner));
		inner.fill(0);
		if (ans.length === 1) switch (ans[0]) {
			case 1: return {
				ok: false,
				code: "unsupported"
			};
			case 5:
				spendActivation(pubHex, act, "key");
				return {
					ok: false,
					code: "refused"
				};
			case 6: return {
				ok: false,
				code: "zeroized"
			};
			case 9: return {
				ok: false,
				code: "locked"
			};
			default: return {
				ok: false,
				code: "bad-response"
			};
		}
		const opened = openKeyDeriveAnswer(kEnc, kMac, uid, id, ans);
		if (!opened) return {
			ok: false,
			code: "bad-response"
		};
		spendActivation(pubHex, act, "key");
		const { key, binding } = opened;
		if (!bindingNames(binding, act.facts)) {
			key.fill(0);
			return {
				ok: false,
				code: "bad-response"
			};
		}
		return {
			ok: true,
			key,
			binding,
			facts: act.facts
		};
	} finally {
		kEnc.fill(0);
		kMac.fill(0);
		if (!activation) act.nonce.fill(0);
	}
}
/**
* Opens a KEY_DERIVE answer `status(1) bind(32) ct(32) tag(32)` under the request's seal keys:
* the tag HMAC-SHA3-256(K_mac, "ECW-SEAL-RMAC-01" | uid | seal_id | 0x39 | bind | ct) must verify
* (constant time), then key = ct XOR HMAC-SHA3-256(K_enc, "ECW-SEAL-RSTR-01" | 0x00). Null when the
* answer is not one, or does not verify under these keys.
*/
function openKeyDeriveAnswer(kEnc, kMac, uid, sealId, ans) {
	if (ans.length !== 97 || ans[0] !== 0) return null;
	const binding = Buffer.from(ans.subarray(1, 33));
	const ct = ans.subarray(33, 65);
	if (!timingSafeEqual(createHmac("sha3-256", kMac).update(Buffer.concat([
		T("ECW-SEAL-RMAC-01"),
		uid,
		le64(sealId),
		Buffer.from([CS05.KEY_DERIVE]),
		binding,
		ct
	])).digest(), ans.subarray(65, 97))) return null;
	const ks = createHmac("sha3-256", kEnc).update(Buffer.concat([T("ECW-SEAL-RSTR-01"), Buffer.from([0])])).digest();
	const key = Buffer.alloc(32);
	for (let i = 0; i < 32; i++) key[i] = ct[i] ^ ks[i];
	ks.fill(0);
	return {
		key,
		binding
	};
}
/**
* What a kit says when the bound device predates command set 0.5 and it keeps deriving its
* credential key from a CHALLENGE signature: the residual this closes on newer firmware.
*/
const KEY_DERIVE_RESIDUAL = "the bound Enclaweder's firmware predates command set 0.5: the credential key is derived from a device signature that any process of this user able to reach the device (directly or through the hardware root's owner) can also obtain; update the Enclaweder firmware to bind it to a device-verified launch activation";
//#endregion
//#region src/enclawed/hardware-root/relayed-anchor.ts
const RELAYED = new Set([
	23,
	25,
	26,
	27
]);
/** A relayed anchor read cannot be fresh (see the header); the reader falls back to "offline". */
var RelayedAnchorReadError = class extends Error {
	constructor() {
		super("the device's anchor cannot be read freshly through the hardware root's owner (the read carries no nonce of this process)");
		this.name = "RelayedAnchorReadError";
	}
};
/**
* The client's anchor device through the owner. `health` is this process's view of the root (it
* must turn non-CLEAN when the owner is lost or replaced). Null when the root is not CLEAN or has
* no certified primary member.
*/
function relayedAnchorDevice(root, health) {
	const primary = root.members[0];
	if (!primary || health().status !== "CLEAN") return null;
	const certifiedPub = Buffer.from(primary.pubkey, "hex");
	const uid = Buffer.from(primary.uid, "hex");
	const assertClean = () => {
		const h = health();
		if (h.status !== "CLEAN") throw new Error(`hardware root ${h.status}: ${h.reason}`);
	};
	const frames = {
		async request(type, _id, payload = Buffer.alloc(0)) {
			if (!RELAYED.has(type)) throw new Error(`command 0x${type.toString(16)} is not relayed through the hardware root's owner`);
			assertClean();
			const ans = await root.relayAnchor(type, payload);
			assertClean();
			return ans.length === 0 ? null : { payload: ans };
		},
		sendNoWait(type, payload) {
			if (RELAYED.has(type)) root.relayAnchor(type, payload).catch(() => void 0);
		}
	};
	return {
		relayed: true,
		devicePublicKey: Buffer.from(certifiedPub),
		async anchorOpen(devicePublicKey) {
			if (!Buffer.from(devicePublicKey).equals(certifiedPub)) throw new Error("audit anchor: a session through the owner opens only against the certified primary member's key");
			assertClean();
			return AnchorSession.open(frames, certifiedPub, ANCHOR_OPEN_TIMEOUT_MS);
		},
		async anchorGet() {
			throw new RelayedAnchorReadError();
		},
		async anchorRead(nonce32) {
			assertClean();
			const ans = await root.relayAnchor(CS05.ANCHOR_READ, nonce32);
			assertClean();
			return ans;
		},
		...root.relaySealed ? { async anchorOpenBound(devicePublicKey, activationNonce) {
			if (!Buffer.from(devicePublicKey).equals(certifiedPub)) throw new Error("audit anchor: a session through the owner opens only against the certified primary member's key");
			const relaySealed = root.relaySealed;
			assertClean();
			return AnchorSession.openBound(frames, certifiedPub, activationNonce, { send: async (request) => {
				const seal = await openSeal(relaySealed, certifiedPub, uid);
				const ans = await relaySealed(CS04.SEALED, sealFrame(seal, CS05.ANCHOR_OPEN_BOUND, request));
				assertClean();
				return ans.length === 1 && ans[0] === 1 ? Buffer.from([8]) : ans;
			} });
		} } : {}
	};
}
//#endregion
//#region src/enclawed/hardware-root/relayed-factors.ts
/** The commands the sealed channel carries (the device refuses any other inside SEALED). */
const SEALED_OPS = new Set([
	45,
	46,
	CS04.UNLOCK_GRANT
]);
const ERR_AUTH = 5;
const ERR_BAD_ARG = 1;
/**
* The client's DeviceTotpAccess through the owner. `health` is this process's view of the root
* (it must turn non-CLEAN when the owner is lost or replaced). Null when the root is not CLEAN.
*/
function relayedTotpAccess(root, health, o = {}) {
	const clearUnlockUse = o.clearUnlockUse ?? (() => hardwareRootMode() !== "required");
	const primary = root.members[0];
	if (!primary || health().status !== "CLEAN") return null;
	const pubkeyRaw = Buffer.from(primary.pubkey, "hex");
	const uid = Buffer.from(primary.uid, "hex");
	const assertClean = () => {
		const h = health();
		if (h.status !== "CLEAN") throw new Error(`hardware root ${h.status}: ${h.reason}`);
	};
	const dev = { async request(type, _id, payload = Buffer.alloc(0)) {
		if (SEALED_OPS.has(type)) {
			const seal = await openSeal(root.relaySealed, pubkeyRaw, uid);
			const ans = await root.relaySealed(CS04.SEALED, sealFrame(seal, type, payload));
			if (ans.length === 1 && ans[0] === ERR_AUTH) throw new FactorError("SEALED", "seal-refused");
			return { payload: ans };
		}
		if (type === CS04.UNLOCK_USE) {
			const seal = await openSeal(root.relaySealed, pubkeyRaw, uid);
			const ans = await root.relaySealed(CS04.SEALED, sealFrame(seal, type, payload));
			if (ans.length === 1 && ans[0] === ERR_AUTH) throw new FactorError("UNLOCK_USE", "use-refused");
			if (!(ans.length === 1 && ans[0] === ERR_BAD_ARG)) return { payload: ans };
			if (!clearUnlockUse()) throw new FactorError("UNLOCK_USE", "sealed-required");
			return { payload: await root.relayUnlockUse(payload) };
		}
		throw new Error(`command 0x${type.toString(16)} is not relayed through the hardware root's owner`);
	} };
	return {
		pubkeyRaw,
		uid,
		cert: Buffer.from(primary.cert, "hex"),
		run: async (fn) => {
			assertClean();
			const out = await fn(dev);
			assertClean();
			return out;
		},
		latch: async (nonce32) => {
			assertClean();
			const a = await root.attest(nonce32);
			const m = a.members.find((x) => x.uid === primary.uid);
			if (!m || a.nonce !== nonce32.toString("hex") || !a.nonces.includes(a.nonce)) throw new Error("the owner's attestation does not cover this process's nonce");
			assertClean();
			return {
				signedOver: attestDigest(a.nonces.map((n) => Buffer.from(n, "hex"))),
				payload: Buffer.from(m.latch, "hex")
			};
		}
	};
}
//#endregion
//#region src/enclawed/hardware-root/session-anchor.ts
var SessionAnchorRefused = class extends Error {
	constructor(code, message) {
		super(message);
		this.code = code;
		this.name = "SessionAnchorRefused";
	}
};
function hasFn(o, name) {
	return typeof o === "object" && o !== null && typeof o[name] === "function";
}
/**
* Decide a session's anchor. `bound`: a hardware root is bound to this session (this process
* owns the devices, or is a client of the owner). `device`: what anchors for it, and
* `devicePublicKey` the certified key a session is opened against.
*/
function decideSessionAnchor(input) {
	if (!input.bound) return {
		ok: true,
		mode: "none"
	};
	const d = input.device;
	if (hasFn(d, "anchorOpen") && hasFn(d, "anchorGet")) {
		if (!input.devicePublicKey || input.devicePublicKey.length !== 32) return {
			ok: false,
			code: "anchor-unavailable",
			reason: "the session's hardware root has no certified device key to open the audit anchor against"
		};
		return {
			ok: true,
			mode: "authenticated",
			device: d,
			devicePublicKey: Buffer.from(input.devicePublicKey),
			relayed: input.relayed === true
		};
	}
	if (hasFn(d, "anchorSet")) return {
		ok: false,
		code: "anchor-unauthenticated",
		reason: "the session's hardware root can only anchor without authentication, which any process of this user could use to anchor a log of its choosing: refusing the session"
	};
	return {
		ok: false,
		code: "anchor-unavailable",
		reason: "the session's hardware root offers no authenticated audit anchor (the device is not CLEAN, or nothing relays it): refusing the session"
	};
}
/** The decision, or SessionAnchorRefused for a bound session that cannot anchor with authentication. */
function requireSessionAnchor(decision) {
	if (!decision.ok) throw new SessionAnchorRefused(decision.code, decision.reason);
	return decision;
}
//#endregion
//#region src/enclawed/hardware-root/session-exit.ts
const CLOSE_DEADLINE_MS = 1500;
/** Install the exit and signal hooks once per process. */
function installSessionExit(c, deadlineMs = CLOSE_DEADLINE_MS) {
	process.once("exit", () => {
		try {
			c.closeSync();
		} catch {}
	});
	for (const sig of [
		"SIGINT",
		"SIGTERM",
		"SIGHUP"
	]) {
		let closing = false;
		const onSig = () => {
			const others = process.listeners(sig).some((l) => l !== onSig);
			if (closing) return;
			closing = true;
			let timer;
			const deadline = new Promise((r) => {
				timer = setTimeout(r, deadlineMs);
			});
			Promise.race([c.closeAsync().catch(() => void 0), deadline]).then(() => {
				clearTimeout(timer);
				try {
					c.closeSync();
				} catch {}
			}).finally(() => {
				if (!others) {
					process.removeListener(sig, onSig);
					process.kill(process.pid, sig);
				}
			});
		};
		process.prependListener(sig, onSig);
	}
}
//#endregion
//#region src/enclawed/hardware-root/index.ts
/** Where the guard keeps its state (and, beside it, the device request journal). */
function guardStatePath(opts) {
	return opts.statePath ?? process.env.ENCLAWEDER_STATE ?? `${process.env.HOME ?? "/var/lib/enclawed"}/.enclawed-hw-root.state`;
}
/** Every latch on this host, those an earlier version wrote included. */
function latchesOf(opts) {
	return hostLatches(guardStatePath(opts), process.env.ENCLAWEDER_STATE_DIR ?? process.env.HOME ?? "/var/lib/enclawed");
}
/** Refuses to go on while any latch on this host is DIRTY, whichever device left it. */
function refuseDirty(latches, when) {
	const d = dirtyLatch(latches);
	if (d) throw new HaltError(`hardware root is latched DIRTY (${d.dirty?.reason ?? "reason not recorded"}) by enclaweder ${d.bound?.serial ?? "of unrecorded serial"}${when}. Human recovery is required with that device present.`);
}
let boundGuard = null;
/** Set when boot was refused: every gate stays closed until a later boot succeeds (finding H5). */
let refusedReason = null;
let boundDev = null;
let boundFleet = null;
let bootPromise = null;
let resolved = false;
let remote = null;
let shared = false;
let sharedDirty = null;
let brokerHandle = null;
let ownerScheduler = null;
/**
* What running without an Enclaweder means, said wherever it applies. Keys
* held in software sit on the host, so whoever compromises the host can use
* them, and secrets on it are exposed.
*/
const SOFTWARE_ONLY_NOTICE = "Running without an Enclaweder: keys are held in software on this host, so a compromised host can use them and expose secrets. Using Enclawed without an Enclaweder is far more secure than not using Enclawed at all; for security that holds when the host itself is compromised, the Enclaweder hardware is required.";
/** True if this deployment refuses to start without a hardware root (absence is fatal). */
function hardwareRootRequired() {
	return hardwareRootMode() === "required";
}
/**
* Detect and bind the hardware root at bootstrap. Idempotent; concurrent callers share one boot.
*   - device present -> bind + heartbeat + gate (MANDATORY); throws (fail-secure) if not genuine or
*     a prior DIRTY latch persists.
*   - device absent + required -> throws HaltError (refuse to boot).
*   - device absent + not required -> returns null (software-only); assertHardwareClean() no-ops.
*/
/** Explicit opt-out: the operator is knowingly running without the bound device. */
function hardwareRootOptional() {
	return hardwareRootMode() === "optional";
}
async function bootHardwareRoot(opts = {}) {
	if (resolved) return boundGuard ?? remote;
	if (bootPromise) return bootPromise;
	bootPromise = bootOnce(opts).catch((err) => {
		refusedReason = err instanceof HaltError ? err.reason : err?.message ?? String(err);
		bootPromise = null;
		throw err;
	});
	return bootPromise;
}
async function bootOnce(opts) {
	return (async () => {
		const pinned = opts.hidraw ?? process.env.ENCLAWEDER_HIDRAW;
		if (pinned) {
			const why = pinnedPathRefusal(pinned);
			if (why) throw new HaltError(`refusing the pinned Enclaweder path: ${why}`);
		}
		const paths = pinned ? [pinned] : findAllEnclaweders();
		if (!(paths[0] ?? null)) {
			const viaOwner = await clientOfOwnerWithoutDevice(opts);
			if (viaOwner) return viaOwner;
			if (hardwareRootRequired()) throw new HaltError("ENCLAWEDER_ROOT=required but no enclaweder was detected at bootstrap");
			const latches = latchesOf(opts);
			refuseDirty(latches, " and no enclaweder is present; removing a device does not clear it");
			const open = latches.find((l) => l.sessionOpen && l.bound?.serial);
			if (open && !hardwareRootOptional()) throw new HaltError(`refusing to continue a session accredited by enclaweder ${open.bound.serial}: the device is not present. Reconnect it, or set ENCLAWEDER_ROOT=optional to start a fresh software-only session.`);
			try {
				console.error("[enclawed] hardware root: no enclaweder detected — running software-only" + (process.platform !== "linux" ? ` (auto-detect is Linux/hidraw-only; platform=${process.platform})` : "") + ". Set ENCLAWEDER_ROOT=required to make its absence fatal. Running without an Enclaweder: keys are held in software on this host, so a compromised host can use them and expose secrets. Using Enclawed without an Enclaweder is far more secure than not using Enclawed at all; for security that holds when the host itself is compromised, the Enclaweder hardware is required.");
			} catch {}
			resolved = true;
			return null;
		}
		if (brokerDisabled()) {
			if (await ownerAnswers(opts.ownerSocket ?? brokerSocketPath())) throw new HaltError("an Enclawed process on this machine owns the Enclaweder; with sharing turned off (ENCLAWEDER_BROKER=off) this process may not open it as well");
			const g = await bindLocal(paths, opts);
			resolved = true;
			refusedReason = null;
			return g;
		}
		const pathErr = brokerPathError();
		if (pathErr) throw new HaltError(`the hardware root broker has no socket path: ${pathErr}`);
		const r = await acquireRoot(paths, opts);
		resolved = true;
		refusedReason = null;
		return r;
	})();
}
/**
* A process that sees no device joins the machine's owner as a client, when one answers on the
* canonical socket; null when none does (then the device-absent rules apply).
*/
async function clientOfOwnerWithoutDevice(opts) {
	if (brokerDisabled() || brokerPathError() || !await ownerAnswers(brokerSocketPath())) return null;
	refuseDirty(latchesOf(opts), "");
	let r;
	try {
		r = await connectRoot(brokerSocketPath(), 500, { rootPubkey: opts.rootPubkey ?? null });
	} catch (err) {
		if (err instanceof RootHaltError) throw new HaltError(err.message);
		if (err instanceof RootAttestError) throw new HaltError(`refusing the process on the hardware root broker socket: ${err.message}`);
		throw err;
	}
	if (!r) return null;
	remote = r;
	shared = true;
	resolved = true;
	refusedReason = null;
	r.lost.then(() => {
		if (!sharedDirty && remote === r) {
			remote = null;
			resolved = false;
			bootPromise = null;
		}
	});
	return r;
}
/**
* Binds the detected devices in this process: the one place a device is
* opened. Every connected Enclaweder, base and Pro alike, as one accreditor.
*/
async function bindLocal(paths, opts) {
	const path = paths[0];
	try {
		console.error(`[enclawed] hardware root: enclaweder detected at ${path} — verifying…`);
	} catch {}
	refuseDirty(latchesOf(opts), "");
	if (paths.length > 1) {
		boundFleet = await HardwareRootFleet.boot({
			paths,
			rootPubkey: opts.rootPubkey,
			stateDir: dirname(guardStatePath(opts)),
			onHalt: (r, m) => {
				try {
					console.error(`[hardware-root] FLEET HALT: ${r}${m ? ` (member ${m.serial})` : ""}`);
				} catch {}
				captureAndRecordTamper(`fleet: ${r}`, {
					serial: m?.serial ?? null,
					pubkey: m?.pubkey ?? null,
					status: m?.status ?? "DIRTY"
				}).catch(() => {});
			}
		});
		const primary = boundFleet.primary;
		boundGuard = primary?.guard ?? null;
		boundDev = primary?.dev ?? null;
		boundFleet.startHeartbeat();
		installCleanExit();
		const c = boundFleet.composition;
		try {
			console.error(`[enclawed] hardware root FLEET engaged — ${boundFleet.size} devices (${c.base} base, ${c.pro} Pro) bound as one accreditor.`);
		} catch {}
		return boundGuard;
	}
	boundDev = new Enclaweder(path);
	boundGuard = new HardwareRootGuard({
		statePath: guardStatePath(opts),
		rootPubkey: opts.rootPubkey,
		onHalt: (r) => {
			try {
				console.error(`[hardware-root] HALT: ${r}`);
			} catch {}
			const info = hardwareRootInfo();
			captureAndRecordTamper(r, {
				serial: info.serial,
				pubkey: info.pubkey,
				status: info.status
			}).catch(() => {});
		}
	});
	let bound;
	try {
		bound = await boundGuard.boot(boundDev);
	} catch (err) {
		const msg = err instanceof HaltError ? err.reason : String(err);
		if (/device latch unsupported/.test(msg) && hardwareRootOptional() && !hardwareRootRequired()) {
			try {
				console.error(`[enclawed] hardware root: ${msg}. ENCLAWEDER_ROOT=optional: running software-only. ${SOFTWARE_ONLY_NOTICE}`);
			} catch {}
			boundDev.close();
			boundDev = null;
			boundGuard = null;
			return null;
		}
		boundGuard = null;
		boundDev.close();
		boundDev = null;
		throw err;
	}
	try {
		console.error(`[enclawed] hardware root of trust ENGAGED — enclaweder ${bound.serial} bound (key ${bound.pubkey.slice(0, 16)}…); on-chip challenge-response verified. Agent accreditation now REQUIRES this device present + CLEAN.`);
	} catch {}
	boundGuard.startHeartbeat(boundDev);
	installCleanExit();
	return boundGuard;
}
/** Every graceful end of this process closes the device session cleanly (./session-exit.ts). */
let cleanExitInstalled = false;
function installCleanExit() {
	if (cleanExitInstalled) return;
	cleanExitInstalled = true;
	installSessionExit({
		closeAsync: closeHardwareRootSessionAsync,
		closeSync: closeHardwareRootSession
	});
}
/** This process's own devices, as the owner serves them. */
function localService() {
	return {
		members: () => hardwareRootMembersLocal().map((m) => ({
			uid: m.uid,
			pubkey: m.pubkey,
			serial: m.serial,
			...m.cert ? { cert: m.cert } : {}
		})),
		attest: localAttest,
		run: async (fn) => {
			if (boundFleet) return boundFleet.run((dev) => fn(dev));
			if (!boundDev) throw new HaltError("no Enclaweder is bound");
			return fn(boundDev);
		},
		health: localHealth,
		checkpoint: (head32) => {
			if (!boundGuard) return Promise.reject(new HaltError("no Enclaweder is bound"));
			return boundGuard.checkpoint(head32);
		},
		relaySealed: (type, payload) => relayToPrimary(type, payload),
		relayUnlockUse: (payload) => relayToPrimary(49, payload),
		relayAnchor: (type, payload) => relayToPrimary(type, payload)
	};
}
/** One relayed request to the primary member, only while this owner's root is CLEAN. */
async function relayToPrimary(type, payload) {
	const h = localHealth();
	if (h.status !== "CLEAN") throw new HaltError(`hardware root ${h.status}: ${h.reason}`);
	const dev = boundDev;
	if (!dev) throw new HaltError("no Enclaweder is bound");
	return (await dev.request(type, 1, payload, 15e3))?.payload ?? Buffer.alloc(0);
}
/** Each bound member's raw LATCH_GET over `nonce32`, read on that member itself. */
async function localAttest(nonce32) {
	if (boundFleet) return (await boundFleet.all((dev) => latchGetRaw(dev, nonce32))).map((r) => {
		if (!r.value) throw r.error ?? new HaltError(`member ${r.member.serial} gave no latch read`);
		return {
			uid: r.member.uid,
			latch: r.value.toString("hex")
		};
	});
	if (!boundDev || !boundGuard?.bound) throw new HaltError("no Enclaweder is bound");
	return [{
		uid: boundGuard.bound.uid,
		latch: (await latchGetRaw(boundDev, nonce32)).toString("hex")
	}];
}
/**
* Each member's latch read, signed by its device over a nonce of the caller's, for a process
* that wants to check the devices itself (codenclawed's hook; findings H1, H15): every member,
* never just the first. As the owner, read here; as a client, relayed and verified through the
* owner. Null when no device is bound. Verify with verifyRootMembers + verifyRootAttestation.
*/
async function attestHardwareRoot(nonce32) {
	if (boundGuard) {
		const digestNonces = [Buffer.from(nonce32)];
		const raw = await localAttest(attestDigest(digestNonces));
		return {
			nonce: nonce32.toString("hex"),
			nonces: digestNonces.map((n) => n.toString("hex")),
			members: hardwareRootMembersLocal().map((m) => ({
				uid: m.uid,
				pubkey: m.pubkey,
				cert: m.cert ?? "",
				sku: m.sku,
				latch: raw.find((r) => r.uid === m.uid)?.latch ?? ""
			}))
		};
	}
	if (shared && remote) return remote.attest(nonce32);
	return null;
}
function localHealth() {
	if (!boundGuard) return {
		status: "UNAVAILABLE",
		reason: "no Enclaweder is bound"
	};
	try {
		boundFleet?.assertClean();
	} catch (err) {
		return {
			status: "DIRTY",
			reason: err.message
		};
	}
	const g = boundGuard.gate();
	if (g.kind === "clean") return { status: "CLEAN" };
	if (g.kind === "checking") return {
		status: "CHECKING",
		reason: g.reason
	};
	return {
		status: "DIRTY",
		reason: `HALT: ${g.reason}`
	};
}
/**
* Becomes the machine's owner of the devices, or a client of the owner that
* already serves them. Ownership is the socket: whoever listens on it first
* binds the devices; everyone else signs through it.
*/
async function acquireRoot(paths, opts) {
	const sock = brokerSocketPath();
	const deadline = Date.now() + 15e3;
	for (let attempt = 0; Date.now() < deadline; attempt++) {
		refuseDirty(latchesOf(opts), "");
		const server = await claimOwnership(sock);
		if (server) {
			raiseForDeviceWork();
			let settle;
			let fail;
			const ready = new Promise((res, rej) => {
				settle = res;
				fail = rej;
			});
			ready.catch(() => void 0);
			const served = serveRoot(server, ready);
			try {
				const g = await bindLocal(paths, opts);
				const svc = localService();
				ownerScheduler = schedulerFor(svc, new QueueJournal(queueJournalPath(guardStatePath(opts))));
				settle({
					svc,
					scheduler: ownerScheduler
				});
				brokerHandle = served;
				remote = null;
				return g;
			} catch (err) {
				fail(err);
				await new Promise((r) => setTimeout(r, 200));
				await served.close();
				throw err;
			}
		}
		let r;
		try {
			r = await connectRoot(sock, 500, { rootPubkey: opts.rootPubkey ?? null });
		} catch (err) {
			if (err instanceof RootHaltError) throw new HaltError(err.message);
			if (err instanceof RootAttestError) throw new HaltError(`refusing the process on the hardware root broker socket: ${err.message}`);
			throw err;
		}
		if (r) {
			remote = r;
			shared = true;
			r.lost.then(() => takeOver(paths, opts));
			return r;
		}
		await new Promise((res) => setTimeout(res, Math.min(1e3, 50 * 2 ** attempt) * Math.random()));
	}
	throw new HaltError("could not reach or become the owner of this machine's Enclaweders");
}
/**
* The owner went away. Its clients read UNAVAILABLE until one of them has
* bound the devices itself (full genuine check, persisted DIRTY latch) or has
* connected to whoever did. A takeover the guard refuses latches DIRTY.
*/
async function takeOver(paths, opts) {
	for (;;) try {
		const found = opts.hidraw ?? process.env.ENCLAWEDER_HIDRAW ? paths : findAllEnclaweders();
		if (found.length === 0) {
			sharedDirty = "the Enclaweder is gone: no device on the bus after its owner exited";
			return;
		}
		await acquireRoot(found, opts);
		return;
	} catch (err) {
		if (err instanceof HaltError) {
			sharedDirty = err.message;
			return;
		}
		await new Promise((res) => setTimeout(res, 500));
	}
}
function hardwareRootInfo() {
	if (!boundGuard && shared) {
		const m = remote?.members[0];
		return {
			anchored: true,
			serial: m?.serial ?? null,
			pubkey: m?.pubkey ?? null,
			status: hardwareRootHealth().status
		};
	}
	if (!boundGuard) return {
		anchored: false,
		serial: null,
		pubkey: null,
		status: "software-only"
	};
	const b = boundGuard.bound;
	return {
		anchored: true,
		serial: b?.serial ?? null,
		pubkey: b?.pubkey ?? null,
		status: boundGuard.status
	};
}
/** Gate a sensitive operation. Throws HaltError if the bound hardware root is DIRTY. No-op when no
*  device was detected at bootstrap (software-only deployment). */
function assertHardwareClean() {
	if (refusedReason && !boundGuard && !shared) throw new HaltError(`hardware root boot was refused: ${refusedReason}`);
	if (!boundGuard && shared) {
		const h = hardwareRootHealth();
		if (h.status !== "CLEAN") throw new HaltError(`hardware root ${h.status}: ${h.reason}`);
		return;
	}
	if (!boundGuard) return;
	boundGuard.assertClean();
	if (boundFleet) boundFleet.assertClean();
}
/**
* The machine's hardware root as this process sees it: CLEAN, DIRTY (latched),
* UNAVAILABLE (its owner is gone or busy; not a tamper), or CHECKING (the gate
* is closed while the device is asked again; refuse gated work, do not halt).
*/
function hardwareRootHealth() {
	if (refusedReason && !boundGuard && !shared) return {
		status: "DIRTY",
		reason: `boot refused: ${refusedReason}`
	};
	if (sharedDirty) return {
		status: "DIRTY",
		reason: sharedDirty
	};
	if (boundGuard) return localHealth();
	if (shared) return remote?.health() ?? {
		status: "UNAVAILABLE",
		reason: "between owners"
	};
	return {
		status: "UNAVAILABLE",
		reason: "no Enclaweder is bound"
	};
}
/**
* Every device of this machine's hardware root, for signing: the principal's
* keys (one per device) and a way to sign on one of them. Each request goes
* through the owner's scheduler, this process's own included. Null when no
* device is bound.
*/
function hardwareRootSigning() {
	const members = currentMembers();
	if (!members) return null;
	return {
		members,
		run: async (fn) => {
			const until = performance.now() + TAKEOVER_WAIT_MS;
			for (;;) {
				const dev = await currentSigningDevice();
				try {
					return await fn(dev);
				} catch (err) {
					const h = hardwareRootHealth();
					const ownerLost = /owner is gone/.test(err.message) || h.status === "UNAVAILABLE" || h.status === "CHECKING";
					if (h.status === "DIRTY" || !ownerLost || performance.now() > until) throw err;
					await new Promise((r) => setTimeout(r, 50));
				}
			}
		}
	};
}
/**
* Command set 0.5: KEY_DERIVE on the primary member, for this launch (key-derive.ts). Null when no
* hardware root is held here. `derive(label32)` answers `{ ok: false, code: "unsupported" }` on
* firmware before 0.5 (a kit then keeps its older key and reports KEY_DERIVE_RESIDUAL), and
* "no-activation" when this process made no device-verified activation in the last 120 s.
*/
function hardwareRootKeyDerivation() {
	if (!boundGuard && shared) {
		const r = remote;
		const m = r?.members[0];
		if (!r || !m || hardwareRootHealth().status !== "CLEAN") return null;
		return {
			uid: m.uid,
			pubkey: m.pubkey,
			derive: (label32) => deriveDeviceKey((type, payload) => r.relaySealed(type, payload), Buffer.from(m.pubkey, "hex"), Buffer.from(m.uid, "hex"), label32)
		};
	}
	const dev = boundDev;
	const b = boundGuard?.bound;
	if (!dev || !b || localHealth().status !== "CLEAN") return null;
	const relay = async (type, payload) => (await dev.request(type, 1, payload, 15e3))?.payload ?? Buffer.alloc(0);
	return {
		uid: b.uid,
		pubkey: b.pubkey,
		derive: (label32) => deriveDeviceKey(relay, Buffer.from(b.pubkey, "hex"), Buffer.from(b.uid, "hex"), label32)
	};
}
/**
* Command set 0.5, proven by the device (activation.ts proveCommandSet05): a fresh ANCHOR_READ on
* the primary member over this process's nonce, signed by its certified key, carried directly or
* relayed by the owner (who cannot forge it). Never IDENTIFY's version, which is unsigned and,
* through the owner, the owner's word. "unproven" when no hardware root is held here or it is not
* CLEAN.
*/
async function hardwareRootCommandSet() {
	if (!boundGuard && shared) {
		const r = remote;
		const m = r?.members[0];
		if (!r || !m || hardwareRootHealth().status !== "CLEAN") return {
			status: "unproven",
			reason: "the hardware root is not CLEAN here"
		};
		return proveCommandSet05((nonce) => r.relayAnchor(CS05.ANCHOR_READ, nonce), Buffer.from(m.pubkey, "hex"), Buffer.from(m.uid, "hex"));
	}
	const dev = boundDev;
	const b = boundGuard?.bound;
	if (!dev || !b || localHealth().status !== "CLEAN") return {
		status: "unproven",
		reason: "no CLEAN hardware root is held here"
	};
	return proveCommandSet05((nonce) => dev.anchorRead(nonce), Buffer.from(b.pubkey, "hex"), Buffer.from(b.uid, "hex"));
}
function currentMembers() {
	if (boundGuard) return hardwareRootMembersLocal().map((m) => ({
		uid: m.uid,
		pubkey: m.pubkey
	}));
	if (shared && remote) return remote.members.map((m) => ({
		uid: m.uid,
		pubkey: m.pubkey
	}));
	return null;
}
/** How long a request waits for a new owner while ownership changes hands. */
const TAKEOVER_WAIT_MS = 5e3;
async function currentSigningDevice() {
	const until = performance.now() + TAKEOVER_WAIT_MS;
	for (;;) {
		const h = hardwareRootHealth();
		if (h.status === "DIRTY") throw new HaltError(`hardware root DIRTY: ${h.reason}`);
		if (h.status === "CLEAN") {
			if (boundGuard && ownerScheduler) {
				const sched = ownerScheduler;
				const members = currentMembers();
				return {
					getIdentity: async () => ({
						uid: Buffer.from(members[0].uid, "hex"),
						pubkeyRaw: Buffer.from(members[0].pubkey, "hex")
					}),
					challenge: (nonce32) => sched.submit(0, nonce32)
				};
			}
			if (boundGuard) {
				const svc = localService();
				const members = currentMembers();
				return {
					getIdentity: async () => ({
						uid: Buffer.from(members[0].uid, "hex"),
						pubkeyRaw: Buffer.from(members[0].pubkey, "hex")
					}),
					challenge: (nonce32) => svc.run((d) => d.challenge(nonce32))
				};
			}
			if (remote) return remote.device();
		}
		if (performance.now() > until) throw new HaltError(`hardware root ${h.status}: ${"reason" in h ? h.reason : ""}`);
		await new Promise((r) => setTimeout(r, 50));
	}
}
/**
* The bound primary device, for signing with its key (for example the swarm
* operator's key). Null unless a device is bound and currently CLEAN, so a
* caller can never sign through a device the guard has halted. A machine with
* several devices signs through hardwareRootSigning() instead.
*/
function hardwareRootSigningDevice() {
	if (!boundGuard && shared) {
		if (!remote || remote.members.length !== 1 || hardwareRootHealth().status !== "CLEAN") return null;
		return remote.device();
	}
	if (!boundDev || !boundGuard?.bound) return null;
	try {
		assertHardwareClean();
	} catch {
		return null;
	}
	return boundDev;
}
/**
* The bound primary device for device-verified TOTP (TOTP_VERIFY / SIGN_ATTESTED; totp-verify.ts)
* and the device-counted unlock (UNLOCK_GRANT / UNLOCK_USE), with the key and certificate the
* guard verified at boot. Null unless the root is CLEAN. A client of another owner gets the same
* access through the owner (relayed-factors.ts): codes sealed to the device, every answer checked
* here against the primary member's certified key over a nonce chosen here.
*/
function hardwareRootTotpDevice() {
	if (!boundGuard && shared) {
		const r = remote;
		if (!r) return null;
		return relayedTotpAccess(r, () => remote === r && !boundGuard ? hardwareRootHealth() : {
			status: "UNAVAILABLE",
			reason: "the hardware root's owner changed"
		});
	}
	const dev = boundDev;
	const b = boundGuard?.bound;
	const cert = boundGuard?.certificate;
	if (!dev || !b || !cert || localHealth().status !== "CLEAN") return null;
	return {
		pubkeyRaw: Buffer.from(b.pubkey, "hex"),
		uid: Buffer.from(b.uid, "hex"),
		cert,
		run: (fn) => fn(dev)
	};
}
/**
* The audit anchor this session must use, decided by the kit (session-anchor.ts): this process's
* own bound device, or, for a client of the machine's owner, the authenticated anchor session
* relayed through the owner (relayed-anchor.ts). A session with a hardware root that cannot anchor
* with authentication is refused (`ok: false`); adapters run the session only on `ok: true`.
*/
function hardwareRootSessionAnchor() {
	if (!boundGuard && shared) {
		const r = remote;
		const device = r ? relayedAnchorDevice(r, () => remote === r && !boundGuard ? hardwareRootHealth() : {
			status: "UNAVAILABLE",
			reason: "the hardware root's owner changed"
		}) : null;
		return decideSessionAnchor({
			bound: true,
			device,
			devicePublicKey: device?.devicePublicKey ?? null,
			relayed: true
		});
	}
	if (!boundGuard) return decideSessionAnchor({
		bound: refusedReason !== null,
		device: null,
		devicePublicKey: null
	});
	const b = boundGuard.bound;
	const clean = localHealth().status === "CLEAN";
	return decideSessionAnchor({
		bound: true,
		device: clean ? boundDev : null,
		devicePublicKey: clean && b ? Buffer.from(b.pubkey, "hex") : null
	});
}
/** hardwareRootSessionAnchor(), throwing SessionAnchorRefused when the session must not run. */
function requireHardwareRootSessionAnchor() {
	return requireSessionAnchor(hardwareRootSessionAnchor());
}
function hardwareRootMembersLocal() {
	if (boundFleet) return boundFleet.members;
	if (!boundGuard?.bound) return [];
	const b = boundGuard.bound;
	const sku = b.sku ?? (b.serial.startsWith("ECPRO-") ? "pro" : "base");
	return [{
		index: 0,
		path: process.env.ENCLAWEDER_HIDRAW ?? "",
		serial: b.serial,
		uid: b.uid,
		pubkey: b.pubkey,
		...boundGuard.certificate ? { cert: boundGuard.certificate.toString("hex") } : {},
		sku,
		skuName: skuDisplayName(sku),
		status: boundGuard.status,
		attestReady: false,
		inFlight: 0,
		completed: 0
	}];
}
/** True iff a hardware root was detected and bound at bootstrap. */
/**
* Close the hardware-accredited session on a deliberate shutdown.
*
* Without this the sessionOpen flag never clears, every later boot
* without the device looks like an interrupted accredited session, and
* rule "absent + CLEAN -> may run" becomes unreachable. Safe to call
* when no device was ever bound.
*/
function closeHardwareRootSession() {
	boundFleet?.closeSession();
	boundGuard?.closeSession();
	ownerScheduler?.stop();
	brokerHandle?.close();
	brokerHandle = null;
}
/**
* As closeHardwareRootSession(), waiting for each device to acknowledge the clean close (the
* only thing that disarms its dirty-on-start latch). Call it from SIGINT/SIGTERM handlers and
* every graceful exit path; a process that dies without it leaves the device DIRTY, by design.
*/
async function closeHardwareRootSessionAsync() {
	await boundFleet?.closeSessionAsync();
	await boundGuard?.closeSessionAsync().catch(() => void 0);
	ownerScheduler?.stop();
	await brokerHandle?.close().catch(() => void 0);
	brokerHandle = null;
}
function hardwareRootPresent() {
	return boundGuard !== null || shared;
}
/**
* Recover a DIRTY latch from a process that has NOT booted the root (a CLI, the installer).
*
* The Enclaweder holds the latch and clears it only with two factors it verifies itself (an
* authenticator code or security-key assertion AND a one-time recovery code) or with the operator
* quorum. `humanConfirmed` is no longer accepted as an authority: a process of this user could
* always pass `true`. Nothing here ends an accredited session (finding H4): only the guard that
* opened a device host session closes it, on a clean exit.
*/
async function recoverHardwareRootStandalone(opts) {
	if (!opts.auth) throw new HaltError("recovery: the Enclaweder now holds the latch and clears it only with two factors it verifies (an authenticator code or security key AND a one-time recovery code) or with the operator quorum; 'humanConfirmed' is not an authority. Run: enclawed hardware-root recover");
	if (!brokerDisabled() && await ownerAnswers(brokerSocketPath())) throw new HaltError("recovery: an Enclawed process on this machine owns the Enclaweder; stop it first");
	const paths = opts.hidraw ? [opts.hidraw] : findAllEnclaweders();
	if (paths.length === 0) throw new HaltError("recovery: no enclaweder detected on the bus");
	const guard = new HardwareRootGuard({
		statePath: guardStatePath(opts),
		rootPubkey: opts.rootPubkey
	});
	const devs = paths.map((p) => new Enclaweder(p));
	try {
		const own = (await Promise.all(devs.map((d) => d.getIdentity().then((id) => id.pubkeyRaw.toString("hex")).catch(() => null)))).indexOf(guard.bound?.pubkey ?? "");
		const recovered = await guard.recover(devs[Math.max(own, 0)], opts.auth);
		const serial = guard.bound?.serial;
		return serial ? {
			recovered,
			serial
		} : { recovered };
	} finally {
		for (const d of devs) d.close();
	}
}
/**
* The hardware root as the DEVICES report it (signed answers over fresh nonces), plus every host
* latch cache. Reads only; never binds, never opens a host session. Refuses to open a device that
* a live owner holds: then the owner's health is reported instead.
*/
async function hardwareRootStatusStandalone(opts = {}) {
	const hostLatches = latchesOf(opts);
	if (!brokerDisabled() && await ownerAnswers(brokerSocketPath())) {
		const r = await connectRoot(brokerSocketPath()).catch(() => null);
		return {
			hostLatches,
			owner: r ? r.health() : {
				status: "UNAVAILABLE",
				reason: "owner did not answer"
			},
			devices: []
		};
	}
	const devices = [];
	for (const p of findAllEnclaweders()) {
		let dev = null;
		try {
			dev = new Enclaweder(p);
			const id = await dev.getIdentity();
			const rep = {
				path: p,
				serial: id.serial,
				uid: id.uid.toString("hex"),
				pubkey: id.pubkeyRaw.toString("hex"),
				state: null,
				cert: null,
				sku: null,
				keyProof: null,
				latch: null,
				latchError: null,
				latchErrorCode: null,
				failures: null,
				custody: null
			};
			rep.state = await dev.getStatus().then((s) => s.state).catch(() => null);
			const cert = await dev.getCert().catch(() => null);
			const parsed = cert ? verifyCert(cert, id.uid, id.pubkeyRaw, opts.rootPubkey ?? null) : null;
			rep.cert = !cert ? "missing" : parsed ? "valid" : "invalid";
			if (parsed?.sku) {
				rep.sku = parsed.sku;
				rep.serial = (parsed.sku === "pro" ? "ECPRO-" : "ENCLW-") + id.uid.toString("hex").toUpperCase();
			}
			try {
				rep.latch = await readDeviceLatch(dev, id.pubkeyRaw, id.uid);
				rep.keyProof = true;
				rep.failures = await readFailLog(dev, id.pubkeyRaw, id.uid).catch(() => null);
				const c = await readCustody(dev, id.pubkeyRaw, id.uid).catch(() => null);
				rep.custody = c ? {
					counter: c.counter,
					m: c.m,
					keys: c.keys.map((k) => k.toString("hex"))
				} : null;
			} catch (err) {
				rep.latchError = err instanceof DeviceLatchError ? err.message : String(err);
				rep.latchErrorCode = err instanceof DeviceLatchError ? err.code : null;
				if (rep.latchErrorCode === "bad-signature") rep.keyProof = false;
			}
			if (rep.keyProof === null) {
				const nonce = randomBytes(32);
				rep.keyProof = await dev.challenge(nonce).then((c) => verifyChallenge(id.pubkeyRaw, nonce, c.uid, c.sig)).catch(() => null);
			}
			devices.push(rep);
		} catch (err) {
			devices.push({
				path: p,
				serial: "?",
				uid: "?",
				pubkey: "",
				state: null,
				cert: null,
				sku: null,
				keyProof: null,
				latch: null,
				latchError: err instanceof Error ? err.message : String(err),
				latchErrorCode: null,
				failures: null,
				custody: null
			});
		} finally {
			dev?.close();
		}
	}
	return {
		hostLatches,
		owner: null,
		devices
	};
}
/**
* The host seam for code outside the core TypeScript build: the enterprise edition's sealed
* accreditors. They reach
* THIS hardware root through it (broker client with device attestation, device-held latch, one
* owner per device), never a copy of their own: a second implementation was a second owner of
* the device that bypassed every check here. Installed once per process; a later module instance
* of this file (a test runner's isolation, or a second bundle) leaves the first in place.
*/
const HARDWARE_ROOT_SEAM = Symbol.for("enclawed.hardware-root.v1");
if (!(HARDWARE_ROOT_SEAM in globalThis)) Object.defineProperty(globalThis, HARDWARE_ROOT_SEAM, {
	value: Object.freeze({
		version: 1,
		bootHardwareRoot,
		assertHardwareClean,
		hardwareRootHealth
	}),
	writable: false,
	configurable: false,
	enumerable: false
});
//#endregion
export { openSeal as A, takeoverByFactors as B, relayedAnchorDevice as C, TakenSession as D, FactorError as E, readUnlock as F, verifyUnlockReceipt as H, revokeUnlock as I, sealFrame as L, parseUnlockBody as M, readDeviceEntropy as N, grantUnlock as O, readIdentityLog as P, sealedTotpVerdict as R, RelayedAnchorReadError as S, deriveDeviceKey as T, takeoverFidoChallenge as V, hardwareRootTotpDevice as _, closeHardwareRootSession as a, SessionAnchorRefused as b, hardwareRootHealth as c, hardwareRootPresent as d, hardwareRootRequired as f, hardwareRootStatusStandalone as g, hardwareRootSigningDevice as h, bootHardwareRoot as i, parseIdentityLog as j, identityFingerprint as k, hardwareRootInfo as l, hardwareRootSigning as m, assertHardwareClean as n, closeHardwareRootSessionAsync as o, hardwareRootSessionAnchor as p, attestHardwareRoot as r, hardwareRootCommandSet as s, SOFTWARE_ONLY_NOTICE as t, hardwareRootKeyDerivation as u, recoverHardwareRootStandalone as v, KEY_DERIVE_RESIDUAL as w, decideSessionAnchor as x, requireHardwareRootSessionAnchor as y, spendUnlock as z };
