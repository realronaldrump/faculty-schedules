import { describe, it, expect } from "vitest";
import { accessStage, isBaylor, draftLink } from "../access";
import { canViewPage } from "../owner";

describe("dashboard entry", () => {
  const old = { status: "active", email: "someone@baylor.edu" };
  it("keeps legacy accounts active and never mistakes a missing profile for pending", () => {
    expect(accessStage(old, false)).toBe("active");
    expect(accessStage({ ...old, needsVerification: true }, false)).toBe("verify");
    expect(accessStage({ ...old, disabled: true }, true)).toBe("disabled");
    expect(accessStage(null, true)).toBe("error");
    expect(accessStage({ status: "pending" }, true)).toBe("error");
    expect(accessStage({ status: "pending", requestId: "real" }, true)).toBe("pending");
  });
  it("keeps owner pages private and scopes the request inbox", () => {
    expect(canViewPage("admin/access-requests", {})).toBe(false);
    expect(canViewPage("admin/access-requests", { delegated: true })).toBe(true);
    expect(canViewPage("admin/accounts", { delegated: true })).toBe(false);
    expect(canViewPage("admin/user-activity", { delegated: true })).toBe(false);
  });
  it("prepares a non-secret invitation for the exact mailbox", () => {
    expect(isBaylor("a@baylor.edu.example")).toBe(false);
    expect(isBaylor("a@baylor.edu")).toBe(true);
    const message=decodeURIComponent(draftLink("a@baylor.edu","invite",Date.UTC(2026,11,21,20)));
    expect(message).toContain("Dec 21, 2026");
    expect(message).not.toContain("7 days");
    expect(decodeURIComponent(draftLink("a@baylor.edu", "invite"))).toContain(
      "https://faculty-schedules.vercel.app/?access=request",
    );
  });
});
