import { isMeetingInScope } from "./scheduleMeetings";

const normalize = (name) => String(name || "").trim().toLowerCase();

export function instructorIds(row) {
  return row.instructorIds?.length ? row.instructorIds : [row.instructorId].filter(Boolean);
}

export function instructorNames(row) {
  return row.instructorNames?.length ? row.instructorNames
    : String(row.Instructor || row.instructorName || [row.instructor?.firstName, row.instructor?.lastName].filter(Boolean).join(" "))
        .split(/\s*[;/]\s*|\s+&\s+|\s+and\s+/i)
        .map((name) => name.replace(/\[[^\]]*\]/g, "").replace(/\([^)]*\)/g, "").trim()).filter(Boolean);
}

export function teachesSection(person, row) {
  const ids = instructorIds(row);
  if (ids.length) return ids.includes(person.id);
  const name = normalize(person.name || [person.firstName, person.lastName].filter(Boolean).join(" "));
  return name && instructorNames(row).some((entry) => normalize(entry) === name);
}

// Name-only rows must not silently select every faculty member with that name.
export function getActiveFacultyList(facultyData = [], scheduleData = []) {
  const ids = new Set();
  const names = new Set();
  const counts = new Map();
  for (const faculty of facultyData) {
    const name = normalize(faculty.name);
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  for (const row of scheduleData) {
    if (!isMeetingInScope(row)) continue;
    const assigned = instructorIds(row);
    if (assigned.length) assigned.forEach((id) => ids.add(id));
    else instructorNames(row).forEach((name) => names.add(normalize(name)));
  }
  return facultyData.filter((faculty) => {
    const name = normalize(faculty.name);
    return ids.has(faculty.id) || (counts.get(name) === 1 && names.has(name));
  });
}
