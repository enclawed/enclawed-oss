import { t as isApprovalNotFoundError } from "./approval-errors-xaiASvNv.js";
import "./error-runtime-Dq6MWYdl.js";
import { t as resolveApprovalOverGateway } from "./approval-gateway-resolver-FvoL3oHA.js";
import "./approval-gateway-runtime-DM5Y2ccU.js";
//#region extensions/matrix/src/exec-approval-resolver.ts
async function resolveMatrixApproval(params) {
	await resolveApprovalOverGateway({
		cfg: params.cfg,
		approvalId: params.approvalId,
		decision: params.decision,
		senderId: params.senderId,
		gatewayUrl: params.gatewayUrl,
		clientDisplayName: `Matrix approval (${params.senderId?.trim() || "unknown"})`
	});
}
//#endregion
export { isApprovalNotFoundError, resolveMatrixApproval };
