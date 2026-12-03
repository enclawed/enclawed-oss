import fs from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
/** The niceness the device's owner asks for, where the system grants it. */
const DEVICE_OWNER_NICE = -5;
const IONICE = ["/usr/bin/ionice", "/bin/ionice"];
/**
* Lower this process (and so everything it starts from now on) to at least AGENT_NICE, and its
* I/O to best-effort priority 7 where ionice exists. Never raises; errors are ignored.
*/
function lowerForAgentWork() {
	try {
		if (os.getPriority() < 5) os.setPriority(5);
	} catch {}
	const ionice = IONICE.find((p) => {
		try {
			return fs.statSync(p).isFile();
		} catch {
			return false;
		}
	});
	if (ionice) try {
		spawnSync(ionice, [
			"-c2",
			"-n7",
			"-p",
			String(process.pid)
		], {
			stdio: "ignore",
			env: {},
			timeout: 2e3
		});
	} catch {}
}
/**
* Raise this process (the hardware root's owner) to DEVICE_OWNER_NICE when the system grants
* it; otherwise leave it as it is. Returns the niceness in effect.
*/
function raiseForDeviceWork() {
	try {
		if (os.getPriority() > DEVICE_OWNER_NICE) os.setPriority(DEVICE_OWNER_NICE);
	} catch {}
	try {
		return os.getPriority();
	} catch {
		return 0;
	}
}
//#endregion
export { raiseForDeviceWork as n, lowerForAgentWork as t };
