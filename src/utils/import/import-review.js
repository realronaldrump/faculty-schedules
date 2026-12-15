import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "../../firebase";
import { getScheduleInstructorReferenceIds } from "../scheduleReferenceUtils";
import { normalizeTermLabel, termCodeFromLabel } from "../termUtils";

// A record used by only one semester is still in use. Import history establishes
// provenance for a section, but cannot establish that it is safe to delete.
export async function reviewImportedItems(term) {
  const label = normalizeTermLabel(term) || String(term || "").trim();
  if (!label) throw new Error("Choose a semester to review.");
  const code = termCodeFromLabel(label);
  const schedules = collection(db, "schedules");
  const [byLabel, byCode, history] = await Promise.all([
    getDocs(query(schedules, where("term", "==", label))),
    code ? getDocs(query(schedules, where("termCode", "==", code))) : null,
    getDocs(query(collection(db, "importTransactions"),
      where("semester", "in", [...new Set([label, code].filter(Boolean))]))),
  ]);

  const sections = new Map();
  for (const row of [...byLabel.docs, ...(byCode?.docs || [])]) {
    sections.set(row.id, row.data());
  }
  const importedIds = new Set();
  for (const row of history.docs) {
    const transaction = row.data();
    if (transaction.type !== "schedule" || transaction.status !== "committed") continue;
    for (const change of transaction.changes?.schedules?.added || []) {
      if (change.applied && sections.has(change.documentId)) importedIds.add(change.documentId);
    }
  }

  const people = new Set();
  const spaces = new Set();
  for (const section of sections.values()) {
    getScheduleInstructorReferenceIds(section).forEach((id) => people.add(id));
    for (const meeting of [section, ...(section.meetingPatterns || [])]) {
      for (const id of meeting?.spaceIds || []) if (id) spaces.add(id);
    }
  }
  return {
    term: label,
    sections: sections.size,
    confirmedImports: importedIds.size,
    instructors: people.size,
    spaces: spaces.size,
  };
}
