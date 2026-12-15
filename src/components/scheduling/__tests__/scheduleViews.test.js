import { describe, expect, it } from "vitest";
import { availableSlots, buildFacultyWeek, comparisonGrid } from "../facultySchedule";
import { buildRoomWeek, groupRoomPatterns, meetingPattern, roomGridStart, layoutRoomEvents, roomDayStats } from "../roomSchedule";
import { campusNow, dayCodeForDate, isMeetingInScope } from "../../../utils/scheduleMeetings";
import { getFacultyLocationAtTime, getRoomOccupancy } from "../../../utils/facultyLocationUtils";
import { getActiveFacultyList } from "../../../utils/facultyFinderUtils";
import { studentsOnDuty } from "../../today/studentDuty";
import { getStudentAssignments, summarizePayroll, parseOptionalHourlyRate } from "../../../utils/studentWorkers";

const people = [
  { id: "one", name: "Jo Smith", email: "one@example.edu" },
  { id: "two", name: "Jo Smith", email: "two@example.edu" },
];
const room = "Goebel 102";
const patterns = ["M", "W", "F"].map((day) => ({ day, startTime: "7:30", endTime: "8:30" }));
const rows = patterns.map((entry) => ({
  id: "course-" + entry.day, _originalId: "course", Room: room, Day: entry.day,
  "Start Time": entry.startTime, "End Time": entry.endTime,
  Course: "HSD 1001", Section: "01", instructorIds: ["one"], instructorNames: ["Jo Smith"],
  meetingPatterns: patterns,
}));

describe("class meetings", () => {
  it("separates namesakes and treats each day as a single meeting", () => {
    const data = [...rows, { ...rows[0], id: "other", instructorIds: ["two"], "Start Time": "18:30", "End Time": "20:20" }];
    const week = buildFacultyWeek(data, people);
    expect(week.label("one")).toContain("one@example.edu");
    expect(week.sessions.get("one").M).toHaveLength(1);
    expect(week.sessions.get("two").M[0].start).toBe(1110);
    expect(comparisonGrid(week.instructors, week.sessions, week.days)).toEqual({ start: 420, end: 1260 });
    expect(getActiveFacultyList(people, rows)).toEqual([people[0]]);
    const options = { scheduleData: rows, asOfTime: new Date("2026-12-14T08:00:00") };
    expect(getFacultyLocationAtTime({ ...options, faculty: people[0] })).toMatchObject({ status: "teaching", hasConflict: false });
    expect(getFacultyLocationAtTime({ ...options, faculty: people[1] }).status).not.toBe("teaching");
    expect(getRoomOccupancy(options).get(room).occupants).toHaveLength(1);
  });

  it("applies buffers once, includes exact fits and clips openings to 8–5", () => {
    expect(availableSlots([{ start: 450, end: 600 }, { start: 690, end: 1200 }], 60, 15))
      .toEqual([{ start: 615, end: 675, duration: 60 }]);
    expect(availableSlots([{ start: 1110, end: 1200 }])).toEqual([{ start: 480, end: 1020, duration: 540 }]);
    expect(availableSlots([{ start: 480, end: 960 }], 60, 15)).toEqual([]);
  });

  it("uses inclusive meeting dates, section date fallback, and ignores canceled sections", () => {
    const row = {
      ...rows[0], startDate: "2026-09-01", endDate: "2026-12-30",
      meetingPatterns: [{ ...patterns[0], endDate: "2026-11-02" }, patterns[1]],
    };
    expect(isMeetingInScope(row, "2026-11-02")).toBe(true);
    expect(isMeetingInScope(row, "2026-11-09")).toBe(false);
    expect(isMeetingInScope(row, "2026-10-02", { startDate: "2026-10-05" })).toBe(false);
    expect(isMeetingInScope(row, "2026-08-31")).toBe(false);
    expect(isMeetingInScope({ status: "Canceled" })).toBe(false);
    expect(isMeetingInScope({ Status: "CANCELLED" }, "2026-11-02")).toBe(false);
  });

  it("shows Saturday classes in Central time and avoids inferring weekend office hours", () => {
    const asOfTime = campusNow(new Date("2026-06-20T13:00:00Z"));
    expect(dayCodeForDate(asOfTime)).toBe("S");
    expect(asOfTime.getHours()).toBe(8);
    expect(campusNow(new Date("2026-12-19T14:00:00Z")).getHours()).toBe(8);
    const weekend = { ...rows[0], Day: "S", meetingPatterns: [{ ...patterns[0], day: "S" }] };
    const faculty = { ...people[0], office: "Goebel 101" };
    expect(getFacultyLocationAtTime({ faculty, scheduleData: [weekend], asOfTime }).status).toBe("teaching");
    expect(getFacultyLocationAtTime({ faculty, scheduleData: [], asOfTime }).status).toBe("not-available");
    expect(getRoomOccupancy({ scheduleData: [weekend], asOfTime }).size).toBe(1);
  });

  it("draws real overlaps separately and counts only occupied minutes once for utilization", () => {
    const sessions = [["07:30", "09:30"], ["08:30", "10:00"], ["10:00", "11:00"], ["18:30", "20:00"]]
      .map(([start, end]) => ({ "Start Time": start, "End Time": end }));
    const events = layoutRoomEvents(sessions);
    expect(events.map(({ lane, lanes }) => [lane, lanes])).toEqual([[0, 2], [1, 2], [0, 1], [0, 1]]);
    expect(roomDayStats(events)).toMatchObject({ sessions: 4, hours: 5 });
    expect(roomDayStats(events).utilization).toBeCloseTo(100 / 3);
  });

  it("keeps the correct section and pattern in the weekly grid and calendar export", () => {
    const tuesday = { ...rows[0], _originalId: "section-2", Day: "T", Section: "02", meetingPatterns: [{ ...patterns[0], day: "T" }] };
    const data = [...rows, tuesday, { ...tuesday, status: "Canceled", _originalId: "skip" }];
    const { schedule } = buildRoomWeek(data, [room], "all");
    expect(schedule[room].T).toHaveLength(1);
    expect(meetingPattern(schedule[room].T[0])).toBe("T");
    expect(roomGridStart(schedule[room].T)).toBe(420);
    expect(groupRoomPatterns(schedule).map((item) => item.__pattern)).toEqual(["MWF", "T"]);
    const restricted = buildRoomWeek(data, [room, "Goebel 200"], "mw", true);
    expect(Object.keys(restricted.schedule)).toEqual([room]);
    expect(groupRoomPatterns(restricted.schedule).map((item) => item.__pattern)).toEqual(["MW"]);
  });
});

