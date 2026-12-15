// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StudentWorkerAnalytics from "../../analytics/StudentWorkerAnalytics";
import RoomSchedules from "../RoomSchedules";
import LiveView from "../../LiveView";
import { downloadCSVFile } from "../../../utils/csvUtils";

const rooms = ["Goebel 101", "Mary Gibbs Jones 112"];
const days = ["M", "T", "S"];
const meetings = days.map((day, i) => ({
  Course: "HSD 100" + i, id: String(i), Day: day, Room: rooms[i === 2 ? 1 : 0],
  Instructor: "Jo Smith", Term: "Fall 2026", Section: "01",
  "Start Time": "10:00", "End Time": "11:00",
  meetingPatterns: [{ day, startTime: "10:00", endTime: "11:00" }],
}));
const loadPeople = vi.fn();
const refreshSchedules = vi.fn();
const studentData = ["12.50", ""].map((rate, i) => ({
  id: "s" + i, name: "Student " + i, startDate: "2026-07-01",
  jobs: [{ hourlyRate: rate, weeklySchedule: [{ day: "M", start: "09:00", end: "11:00" }] }],
}));
const term = { term: "Fall 2026", startDate: "2026-08-01", endDate: "2026-12-31" };
vi.mock("../../../contexts/DataContext", () => ({
  useData: () => ({
    studentData, scheduleData: meetings, selectedSemester: "Fall 2026", selectedSemesterMeta: term,
    facultyData: [{ id: "p", name: "Jo Smith" }], rawPeople: [],
  }),
}));
vi.mock("../../../contexts/PeopleContext", () => ({
  usePeople: () => ({ loadPeople }),
}));
vi.mock("../../../contexts/ScheduleContext", () => ({
  useSchedules: () => ({
    selectedTermMeta: term, selectedSemester: term.term, refreshSchedules,
    lastRefreshedAt: new Date("2026-12-05T16:05:00Z"),
  }),
}));
vi.mock("../../../contexts/AppConfigContext", () => ({ useAppConfig: () => ({}) }));
vi.mock("../../../contexts/TutorialContext", () => ({ useTutorial: () => ({}) }));
vi.mock("../../../utils/csvUtils", () => ({ downloadCSVFile: vi.fn() }));

const button = (name) => screen.getByRole("button", { name });
const click = (name) => fireEvent.click(button(name));
const choose = (name, value) => {
  click(name);
  fireEvent.click(within(screen.getByRole("listbox")).getByText(value));
};

describe("scheduling screens", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it("uses dark type on the gold card for a class in progress", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-01T16:30:00Z")); // Tuesday, 10:30 in Waco
      render(<MemoryRouter><RoomSchedules embedded /></MemoryRouter>);
      const current = button(/View HSD 1001/).parentElement;
      expect(current).toHaveClass("bg-baylor-gold", "text-baylor-green");
      expect(current).not.toHaveClass("text-white");
    } finally {
      vi.useRealTimers();
    }
  });

  it("prevents old room and week filters leaking into calendar or building selections", () => {
    render(<MemoryRouter><RoomSchedules embedded /></MemoryRouter>);
    choose("Room", rooms[0]);
    click("Week");
    choose("Week pattern", "MWF");
    click("Export CSV");
    expect(downloadCSVFile.mock.calls[0][2].map((entry) => entry[1])).toEqual(["Monday"]);
    click("Calendar");
    click("Export CSV");
    expect(downloadCSVFile.mock.calls[1][2].map((entry) => entry[1])).toEqual(["Monday", "Tuesday"]);
    expect(document.querySelector('[role="button"] button, button button')).toBeNull();
    choose("Building", "Mary Gibbs Jones");
    expect(button("Room")).toHaveTextContent("All rooms");
    expect(screen.getByText("Select a Room")).toBeInTheDocument();
  });

  it("uses a known-rate subtotal with unpriced shifts, and labels the affected assignment", () => {
    render(<MemoryRouter><StudentWorkerAnalytics embedded /></MemoryRouter>);
    expect(screen.getByText("Incomplete payroll estimate.")).toBeInTheDocument();
    expect(screen.getByText("$12.50")).toBeInTheDocument();
    expect(screen.getByText("$25.00")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Assignments/ }));
    expect(screen.getByText("Missing rate")).toBeInTheDocument();
  });

  it("refreshes underlying data, offers retry, and shows Saturday classes", async () => {
    refreshSchedules.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<MemoryRouter><LiveView /></MemoryRouter>);
    expect(screen.getByText(/Schedule refreshed/)).toBeInTheDocument();
    click("Refresh data");
    await screen.findByRole("alert");
    expect(loadPeople).toHaveBeenCalledWith({ force: true, throwOnError: true });
    click("Retry");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(refreshSchedules).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByTitle("Set as-of time"));
    fireEvent.change(screen.getByLabelText("As of date"), { target: { value: "2026-12-05" } });
    fireEvent.change(screen.getByLabelText("As of time"), { target: { value: "10:30" } });
    expect(screen.getByText("HSD 1002 01")).toBeInTheDocument();
  });
});
