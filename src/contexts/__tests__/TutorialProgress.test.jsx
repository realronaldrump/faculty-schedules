// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { TUTORIALS, TutorialProvider, useTutorial } from "../TutorialContext";
import { logUserActivityEvent } from "../../utils/activityTracking";
import { markTutorialCompleted } from "../../utils/tutorialProgress";

vi.mock("../AuthContext.jsx", () => ({ useAuth: () => ({ user: { uid: "learner" } }) }));
vi.mock("../../utils/activityTracking", () => ({
  buildActivityActor: ({ user }) => user,
  logUserActivityEvent: vi.fn(async () => {}),
}));
vi.mock("../../utils/tutorialProgress", () => ({
  subscribeTutorialProgress: vi.fn(),
  updateTutorialStep: vi.fn(async () => {}),
  markTutorialStarted: vi.fn(async () => {}),
  markTutorialCompleted: vi.fn(async () => {}),
  resetTutorialProgress: vi.fn(async () => {}),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("only reports a completed tutorial after progress is saved and allows a retry", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const { result } = renderHook(useTutorial, { wrapper: TutorialProvider });
  const tour = TUTORIALS["room-reservations"];
  act(() => result.current.startTutorial(tour.id, tour.steps.length - 1));
  markTutorialCompleted.mockRejectedValueOnce(new Error("unavailable"));
  await act(() => result.current.endTutorial(true));
  expect(logUserActivityEvent).not.toHaveBeenCalled();
  expect(result.current.activeTutorial?.id).toBe(tour.id);
  expect(result.current.tutorialError).toMatch(/save/i);
  expect(result.current.isTutorialEnding).toBe(false);
  await act(() => result.current.endTutorial(true));
  expect(result.current.activeTutorial).toBeNull();
  expect(logUserActivityEvent).toHaveBeenCalledTimes(1);
  expect(logUserActivityEvent).toHaveBeenCalledWith(expect.objectContaining({
    actionKey: "tutorial_completed",
    currentPage: "scheduling/rooms?tab=reservations",
  }));
});
