export function formatTime(value) {
  const date = value?.toDate?.() ?? new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : "—";
}

export function LoadStatus({ data, empty }) {
  if (data.error)
    return (
      <p className="p-4 text-red-800" role="alert">
        Couldn’t load this list.{" "}
        <button onClick={data.retry} className="underline">
          Try again
        </button>
      </p>
    );
  if (data.loading)
    return (
      <p className="p-4 text-gray-600" role="status">
        Loading…
      </p>
    );
  return data.rows.length ? null : <p className="p-5 text-gray-600">{empty}</p>;
}
