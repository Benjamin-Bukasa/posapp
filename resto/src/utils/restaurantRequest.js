import { apiPost, apiPatch } from "../services/apiClient";
import useRestaurantApprovalStore from "../stores/restaurantApprovalStore";
export async function restaurantRequest(path, body, method = "POST") {
  const tokens = { ...(body.approvalTokens || {}) };
  for (let attempt = 0; attempt < 5; attempt++) {
    const payload = {
      ...body,
      ...(Object.keys(tokens).length ? { approvalTokens: tokens } : {}),
    };
    try {
      return await (method === "PATCH" ? apiPatch : apiPost)(path, payload);
    } catch (error) {
      if (!error.data?.approvalRequired) throw error;
      const data = error.data;
      const token = await useRestaurantApprovalStore
        .getState()
        .ask({
          action: data.action,
          orderId: data.orderId || body.id,
          revision: data.revision ?? body.revision,
          payload,
        });
      tokens[data.action] = token;
    }
  }
  throw new Error("Validation responsable incomplète. Réessayez.");
}
