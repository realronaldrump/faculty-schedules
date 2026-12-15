import { assignMeetingPatternSpaces } from "./meetingPatternUtils";
import { getMaxEnrollment } from "./enrollmentUtils";
import { termCodeFromLabel } from "./termUtils";
import { parseTime } from "./timeUtils";

export function buildEditRow(row) {
  const days = row.meetingPatterns?.map((p) => p.day).filter(Boolean) || [];
  return {
    ...row,
    Day: days.length ? [...new Set(days)].join("") : row.Day,
    maxEnrollment: getMaxEnrollment(row) ?? "",
  };
}

function replacePrimary(source, id) {
  const previous = source.instructorAssignments || [];
  const idFor = (entry) => entry.personId || entry.instructorId || entry.id;
  const primary =
    previous.find((x) => x.isPrimary) || previous.find((x) => idFor(x) === source.instructorId);
  const old = source.instructorId || (primary && idFor(primary)) || source.instructorIds?.[0];
  const other = previous.filter((x) => idFor(x) && idFor(x) !== old && idFor(x) !== id);
  // Existing assignment IDs are authoritative. Preserve secondary IDs on legacy sections.
  if (!previous.length)
    for (const personId of source.instructorIds || []) {
      if (personId && personId !== old && personId !== id) other.push({ personId });
    }
  const selected = previous.find((x) => idFor(x) === id);
  if (id)
    other.unshift({
      ...selected,
      personId: id,
      percentage: selected?.percentage ?? primary?.percentage ?? 100,
    });
  const instructorAssignments = other.map((entry, i) => ({
    ...entry,
    personId: idFor(entry),
    isPrimary: i === 0,
  }));
  const instructorIds = [...new Set(instructorAssignments.map(idFor))];
  return { instructorIds, instructorId: instructorIds[0] || null, instructorAssignments };
}

// A display row is only one meeting group within a section. Write a patch against
// the stored section so a filter or a derived default can never trim its other meetings.
export function scheduleChanges(source, before, draft, normalized) {
  const diff = (field) => String(draft[field] ?? "") !== String(before[field] ?? "");
  const patch = {};
  if (diff("maxEnrollment")) {
    const raw = draft.maxEnrollment;
    if (raw !== "" && (!Number.isInteger(Number(raw)) || Number(raw) < 0))
      throw new Error("Enter a whole number for capacity.");
    patch.maxEnrollment = raw === "" ? null : Number(raw);
  }
  if (diff("Course")) {
    for (const key of [
      "courseCode",
      "program",
      "subject",
      "subjectCode",
      "catalogNumber",
      "courseLevel",
      "credits",
    ])
      if (normalized[key] !== undefined) patch[key] = normalized[key];
    if (source.courseId) patch.courseId = normalized.courseCode.replace(/\s+/g, "_");
  }
  for (const [field, key] of [
    ["Course Title", "courseTitle"],
    ["CRN", "crn"],
    ["Section", "section"],
    ["Status", "status"],
  ])
    if (diff(field)) patch[key] = String(draft[field] ?? "").trim();
  if (diff("Term")) {
    patch.term = normalized.term;
    patch.termCode = termCodeFromLabel(patch.term);
  }
  if (diff("instructorId")) Object.assign(patch, replacePrimary(source, draft.instructorId));
  const modeChanged = diff("isOnline") || diff("onlineMode");
  if (modeChanged)
    Object.assign(patch, { isOnline: normalized.isOnline, onlineMode: normalized.onlineMode });
  const moveRoom = diff("Room") || diff("isOnline");
  const changingTime = ["Day", "Start Time", "End Time"].some(diff);
  if (moveRoom || changingTime || modeChanged) {
    if (
      moveRoom &&
      !normalized.isOnline &&
      draft.Room &&
      !normalized.spaceIds?.length &&
      !/no room needed/i.test(draft.Room)
    )
      throw new Error("Choose a valid room.");
    const meetings = source.meetingPatterns || [];
    const targets = new Set(before._meetingIndices ?? meetings.map((_, i) => i));
    const selected = meetings.filter((_, i) => targets.has(i));
    if (meetings.length && selected.length !== targets.size)
      throw new Error("The meeting changed. Reload before editing.");
    const asyncMode = normalized.isOnline && normalized.onlineMode === "asynchronous";
    if (asyncMode && targets.size < meetings.length)
      throw new Error("A section with other meetings cannot be changed to asynchronous here.");
    const days = [...new Set(String(draft.Day || "").split(""))];
    if (
      !asyncMode &&
      changingTime &&
      days.length &&
      (parseTime(draft["Start Time"]) == null || parseTime(draft["End Time"]) == null)
    )
      throw new Error("Enter a valid start and end time.");
    const slots = assignMeetingPatternSpaces(meetings, source);
    const apply = (entry, day) => ({
      ...entry,
      ...(changingTime ? { day, startTime: draft["Start Time"], endTime: draft["End Time"] } : {}),
      ...(moveRoom
        ? { spaceIds: normalized.spaceIds, spaceDisplayNames: normalized.spaceDisplayNames }
        : {}),
    });
    if (asyncMode) patch.meetingPatterns = [];
    else if (diff("Day") || !meetings.length) {
      const replacements = days.map((day) =>
        apply(selected.find((p) => p.day === day) || selected[0] || {}, day),
      );
      if (!slots.length) patch.meetingPatterns = replacements;
      else
        patch.meetingPatterns = slots.flatMap((entry, i) =>
          targets.has(i) ? (i === Math.min(...targets) ? replacements : []) : [entry],
        );
    } else {
      patch.meetingPatterns = slots.map((entry, i) =>
        targets.has(i) ? apply(entry, entry.day) : entry,
      );
    }
    if (moveRoom || asyncMode) {
      if (normalized.isOnline)
        patch.meetingPatterns = patch.meetingPatterns.map((m) => ({
          ...m,
          spaceIds: [],
          spaceDisplayNames: [],
        }));
      for (const key of ["spaceIds", "spaceDisplayNames"])
        patch[key] = patch.meetingPatterns.length
          ? [...new Set(patch.meetingPatterns.flatMap((m) => m[key] || []))]
          : normalized[key] || [];
      patch.locationType = patch.spaceIds.length ? "room" : "no_room";
      patch.locationLabel = patch.spaceIds.length ? "" : "No Room Needed";
    }
  }
  return patch;
}
