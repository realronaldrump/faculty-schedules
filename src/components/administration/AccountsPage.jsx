import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { useUI } from "../../contexts/UIContext";
import { useAccessCollection, useRequests } from "../../contexts/AccessContext";
import { accessAction } from "../../utils/accessClient";
import { isActive, isBlocked } from "../../utils/access";
import { isOwnerUid } from "../../utils/owner";
import ConfirmDialog from "../shared/ConfirmDialog";
import PageHeader from "../shared/PageHeader";
import { formatTime, LoadStatus } from "./AccessList";

const actions = {
  disable: ["Disable", "will lose access immediately. Their open invitations will be canceled."],
  enable: ["Re-enable", "will regain full editing access."],
  allowManagement: [
    "Allow user management",
    "will be able to remove and restore dashboard access for anyone except the owner.",
  ],
  limitManagement: [
    "Limit to approvals",
    "will keep approval rights but can no longer remove or restore access.",
  ],
  delegate: ["Allow approvals", "can invite and approve Baylor colleagues after verifying their email."],
  revoke: [
    "Remove approvals",
    "will keep dashboard access. Approval rights, user management and open invitations will be removed.",
  ],
};

const states = {
  active: "Approved",
  unverified: "Awaiting verification",
  disabled: "Disabled",
  declined: "Declined",
  pending: "Awaiting approval",
  review: "Previous login · no access",
};
const events = {
  requested: "Requested access",
  approved: "Approved",
  invited: "Preapproved",
  joined: "Joined by invitation",
  canceled: "Canceled invitation",
  inviteInvalidated: "Invitation no longer valid",
  disable: "Disabled",
  enable: "Re-enabled",
  decline: "Declined",
  allowManagement: "Allowed user management",
  limitManagement: "Limited to approvals",
  delegate: "Granted approvals",
  revoke: "Removed approvals",
};
function History() {
  const [archive, setArchive] = useState(false);
  const data = useAccessCollection(archive ? "accessArchive" : "accessHistory", true);
  const list = data.rows.map((row) =>
    archive
      ? {
          id: row.id,
          at: row.record?.timestamp || row.record?.updatedAt,
          action: row.record?.entity || "Previous access settings",
          by: row.record?.actor?.email || "Historical record",
        }
      : {
          id: row.id,
          at: row.at,
          action: (events[row.event] || row.event) + " · " + row.email,
          by: row.actorEmail,
        },
  );
  const ms = (date) => date?.toMillis?.() || Date.parse(date) || 0;
  return (
    <section>
      <div className="flex flex-wrap gap-2 justify-between items-center mb-3">
        <h2 className="text-xl mb-0">
          {archive ? "Previous access records" : "Private access history"}
        </h2>
        <button className="btn-secondary" onClick={() => setArchive(!archive)}>
          {archive ? "Recent decisions" : "View archive"}
        </button>
      </div>
      <div className="bg-white rounded-xl divide-y border max-h-96 overflow-auto">
        <LoadStatus data={data} empty="No decisions yet." />
        {list
          .sort((a, b) => ms(b.at) - ms(a.at))
          .map((item) => (
            <div key={item.id} className="px-4 py-3 break-words">
              <p className="font-semibold">{item.action}</p>
              <p className="text-sm text-gray-600">
                {item.by} · {formatTime(item.at)}
              </p>
            </div>
          ))}
      </div>
    </section>
  );
}

function OwnerAccounts() {
  const { count } = useRequests();
  const accounts = useAccessCollection("users", true);
  const { showNotification } = useUI();
  const [decision, setDecision] = useState(null);
  const [busy, setBusy] = useState(false);
  const labels = actions[decision?.action];
  const sorted = [...accounts.rows].sort(
    (a, b) =>
      Number(isActive(b)) - Number(isActive(a)) ||
      (a.displayName || a.email).localeCompare(b.displayName || b.email),
  );
  async function submit() {
    setBusy(true);
    try {
      await accessAction(decision.action, { uid: decision.account.id });
      showNotification("success", "Account updated", decision.account.email);
    } catch (error) {
      showNotification("error", "Couldn’t update account", error.message);
    } finally {
      setBusy(false);
      setDecision(null);
    }
  }
  return (
    <div className="space-y-6">
      <PageHeader
        title="Accounts"
        actions={
          <Link className="btn-secondary" to="/admin/access-requests">
            Access Requests {count > 0 && "(" + count + ")"}
            <ArrowRight size={16} />
          </Link>
        }
      />
      <div className="divide-y bg-white border rounded-xl">
        <LoadStatus data={accounts} empty="No accounts found." />
        {sorted.map((account) => {
          const owner = isOwnerUid(account.id);
          const active = isActive(account);
          const buttons = owner
            ? []
            : active
              ? account.approverGrant
                ? [account.accessManager ? "limitManagement" : "allowManagement", "revoke", "disable"]
                : ["delegate", "disable"]
              : isBlocked(account)
                ? ["enable"]
                : [];
          return (
            <div
              className="p-4 sm:p-5 flex gap-3 flex-wrap items-center justify-between"
              key={account.id}
            >
              <div className="min-w-0 break-words">
                <p className="font-bold text-baylor-green">{account.displayName || account.email}</p>
                <p className="text-sm">{account.email}</p>
                <div className="flex flex-wrap items-center gap-2 text-sm my-1">
                  <span className={active ? "text-emerald-800" : "text-gray-600"}>
                    {owner ? "Owner" : states[account.status] || "Review required"}
                  </span>
                  {account.approverGrant && (
                    <span className="inline-flex gap-1 items-center font-semibold text-baylor-green">
                      <ShieldCheck size={16} />
                      {account.accessManager ? "Approver · Manages users" : "Approver"}
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500">
                  Joined {formatTime(account.createdAt)} · Last active {formatTime(account.lastActiveAt)}
                </p>
              </div>
              <div className="flex flex-wrap gap-2 items-center">
                {buttons.map((action) => (
                  <button
                    key={action}
                    disabled={busy}
                    className={action === "disable" ? "btn-ghost text-red-700" : "btn-secondary"}
                    onClick={() => setDecision({ account, action })}
                  >
                    {actions[action][0]}
                  </button>
                ))}
                {account.status === "pending" && (
                  <Link className="btn-secondary" to="/admin/access-requests">
                    Review request
                  </Link>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <History />
      {decision && (
        <ConfirmDialog
          isOpen
          title={labels[0] + "?"}
          message={
            <span className="break-words">
              {decision.account.email} {labels[1]}
            </span>
          }
          variant={["disable", "revoke", "limitManagement"].includes(decision.action) ? "danger" : "info"}
          confirmText={busy ? "Saving…" : labels[0]}
          confirmDisabled={busy}
          onConfirm={submit}
          onCancel={() => {
            if (!busy) setDecision(null);
          }}
        />
      )}
    </div>
  );
}

export default function AccountsPage() {
  const { isOwner } = useAuth();
  return isOwner ? <OwnerAccounts /> : null;
}
