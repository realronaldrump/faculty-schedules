// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const trackingMocks = vi.hoisted(() => ({
  getActivitySessionId: vi.fn(() => "session-1"),
  logUserActivityEvent: vi.fn(() => Promise.resolve("session-1")),
  recordActivityDuration: vi.fn(() => Promise.resolve()),
  setActivityContext: vi.fn(),
  touchPresence: vi.fn(() => Promise.resolve()),
}));

let authState;

vi.mock("../contexts/AuthContext.jsx", () => ({
  useAuth: () => authState,
}));

vi.mock("../utils/activityTracking", () => ({
  buildActivityActor: ({ user, userProfile }) => ({
    uid: user.uid,
    email: userProfile.email,
    displayName: userProfile.displayName,
  }),
  ...trackingMocks,
}));

import useUserActivityTracker from "./useUserActivityTracker";

const buildAuthState = () => ({
  user: {
    uid: "owner",
    email: "owner@example.com",
    displayName: "Owner",
  },
  userProfile: {
    email: "owner@example.com",
    displayName: "Owner",
  },
  loading: false,
  isOwner: true,
});

describe("useUserActivityTracker", () => {
  beforeEach(() => {
    authState = buildAuthState();
    Object.values(trackingMocks).forEach((mock) => mock.mockClear());
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("does not log another page entry when the profile heartbeat refreshes without navigation", async () => {
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(0);
    const { rerender } = renderHook(() =>
      useUserActivityTracker({
        currentPage: "dashboard",
        isAuthenticated: true,
      }),
    );

    await waitFor(() => {
      expect(trackingMocks.logUserActivityEvent).toHaveBeenCalledTimes(1);
    });

    nowSpy.mockReturnValue(60_000);
    authState = buildAuthState();
    await act(async () => {
      rerender();
    });

    expect(trackingMocks.logUserActivityEvent).toHaveBeenCalledTimes(1);
  });

  it("does not log owner-only pages for other accounts", async () => {
    authState = { ...buildAuthState(), isOwner: false };
    renderHook(() =>
      useUserActivityTracker({ currentPage: "admin/accounts", search: "?tab=payroll", isAuthenticated: true }),
    );
    await act(async () => {});
    expect(trackingMocks.logUserActivityEvent).not.toHaveBeenCalled();
    expect(trackingMocks.setActivityContext).toHaveBeenLastCalledWith({ actor: null, currentPage: "" });
  });

  it("records the prior page when the route really changes", async () => {
    let currentPage = "dashboard";
    const { rerender } = renderHook(() =>
      useUserActivityTracker({ currentPage, isAuthenticated: true }),
    );

    await waitFor(() => {
      expect(trackingMocks.logUserActivityEvent).toHaveBeenCalledTimes(1);
    });

    currentPage = "people/directory";
    await act(async () => {
      rerender();
    });

    expect(trackingMocks.logUserActivityEvent).toHaveBeenLastCalledWith(
      expect.objectContaining({
        currentPage: "people/directory",
        previousPage: "dashboard",
      }),
    );
  });

  it("tracks switches to Payroll without treating unrelated filters as visits", () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);
    const { rerender } = renderHook((search) => useUserActivityTracker({
      currentPage: "scheduling/student-workers", search, isAuthenticated: true,
    }), { initialProps: "?tab=schedule" });
    now.mockReturnValue(61000);
    rerender("?tab=payroll&private=never-report");
    rerender("?private=changed&tab=payroll");
    expect(trackingMocks.logUserActivityEvent.mock.calls.map(([event]) => event.currentPage))
      .toEqual(["scheduling/student-workers", "analytics/student-worker-analytics"]);
    expect(trackingMocks.recordActivityDuration).toHaveBeenCalledWith(expect.objectContaining({
      currentPage: "scheduling/student-workers", durationMinutes: 1,
    }));
    expect(trackingMocks.setActivityContext).toHaveBeenLastCalledWith(expect.objectContaining({
      currentPage: "analytics/student-worker-analytics",
    }));
  });

  it("records elapsed time separately while the page stays visible", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-30T16:00:00Z"));
    renderHook(() =>
      useUserActivityTracker({
        currentPage: "dashboard",
        isAuthenticated: true,
      }),
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    expect(trackingMocks.recordActivityDuration).toHaveBeenCalledTimes(1);
    expect(trackingMocks.recordActivityDuration).toHaveBeenCalledWith(
      expect.objectContaining({
        currentPage: "dashboard",
        durationMinutes: 1,
      }),
    );
    vi.useRealTimers();
  });
});
