import { afterEach, describe, expect, it, vi } from "vitest";
import { accessAction } from "../accessClient";

const mocks = vi.hoisted(() => ({
  user: { getIdToken: async () => "test-session" },
  trackFailure: vi.fn(),
}));
vi.mock("../../firebase", () => ({ auth: { currentUser: mocks.user } }));
vi.mock("../activityTracking", () => ({ trackFailure: mocks.trackFailure }));

describe("access service reporting", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it.each([503, "offline"])("reports %s without recording account information", async (failure) => {
    vi.stubGlobal("fetch", async () => {
      if (failure === "offline") throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ error: "Private server details" }), { status: failure });
    });
    await expect(accessAction("invite", { email: "private@example.edu" })).rejects.toThrow();
    expect(mocks.trackFailure.mock.calls).toEqual([["access_update", { code: "unavailable" }]]);
  });

  it.each([400, 403, 409])("excludes a normal rejected action (%i)", async (status) => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status }));
    await expect(accessAction("disable", {})).rejects.toThrow();
    expect(mocks.trackFailure).not.toHaveBeenCalled();
  });
});
