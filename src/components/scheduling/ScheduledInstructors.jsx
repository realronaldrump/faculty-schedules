import { instructorIds, instructorNames } from "../../utils/facultyFinderUtils";

export default function ScheduledInstructors({ item, onShowContactCard }) {
  const ids = instructorIds(item);
  const names = instructorNames(item);
  if (!names.length) return <span>—</span>;
  return names.map((name, i) => {
    const id = ids.length === names.length ? ids[i] : undefined;
    const label = name + (i < names.length - 1 ? " / " : "");
    if (!onShowContactCard || /^(unassigned|staff|tba)$/i.test(name)) {
      return <span key={i}>{label}</span>;
    }
    return (
      <button
        key={id || i}
        type="button"
        className="relative max-w-full truncate text-left hover:underline"
        onClick={(event) => {
          event.stopPropagation();
          onShowContactCard(id || name, name);
        }}
      >
        {label}
      </button>
    );
  });
}
