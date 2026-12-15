import { isMeetingInScope, scheduleDays, DAY_NAMES } from "../../utils/scheduleMeetings";
import { splitMultiRoom } from "../../utils/locationService";
import { parseTime } from "../../utils/timeUtils";

export function meetingPattern(row) {
  const days = new Set(row.meetingPatterns?.map((entry) => entry.day));
  if (row.Day) days.add(row.Day);
  return Object.keys(DAY_NAMES).filter((day) => days.has(day)).join("");
}

export function buildRoomWeek(rows, rooms, mode, onlyInUse = false) {
  const days = mode === "all" ? scheduleDays(rows) : [...mode.toUpperCase()];
  const schedule = Object.fromEntries(rooms.map((room) => [
    room, Object.fromEntries(days.map((day) => [day, []])),
  ]));
  const seen = new Set();
  for (const row of rows) {
    if (!days.includes(row.Day) || !isMeetingInScope(row)) continue;
    const start = parseTime(row["Start Time"]);
    const end = parseTime(row["End Time"]);
    if (start == null || end == null || start >= end) continue;
    for (const room of splitMultiRoom(row.Room)) {
      const sessions = schedule[room]?.[row.Day];
      if (!sessions) continue;
      const key = [row._originalId || row.CRN || row.id, row.Day, start, end, room].join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      sessions.push(row);
    }
  }
  for (const [room, byDay] of Object.entries(schedule)) {
    const daysInRoom = Object.values(byDay);
    if (onlyInUse && !daysInRoom.some((sessions) => sessions.length)) delete schedule[room];
    for (const sessions of daysInRoom) {
      sessions.sort((a, b) => parseTime(a["Start Time"]) - parseTime(b["Start Time"]));
    }
  }
  return { days, schedule };
}

// The pattern view draws one block per recurring section in each room.
// Only merge occurrences belonging to the same section and time.
export function groupRoomPatterns(week) {
  const groups = new Map();
  for (const [room, byDay] of Object.entries(week)) {
    for (const [day, sessions] of Object.entries(byDay)) {
      for (const row of sessions) {
        const key = [room, row._originalId || row.CRN || row.id, row["Start Time"], row["End Time"]].join("|");
        const item = groups.get(key) || { ...row, __room: room, __pattern: "" };
        item.__pattern += day;
        groups.set(key, item);
      }
    }
  }
  return [...groups.values()];
}

export function roomGridStart(rows) {
  return rows.reduce((earliest, row) => {
    const start = parseTime(row["Start Time"]);
    return start == null ? earliest : Math.min(earliest, Math.floor(start / 60) * 60);
  }, 8 * 60);
}

// Overlapping classes share a row/column, then regain the full width at
// the next clear interval. A back-to-back pair can use the same lane.
export function layoutRoomEvents(items) {
  const events = items.map((item) => ({
    item, start: parseTime(item["Start Time"]), end: parseTime(item["End Time"]),
  })).filter(({ start, end }) => start != null && end != null && end > start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  let first = 0;
  while (first < events.length) {
    let next = first;
    let end = events[first].end;
    const laneEnds = [];
    while (next < events.length && events[next].start < end) {
      const event = events[next++];
      const free = laneEnds.findIndex((until) => until <= event.start);
      event.lane = free === -1 ? laneEnds.length : free;
      laneEnds[event.lane] = event.end;
      end = Math.max(end, event.end);
    }
    while (first < next) events[first++].lanes = laneEnds.length;
  }
  return events;
}

// Count occupied minutes exactly once. Total class hours include evenings,
// while utilization measures only the advertised 8 am–5 pm window.
export function roomDayStats(sessions) {
  let minutes = 0;
  let daytime = 0;
  let until = 0;
  for (const { start, end } of sessions) {
    const from = Math.max(until, start);
    minutes += Math.max(0, end - from);
    daytime += Math.max(0, Math.min(17 * 60, end) - Math.max(8 * 60, from));
    until = Math.max(until, end);
  }
  return { sessions: sessions.length, hours: minutes / 60, utilization: daytime / (9 * 60) * 100 };
}
