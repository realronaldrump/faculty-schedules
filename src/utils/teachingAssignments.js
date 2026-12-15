import { buildCourseSectionKey } from "./courseUtils";
import { isCancelledStatus } from "./hygieneCore";
import { normalizeTermLabel, termCodeFromLabel } from "./termUtils";

const normalizeNameKey = (value) =>
  value === undefined || value === null
    ? ""
    : String(value).trim().toLowerCase().replace(/\s+/g, " ");

const getPersonNameKeys = (person = {}) => {
  const keys = new Set();
  const firstName = person.firstName || "";
  const lastName = person.lastName || "";
  [
    person.name,
    `${firstName} ${lastName}`,
    `${lastName}, ${firstName}`,
  ].forEach((value) => {
    const key = normalizeNameKey(value);
    if (key && key !== ",") keys.add(key);
  });
  return keys;
};

const splitInstructorNameText = (value) => {
  if (!value || typeof value !== "string") return [];
  return value
    .split(/\s*(?:;|\n|\s+\/\s+|\s+and\s+|\s+&\s+)\s*/i)
    .map((name) => name.trim())
    .filter((name) => name && name.toLowerCase() !== "unassigned");
};

const getScheduleInstructorNames = (schedule = {}) => {
  const names = new Set();
  const addName = (value) => {
    splitInstructorNameText(value).forEach((name) => names.add(name));
  };

  if (Array.isArray(schedule.instructorNames)) {
    schedule.instructorNames.forEach(addName);
  }
  addName(schedule.instructorName);
  addName(schedule.Instructor);
  return Array.from(names);
};

const getScheduleInstructorIds = (schedule = {}) => {
  const ids = new Set();
  const addId = (value) => {
    if (value) ids.add(String(value));
  };

  if (Array.isArray(schedule.instructorIds)) {
    schedule.instructorIds.forEach(addId);
  }
  addId(schedule.instructorId);
  addId(schedule.InstructorId);

  if (Array.isArray(schedule.instructorAssignments)) {
    schedule.instructorAssignments.forEach((assignment) => {
      addId(assignment?.personId || assignment?.instructorId || assignment?.id);
    });
  }

  return Array.from(ids);
};

export const indexTeachingAssignments = (
  scheduleData = [],
  people = [],
  { resolvePersonId, onAmbiguousName, sectionKey = buildCourseSectionKey } = {},
) => {
  const coursesByInstructorId = new Map();
  if (!Array.isArray(scheduleData)) return coursesByInstructorId;

  const personIdByName = new Map();
  (Array.isArray(people) ? people : []).forEach((person) => {
    if (!person?.id) return;
    getPersonNameKeys(person).forEach((nameKey) => {
      if (!personIdByName.has(nameKey)) {
        personIdByName.set(nameKey, person.id);
      } else if (personIdByName.get(nameKey) !== person.id) {
        personIdByName.set(nameKey, null);
      }
    });
  });

  const seenByInstructor = new Map();
  scheduleData.forEach((schedule) => {
    if (!schedule || isCancelledStatus(schedule.status || schedule.Status)) return;
    const sectionIdentity = sectionKey(schedule) || schedule._originalId || schedule.id;

    // Only fall back to names for legacy sections with no instructor IDs.
    // A namesake must never gain a course already assigned to someone else.
    const instructorIds = new Set(
      getScheduleInstructorIds(schedule).map((id) => resolvePersonId?.(id) || id),
    );
    if (!instructorIds.size) {
      getScheduleInstructorNames(schedule).forEach((name) => {
        const personId = personIdByName.get(normalizeNameKey(name));
        if (personId === null) onAmbiguousName?.(schedule, name);
        if (personId) instructorIds.add(personId);
      });
    }

    instructorIds.forEach((instructorId) => {
      if (!coursesByInstructorId.has(instructorId)) {
        coursesByInstructorId.set(instructorId, []);
        seenByInstructor.set(instructorId, new Set());
      }
      const seen = seenByInstructor.get(instructorId);
      if (sectionIdentity && seen.has(sectionIdentity)) return;
      seen.add(sectionIdentity);
      coursesByInstructorId.get(instructorId).push(schedule);
    });
  });

  return coursesByInstructorId;
};

const filterSchedulesBySelectedTerm = (
  scheduleData = [],
  selectedSemester = "",
) => {
  if (!Array.isArray(scheduleData)) return [];
  if (!selectedSemester) return scheduleData;

  const normalizedSelected =
    normalizeTermLabel(selectedSemester) || String(selectedSemester).trim();
  const selectedCode =
    termCodeFromLabel(normalizedSelected) || termCodeFromLabel(selectedSemester);

  return scheduleData.filter((schedule) => {
    const scheduleTerm =
      schedule.term ||
      schedule.Term ||
      schedule.semester ||
      schedule.Semester ||
      "";
    const normalizedScheduleTerm =
      normalizeTermLabel(scheduleTerm) || String(scheduleTerm).trim();
    if (normalizedScheduleTerm && normalizedScheduleTerm === normalizedSelected) {
      return true;
    }

    const scheduleCode =
      schedule.termCode ||
      schedule.TermCode ||
      schedule.semesterCode ||
      schedule.SemesterCode ||
      termCodeFromLabel(scheduleTerm);
    if (selectedCode && scheduleCode && String(scheduleCode) === String(selectedCode)) {
      return true;
    }

    return false;
  });
};

// Shared by the directory and recipient filters. Count each section once,
// even when its recurring meetings arrive as separate schedule rows.
export function withTeachingAssignments(faculty, schedules, semester, directory = faculty) {
  const index = indexTeachingAssignments(filterSchedulesBySelectedTerm(schedules, semester), directory);
  return faculty.map((person) => {
    const sections = index.get(person.id) || [];
    return {
      ...person,
      courseCount: sections.length,
      courses: sections.map((schedule) => ({
        courseCode: schedule.courseCode || schedule.Course || "",
        courseTitle: schedule.courseTitle || schedule["Course Title"] || "",
        section: schedule.section || schedule.Section || "",
        term: schedule.term || schedule.Term || "",
        credits: schedule.credits ?? schedule.Credits ?? "",
        level: schedule.courseLevel,
        program: schedule.program,
      })),
    };
  });
}
