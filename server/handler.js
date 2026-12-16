import { localProject, services } from "./firebase.js";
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
        const { auth } = services();
        // Parsing a service account succeeds even after Google stops accepting its key.
        // Exercise the same credential as authenticated requests without reading user data.
        const { credential, projectId } = auth.app.options;
        if (projectId !== localProject && !(await credential.getAccessToken())?.access_token)
          throw new Error("Missing Firebase access token");
        res.statusCode = 204;
        return res.end();
      } catch (error) {
        console.error("Firebase readiness failed", error.code || error.name);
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
