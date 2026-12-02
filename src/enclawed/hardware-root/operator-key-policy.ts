// The policy setting hardwareRoot.operatorKeyOnHost ("refuse" | "allow"), as the resolved
// Enclawed policy says: the admin policy is authoritative, the user's enclawed.json only tightens
// it (boot-posture.ts resolveBootPolicy, policy-tighten.ts); the open flavor without an admin
// policy takes the user's file as the policy. A file that cannot be read or parsed: "refuse".
import fs from "node:fs";
import { resolveDefaultConfigPath } from "../../infra/workspace-dir.js";
import { getActiveAdminPolicy } from "../admin-policy.js";
import { resolveBootPolicy } from "../boot-posture.js";
import { getFlavor } from "../flavor.js";
import { extractPolicyBlock } from "../policy-loader.js";

export type OperatorKeyOnHost = "refuse" | "allow";

export function operatorKeyOnHostSetting(env: NodeJS.ProcessEnv = process.env): OperatorKeyOnHost {
  try {
    let doc: unknown;
    try {
      doc = JSON.parse(fs.readFileSync(resolveDefaultConfigPath({ env }).path, "utf8"));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        return "refuse";
      }
    }
    const { policy } = resolveBootPolicy({
      flavor: getFlavor(env),
      admin: getActiveAdminPolicy(),
      userBlock: extractPolicyBlock(doc),
    });
    return policy.hardwareRoot.operatorKeyOnHost;
  } catch {
    return "refuse";
  }
}
