/**
 * Faculty Location Utilities
 *
 * Core logic for determining faculty locations at a given timestamp.
 * Used by the Faculty Finder feature to answer "Where is X right now?"
 *
 * Time conventions:
 * - All times use 12-hour AM/PM format (e.g., "9:30 AM")
 * - Day codes: M, T, W, R, F, S, U
 * - Interval matching: start <= T < end (exclusive end)
 * - Office hours: 8 AM - 5 PM Central Time
 */

import { parseTime } from "./timeUtils";
import { getLocationDisplay, splitMultiRoom } from "./locationService";
import { dayCodeForDate, isMeetingInScope } from "./scheduleMeetings";
import { teachesSection } from "./facultyFinderUtils";

// Office hours in minutes from midnight (8 AM - 5 PM)
const OFFICE_HOURS_START = 8 * 60; // 8:00 AM = 480 minutes
const OFFICE_HOURS_END = 17 * 60; // 5:00 PM = 1020 minutes

// A flattened row carries all sibling days for its course card. Restrict
// location lookups to this occurrence to avoid duplicate conflict warnings.
function dayMeetings(schedule, date) {
  const day = dayCodeForDate(date);
  if (schedule.Day) {
    if (schedule.Day !== day || !isMeetingInScope(schedule, date)) return [];
    return [{ day, startTime: schedule["Start Time"], endTime: schedule["End Time"] }];
  }
  return (schedule.meetingPatterns || []).filter(
    (pattern) => pattern.day === day && isMeetingInScope(schedule, date, pattern),
  );
}

/**
 * Status types for faculty location
 */
export const LOCATION_STATUS = {
  TEACHING: "teaching",
  IN_OFFICE: "in-office",
  FREE: "free",
  NOT_AVAILABLE: "not-available",
  UNKNOWN: "unknown",
};

/**
 * Get the location status for a single faculty member at a given time
 * @param {Object} params
 * @param {Object} params.faculty - Faculty member object
 * @param {Array} params.scheduleData - All schedule data
 * @param {Date} [params.asOfTime] - Timestamp to check (default: now)
 * @returns {Object} Location status object
 */
export const getFacultyLocationAtTime = ({
  faculty,
  scheduleData,
  asOfTime = new Date(),
}) => {
  if (!faculty) {
    return {
      status: LOCATION_STATUS.UNKNOWN,
      statusLabel: "Unknown",
      currentLocation: null,
      nextLocation: null,
      office: null,
      hasConflict: false,
      conflictDetails: null,
    };
  }

  const dayCode = dayCodeForDate(asOfTime);
  const currentMinutes = asOfTime.getHours() * 60 + asOfTime.getMinutes();
  const office = faculty.office || faculty.officeSpaceId || null;
  const currentAssignments = [];
  let nextLocation = null;
  for (const schedule of scheduleData || []) {
    if (!teachesSection(faculty, schedule)) continue;
    for (const pattern of dayMeetings(schedule, asOfTime)) {
      const startMinutes = parseTime(pattern.startTime);
      const endMinutes = parseTime(pattern.endTime);
      if (startMinutes == null || endMinutes == null || startMinutes >= endMinutes || currentMinutes >= endMinutes) continue;
      const meeting = {
        course: schedule.Course || schedule.courseCode || "",
        section: schedule.Section || schedule.section || "",
        room: getLocationDisplay(schedule) || schedule.Room || "",
        startTime: pattern.startTime,
        endTime: pattern.endTime,
        startMinutes,
        endMinutes,
        isOnline: schedule.isOnline || (schedule.Room || "").toLowerCase().includes("online"),
      };
      if (startMinutes <= currentMinutes) currentAssignments.push(meeting);
      else if (!nextLocation || startMinutes < nextLocation.startMinutes) nextLocation = meeting;
    }
  }

  // Determine status
  if (currentAssignments.length > 0) {
    // Currently teaching
    const hasConflict = currentAssignments.length > 1;
    // Pick primary: earliest start, then alphabetically by course
    const primary = currentAssignments.sort((a, b) => {
      if (a.startMinutes !== b.startMinutes)
        return a.startMinutes - b.startMinutes;
      return (a.course || "").localeCompare(b.course || "");
    })[0];

    return {
      status: LOCATION_STATUS.TEACHING,
      statusLabel: primary.isOnline ? "Teaching (Online)" : "Teaching",
      currentLocation: primary,
      nextLocation,
      office,
      hasConflict,
      conflictDetails: hasConflict ? currentAssignments : null,
    };
  }

  // Not teaching - check office hours
  const withinOfficeHours = dayCode !== "S" && dayCode !== "U" &&
    currentMinutes >= OFFICE_HOURS_START && currentMinutes < OFFICE_HOURS_END;

  if (withinOfficeHours && office) {
    return {
      status: LOCATION_STATUS.IN_OFFICE,
      statusLabel: "In Office",
      currentLocation: {
        room: office,
        isOffice: true,
      },
      nextLocation,
      office,
      hasConflict: false,
      conflictDetails: null,
    };
  }

  if (withinOfficeHours) {
    return {
      status: LOCATION_STATUS.FREE,
      statusLabel: "Free",
      currentLocation: null,
      nextLocation,
      office,
      hasConflict: false,
      conflictDetails: null,
    };
  }

  // Outside office hours
  return {
    status: LOCATION_STATUS.NOT_AVAILABLE,
    statusLabel: "Not Available",
    currentLocation: null,
    nextLocation,
    office,
    hasConflict: false,
    conflictDetails: null,
  };
};