describe("student shifts and payroll", () => {
  const schedule = [{ day: "M", start: "09:00", end: "11:00" }];
  const job = { weeklySchedule: schedule, jobTitle: "Assistant", startDate: "2026-01-01", location: ["Goebel"] };
  const student = { id: "one", startDate: job.startDate, weeklySchedule: schedule };
  it("never resurrects an ended job through the aggregate weekly schedule", () => {
    const date = new Date("2026-12-14T09:30:00");
    const ended = { ...job, endDate: "2026-12-11" };
    expect(studentsOnDuty([{ ...student, jobs: [ended] }], date)).toEqual([]);
    expect(studentsOnDuty([{ ...student, jobs: [job, ended] }], date)[0].activeJobs).toHaveLength(1);
    expect(studentsOnDuty([student], date)).toHaveLength(1);
  });
  it("calculates the known subtotal and weighted rate independently of unpriced hours", () => {
    const jobs = [{ ...job, hourlyRate: "$12.50" }, { ...job, hourlyRate: "" }];
    const data = getStudentAssignments({ jobs }).map((a) => ({ ...a, student }));
    expect(summarizePayroll(data)).toMatchObject({
      totalHours: 4, avgRate: 12.5, totalPay: 25, unpricedHours: 2, unpricedCount: 1,
    });
    expect(summarizePayroll([data[1]])).toMatchObject({ avgRate: null, totalPay: null });
    expect(parseOptionalHourlyRate("0.00")).toBe(0);
    expect(parseOptionalHourlyRate("abc")).toBeNull();
    expect(parseOptionalHourlyRate(-5)).toBeNull();
  });
});
