/**
 * useScheduleOperations - Hook for schedule CRUD operations
 *
 * This hook encapsulates all schedule-related business logic that was previously
 * in App.jsx, including create, update, and delete operations.
 */

import { useCallback, useMemo } from "react";
import { db } from "../firebase";
import { trackFailure } from "../utils/activityTracking";
import { doc, runTransaction, deleteDoc, setDoc, collection, deleteField } from "firebase/firestore";
import { parseCourseCode } from "../utils/courseUtils";
import { buildPeopleIndex } from "../utils/peopleUtils";
import { getInstructorDisplayName, UNASSIGNED } from "../utils/dataAdapter";
import { logCreate, logUpdate, logDelete } from "../utils/changeLogger";
import { useData } from "../contexts/DataContext";
import { useSchedules } from "../contexts/ScheduleContext";
import { useUI } from "../contexts/UIContext";
import { normalizeTermLabel, termCodeFromLabel } from "../utils/termUtils";
import {
  parseMultiRoom,
  buildSpaceKey,
  normalizeSingleSpaceKey,
  splitMultiRoom,
} from "../utils/locationService";
import { getMaxEnrollment } from "../utils/enrollmentUtils";
import { standardizeSchedule } from "../utils/hygieneCore";
import { deriveScheduleIdentity } from "../utils/importIdentityUtils";
import { scheduleChanges } from "../utils/scheduleEdits";
import { assignMeetingPatternSpaces } from "../utils/meetingPatternUtils";

const ordered = (_, value) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
    : value;
const equal = (a, b) => JSON.stringify(a, ordered) === JSON.stringify(b, ordered);

