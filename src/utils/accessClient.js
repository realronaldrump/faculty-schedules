import { auth } from "../firebase";

export const accessAction = (action, input, user) =>
  authenticatedRequest("/api/access", action, input, user);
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
    throw new Error(data?.error || "Couldn’t confirm the change. Check your connection and try again.");
  }
  return data;
}
