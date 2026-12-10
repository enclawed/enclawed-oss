import { n as resolvePreferredEnclawedTmpDir } from "./tmp-enclawed-dir-Dv5ezX8B.js";
import "./temp-path-nV95kq2o.js";
import { n as movePathToTrash$1 } from "./browser-maintenance-BbgFJkHT.js";
import "./browser-config-BbYO8loA.js";
import os from "node:os";
//#region extensions/browser/src/browser/trash.ts
async function movePathToTrash(targetPath) {
	return await movePathToTrash$1(targetPath, { allowedRoots: [os.homedir(), resolvePreferredEnclawedTmpDir()] });
}
//#endregion
export { movePathToTrash as t };
