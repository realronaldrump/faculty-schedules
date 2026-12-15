import { formatDirectorAssignmentList } from "../../../utils/directorAssignments";
import { buildCSVContent } from "../../../utils/csvUtils";

const rowsToCsv = (headers, rows) => {
  return buildCSVContent(
    headers,
    rows.map((row) => headers.map((header) => row[header] ?? "")),
  );
};

export function previewEmailContacts(people = []) {
  const seen = new Set();
  const contacts = [];
  const duplicates = [];
  const missing = [];
  for (const person of people) {
    const email = String(person?.email || "").trim();
    const key = email.toLowerCase();
    if (!email) missing.push(person);
    else if (seen.has(key)) duplicates.push(person);
    else {
      seen.add(key);
      contacts.push({ ...person, email });
    }
  }
  return { contacts, duplicates, missing };
}

export function getRecipientSelection(people, filtered, ids) {
  const selectedIds = new Set(ids);
  const visibleIds = new Set(filtered.map((person) => person.id));
  const visible = filtered.filter((person) => selectedIds.has(person.id));
  const hidden = people.filter((person) => selectedIds.has(person.id) && !visibleIds.has(person.id));
  const allVisible = visible.length > 0 && visible.length === filtered.length;
  return {
    visible,
    hidden,
    allVisible,
    someVisible: visible.length > 0 && !allVisible,
    // Select All affects only the filtered rows. Keep choices from other
    // searches, but exclude them from exports until explicitly included.
    toggled: [
      ...hidden.map((person) => person.id),
      ...(allVisible ? [] : visibleIds),
    ],
  };
}

const quoteEmailDisplayName = (value) =>
  `"${String(value || "")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')}"`;

export const buildOutlookEmailFormat = (peopleData = []) => {
  return previewEmailContacts(peopleData).contacts
    .map((person) => {
      const name = String(person?.name || "").trim();
      return name ? `${quoteEmailDisplayName(name)} <${person.email}>` : person.email;
    })
    .join("; ");
};

export const buildGmailEmailFormat = (peopleData = [], mode = "new") => {
  const emails = previewEmailContacts(peopleData).contacts.map((person) => person.email);
  const separator = mode === "old" ? "; " : ", ";
  return emails.join(separator);
};

export const buildStudentWorkersCsv = (peopleToExport = []) => {
  const headers = ["Name", "Email", "Phone", "Job Titles", "Buildings"];
  const rows = peopleToExport.map((person) => ({
    Name: person.name || "",
    Email: person.email || "",
    Phone: person.phone || "",
    "Job Titles": person.allJobTitles.join("; "),
    Buildings: person.buildings.join("; "),
  }));

  return rowsToCsv(headers, rows);
};

export const buildDirectoryCsv = (
  peopleToExport = [],
  resolveBuildingName = () => "",
) => {
  const headers = [
    "Name",
    "Email",
    "Phone",
    "Role",
    "Job Title",
    "Program",
    "Office",
    "Building",
    "Is Adjunct",
    "Is Tenured",
    "Director Roles",
    "Is Remote",
    "Course Count (current semester)",
    "Courses Taught (current semester)",
  ];

  const rows = peopleToExport.map((person) => ({
    Name: person.name || "",
    Email: person.email || "",
    Phone: person.phone || "",
    Role: person.role || "",
    "Job Title": person.jobTitle || "",
    Program: person.program?.name || "",
    Office: person.office || "",
    Building: resolveBuildingName(person) || "No Building",
    "Is Adjunct": person.isAdjunct ? "Yes" : "No",
    "Is Tenured": person.isTenured ? "Yes" : "No",
    "Director Roles": formatDirectorAssignmentList(person.directorAssignments),
    "Is Remote": person.isRemote ? "Yes" : "No",
    "Course Count (current semester)": person.courseCount || 0,
    "Courses Taught (current semester)":
      person.courses && person.courses.length > 0
        ? person.courses
            .map((course) => `${course.courseCode} (${course.credits} cr) - ${course.courseTitle}`)
            .join("; ")
        : "",
  }));

  return rowsToCsv(headers, rows);
};
