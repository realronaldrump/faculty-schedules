import { useState } from "react";
import { Download, Mail, Save } from "lucide-react";
import SelectDropdown from "../../SelectDropdown";
import { pluralize } from "../../../utils/pluralize";
import { previewEmailContacts } from "./export-utils";

export default function RecipientPanel({
  selection, onCreatePreset, onCopy, onDownload, outlookVersion, setOutlookVersion,
}) {
  const [includeHidden, setIncludeHidden] = useState(false);
  const { visible, hidden } = selection;
  const rows = includeHidden ? [...visible, ...hidden] : visible;
  const { contacts, duplicates, missing } = previewEmailContacts(rows);
  const hiddenIds = new Set(hidden.map((person) => person.id));
  const details = [
    pluralize(contacts.length, "address", "addresses"),
    duplicates.length && pluralize(duplicates.length, "duplicate"),
    missing.length && (missing.length + " missing email"),
  ].filter(Boolean).join(" · ");

  return (
    <section aria-label="Recipients" className="rounded-lg border border-gray-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div aria-live="polite">
          <h3 className="font-semibold text-gray-900">{visible.length} selected in view</h3>
          <p className="text-sm text-gray-600">{details}</p>
          {hidden.length > 0 && (
            <label className="mt-2 flex items-center gap-2 text-sm font-medium text-amber-900">
              <input type="checkbox" checked={includeHidden} onChange={(event) => setIncludeHidden(event.target.checked)} />
              Include {hidden.length} hidden {hidden.length === 1 ? "selection" : "selections"}
            </label>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3" data-tutorial="export-buttons">
          <div data-tutorial="outlook-version" className="flex items-center gap-2">
            <span className="text-sm text-gray-600">Outlook</span>
            <SelectDropdown
              aria-label="Outlook version"
              value={outlookVersion}
              onChange={(event) => setOutlookVersion(event.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            >
              <option value="new">New (comma)</option>
              <option value="old">Old (semicolon)</option>
            </SelectDropdown>
          </div>
          <button className="btn-primary" disabled={!contacts.length} onClick={() => onCopy(contacts)}>
            <Mail size={16} /> Copy Emails
          </button>
          <button className="btn-secondary" disabled={!rows.length} onClick={() => onDownload(rows)}>
            <Download size={16} /> Download CSV
          </button>
          {onCreatePreset && (
            <button
              data-tutorial="save-preset-btn"
              className="btn-secondary"
              disabled={!rows.length}
              onClick={() => onCreatePreset(rows)}
            >
              <Save size={16} /> Save Preset
            </button>
          )}
        </div>
      </div>
      {(visible.length > 0 || hidden.length > 0) && (
        <details className="mt-3 border-t pt-3 text-sm">
          <summary className="cursor-pointer font-medium text-baylor-green">Preview recipients</summary>
          <ul className="mt-2 max-h-56 overflow-y-auto break-words">
            {contacts.map((person) => (
              <li key={person.id}>
                {person.name} · {person.email}{hiddenIds.has(person.id) && " (hidden)"}
              </li>
            ))}
            {duplicates.map((person) => <li key={person.id}>{person.name} · Duplicate address</li>)}
            {missing.map((person) => <li key={person.id}>{person.name} · No email</li>)}
            {!includeHidden && hidden.map((person) => (
              <li key={person.id} className="text-gray-600">{person.name} · Hidden and excluded</li>
            ))}
          </ul>
          {(duplicates.length > 0 || missing.length > 0) && (
            <p className="mt-2 text-gray-600">CSV keeps all {pluralize(rows.length, "row")}.</p>
          )}
        </details>
      )}
    </section>
  );
}
