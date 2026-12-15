import { normalizeTermDateValue } from "./termUtils.js";

// Shared by the browser and booking validation. The caller supplies the
// semester and weekday. A date narrows a recurring meeting to an occurrence.
export function isMeetingInScope(row, date, pattern) {
  if (!row || /^cancel/i.test(String(row.status || row.Status || "").trim())) return false;
  if (date == null) return true;
  const day = normalizeTermDateValue(date);
  if (!day) return false;
  const includesDay = (meeting) => {
    const start = normalizeTermDateValue(meeting?.startDate || row.startDate);
    const end = normalizeTermDateValue(meeting?.endDate || row.endDate);
    return (!start || day >= start) && (!end || day <= end);
  };
  if (pattern || !row.Day || !row.meetingPatterns?.length) return includesDay(pattern);
  const matching = row.meetingPatterns.filter((meeting) =>
    meeting.day === row.Day &&
    (!row["Start Time"] || row["Start Time"] === meeting.startTime) &&
    (!row["End Time"] || row["End Time"] === meeting.endTime),
  );
  return matching.length ? matching.some(includesDay) : includesDay(row);
}

export const DAY_NAMES = {
  M: "Monday", T: "Tuesday", W: "Wednesday", R: "Thursday",
  F: "Friday", S: "Saturday", U: "Sunday",
};

export const dayCodeForDate = (date) => "UMTWRFS"[date.getDay()];

/** Preserve the weekday layout and include actual weekend meetings. */
export const scheduleDays = (rows) => Object.keys(DAY_NAMES).filter(
  (day) => !"SU".includes(day) || rows.some((row) => row.Day === day),
);

// Schedules and date inputs are local calendar values. Keep those fields on
// Waco's clock even when viewing the dashboard from another time zone.
const campusTime = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  year: "numeric", month: "numeric", day: "numeric",
  hour: "numeric", minute: "numeric", hourCycle: "h23",
});

export function campusNow(instant = new Date()) {
  const parts = Object.fromEntries(campusTime.formatToParts(instant).map(({ type, value }) => [type, Number(value)]));
  return new Date(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
}
