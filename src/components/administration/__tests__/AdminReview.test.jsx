// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminDataExportsPage from "../AdminDataExportsPage";
import AppSettings from "../AppSettings";
import RecentChangesPage from "../RecentChangesPage";

const mocks = vi.hoisted(() => {
  const termOptions = [{ term: "Fall 2026", termCode: "202640" }];
  return {
    terms: {
      termOptions,
      selectedSemester: "Fall 2026",
      availableSemesters: ["Fall 2026"],
      getTermByLabel: (value) => termOptions.find((term) => term.term === value),
    },
    config: { termConfig: { codeToSeason: { 40: "Fall" }, seasonOrder: ["Fall"] } },
    loadRecentChanges: vi.fn(),
    count: vi.fn(),
    notify: vi.fn(),
    remove: vi.fn(),
  };
});

vi.mock("../../../firebase", () => ({ db: {}, COLLECTIONS: { SCHEDULES: "schedules" } }));
vi.mock("firebase/firestore", () => ({
  collection: (_, name) => name,
  doc: (_, name, id) => name + "/" + id,
  getDoc: async () => ({ data: () => ({}) }),
  getCountFromServer: mocks.count,
  query: vi.fn(),
  where: vi.fn(),
}));
vi.mock("../../../utils/changeLogger", () => ({}));
vi.mock("../../../utils/termDataUtils", () => ({}));
vi.mock("../../../utils/importLifecycleUtils", () => ({ deleteSemesterImport: mocks.remove }));
vi.mock("../BuildingManagement", () => ({ default: () => null }));
vi.mock("../SpaceManagement", () => ({ default: () => null }));
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
vi.mock("../../../contexts/ScheduleContext", () => ({ useSchedules: () => mocks.terms }));
vi.mock("../../../contexts/AppConfigContext", () => ({ useAppConfig: () => mocks.config }));
vi.mock("../../../contexts/DataContext", () => ({
  useData: () => ({ loadRecentChanges: mocks.loadRecentChanges, recentChanges: [] }),
}));
vi.mock("../../../contexts/UIContext", () => ({ useUI: () => ({ showNotification: mocks.notify }) }));

beforeEach(() => {
  mocks.count.mockResolvedValue({ data: () => ({ count: 2 }) });
  mocks.loadRecentChanges.mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("Administration review", () => {
  it("discloses the full directory and payroll scope and explains missing reservation dates", () => {
    render(<AdminDataExportsPage />);
    expect(screen.getByRole("button", { name: /export all operational/i }))
      .toHaveAccessibleDescription(/entire directory with Baylor IDs.*hourly rates.*weekly pay/i);
    expect(screen.getByRole("button", { name: /^export people$/i }))
      .toHaveAccessibleDescription(/all semesters.*Baylor IDs/i);
    expect(screen.getByRole("button", { name: /export student worker assignments/i }))
      .toHaveAccessibleDescription(/hourly rates.*weekly pay/i);
    fireEvent.click(screen.getByLabelText("Selected semester"));
    expect(screen.getByText(/room reservations will be omitted/i)).toBeVisible();
    expect(screen.getByRole("button", { name: /export room reservations/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /^export people$/i })).toBeEnabled();
  });

  it("distinguishes an unavailable log from an empty shared log and labels its controls", async () => {
    mocks.loadRecentChanges.mockResolvedValueOnce(false);
    render(<RecentChangesPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not load/i);
    expect(screen.queryByText(/no changes found/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /refresh/i }));
    expect(await screen.findByText(/shared change log is empty/i)).toBeVisible();
    expect(screen.queryByText(/complete audit/i)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /back to dashboard/i })).toBeVisible();
    expect(screen.getByRole("searchbox", { name: /search changes/i })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /filters/i }));
    for (const label of ["Action", "Collection", "Source"]) {
      expect(screen.getByRole("button", { name: label })).toBeVisible();
    }
  });

  it("prevents deleting a semester when section counts fail, then keeps shared rooms after retry", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.count.mockRejectedValueOnce(new Error("Network error"));
    mocks.remove.mockResolvedValue({ schedulesDeleted: 2 });
    render(<AppSettings />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not load section counts/i);
    fireEvent.click(screen.getByRole("button", { name: "Show details for Fall 2026" }));
    expect(screen.getByLabelText("Start date")).toBeVisible();
    expect(screen.getByLabelText("End date")).toBeVisible();
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Delete" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete semester" }));
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith("202640", expect.objectContaining({
      cleanupOrphanedRooms: false, cleanupOrphanedPeople: false, expectedScheduleCount: 2,
    })));
  });
});
