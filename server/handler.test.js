import { expect, it, vi } from "vitest";
import access from "../api/access.js";
import operations from "../api/operations.js";

const getAccessToken = vi.hoisted(() => vi.fn());

vi.mock("./firebase.js", () => ({
  localProject: "demo-faculty-schedules",
  services: () => ({
    auth: { app: { options: { projectId: "live", credential: { getAccessToken } } } },
  }),
}));

async function check(handler) {
  const res = { setHeader: vi.fn(), end: vi.fn() };
  await handler({ method: "GET", headers: {} }, res);
  expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store");
  return res;
}

it.each([["access", access], ["operations", operations]])(
  "%s rejects a parseable credential that cannot authenticate, then recovers",
  async (_, handler) => {
    getAccessToken.mockRejectedValueOnce(new Error("invalid_grant: Invalid JWT Signature"));
    const failed = await check(handler);
    expect(failed.statusCode).toBe(503);
    expect(failed.end).toHaveBeenCalledWith(JSON.stringify({ error: "Service unavailable." }));

    getAccessToken.mockResolvedValueOnce({ access_token: "test-token", expires_in: 3600 });
    const healthy = await check(handler);
    expect(healthy.statusCode).toBe(204);
    expect(healthy.end).toHaveBeenCalledWith();
  },
);
