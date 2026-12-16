import { auth } from "../firebase";
import { trackFailure } from "./activityTracking";

export async function accessAction(action, input, user = auth.currentUser) {
  try {
    return await authenticatedRequest("/api/access", action, input, user);
  } catch (error) {
    // Never include the address, decision, or response body in activity reports.
    const unavailable = error.status >= 500 || error.name === "TimeoutError" ||
      error.code === "auth/network-request-failed" || error instanceof TypeError;
    if (unavailable && user && auth.currentUser === user) {
      trackFailure("access_update", { code: "unavailable" });
    }
    throw error;
  }
}

export async function authenticatedRequest(endpoint, action, input = {}, user = auth.currentUser) {
  if (!user || user !== auth.currentUser) throw new Error("Please sign in again.");
  const token = await user.getIdToken();
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ ...input, action }),
    signal: AbortSignal.timeout(25000),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.state) {
    const error = new Error(data?.error || "Couldn’t confirm the change. Check your connection and try again.");
    error.status = response.status;
    throw error;
  }
  return data;
}
