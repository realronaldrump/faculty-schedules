import { useEffect, useReducer, useState } from "react";
import { LockKeyhole } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { useUI } from "../../contexts/UIContext";
import { accessAction } from "../../utils/accessClient";
import { isOwnerUid } from "../../utils/owner";
import ConfirmDialog from "../shared/ConfirmDialog";
import { LoadStatus } from "./AccessList";

function actionLabel(member, self) {
  if (member.status === "disabled") return "Restore access";
  return self ? "Remove my access" : "Remove access";
}

function MemberList({ members, currentId, onSelect, busy }) {
  return (
    <ul className="divide-y divide-divider">
      {members.map((member) => {
        const self = currentId === member.id;
        const name = member.displayName || member.email;
        const label = actionLabel(member, self);
        return (
          <li
            key={member.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-3"
          >
            <p className="break-words font-bold text-ink">
              {name}
              {self && <span className="ml-2 text-sm font-normal text-muted">(you)</span>}
            </p>
            {name !== member.email && (
              <p className="col-span-2 row-start-2 mt-1 break-words text-sm text-muted sm:col-span-1 sm:mt-0">
                {member.email}
              </p>
            )}
            {isOwnerUid(member.id) ? (
              <span className="col-start-2 row-start-1 inline-flex items-center gap-1.5 justify-self-end px-2 text-sm text-muted sm:row-span-2">
                <LockKeyhole size={14} /> Owner
              </span>
            ) : (
              <button
                type="button"
                className={`col-start-2 row-start-1 -my-1 min-h-11 rounded-md border border-divider bg-white px-2 text-sm font-medium text-baylor-green transition-colors sm:row-span-2 sm:my-0 sm:px-3 [@media(pointer:fine)]:min-h-9 ${
                  member.status === "disabled" ? "hover:border-sage-500 hover:bg-sage-50"
                    : "hover:border-red-200 hover:bg-red-50 hover:text-red-800"
                }`}
                aria-label={self ? label : label + " for " + name}
                disabled={busy}
                onClick={() => onSelect(member)}
              >
                {label}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default function MemberAccess({ pendingCount, inviteCount }) {
  const { user } = useAuth();
  const { showNotification } = useUI();
  const [revision, refresh] = useReducer((value) => value + 1, 0);
  const [list, setList] = useState({ loading: true, rows: [] });
  const [selected, setSelected] = useState(null);
  const [confirmSelf, setConfirmSelf] = useState(false);
  const [saving, setSaving] = useState(false);

  // Never subscribe to private profiles here. Refresh the limited list on
  // return to this tab, on a decision, or when an invitation is claimed.
  useEffect(() => {
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  useEffect(() => {
    let current = true;
    // The profile, request queue and invitations can all change in the same
    // transaction. Coalesce those snapshots and cancel if permission is lost.
    const timer = setTimeout(async () => {
      try {
        const { members } = await accessAction("listMembers", {}, user);
        if (!current) return;
        const rows = members.sort((a, b) =>
          Number(a.id === user.uid) - Number(b.id === user.uid) ||
          (a.displayName || a.email).localeCompare(b.displayName || b.email),
        );
        setList({ rows });
      } catch {
        if (current) setList({ error: true, rows: [] });
      }
    }, 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [user, revision, pendingCount, inviteCount]);

  const active = list.rows.filter((row) => row.status === "active");
  const removed = list.rows.filter((row) => row.status === "disabled");
  const self = selected?.id === user.uid;
  const restoring = selected?.status === "disabled";
  const listProps = { currentId: user.uid, busy: saving, onSelect: setSelected };

  function close() {
    setSelected(null);
    setConfirmSelf(false);
  }

  async function save() {
    if (!selected || saving || (self && !confirmSelf)) return;
    setSaving(true);
    try {
      await accessAction(restoring ? "enable" : "disable", {
        uid: selected.id,
        version: selected.version,
        removeSelf: self && confirmSelf,
      }, user);
      showNotification("success", restoring ? "Access restored" : "Access removed", selected.email);
    } catch (error) {
      showNotification("error", "Couldn’t update access", error.message);
    } finally {
      close();
      setSaving(false);
      refresh();
    }
  }

  return (
    <div>
      <section aria-labelledby="current-users-title">
        <h2 id="current-users-title" className="text-xl">Current users</h2>
        <div className="rounded-lg border border-divider bg-white">
          <LoadStatus data={{ ...list, rows: active, retry: () => refresh() }} empty="No active users." />
          <MemberList {...listProps} members={active} />
        </div>
      </section>
      {removed.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer py-3 text-sm font-semibold text-baylor-green hover:underline">
            Removed users ({removed.length})
          </summary>
          <div className="rounded-lg border border-divider bg-white">
            <MemberList {...listProps} members={removed} />
          </div>
        </details>
      )}
      {selected && (
        <ConfirmDialog
          isOpen
          title={self ? "Remove your own access?" : actionLabel(selected, false) + "?"}
          variant={restoring ? "info" : "danger"}
          confirmText={saving ? "Saving…" : actionLabel(selected, self)}
          confirmDisabled={saving || (self && !confirmSelf)}
          onConfirm={save}
          onCancel={() => { if (!saving) close(); }}
          message={
            self ? "Only the owner can give you access again." : (
              <div className="break-words">
                <p className="font-bold text-ink">{selected.displayName || selected.email}</p>
                {selected.displayName && <p className="text-sm">{selected.email}</p>}
                <p className="mt-3">
                  {restoring ? "They’ll be able to view and edit the dashboard again."
                    : "Access ends immediately. Their records stay intact."}
                </p>
              </div>
            )
          }
        >
          {self && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={confirmSelf} onChange={(e) => setConfirmSelf(e.target.checked)} />
              I understand I’ll lose access.
            </label>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
