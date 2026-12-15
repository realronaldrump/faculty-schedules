/**
 * PAF (Personnel Action Form) Utilities
 *
 * Provides helpers for generating copy-paste friendly PAF data
 * for adjunct faculty paperwork and Microsoft Forms.
 */

import { indexTeachingAssignments } from "./teachingAssignments";
import { getMaxEnrollment } from "./enrollmentUtils";

// Static costing defaults for PAF forms
export const PAF_DEFAULTS = {
  costing: "410.41205.100.1000000.91055.155.0000",
  fte: "0.25",
  pay: "$5,000",
  monthlyPay: "$1,000",
};

/**
 * Format a single course/section for PAF display
 * @param {Object} course - Course/section record
 * @returns {Object} Formatted course data
 */
export const formatCourseForPAF = (course) => {
  if (!course) return null;

  const courseCode = course.courseCode || course.Course || "";
  const sectionNumber =
    course.sectionNumber || course.section || course.Section || "";
  const courseTitle =
    course.courseTitle || course["Course Title"] || course.Title || "";
  const credits =
    course.credits ?? course.Credits ?? course["Credits (parsed)"] ?? null;
  const maxEnrollment = getMaxEnrollment(course);

  const headerParts = [];
  if (courseCode) headerParts.push(courseCode);
  if (sectionNumber) headerParts.push(sectionNumber);
  const header = headerParts.join("-").trim();
  const titlePart = courseTitle ? ` ${courseTitle}` : "";
  const courseLine = `${header}${titlePart}`.trim();
  const maxEnrollmentValue =
    maxEnrollment !== null && maxEnrollment !== undefined && `${maxEnrollment}`.trim() !== ""
      ? `${maxEnrollment}`.trim()
      : "";
  const displayLine = courseLine;

  return {
    courseCode,
    sectionNumber,
    courseTitle,
    credits,
    maxEnrollment,
    maxEnrollmentValue,
    courseLine,
    displayLine,
    copyLine: displayLine,
  };
};

export const normalizeIgnitePersonNumber = (value) => {
  if (value === undefined || value === null) return "";
  return String(value).replace(/\D/g, "").trim();
};

const TOP_LEVEL_IGNITE_ALIAS_KEYS = [
  "ignitePersonId",
  "igniteId",
  "personNumber",
  "person_number",
  "Person Number",
];

const EXTERNAL_IGNITE_ALIAS_KEYS = [
  "ignitePersonNumber",
  "ignitePersonId",
  "igniteId",
  "personNumber",
];

export const getIgnitePersonNumber = (person = {}) => {
  if (!person) return "";
  const candidates = [
    person.ignitePersonNumber,
    ...TOP_LEVEL_IGNITE_ALIAS_KEYS.map((key) => person[key]),
    person.externalIds?.ignitePersonNumber,
    person.externalIds?.ignitePersonId,
    person.externalIds?.igniteId,
    person.externalIds?.personNumber,
  ];
  for (const candidate of candidates) {
    const normalized = normalizeIgnitePersonNumber(candidate);
    if (normalized) return normalized;
  }
  return "";
};

const isPlainObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

export const buildIgnitePersonNumberUpdate = (
  person = {},
  value = "",
  timestamp = new Date().toISOString(),
) => {
  const nextIgnitePersonNumber = normalizeIgnitePersonNumber(value);
  const updateData = {
    ignitePersonNumber: nextIgnitePersonNumber,
    updatedAt: timestamp,
  };

  TOP_LEVEL_IGNITE_ALIAS_KEYS.forEach((key) => {
    if (!Object.prototype.hasOwnProperty.call(person, key)) return;
    updateData[key] = nextIgnitePersonNumber;
  });

  const existingExternalIds = isPlainObject(person.externalIds)
    ? { ...person.externalIds }
    : {};
  const hasExternalIgniteAlias = EXTERNAL_IGNITE_ALIAS_KEYS.some((key) =>
    Object.prototype.hasOwnProperty.call(existingExternalIds, key),
  );

  if (nextIgnitePersonNumber || hasExternalIgniteAlias) {
    const nextExternalIds = { ...existingExternalIds };
    if (nextIgnitePersonNumber) {
      nextExternalIds.ignitePersonNumber = nextIgnitePersonNumber;
      nextExternalIds.personNumber = nextIgnitePersonNumber;
      EXTERNAL_IGNITE_ALIAS_KEYS.forEach((key) => {
        if (Object.prototype.hasOwnProperty.call(existingExternalIds, key)) {
          nextExternalIds[key] = nextIgnitePersonNumber;
        }
      });
    } else {
      EXTERNAL_IGNITE_ALIAS_KEYS.forEach((key) => {
        delete nextExternalIds[key];
      });
    }
    updateData.externalIds = nextExternalIds;
  }

  return updateData;
};

const getScheduleSectionIdentity = (schedule = {}) => {
  if (schedule._originalId || schedule.id) return schedule._originalId || schedule.id;
  return [
    schedule.termCode || schedule.TermCode || schedule.term || schedule.Term || "",
    schedule.courseCode || schedule.Course || "",
    schedule.section || schedule.Section || schedule.sectionNumber || "",
    schedule.crn || schedule.CRN || "",
  ]
    .map((part) => String(part).trim())
    .filter(Boolean)
    .join("|");
};

export const buildPAFCoursesByInstructorId = (scheduleData, people, options = {}) =>
  indexTeachingAssignments(scheduleData, people, {
    ...options,
    sectionKey: getScheduleSectionIdentity,
  });

/**
 * Copy text to clipboard with fallback for older browsers
 * @param {string} text - Text to copy
 * @returns {Promise<boolean>} Whether copy was successful
 */
export const copyToClipboard = async (text) => {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    // Fallback for older browsers
    const textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.position = "fixed";
    textArea.style.left = "-999999px";
    textArea.style.top = "-999999px";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    const success = document.execCommand("copy");
    document.body.removeChild(textArea);
    return success;
  } catch (error) {
    console.error("Failed to copy to clipboard:", error);
    return false;
  }
};
