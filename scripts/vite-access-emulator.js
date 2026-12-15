// Run the same handler as Vercel, with no production credentials or network dependencies.
export function accessEmulator() {
  return {
    name: "access-emulator",
    apply: "serve",
    configureServer(server) {
      process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
      process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
      server.middlewares.use("/api/access", async (req, res) => {
        try {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          req.body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
          const { default: handle } = await import("../api/access.js");
          await handle(req, res);
        } catch {
          res.statusCode = 400;
          res.end();
        }
      });
    },
  };
}
