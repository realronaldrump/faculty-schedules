import { describe, it, expect } from "vitest";
import { scheduleChanges, buildEditRow } from "../scheduleEdits";

const patterns = ["M", "W", "F"].map((day) => ({
  day,
  startTime: "9:00 AM",
  endTime: "9:50 AM",
  startDate: "2026-08-21",
  endDate: "2026-11-12",
  raw: "MWF 9-9:50",
  spaceIds: ["A:1"],
  spaceDisplayNames: ["A 1"],
}));
const lab = { ...patterns[0], day: "T", spaceIds: ["B:2"], spaceDisplayNames: ["B 2"] };
const source = {
  courseCode: "HSD 1301",
  maxEnrollment: 24,
  instructorId: "a",
  instructorIds: ["a"],
  instructorAssignments: [{ personId: "a", isPrimary: true, percentage: 100 }],
  meetingPatterns: [...patterns, lab],
  spaceIds: ["A:1", "B:2"],
  spaceDisplayNames: ["A 1", "B 2"],
};
const filtered = {
  Course: "HSD 1301",
  Day: "M",
  "Start Time": "9:00 AM",
  "End Time": "9:50 AM",
  instructorId: "a",
  maxEnrollment: 24,
  _meetingIndices: [0, 1, 2],
  meetingPatterns: patterns,
  Room: "A 1",
};
const edit = (draft, fields = {}) =>
  scheduleChanges(source, buildEditRow(filtered), { ...buildEditRow(filtered), ...draft }, fields);
describe("Editing a filtered section", () => {
  it("keeps the entire recurring meeting in the editor", () =>
    expect(buildEditRow(filtered).Day).toBe("MWF"));
  it("only saves the edited field, preserving other rooms, dates and meetings", () => {
    expect(edit({ maxEnrollment: "25" })).toEqual({ maxEnrollment: 25 });
  });
  it("changes time only on the selected meeting, maintaining dates", () => {
    const patch = edit({ "Start Time": "8:30 AM" });
    expect(patch.meetingPatterns.slice(0, 3)).toEqual(
      patterns.map((p) => ({ ...p, startTime: "8:30 AM" })),
    );
    expect(patch.meetingPatterns[3]).toEqual(lab);
  });
  it("replaces one instructor and preserves a co-instructor", () => {
    expect(edit({ instructorId: "b" }).instructorIds).toEqual(["b"]);
    const team = {
      ...source,
      instructorIds: ["a", "c"],
      instructorAssignments: [
        { personId: "a", isPrimary: true, percentage: 60 },
        { personId: "c", isPrimary: false, percentage: 40 },
      ],
    };
    const patch = scheduleChanges(team, filtered, { ...filtered, instructorId: "b" }, {});
    expect(patch.instructorIds).toEqual(["b", "c"]);
    expect(patch.instructorAssignments.map((x) => x.percentage)).toEqual([60, 40]);
  });
});
