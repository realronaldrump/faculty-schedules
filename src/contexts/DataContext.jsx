/**
 * DataContext - Centralized data management for the application
 *
 * This context eliminates prop drilling by providing data and operations
 * to any component in the tree via the useData() hook.
 *
 * Responsibilities:
 * - Loading and caching people, schedules, programs, and rooms
 * - Semester selection and filtering
 * - CRUD operations for all entities
 * - Data transformation and adaptation
 */

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
} from "react";
import { db } from "../firebase";
import {
  collection,
  getDocs,
  onSnapshot,
  query,
  orderBy,
} from "firebase/firestore";
import {
  adaptPeopleToFaculty,
  adaptPeopleToStaff,
  fetchPrograms,
  getInstructorDisplayName,
  UNASSIGNED,
} from "../utils/dataAdapter";
import { useLocation } from "react-router-dom";
import { enrichSchedules } from "../utils/dataImportUtils";
import { fetchRecentChanges } from "../utils/recentChanges";
import { buildDirectorIndex } from "../utils/directorAssignments";
import { buildCourseSectionKey, parseCourseCode } from "../utils/courseUtils";
import { applySemesterSchedule } from "../utils/studentWorkers";
import { isStudentWorker } from "../utils/peopleUtils";
import {
  normalizeSpaceRecord,
  resolveScheduleSpaces,
} from "../utils/spaceUtils";
import { splitMultiRoom } from "../utils/locationService";
import { assignMeetingPatternSpaces } from "../utils/meetingPatternUtils";

// Import new contexts
import { usePeople } from "./PeopleContext";
import { useSchedules } from "./ScheduleContext";

const DataContext = createContext(null);

const deriveCreditsFromSchedule = (courseCode, credits) => {
  if (credits !== undefined && credits !== null && credits !== "") {
    const numericCredits = Number(credits);
    if (!Number.isNaN(numericCredits)) {
      return numericCredits;
    }
  }
  const parsed = parseCourseCode(courseCode || "");
  if (
    parsed &&
    !parsed.error &&
    parsed.credits !== undefined &&
    parsed.credits !== null
  ) {
    return parsed.credits;
  }
  return null;
};