const useScheduleOperations = () => {
  const { rawScheduleData, rawPeople, allPeople, peopleIndex, spacesByKey } = useData();
  const { refreshSchedules, selectedSemester } = useSchedules();

  const { showNotification } = useUI();

  const resolvedPeopleIndex = useMemo(
    () => peopleIndex || buildPeopleIndex(allPeople || rawPeople),
    [peopleIndex, allPeople, rawPeople],
  );
  const peopleMap = useMemo(() => resolvedPeopleIndex.peopleMap || new Map(), [resolvedPeopleIndex]);

  // Handle schedule update/create
  const handleDataUpdate = useCallback(
    async (updatedRow) => {
      try {
        const isNewCourse = updatedRow.id && updatedRow.id.startsWith("new_");
        const effectiveId = updatedRow._originalId || updatedRow.id;
        const originalSchedule = !isNewCourse && rawScheduleData.find((s) => s.id === effectiveId);
        if (!isNewCourse && !originalSchedule)
          throw new Error("Section not found. Reload the schedule.");
        const scheduleRef = isNewCourse
          ? doc(collection(db, "schedules"))
          : doc(db, "schedules", effectiveId);

        // Resolve instructor reference by ID (strict matching)
        let instructorId = null;
        if (updatedRow.instructorId) {
          const resolvedId = resolvedPeopleIndex.resolvePersonId
            ? resolvedPeopleIndex.resolvePersonId(updatedRow.instructorId)
            : updatedRow.instructorId;
          const instructor = resolvedId ? peopleMap.get(resolvedId) : null;
          if (instructor) {
            instructorId = instructor.id;
          }
        }
        // Fallback to exact name match
        if (!instructorId && updatedRow.Instructor && updatedRow.Instructor !== "Staff") {
          const instructor = rawPeople.find((person) => person.name === updatedRow.Instructor);
          if (instructor) {
            instructorId = instructor.id;
          } else {
            console.warn("⚠️ Instructor not found in people collection:", updatedRow.Instructor);
          }
        }

        const referenceSchedule = originalSchedule;
        const instructorRecord = instructorId ? rawPeople.find((p) => p.id === instructorId) : null;
        const fallbackInstructorName = (
          updatedRow.Instructor ||
          referenceSchedule?.instructorName ||
          ""
        ).trim();
        const instructorDisplayName = instructorRecord
          ? getInstructorDisplayName(instructorRecord)
          : fallbackInstructorName || UNASSIGNED;

        const primaryInstructorId = instructorId;
        const instructorIds = instructorId ? [instructorId] : [];
        const instructorAssignments = instructorIds.map((personId) => ({
          personId,
          percentage: 100,
          isPrimary: true,
        }));

        // Create meeting patterns
        const meetingPatterns = [];
        const isOnlineFlag =
          updatedRow.isOnline === true || String(updatedRow.isOnline).toLowerCase() === "true";
        const onlineMode = updatedRow.onlineMode || referenceSchedule?.onlineMode || null;

        if (updatedRow.Day && updatedRow["Start Time"] && updatedRow["End Time"]) {
          const dayCodes = typeof updatedRow.Day === "string" ? updatedRow.Day.match(/[MTWRFSU]/g) : [];
          (dayCodes && dayCodes.length > 0 ? dayCodes : [updatedRow.Day]).forEach((code) => {
            if (!code) return;
            meetingPatterns.push({
              day: code,
              startTime: updatedRow["Start Time"],
              endTime: updatedRow["End Time"],
            });
          });
        }

        // Parse course code
        const courseCode = updatedRow.Course || referenceSchedule?.courseCode || "";
        const parsedCourse = parseCourseCode(courseCode);
        const parsedProgram = parsedCourse.error ? "" : parsedCourse.program || "";
        const subjectCodeRaw =
          parsedProgram || referenceSchedule?.subjectCode || referenceSchedule?.program || "";
        const subjectCode = subjectCodeRaw ? subjectCodeRaw.toString().toUpperCase() : "";
        const catalogNumber =
          parsedCourse.catalogNumber ||
          referenceSchedule?.catalogNumber ||
          courseCode.replace(/^[A-Z]{2,4}\s?/, "").toUpperCase();
        const derivedCredits = parsedCourse.error ? null : parsedCourse.credits;
        const computedCredits = derivedCredits ?? referenceSchedule?.credits ?? 0;
        const normalizedTerm = normalizeTermLabel(
          updatedRow.Term || referenceSchedule?.term || selectedSemester || "",
        );
        const resolvedTermCode = termCodeFromLabel(
          updatedRow.termCode || referenceSchedule?.termCode || normalizedTerm,
        );

        const scheduleTypeValue =
          updatedRow["Schedule Type"] || referenceSchedule?.scheduleType || "Class Instruction";
        const roomInput = Array.isArray(updatedRow.Rooms)
          ? updatedRow.Rooms
          : updatedRow.Room ||
            (Array.isArray(referenceSchedule?.spaceDisplayNames)
              ? referenceSchedule.spaceDisplayNames.join("; ")
              : "");
        const locationNames = Array.isArray(roomInput)
          ? roomInput.map((name) => String(name || "").trim()).filter(Boolean)
          : splitMultiRoom(String(roomInput || ""));
        const hasRoomlessLabel = locationNames.some((name) => {
          const upper = name.toUpperCase();
          return upper === "NO ROOM NEEDED" || upper.includes("ONLINE");
        });
        const treatAsNoRoom =
          isOnlineFlag || hasRoomlessLabel || /independent/i.test(String(scheduleTypeValue));
        const filteredRoomNames = treatAsNoRoom
          ? []
          : locationNames.filter((name) => {
              const upper = name.toUpperCase();
              return upper !== "NO ROOM NEEDED" && !upper.includes("ONLINE");
            });
        const existingDisplayNames = Array.isArray(referenceSchedule?.spaceDisplayNames)
          ? referenceSchedule.spaceDisplayNames
          : [];
        const normalizedExisting = existingDisplayNames
          .map((name) => String(name || "").toLowerCase())
          .sort();
        const normalizedNext = filteredRoomNames.map((name) => String(name || "").toLowerCase()).sort();
        const roomsMatch =
          normalizedExisting.length > 0 &&
          normalizedExisting.length === normalizedNext.length &&
          normalizedExisting.every((value, idx) => value === normalizedNext[idx]);

        // Compute spaceIds and spaceDisplayNames from room names using locationService
        let spaceIds = [];
        let spaceDisplayNames = [];
        if (!treatAsNoRoom && filteredRoomNames.length > 0) {
          const roomString = filteredRoomNames.join("; ");
          const parsedRooms = parseMultiRoom(roomString);
          const parsedList = Array.isArray(parsedRooms?.rooms) ? parsedRooms.rooms : [];
          parsedList.forEach((parsed) => {
            const parsedSpaceKey =
              normalizeSingleSpaceKey(parsed.spaceKey || "") ||
              (parsed.buildingCode && parsed.spaceNumber
                ? buildSpaceKey(parsed.buildingCode, parsed.spaceNumber)
                : "");
            if (!parsedSpaceKey) return;

            const existingRoom =
              spacesByKey instanceof Map
                ? spacesByKey.get(parsedSpaceKey)
                : spacesByKey?.[parsedSpaceKey];
            const canonicalSpaceKey = normalizeSingleSpaceKey(
              existingRoom?.spaceKey || existingRoom?.id || parsedSpaceKey,
            );
            if (canonicalSpaceKey) {
              spaceIds.push(canonicalSpaceKey);
            }

            const canonicalDisplayName = (existingRoom?.displayName || parsed.displayName || "").trim();
            if (canonicalDisplayName) {
              spaceDisplayNames.push(canonicalDisplayName);
            }
          });
        }
        spaceIds = Array.from(new Set(spaceIds));
        spaceDisplayNames = Array.from(new Set(spaceDisplayNames));

        // Fall back to existing spaceIds if rooms haven't changed
        if (roomsMatch && spaceIds.length === 0) {
          spaceIds = referenceSchedule?.spaceIds || [];
          spaceDisplayNames = referenceSchedule?.spaceDisplayNames || [];
        }

        const resolvedMaxEnrollment =
          getMaxEnrollment(updatedRow) ?? getMaxEnrollment(referenceSchedule);

        const updateData = {
          courseCode: courseCode,
          courseTitle: updatedRow["Course Title"] || referenceSchedule?.courseTitle || "",
          program: subjectCode || parsedProgram,
          subjectCode,
          subject: subjectCode,
          catalogNumber,
          courseLevel: parsedCourse.level,
          section: updatedRow.Section || referenceSchedule?.section || "",
          crn: updatedRow.CRN || referenceSchedule?.crn || "",
          term: normalizedTerm || updatedRow.Term || referenceSchedule?.term || "",
          termCode: resolvedTermCode || "",
          credits: computedCredits,
          maxEnrollment: resolvedMaxEnrollment ?? null,
          scheduleType: scheduleTypeValue,
          instructionMethod:
            updatedRow["Instruction Method"] ||
            updatedRow["Inst. Method"] ||
            referenceSchedule?.instructionMethod ||
            "",
          status: updatedRow.Status || referenceSchedule?.status || "Active",
          instructorId: primaryInstructorId,
          instructorIds,
          instructorAssignments,
          locationType: treatAsNoRoom ? "no_room" : "room",
          locationLabel: treatAsNoRoom ? "No Room Needed" : "",
          // New canonical location fields
          spaceIds,
          spaceDisplayNames,
          meetingPatterns:
            meetingPatterns.length > 0
              ? assignMeetingPatternSpaces(meetingPatterns, {
                  spaceIds,
                  spaceDisplayNames,
                  force: true,
                })
              : roomsMatch
                ? referenceSchedule?.meetingPatterns || []
                : assignMeetingPatternSpaces(referenceSchedule?.meetingPatterns || [], {
                    spaceIds,
                    spaceDisplayNames,
                    force: true,
                  }),
          isOnline: isOnlineFlag,
          onlineMode: isOnlineFlag
            ? onlineMode || (meetingPatterns.length > 0 ? "synchronous" : "asynchronous")
            : null,
          updatedAt: new Date().toISOString(),
          ...(isNewCourse && { createdAt: new Date().toISOString() }),
        };

        // Apply hygieneCore standardization for consistent data quality
        let standardizedData = standardizeSchedule(updateData);

        // Ensure new schedules always have canonical identity metadata (create-time hygiene).
        const applyScheduleIdentity = (schedule) => {
          const identity = deriveScheduleIdentity({
            courseCode: schedule.courseCode,
            section: schedule.section,
            term: schedule.term,
            termCode: schedule.termCode,
            clssId: schedule.clssId,
            crn: schedule.crn,
            meetingPatterns: schedule.meetingPatterns,
            spaceIds: schedule.spaceIds,
            spaceDisplayNames: schedule.spaceDisplayNames,
          });
          return {
            ...schedule,
            identityKey: identity.primaryKey || schedule.identityKey || "",
            identityKeys:
              Array.isArray(identity.keys) && identity.keys.length > 0
                ? identity.keys
                : Array.isArray(schedule.identityKeys)
                  ? schedule.identityKeys
                  : [],
            identitySource: identity.source || schedule.identitySource || "",
          };
        };

        // Validation
        const validationErrors = [];
        if (!standardizedData.courseCode) validationErrors.push("Course code is required");
        if (!standardizedData.term) validationErrors.push("Semester is required");
        if (!standardizedData.section) validationErrors.push("Section is required");

        const requiresMeeting =
          !isOnlineFlag || (isOnlineFlag && (onlineMode || "").toLowerCase() === "synchronous");
        const hasExistingOrNewMeetings =
          meetingPatterns.length > 0 ||
          (Array.isArray(referenceSchedule?.meetingPatterns) &&
            referenceSchedule.meetingPatterns.length > 0);
        if (requiresMeeting && !hasExistingOrNewMeetings) {
          validationErrors.push("Meeting time and day are required");
        }

        if (validationErrors.length > 0) {
          showNotification("error", "Validation Failed", validationErrors.join("\n"));
          return;
        }

        // Save to Firebase
        if (isNewCourse) {
          const withIdentity = applyScheduleIdentity({
            ...standardizedData,
            createdAt: new Date().toISOString(),
          });
          const { instructorName: _omitInstructorName, ...writeData } = withIdentity;
          await setDoc(scheduleRef, writeData);
          await logCreate(
            `Schedule - ${standardizedData.courseCode} ${standardizedData.section} (${instructorDisplayName})`,
            "schedules",
            scheduleRef.id,
            standardizedData,
            "useScheduleOperations - handleDataUpdate",
          );
        } else {
          const before = updatedRow._before;
          if (!before) throw new Error("Reopen this section and try again.");
          const result = await runTransaction(db, async (tx) => {
            const current = (await tx.get(scheduleRef)).data();
            if (
              !current ||
              !equal(current.updatedAt, before.updatedAt) ||
              !equal(current.meetingPatterns || [], originalSchedule.meetingPatterns || [])
            )
              throw new Error("Someone else edited this section. Reload before saving.");
            const patch = scheduleChanges(current, before, updatedRow, standardizedData);
            if (!Object.keys(patch).length) return null;
            if (
              Object.keys(patch).some((key) =>
                ["courseCode", "section", "term", "crn", "meetingPatterns"].includes(key),
              )
            ) {
              const keyed = applyScheduleIdentity({ ...current, ...patch });
              for (const key of ["identityKey", "identityKeys", "identitySource"])
                patch[key] = keyed[key];
            }
            const previous = Object.fromEntries(
              Object.keys(patch)
                .filter((key) => key in current)
                .map((key) => [key, current[key]]),
            );
            const changes = { ...patch, updatedAt: new Date().toISOString() };
            tx.update(scheduleRef, {
              ...changes,
              ...(patch.instructorIds
                ? { instructorName: deleteField(), instructorNames: deleteField() }
                : {}),
            });
            return { changes, previous };
          });
          if (!result) return true;
          await logUpdate(
            `Schedule - ${standardizedData.courseCode} ${standardizedData.section} (${instructorDisplayName})`,
            "schedules",
            scheduleRef.id,
            result.changes,
            result.previous,
            "Course Management",
            { scheduleEdit: true },
          );
        }

        // Refresh data
        await refreshSchedules();

        if (isNewCourse) {
          showNotification(
            "success",
            "Schedule Created",
            `Course ${standardizedData.courseCode} ${standardizedData.section} has been created successfully.`,
          );
        } else {
          showNotification(
            "success",
            "Schedule Updated",
            `Course ${standardizedData.courseCode} ${standardizedData.section} has been updated successfully.`,
          );
        }
        return true;
      } catch (error) {
        console.error("❌ Error updating schedule:", error);
        trackFailure("schedule_save", error);
        showNotification("error", "Update Failed", `Failed to update schedule: ${error.message}`);
      }
    },
    [
      rawScheduleData,
      rawPeople,
      spacesByKey,
      refreshSchedules,
      showNotification,
      resolvedPeopleIndex,
      peopleMap,
      selectedSemester,
    ],
  );

  // Revert only a version we wrote, and only if the changed fields are still intact.
  const handleRevertChange = useCallback(
    async (change) => {
      try {
        if (
          !change?.metadata?.scheduleEdit ||
          change.action !== "UPDATE" ||
          !change.documentId ||
          !change.changes?.updatedAt
        )
          throw new Error("This entry cannot be reverted.");
        const ref = doc(db, "schedules", change.documentId);
        await runTransaction(db, async (tx) => {
          const latest = (await tx.get(ref)).data();
          if (!latest || !Object.entries(change.changes).every(([k, v]) => equal(latest[k], v)))
            throw new Error("This section changed again. Its newer edits were kept.");
          const patch = Object.fromEntries(
            Object.keys(change.changes).map((k) => [
              k,
              Object.hasOwn(change.originalData || {}, k) ? change.originalData[k] : deleteField(),
            ]),
          );
          tx.update(ref, { ...patch, updatedAt: new Date().toISOString() });
        });
        await logUpdate(
          change.entity,
          "schedules",
          change.documentId,
          change.originalData,
          change.changes,
          "Course Management",
          { isRevert: true },
        );
        await refreshSchedules();
        showNotification("success", "Edit reverted", change.entity);
      } catch (error) {
        showNotification("error", "Couldn’t revert", error.message);
      }
    },
    [refreshSchedules, showNotification],
  );

  // Handle schedule delete
  const handleScheduleDelete = useCallback(
    async (scheduleId) => {
      try {
        const scheduleToDelete = rawScheduleData.find((s) => s.id === scheduleId);
        if (!scheduleToDelete) {
          showNotification("error", "Delete Failed", "Schedule not found.");
          return;
        }
        await deleteDoc(doc(db, "schedules", scheduleId));

        await logDelete(
          `Schedule - ${scheduleToDelete.courseCode} ${scheduleToDelete.section} (${scheduleToDelete.instructorName || UNASSIGNED})`,
          "schedules",
          scheduleId,
          scheduleToDelete,
          "useScheduleOperations - handleScheduleDelete",
        );

        await refreshSchedules();

        showNotification(
          "success",
          "Schedule Deleted",
          `Course ${scheduleToDelete.courseCode} ${scheduleToDelete.section} has been removed successfully.`,
        );
      } catch (error) {
        console.error("❌ Error deleting schedule:", error);
        showNotification("error", "Delete Failed", "Failed to delete schedule. Please try again.");
      }
    },
    [rawScheduleData, refreshSchedules, showNotification],
  );

  return {
    handleDataUpdate,
    handleScheduleDelete,
    handleRevertChange,
  };
};

export default useScheduleOperations;
