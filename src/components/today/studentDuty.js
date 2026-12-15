import { normalizeBuildingName } from "../../utils/locationService";
import { dayCodeForDate } from "../../utils/scheduleMeetings";
import { formatTimeRange, parseTime } from "../../utils/timeUtils";
import { getStudentAssignments, isAssignmentActiveOnDate } from "../../utils/studentWorkers";

export function studentsOnDuty(students, date, building) {
  const day = dayCodeForDate(date);
  const time = date.getHours() * 60 + date.getMinutes();
  const results = [];
  for (const student of students) {
    if (student.isActive === false) continue;
    // The combined schedule includes expired shifts. Only older records
    // without individual jobs can use this fallback.
    const jobs = student.jobs?.length ? getStudentAssignments(student) : [{
      schedule: student.weeklySchedule || [],
      buildings: student.primaryBuildings || [],
      jobTitle: "",
    }];
    const activeJobs = jobs.filter((job) => isAssignmentActiveOnDate(job, student, date));
    for (const job of activeJobs) {
      const locations = job.buildings.map(normalizeBuildingName).filter(Boolean);
      if (building && !locations.includes(building)) continue;
      const shift = job.schedule.find((entry) => {
        if (entry.day !== day) return false;
        const start = parseTime(entry.startTime || entry.start);
        const end = parseTime(entry.endTime || entry.end);
        return start != null && end != null && time >= start && time < end;
      });
      if (!shift) continue;
      const shiftStart = parseTime(shift.startTime || shift.start);
      const shiftEnd = parseTime(shift.endTime || shift.end);
      results.push({
        ...student,
        activeJobs,
        currentJob: {
          title: job.jobTitle,
          location: locations.join(", "),
          shiftStart, shiftEnd, shiftTimeStr: formatTimeRange(shiftStart, shiftEnd),
        },
      });
      break;
    }
  }
  return results;
}
