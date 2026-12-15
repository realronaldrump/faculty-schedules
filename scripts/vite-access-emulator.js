// Run the same handler as Vercel, with no production credentials or network dependencies.
export function accessEmulator() {
  return {
    name: "access-emulator",
    apply: "serve",
    configureServer(server) {
      process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
      process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
      for (const name of ["access", "operations"])
        server.middlewares.use("/api/" + name, async (req, res) => {
          try {
            const chunks = [];
            for await (const chunk of req) chunks.push(chunk);
            req.body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
            const { default: handle } = await (name === "access"
              ? import("../api/access.js")
              : import("../api/operations.js"));
            await handle(req, res);
          } catch {
            res.statusCode = 400;
            res.end();
          }
        });
    },
  };
}