/**
 * Get location status for all faculty members
 * @param {Object} params
 * @param {Array} params.facultyData - All faculty data
 * @param {Array} params.scheduleData - All schedule data
 * @param {Date} [params.asOfTime] - Timestamp to check
 * @param {Object} [params.options] - Filter options
 * @returns {Array} Array of { faculty, locationStatus }
 */
export const getAllFacultyLocations = ({
  facultyData,
  scheduleData,
  asOfTime = new Date(),
  options = {},
}) => {
  const {
    excludeAdjuncts = true,
    programFilter = null,
    statusFilter = null,
  } = options;

  const results = [];

  for (const faculty of facultyData || []) {
    // Filter by adjunct status
    if (excludeAdjuncts && faculty.isAdjunct) continue;

    // Filter by program
    if (programFilter && programFilter.length > 0) {
      const programName = faculty.program?.name || faculty.program || "";
      if (!programFilter.includes(programName)) continue;
    }

    const locationStatus = getFacultyLocationAtTime({
      faculty,
      scheduleData,
      asOfTime,
    });

    // Filter by status
    if (statusFilter && statusFilter.length > 0) {
      if (!statusFilter.includes(locationStatus.status)) continue;
    }

    results.push({
      faculty,
      locationStatus,
    });
  }

  return results;
};

/**
 * Get room occupancy at a given time
 * @param {Object} params
 * @param {Array} params.scheduleData - All schedule data
 * @param {Date} [params.asOfTime] - Timestamp to check
 * @param {Object} [params.options] - Options
 * @returns {Map} Map of room -> { occupants, isOccupied }
 */
export const getRoomOccupancy = ({
  scheduleData,
  asOfTime = new Date(),
}) => {
  const currentMinutes = asOfTime.getHours() * 60 + asOfTime.getMinutes();
  const roomMap = new Map();
  for (const row of scheduleData || []) {
    const active = dayMeetings(row, asOfTime).find((pattern) => {
      const start = parseTime(pattern.startTime);
      const end = parseTime(pattern.endTime);
      return start != null && end != null && currentMinutes >= start && currentMinutes < end;
    });
    if (!active) continue;
    const rooms = splitMultiRoom(getLocationDisplay(row) || row.Room || "");
    for (const room of rooms) {
      if (!room || /^(tba|online|no room needed|general assignment)/i.test(room)) continue;
      if (!roomMap.has(room)) roomMap.set(room, { room, occupants: [], isOccupied: true });
      roomMap.get(room).occupants.push({
        facultyName: row.instructorNames?.join(" / ") || row.Instructor || row.instructorName || "",
        course: row.Course || row.courseCode || "",
        section: row.Section || row.section || "",
        startTime: active.startTime,
        endTime: active.endTime,
      });
    }
  }
  return roomMap;
};

