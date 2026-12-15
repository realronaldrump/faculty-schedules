import { services } from "./firebase.js";
import { AccessError } from "./access.js";

// Both endpoints require the dashboard's Firebase identity and intentionally
// have no cross-origin access or ambient cookies.
export function authenticated(operation, maxBytes = 2048) {
  return async function handle(req, res) {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Type", "application/json");
    const send = (status, data) => {
      res.statusCode = status;
      res.end(JSON.stringify(data));
    };
    if (req.method === "GET") {
      try {
        services();
        res.statusCode = 204;
        return res.end();
      } catch {
        return send(503, { error: "Service unavailable." });
      }
    }
    if (req.method !== "POST") return send(405, { error: "Use POST." });
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return send(401, { error: "Please sign in again." });
    const input = req.body;
    if (
      !input ||
      typeof input !== "object" ||
      Array.isArray(input) ||
      Buffer.byteLength(JSON.stringify(input)) > maxBytes
    )
      return send(400, { error: "Invalid request." });
    try {
      const { db, auth } = services();
      const actor = await auth.verifyIdToken(token, true);
      return send(200, await operation({ db, auth, actor, input }));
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
      console.error("Request failed", error.code || error.name);
      return send(503, { error: "Couldn’t confirm the change. Refresh and try again." });
    }
  };
}
