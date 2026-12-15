import { isMeetingInScope, scheduleDays } from "../../utils/scheduleMeetings";
import { getLocationDisplay } from "../../utils/locationService";
import { parseTime } from "../../utils/timeUtils";
import { instructorIds, instructorNames } from "../../utils/facultyFinderUtils";

function nameOf(person) {
  return person?.name || [person?.firstName, person?.lastName].filter(Boolean).join(" ");
}

// Rows from DataContext already represent one meeting. Their meetingPatterns
// describe the other days printed on a course card, not more rows to render.
export function buildFacultyWeek(rows, directory) {
  const byId = new Map(directory.map((person) => [person.id, person]));
  const peopleByName = new Map();
  for (const person of directory) {
    const name = nameOf(person);
    if (!peopleByName.has(name)) peopleByName.set(name, []);
    peopleByName.get(name).push(person);
  }
  const sessions = new Map();
  const labels = new Map();
  const activeRows = rows.filter((row) => isMeetingInScope(row));
  const days = scheduleDays(activeRows);
  for (const row of activeRows) {
    const names = instructorNames(row);
    const ids = instructorIds(row);
    const keys = ids.length ? ids : names.map((name) => {
      const matches = peopleByName.get(name);
      return matches?.length === 1 ? matches[0].id : "name:" + name;
    });
    for (const key of new Set(keys)) {
      const person = byId.get(key) || row.instructors?.find((entry) => entry.id === key);
      const name = nameOf(person) || names[keys.indexOf(key)] || nameOf(row.instructor);
      if (!name || ["Staff", "Unassigned", "TBA"].includes(name)) continue;
      const ambiguous = peopleByName.get(name)?.length > 1;
      const detail = person ? person.email || person.program?.name || key : "Unmatched";
      labels.set(key, ambiguous ? name + " (" + detail + ")" : name);
      if (!sessions.has(key)) sessions.set(key, Object.fromEntries(days.map((day) => [day, []])));
      const meetings = sessions.get(key)[row.Day];
      const start = parseTime(row["Start Time"]);
      const end = parseTime(row["End Time"]);
      if (!meetings || start == null || end == null || start >= end) continue;
      meetings.push({
        id: row.id, start, end, course: row.Course, title: row["Course Title"],
        room: getLocationDisplay(row) || row.Room || "", section: row.Section, rawData: row,
      });
    }
  }
  for (const week of sessions.values()) {
    for (const meetings of Object.values(week)) {
      meetings.sort((a, b) => a.start - b.start || a.end - b.end);
    }
  }
  const label = (key) => labels.get(key) || "";
  const instructors = [...sessions.keys()].sort((a, b) => label(a).localeCompare(label(b)));
  return { byId, instructors, label, sessions, days, activeRows };
}

// Reserve a single buffer on each side of a class. The remaining gap is
// already net of that time and must accommodate only the meeting duration.
export function availableSlots(periods, duration = 30, buffer = 0) {
  const slots = [];
  const dayEnd = 17 * 60;
  let cursor = 8 * 60;
  const addGap = (end) => {
    if (end - cursor >= duration) {
      slots.push({ start: cursor, end, duration: end - cursor });
    }
  };
  for (const period of [...periods].sort((a, b) => a.start - b.start)) {
    if (period.start - buffer >= dayEnd) break;
    addGap(period.start - buffer);
    cursor = Math.max(cursor, period.end + buffer);
    if (cursor >= dayEnd) break;
  }
  addGap(dayEnd);
  return slots;
}

// Keep the ordinary daytime grid stable, extending it for early or late classes.
export function comparisonGrid(selected, sessions, days) {
  let start = 8 * 60;
  let end = 18 * 60;
  for (const id of selected) {
    for (const day of days) {
      for (const meeting of sessions.get(id)?.[day] || []) {
        start = Math.min(start, Math.floor(meeting.start / 60) * 60);
        end = Math.max(end, Math.ceil(meeting.end / 60) * 60);
      }
    }
  }
  return { start, end };
}
