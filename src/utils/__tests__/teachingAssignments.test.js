import { describe, expect, it } from "vitest";
import { withTeachingAssignments } from "../teachingAssignments";

describe("teaching assignments in the directory and email lists", () => {
  it("counts a shared section once per instructor across recurring meetings", () => {
    const people = [{ id: "a", name: "Alex A" }, { id: "b", name: "Taylor B" }];
    const course = { courseCode: "ABC 1234", section: "01", term: "Fall 2026", instructorAssignments: [{ personId: "a" }, { personId: "b" }] };
    const result = withTeachingAssignments(people, [
      { ...course, id: "1", Day: "M" }, { ...course, id: "2", Day: "W" },
      { ...course, section: "02", status: "Canceled" },
      { ...course, section: "03", term: "Spring 2026" },
    ], "Fall 2026");
    expect(result.map(({ courseCount }) => courseCount)).toEqual([1, 1]);
    expect(result[0].courses).toHaveLength(1);
  });

  it("looks up ambiguous names across the entire roster before filtering to adjuncts", () => {
    const people = [{ id: "a", name: "Alex A" }, { id: "b", name: "Alex A" }];
    const assignments = withTeachingAssignments([people[0]], [
      { id: "1", instructorName: "Alex A" },
      { id: "2", instructorName: "Alex A", instructorId: "b" },
    ], "", people);
    expect(assignments[0].courseCount).toBe(0);
  });
});
