// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FacultyHub from "../FacultyHub";

const loadProgramsMock = vi.fn();
const loadPeopleMock = vi.fn();
let programsLoaded;
const meetings = ["M", "W", "F"].map((day) => ({ day, startTime: "18:30", endTime: "20:00" }));
const scheduleData = meetings.map(({ day, startTime, endTime }) => ({
  id: "course-" + day, Course: "HSD 1234", Day: day, Room: "Goebel 102",
  "Start Time": startTime, "End Time": endTime, instructorIds: ["p1"],
  instructorNames: ["Jordan Patel"], meetingPatterns: meetings,
}));

vi.mock("../../../contexts/DataContext", () => ({
  useData: () => ({
    scheduleData,
    facultyData: [{ id: "p1", name: "Jordan Patel", program: { name: "Design" } }],
    loadPrograms: loadProgramsMock,
    programsLoaded,
  }),
}));
vi.mock("../../../contexts/ScheduleContext", () => ({
  useSchedules: () => ({ selectedSemester: "Fall 2026" }),
}));
vi.mock("../../../contexts/PeopleContext", () => ({
  usePeople: () => ({ loadPeople: loadPeopleMock }),
}));

function mountTab(tab) {
  render(
    <MemoryRouter initialEntries={["/scheduling/faculty?tab=" + tab]}>
      <FacultyHub />
    </MemoryRouter>,
  );
}

describe("faculty scheduling", () => {
  beforeEach(() => {
    loadProgramsMock.mockClear();
    loadPeopleMock.mockClear();
    programsLoaded = false;
  });
  afterEach(cleanup);

  it.each(["compare", "meetings"])("loads the programs for %s on first visit", async (tab) => {
    mountTab(tab);
    await waitFor(() => expect(loadProgramsMock).toHaveBeenCalled());
  });

  it("does not reload programs after changing tabs", async () => {
    programsLoaded = true;
    mountTab("compare");
    fireEvent.click(screen.getByText("Group Meetings"));
    await waitFor(() => expect(loadPeopleMock).toHaveBeenCalled());
    expect(loadProgramsMock).not.toHaveBeenCalled();
  });

  it("checks a later start inside an available window and links to date-specific booking", () => {
    mountTab("meetings");
    fireEvent.click(screen.getByRole("button", { name: "Jordan Patel" }));
    fireEvent.click(screen.getByText("Find Available Times"));
    fireEvent.click(screen.getAllByText("8:00 AM – 5:00 PM")[0]);
    expect(screen.getByRole("dialog", { name: "Rooms without classes" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Meeting time" }));
    fireEvent.click(screen.getByText("4:00 PM – 5:00 PM"));
    expect(screen.getByText("Monday · 4:00 PM – 5:00 PM")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Check reservations" })).toHaveAttribute("href", "/scheduling/rooms?tab=reservations");
  });

  it("renders one evening block per meeting and carries the person through each tab", () => {
    mountTab("compare");
    fireEvent.click(screen.getByText("Add faculty member…"));
    fireEvent.click(screen.getByText("Jordan Patel"));
    expect(screen.getAllByText("HSD 1234")).toHaveLength(3);
    expect(screen.getAllByText(/6:30 PM/)).toHaveLength(3);
    fireEvent.click(screen.getByText("Group Meetings"));
    expect(screen.getByText("Select Attendees (1 selected)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "View availability for Jordan Patel" }));
    expect(screen.getAllByText("8:00 AM – 5:00 PM")).toHaveLength(5);
    fireEvent.click(screen.getByText("Compare Schedules"));
    expect(screen.getAllByText("HSD 1234")).toHaveLength(3);
  });
});
