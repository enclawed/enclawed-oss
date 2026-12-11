import { t as isApprovalNotFoundError } from "./approval-errors-CyIPtlF8.js";
import "./error-runtime-2eoyQwlp.js";
import { t as resolveApprovalOverGateway } from "./approval-gateway-resolver-BOLVkUls.js";
import "./approval-gateway-runtime-Daz1Oony.js";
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
