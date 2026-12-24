import { apiRequest } from "./apiClient.js";

export async function fetchTransactionReview(transactionId, signal) {
  const response = await apiRequest(`/transactions/${encodeURIComponent(transactionId)}/review`, { protectedRequest: true, signal });
  if (!response?.success || !Array.isArray(response.data?.transactions)) throw new Error("Invalid review response.");
  return response.data;
}

export async function resolveTransactionReview(transactionId, payload) {
  const response = await apiRequest(`/transactions/${encodeURIComponent(transactionId)}/review`, {
    method: "PATCH", protectedRequest: true, payload
  });
  if (!response?.success || !Array.isArray(response.data?.transactions)) throw new Error("Unexpected review response. Refresh or retry the same decision.");
  return response.data;
}