/**
 * Get quick statistics for the current view
 * @param {Array} facultyLocations - Result from getAllFacultyLocations
 * @returns {Object} Stats object
 */
export const getLocationStats = (facultyLocations) => {
  const stats = {
    total: facultyLocations.length,
    teaching: 0,
    inOffice: 0,
    free: 0,
    notAvailable: 0,
    conflicts: 0,
  };

  for (const { locationStatus } of facultyLocations) {
    switch (locationStatus.status) {
      case LOCATION_STATUS.TEACHING:
        stats.teaching++;
        break;
      case LOCATION_STATUS.IN_OFFICE:
        stats.inOffice++;
        break;
      case LOCATION_STATUS.FREE:
        stats.free++;
        break;
      case LOCATION_STATUS.NOT_AVAILABLE:
        stats.notAvailable++;
        break;
      default:
        break;
    }

    if (locationStatus.hasConflict) {
      stats.conflicts++;
    }
  }

  return stats;
};

/**
 * Sort faculty locations by various criteria
 * @param {Array} facultyLocations - Array from getAllFacultyLocations
 * @param {string} sortBy - Sort field: 'name', 'room', 'status'
 * @param {string} sortOrder - 'asc' or 'desc'
 * @returns {Array} Sorted array
 */
export const sortFacultyLocations = (
  facultyLocations,
  sortBy = "name",
  sortOrder = "asc",
) => {
  const sorted = [...facultyLocations];

  const statusOrder = {
    [LOCATION_STATUS.TEACHING]: 1,
    [LOCATION_STATUS.IN_OFFICE]: 2,
    [LOCATION_STATUS.FREE]: 3,
    [LOCATION_STATUS.NOT_AVAILABLE]: 4,
    [LOCATION_STATUS.UNKNOWN]: 5,
  };

  sorted.sort((a, b) => {
    let comparison = 0;

    switch (sortBy) {
      case "name":
        comparison = (a.faculty.name || "").localeCompare(b.faculty.name || "");
        break;
      case "room": {
        const roomA = a.locationStatus.currentLocation?.room || "";
        const roomB = b.locationStatus.currentLocation?.room || "";
        comparison = roomA.localeCompare(roomB);
        break;
      }
      case "status": {
        const orderA = statusOrder[a.locationStatus.status] ?? 99;
        const orderB = statusOrder[b.locationStatus.status] ?? 99;
        comparison = orderA - orderB;
        break;
      }
      default:
        comparison = 0;
    }

    return sortOrder === "desc" ? -comparison : comparison;
  });

  return sorted;
};

/**
 * Extract unique buildings from room occupancy map
 * @param {Map} roomOccupancy - Result from getRoomOccupancy
 * @returns {Array} Array of { building, rooms: [] }
 */
export const groupRoomsByBuilding = (roomOccupancy) => {
  const buildingMap = new Map();

  for (const [room, data] of roomOccupancy) {
    // Extract building from room string (e.g., "FCS 103" -> "FCS")
    const match = room.match(/^([A-Z]+)/i);
    const building = match ? match[1].toUpperCase() : "Other";

    if (!buildingMap.has(building)) {
      buildingMap.set(building, []);
    }

    buildingMap.get(building).push(data);
  }

  // Sort buildings alphabetically, then rooms within each
  const result = [];
  const sortedBuildings = [...buildingMap.keys()].sort();

  for (const building of sortedBuildings) {
    const rooms = buildingMap
      .get(building)
      .sort((a, b) => a.room.localeCompare(b.room));
    result.push({ building, rooms });
  }

  return result;
};
