// Older entries can lack the category and optional description. Use the
// same readable fields for the list, editing and the department workbook.
export const acronymFields = (entry) => ({
  acronym: String(entry.acronym ?? "").trim(),
  standsFor: String(entry.standsFor || entry.definition || entry.meaning || "").trim(),
  category: String(entry.category ?? "").trim() || "Uncategorized",
  description: String(entry.description ?? "").trim(),
});