export const DataProvider = ({ children }) => {
  // Consumed Contexts
  const {
    people: rawPeople,
    allPeople,
    peopleIndex,
    loading: peopleLoading,
    loadPeople,
  } = usePeople();

  const {
    rawScheduleData: sections,
    needsSchedules,
    selectedSemester,
    setSelectedSemester,
    availableSemesters,
    selectedTermMeta,
    loading: schedulesLoading,
  } = useSchedules();

  // Local state for other entities
  const [rawPrograms, setRawPrograms] = useState([]);
  const [rawCourses, setRawCourses] = useState([]);
  const [roomsData, setRoomsData] = useState({});
  const [spacesByKey, setSpacesByKey] = useState(new Map());
  const [spacesList, setSpacesList] = useState([]);
  const [editHistory, setEditHistory] = useState([]);
  const [recentChanges, setRecentChanges] = useState([]);
  const [dataError, setDataError] = useState(null);
  const [programsLoaded, setProgramsLoaded] = useState(false);
  const [coursesLoaded, setCoursesLoaded] = useState(false);
  const [coursesLoading, setCoursesLoading] = useState(false);
  const [roomsLoaded, setRoomsLoaded] = useState(false);
  const [roomsLoading, setRoomsLoading] = useState(false);
  const roomsUnsubscribeRef = useRef(null);
  const warnedRoomDocIdMismatchRef = useRef(new Set());
  const [editHistoryLoaded, setEditHistoryLoaded] = useState(false);
  const [recentChangesLoaded, setRecentChangesLoaded] = useState(false);

  const {pathname} = useLocation();
  const needsRooms = needsSchedules || pathname.startsWith("/facilities/") || pathname.startsWith("/people/") ||
    pathname === "/tools/room-grid-generator" || pathname === "/scheduling/student-workers" || pathname === "/analytics/student-worker-analytics";
  const rawScheduleData = useMemo(() => sections.length
    ? enrichSchedules(sections, allPeople, spacesList, rawPrograms, rawCourses).schedules
    : [],[sections, allPeople, spacesList, rawPrograms, rawCourses]);

  // Combined Loading State
  const loading = peopleLoading || schedulesLoading;

  const peopleById = useMemo(() => {
    return new Map((rawPeople || []).map((person) => [person.id, person]));
  }, [rawPeople]);

  // Canonical program-director relationships derived from programs/{id}.directors:
  // Map<personId, [{ programId, programName, role }]>
  const directorIndex = useMemo(
    () => buildDirectorIndex(rawPrograms),
    [rawPrograms],
  );

  const buildInstructorInfo = useCallback(
    (schedule) => {
      if (!schedule) {
        return {
          instructorIds: [],
          instructorNames: [],
          instructors: [],
          primaryInstructorId: "",
          primaryInstructor: null,
          displayName: UNASSIGNED,
        };
      }

      const splitInstructorText = (value) => {
        if (!value || typeof value !== "string") return [];
        return value
          .split(/\s*(?:;|\n|\s+\/\s+|\s+and\s+|\s+&\s+)\s*/i)
          .map((name) => name.trim())
          .filter((name) => name && name !== UNASSIGNED);
      };

      const assignments = Array.isArray(schedule.instructorAssignments)
        ? schedule.instructorAssignments
        : [];
      const assignmentIds = assignments
        .map(
          (assignment) =>
            assignment?.personId || assignment?.instructorId || assignment?.id,
        )
        .filter(Boolean);
      const instructorIds = Array.from(
        new Set([
          ...(Array.isArray(schedule.instructorIds)
            ? schedule.instructorIds
            : []),
          ...assignmentIds,
          schedule.instructorId,
        ]),
      ).filter(Boolean);

      const instructors = instructorIds
        .map((id) => peopleById.get(id))
        .filter(Boolean);
      const resolvedNames = instructors
        .map((person) => getInstructorDisplayName(person))
        .filter((name) => name && name !== UNASSIGNED);
      const fallbackNames = Array.from(
        new Set([
          ...(Array.isArray(schedule.instructorNames)
            ? schedule.instructorNames
                .map((name) => (name == null ? "" : String(name).trim()))
                .filter(Boolean)
            : []),
          ...splitInstructorText(schedule.instructorName),
          ...splitInstructorText(schedule.Instructor),
        ]),
      );
      const instructorNames = Array.from(
        new Set(resolvedNames.length ? resolvedNames : fallbackNames),
      ).filter((name) => name && name !== UNASSIGNED);

      const primaryInstructorId =
        schedule.instructorId ||
        assignments.find((assignment) => assignment?.isPrimary)?.personId ||
        instructorIds[0] ||
        "";
      const primaryInstructor = primaryInstructorId
        ? peopleById.get(primaryInstructorId)
        : null;
      const displayName =
        instructorNames.length > 0 ? instructorNames.join(" / ") : UNASSIGNED;

      return {
        instructorIds,
        instructorNames,
        instructors,
        primaryInstructorId,
        primaryInstructor,
        displayName,
      };
    },
    [peopleById],
  );

  // Computed schedule objects (flattened for UI)
  const scheduleData = useMemo(() => {
    if (!rawScheduleData || rawScheduleData.length === 0) return [];

    const normalizeCourseCode = (value) => {
      if (!value) return "";
      return String(value).trim().toUpperCase().replace(/\s+/g, " ");
    };
    const normalizeCourseId = (value) => {
      if (!value) return "";
      return String(value).trim().toUpperCase().replace(/\s+/g, "_");
    };
    const coursesById = new Map();
    const coursesByCode = new Map();
    rawCourses.forEach((course) => {
      if (!course) return;
      if (course.id) coursesById.set(course.id, course);
      const courseCode = normalizeCourseCode(
        course.courseCode || course.code || "",
      );
      if (courseCode) coursesByCode.set(courseCode, course);
      const normalizedId = normalizeCourseId(
        course.courseCode || course.code || "",
      );
      if (normalizedId && !coursesById.has(normalizedId)) {
        coursesById.set(normalizedId, course);
      }
    });

    const flattened = [];
    rawScheduleData.forEach((schedule) => {
      if (!schedule || !schedule.id) return;

      const {
        instructorIds,
        instructorNames,
        instructors,
        primaryInstructorId,
        primaryInstructor,
        displayName,
      } = buildInstructorInfo(schedule);

      // Helper to create reliable display strings
      const getRoomDisplay = (s) => {
        const resolved = resolveScheduleSpaces(s, spacesByKey);
        if (resolved.display) return resolved.display;
        return "";
      };

      const courseCode = schedule.courseCode || "";
      const courseFromId = schedule.courseId
        ? coursesById.get(schedule.courseId) ||
          coursesById.get(normalizeCourseId(schedule.courseId))
        : null;
      const courseFromCode = courseCode
        ? coursesByCode.get(normalizeCourseCode(courseCode)) ||
          coursesById.get(normalizeCourseId(courseCode))
        : null;
      const resolvedCourse = courseFromId || courseFromCode;
      const baseCourseTitle = schedule.courseTitle || schedule.title || "";
      const courseTitle =
        baseCourseTitle ||
        resolvedCourse?.title ||
        resolvedCourse?.courseTitle ||
        "";
      const crn = schedule.crn || "";

      const commonProps = {
        ...schedule,
        Course: courseCode,
        courseTitle,
        crn,
        "Course Title": courseTitle,
        CRN: crn,
        Instructor: displayName,
        instructorName: displayName,
        InstructorId: primaryInstructorId || "",
        instructorId: primaryInstructorId || "",
        instructorIds,
        instructorNames,
        instructors,
        instructor: primaryInstructor,
        Section: schedule.section || "",
        Credits: deriveCreditsFromSchedule(courseCode, schedule.credits),
        Program: schedule.program || "",
        Term: schedule.term || "",
        Status: schedule.status || "Active",
        _originalId: schedule.id,
      };

      if (schedule.meetingPatterns && schedule.meetingPatterns.length > 0) {
        const assignedPatterns = assignMeetingPatternSpaces(
          schedule.meetingPatterns,
          {
            spaceIds: schedule.spaceIds || [],
            spaceDisplayNames: schedule.spaceDisplayNames || [],
          },
        );
        assignedPatterns.forEach((pattern, idx) => {
          const patternSpaceIds = Array.isArray(pattern.spaceIds)
            ? pattern.spaceIds
            : schedule.spaceIds || [];
          const patternSpaceDisplayNames = Array.isArray(
            pattern.spaceDisplayNames,
          )
            ? pattern.spaceDisplayNames
            : schedule.spaceDisplayNames || [];
          const scopedPatterns = assignedPatterns.filter((candidate) => {
            const sameTime =
              candidate.startTime === pattern.startTime &&
              candidate.endTime === pattern.endTime &&
              candidate.startDate === pattern.startDate && candidate.endDate === pattern.endDate;
            const sameIds = JSON.stringify(
              [...(candidate.spaceIds || [])].sort(),
            ) === JSON.stringify([...patternSpaceIds].sort());
            const sameLabels = JSON.stringify(
              [...(candidate.spaceDisplayNames || [])].sort(),
            ) === JSON.stringify([...patternSpaceDisplayNames].sort());
            return sameTime && sameIds && sameLabels;
          });
          const scopedSchedule = {
            ...schedule,
            spaceIds: patternSpaceIds,
            spaceDisplayNames: patternSpaceDisplayNames,
          };
          flattened.push({
            ...commonProps,
            id: `${schedule.id}-${idx}`,
            spaceIds: patternSpaceIds,
            spaceDisplayNames: patternSpaceDisplayNames,
            _meetingIndices: scopedPatterns.map(item => assignedPatterns.indexOf(item)),
            meetingPatterns: scopedPatterns,
            Day: pattern.day,
            "Start Time": pattern.startTime,
            "End Time": pattern.endTime,
            Room: getRoomDisplay(scopedSchedule),
          });
        });
      } else {
        flattened.push({
          ...commonProps,
          id: schedule.id,
          Room: getRoomDisplay(schedule),
        });
      }
    });
    return flattened;
  }, [rawScheduleData, rawCourses, buildInstructorInfo, spacesByKey]);

  // Analytics calculation (Legacy, keep for now)
  const analytics = useMemo(() => {
    if (!scheduleData || scheduleData.length === 0) return null;

    // Simple recalculation based on available data
    const instructors = new Set();
    const rooms = new Set();
    const courses = new Set();
    const daySchedules = { M: 0, T: 0, W: 0, R: 0, F: 0 };

    // Track faculty workload and room utilization
    const facultyWorkload = {};
    const roomUtilization = {};

    // Helper to calculate duration in hours (used for room utilization)
    const calculateDuration = (startTime, endTime) => {
      if (!startTime || !endTime) return 0;
      const parseTimeToMinutes = (timeStr) => {
        if (!timeStr) return 0;
        const match = String(timeStr).match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
        if (!match) return 0;
        let hours = parseInt(match[1], 10);
        const minutes = parseInt(match[2], 10);
        const period = match[3];
        if (period) {
          if (period.toUpperCase() === "PM" && hours !== 12) hours += 12;
          if (period.toUpperCase() === "AM" && hours === 12) hours = 0;
        }
        return hours * 60 + minutes;
      };
      const startMinutes = parseTimeToMinutes(startTime);
      const endMinutes = parseTimeToMinutes(endTime);
      if (endMinutes > startMinutes) {
        return (endMinutes - startMinutes) / 60;
      }
      return 0;
    };

    const parseCreditHours = (value) => {
      if (value === undefined || value === null || value === "") return 0;
      const numeric = Number(value);
      return Number.isNaN(numeric) ? 0 : numeric;
    };

    let adjunctTaughtSessions = 0;

    scheduleData.forEach((s) => {
      const names = Array.isArray(s.instructorNames)
        ? s.instructorNames.filter(Boolean)
        : [];
      names.forEach((name) => {
        if (name) instructors.add(name);
      });
      const roomLabels = splitMultiRoom(s.Room || "").filter((roomLabel) => {
        const lowerRoom = roomLabel.toLowerCase();
        return lowerRoom !== "online" && !lowerRoom.includes("no room needed");
      });
      roomLabels.forEach((roomLabel) => rooms.add(roomLabel));
      const courseKey = buildCourseSectionKey(s);
      if (courseKey) courses.add(courseKey);
      if (s.Day && daySchedules[s.Day] !== undefined) daySchedules[s.Day]++;

      // Check if any instructor is an adjunct
      const scheduleInstructors = Array.isArray(s.instructors)
        ? s.instructors
        : [];
      const isAdjunctTaught = scheduleInstructors.some(
        (instructor) => instructor?.isAdjunct,
      );
      if (isAdjunctTaught) {
        adjunctTaughtSessions++;
      }

      // Calculate faculty workload (credit hours per course section)
      const displayName = s.instructorName || UNASSIGNED;
      if (displayName && displayName !== UNASSIGNED) {
        if (!facultyWorkload[displayName]) {
          facultyWorkload[displayName] = {
            courses: new Set(),
            creditedCourses: new Set(),
            totalHours: 0,
          };
        }
        const workloadCourseKey =
          buildCourseSectionKey(s) || s._originalId || s.id || "";
        if (workloadCourseKey) {
          facultyWorkload[displayName].courses.add(workloadCourseKey);
        }
        if (
          !workloadCourseKey ||
          !facultyWorkload[displayName].creditedCourses.has(workloadCourseKey)
        ) {
          const credits = parseCreditHours(s.Credits ?? s.credits);
          facultyWorkload[displayName].totalHours += credits;
          if (workloadCourseKey) {
            facultyWorkload[displayName].creditedCourses.add(workloadCourseKey);
          }
        }
      }

      // Calculate room utilization
      roomLabels.forEach((roomLabel) => {
        if (!roomUtilization[roomLabel]) {
          roomUtilization[roomLabel] = {
            classes: 0,
            hours: 0,
            adjunctTaughtClasses: 0,
          };
        }
        roomUtilization[roomLabel].classes++;
        roomUtilization[roomLabel].hours += calculateDuration(
          s["Start Time"],
          s["End Time"],
        );
        if (isAdjunctTaught) {
          roomUtilization[roomLabel].adjunctTaughtClasses++;
        }
      });
    });

    // Convert faculty workload courses Set to count
    const facultyWorkloadFinal = {};
    Object.entries(facultyWorkload).forEach(([name, data]) => {
      facultyWorkloadFinal[name] = {
        courses: data.courses.size,
        totalHours: data.totalHours,
      };
    });

    const busiestDay = Object.entries(daySchedules).reduce(
      (max, [day, count]) => (count > max.count ? { day, count } : max),
      { day: "M", count: 0 },
    );

    return {
      facultyCount: instructors.size,
      totalSessions: scheduleData.length,
      adjunctTaughtSessions,
      roomsInUse: rooms.size,
      uniqueCourses: courses.size,
      busiestDay,
      facultyWorkload: facultyWorkloadFinal,
      roomUtilization,
    };
  }, [scheduleData]);

  // Adapters with Cross-Linking (preserves rich objects for UI views)
  const allFacultyData = useMemo(() => {
    return adaptPeopleToFaculty(rawPeople, rawScheduleData, rawPrograms, {
      includeInactive: true,
    });
  }, [rawPeople, rawScheduleData, rawPrograms]);

  const facultyData = useMemo(() => {
    return allFacultyData.filter((person) => person.isActive !== false);
  }, [allFacultyData]);

  const allStaffData = useMemo(() => {
    return adaptPeopleToStaff(rawPeople, rawScheduleData, rawPrograms, {
      includeInactive: true,
    });
  }, [rawPeople, rawScheduleData, rawPrograms]);

  const staffData = useMemo(() => {
    return allStaffData.filter((person) => person.isActive !== false);
  }, [allStaffData]);

  const studentData = useMemo(() => {
    return rawPeople
      .filter((person) => isStudentWorker(person))
      .map((student) => {
        const resolved = selectedSemester
          ? applySemesterSchedule(student, selectedSemester)
          : student;
        return { ...resolved, jobs: resolved.jobs || [] };
      });
  }, [rawPeople, selectedSemester]);

  const programRequest = useRef(null);
  const courseRequest = useRef(null);
  const loadPrograms = useCallback(async ({force=false}={})=>{
    if (programsLoaded && !force) return;
    if (!programRequest.current || force) {
      const request=fetchPrograms();
      programRequest.current=request;
      request.then(data=>{
        if(programRequest.current===request){setRawPrograms(data);setProgramsLoaded(true);}
      }).catch(e=>setDataError(e.message)).finally(()=>{
        if(programRequest.current===request)programRequest.current=null;
      });
    }
    return programRequest.current;
  },[programsLoaded]);

  const loadCourses = useCallback(async ({force=false}={})=>{
    if(coursesLoaded && !force)return;
    if(!courseRequest.current || force) {
      setCoursesLoading(true);
      const request=getDocs(collection(db,"courses")).then(snap=>snap.docs.map(row=>({...row.data(),id:row.id})));
      courseRequest.current=request;
      request.then(data=>{
        if(courseRequest.current===request){setRawCourses(data);setCoursesLoaded(true);}
      }).catch(e=>setDataError(e.message)).finally(()=>{
        if(courseRequest.current===request){courseRequest.current=null;setCoursesLoading(false);}
      });
    }
    return courseRequest.current.catch(()=>null);
  },[coursesLoaded]);

  // Load rooms from Firestore
  const normalizeRoomsSnapshot = useCallback((snapshot) => {
    const rooms = {};
    const list = [];
    const byKey = new Map();

    snapshot.docs.forEach((docSnap) => {
      const raw = docSnap.data() || {};
      const normalized = normalizeSpaceRecord(raw, docSnap.id);
      rooms[docSnap.id] = normalized;
      list.push(normalized);

      const key = (normalized.spaceKey || "").toString().trim();
      if (key) {
        if (docSnap.id && docSnap.id !== key) {
          const warnKey = `${docSnap.id}=>${key}`;
          if (!warnedRoomDocIdMismatchRef.current.has(warnKey)) {
            warnedRoomDocIdMismatchRef.current.add(warnKey);
            console.warn("Room doc id does not match canonical spaceKey:", {
              docId: docSnap.id,
              spaceKey: key,
            });
          }
        }
        byKey.set(key, normalized);
      }
    });

    setRoomsData(rooms);
    setSpacesList(list);
    setSpacesByKey(byKey);
    setRoomsLoaded(true);
  }, []);

  const startRoomsSubscription = useCallback(() => {
    if (roomsUnsubscribeRef.current) return;
    setRoomsLoading(true);
    roomsUnsubscribeRef.current = onSnapshot(
      collection(db, "rooms"),
      (snapshot) => {
        normalizeRoomsSnapshot(snapshot);
        setRoomsLoading(false);
      },
      (error) => {
        console.error("Rooms subscription error:", error);
        setDataError(error.message);
        setRoomsLoading(false);
      },
    );
  }, [normalizeRoomsSnapshot]);

  useEffect(() => {
    if (!needsRooms) return;
    startRoomsSubscription();
    return () => {
      roomsUnsubscribeRef.current?.();
      roomsUnsubscribeRef.current = null;
    };
  }, [startRoomsSubscription, needsRooms]);

  useEffect(() => {
    if (!needsSchedules) return;
    void loadCourses();
    void loadPeople();
    void loadPrograms();
  }, [needsSchedules,loadPeople,loadCourses,loadPrograms]);

  const loadRooms = useCallback(
    async ({ force = false } = {}) => {
      if (!roomsUnsubscribeRef.current || force) {
        if (roomsUnsubscribeRef.current && force) {
          roomsUnsubscribeRef.current();
          roomsUnsubscribeRef.current = null;
        }
        startRoomsSubscription();
      }
    },
    [startRoomsSubscription],
  );

  // Refresh rooms (force reload)
  const refreshRooms = useCallback(
    () => loadRooms({ force: true }),
    [loadRooms],
  );

  const loadEditHistory = useCallback(
    async ({ force = false } = {}) => {
      if (editHistoryLoaded && !force) return;
      try {
        const snap = await getDocs(
          query(collection(db, "editHistory"), orderBy("timestamp", "desc")),
        );
        const items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        setEditHistory(items);
        setEditHistoryLoaded(true);
      } catch (e) {
        console.error("Edit history load error:", e);
        setDataError(e.message);
      }
    },
    [editHistoryLoaded],
  );

  const loadRecentChanges = useCallback(
    async ({ limit = 100, force = false } = {}) => {
      if (recentChangesLoaded && !force) return true;
      try {
        const changes = await fetchRecentChanges(limit);
        setRecentChanges(changes);
        setRecentChangesLoaded(true);
        return true;
      } catch (e) {
        console.error("Recent changes load error:", e);
        return false;
      }
    },
    [recentChangesLoaded],
  );

  const value = useMemo(
    () => ({
      // Passthrough Data
      rawScheduleData,
      rawPeople,
      allPeople,
      peopleIndex,
      rawPrograms,
      rawCourses,

      // Transformed/Legacy Data
      scheduleData,
      allFacultyData,
      facultyData,
      allStaffData,
      staffData,
      studentData,
      programs: rawPrograms,
      courses: rawCourses,
      directoryData: rawPeople,
      directorIndex,

      analytics,
      editHistory,
      recentChanges,

      // Rooms/Spaces Data
      roomsData,
      spacesByKey,
      spacesList,

      // Semester State (Delegated)
      selectedSemester,
      setSelectedSemester,
      availableSemesters,
      selectedSemesterMeta: selectedTermMeta,

      loading,
      dataError,

      // Actions
      loadCourses,
      loadPrograms,
      loadRooms,
      refreshRooms,
      loadEditHistory,
      loadRecentChanges,

      // Load State
      programsLoaded,
      coursesLoaded,
      coursesLoading,
      roomsLoaded,
      roomsLoading,
      editHistoryLoaded,
      recentChangesLoaded,
    }),
    [
      rawScheduleData,
      rawPeople,
      allPeople,
      peopleIndex,
      rawPrograms,
      rawCourses,
      directorIndex,
      scheduleData,
      allFacultyData,
      facultyData,
      allStaffData,
      staffData,
      studentData,
      analytics,
      editHistory,
      recentChanges,
      roomsData,
      spacesByKey,
      spacesList,
      selectedSemester,
      availableSemesters,
      selectedTermMeta,
      loading,
      dataError,
      loadCourses,
      loadPrograms,
      loadRooms,
      refreshRooms,
      loadEditHistory,
      loadRecentChanges,
      programsLoaded,
      coursesLoaded,
      coursesLoading,
      roomsLoaded,
      roomsLoading,
      editHistoryLoaded,
      recentChangesLoaded,
    ],
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
};

export const useData = () => {
  const context = useContext(DataContext);
  if (!context) {
    throw new Error("useData must be used within a DataProvider");
  }
  return context;
};
