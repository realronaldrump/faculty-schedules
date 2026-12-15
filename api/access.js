import { services } from "../server/firebase.js";
import { AccessError, runAccess } from "../server/access.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Type", "application/json");
  const send = (status, data) => {
    res.statusCode = status;
    res.end(JSON.stringify(data));
  };
  // The release check validates server configuration without assuming a user's identity.
  if (req.method === "GET") {
    try {
      services();
      res.statusCode = 204;
      return res.end();
    } catch {
      return send(503, { error: "Access service unavailable." });
    }
  }
  if (req.method !== "POST") return send(405, { error: "Use POST." });
  const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return send(401, { error: "Please sign in again." });
  try {
    const { db, auth } = services();
    const actor = await auth.verifyIdToken(token, true);
    const input = req.body;
    if (!input || typeof input !== "object" || JSON.stringify(input).length > 2048)
      return send(400, { error: "Invalid access request." });
    const result = await runAccess({ db, auth, actor, input });
    return send(200, result);
  } catch (error) {
    if (error instanceof AccessError) return send(error.status, { error: error.message });
    if (
      [
        "auth/argument-error",
        "auth/id-token-expired",
        "auth/id-token-revoked",
        "auth/user-disabled",
        "auth/user-not-found",
        "auth/invalid-id-token",
      ].includes(error.code)
    )
      return send(401, { error: "Please sign in again." });
    console.error("Access operation failed", error.code || error.name);
    return send(503, { error: "Couldn’t reach the access service. Please try again." });
  }
}
