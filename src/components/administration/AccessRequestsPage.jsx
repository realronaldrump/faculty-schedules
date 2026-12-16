import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Mail, Search, UserPlus, X } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { usePeople } from "../../contexts/PeopleContext";
import { useRequests, useAccessCollection } from "../../contexts/AccessContext";
import { useUI } from "../../contexts/UIContext";
import { accessMessage, draftLink, isAddress, isBaylor, normalizeEmail } from "../../utils/access";
import { accessAction } from "../../utils/accessClient";
import PageHeader from "../shared/PageHeader";
import Modal from "../shared/Modal";
import ConfirmDialog from "../shared/ConfirmDialog";
import { VerificationActions } from "../AccountStatusScreen";

import { formatTime, LoadStatus } from "./AccessList";
import MemberAccess from "./MemberAccess";

function DraftActions({ email, type, expiresAt }) {
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState(false);
  const message = accessMessage(type, expiresAt);
  async function copy() {
    try {
      await navigator.clipboard.writeText(message.text);
      setCopied(true);
    } catch {
      setFallback(true);
    }
  }
  return (
    <div className="flex flex-wrap gap-2">
      <a className="btn-secondary-sm min-h-10" href={draftLink(email, type, expiresAt)}>
        <Mail size={15} />
        Open email draft
      </a>
      <button type="button" className="btn-ghost text-sm" onClick={copy}>
        <Copy size={15} />
        {copied ? "Copied" : type === "invite" ? "Copy invitation" : "Copy message"}
      </button>
      {fallback && (
        <textarea
          className="form-input text-sm"
          aria-label="Message to copy"
          readOnly
          onFocus={(e) => e.target.select()}
          rows={5}
          value={message.text}
        />
      )}
    </div>
  );
}

function GrantDialog({ people, isOwner, onClose, directoryError }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState(null);
  const filter = normalizeEmail(query);
  const matches = people.filter((p) =>
    (p.name + " " + p.email + " " + p.jobTitle).toLowerCase().includes(filter),
  );
  const options =
    isAddress(filter) && !matches.some((p) => p.email === filter)
      ? [{ name: "Use this address", email: filter }, ...matches]
      : matches;
  function toggle(person) {
    if (selected.some((p) => p.email === person.email))
      setSelected(selected.filter((p) => p.email !== person.email));
    else {
      setSelected([...selected, person]);
      setQuery("");
    }
  }
  async function grant() {
    setBusy(true);
    const done = [];
    for (const person of selected) {
      try {
        const result = await accessAction("invite", {
          email: person.email,
          personId: person.id,
          returnExisting: true,
        });
        done.push({ ...person, alreadyActive: result.state === "active", expiresAt: result.expiresAt });
      } catch (error) {
        done.push({ ...person, error: error.message });
      }
    }
    setResults(done);
    setBusy(false);
  }
  return (
    <Modal
      isOpen
      onClose={busy ? () => {} : onClose}
      title={results ? "Access details" : "Grant access"}
      size="lg"
      showClose={!busy}
      closeOnOverlayClick={!busy}
      closeOnEsc={!busy}
      footer={
        results ? (
          <button className="btn-primary" onClick={onClose}>
            Done
          </button>
        ) : (
          <>
            <button className="btn-ghost" disabled={busy} onClick={onClose}>
              Cancel
            </button>
            <button className="btn-primary" disabled={busy || !selected.length} onClick={grant}>
              {busy ? "Saving…" : "Preapprove" + (selected.length ? " (" + selected.length + ")" : "")}
            </button>
          </>
        )
      }
    >
      {results ? (
        <div className="space-y-4">
          {results.some((person) => person.expiresAt) && (
            <p className="text-gray-600">No emails sent yet.</p>
          )}
          {results.map((person) => (
            <div key={person.email} className="border-t border-gray-200 pt-3 space-y-2">
              <p className="break-words font-semibold">{person.email}</p>
              {person.alreadyActive ? (
                <p className="text-baylor-green" role="status">Already has dashboard access.</p>
              ) : person.error ? (
                <p className="text-red-700" role="alert">
                  {person.error}
                </p>
              ) : (
                <>
                  <p className="text-baylor-green text-sm">Preapproved for seven days</p>
                  <DraftActions email={person.email} type="invite" expiresAt={person.expiresAt} />
                </>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-gray-700 text-sm">
            Full editing access after email verification. Invitations expire in 7 days.
          </p>
          <div>
            <label htmlFor="access-find" className="form-label">
              {isOwner ? "Name or email" : "Name or Baylor email"}
            </label>
            <div className="relative">
              <Search size={17} className="absolute top-1/2 -translate-y-1/2 left-3 text-gray-500" />
              <input
                id="access-find"
                type="search"
                className="form-input pl-10"
                autoComplete="off"
                value={query}
                disabled={busy}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            {directoryError && (
              <p className="text-amber-800 text-sm mt-2">Directory unavailable. Enter an email.</p>
            )}
          </div>
          {selected.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs uppercase tracking-wider text-baylor-green font-bold">Selected</p>
              {selected.map((p) => (
                <button
                  type="button"
                  key={p.email}
                  disabled={busy}
                  className="w-full p-2 rounded-lg bg-baylor-green/5 flex gap-3 items-center justify-between text-sm text-baylor-green"
                  onClick={() => toggle(p)}
                >
                  <span className="break-all">{p.email}</span>
                  <X size={16} className="shrink-0" />
                  <span className="sr-only">Remove</span>
                </button>
              ))}
            </div>
          )}
          <div className="max-h-60 overflow-y-auto border rounded-lg divide-y">
            {options.length === 0 && (
              <p className="text-gray-600 p-4 text-sm">No matches. Enter a full address.</p>
            )}
            {options.map((person) => {
              const chosen = selected.some((p) => p.email === person.email);
              const allowed = isOwner || isBaylor(person.email);
              return (
                <button
                  key={person.id || person.email}
                  type="button"
                  disabled={busy || !allowed}
                  aria-pressed={chosen}
                  onClick={() => toggle(person)}
                  className="flex w-full justify-between text-left gap-2 items-center p-3 hover:bg-gray-50 disabled:opacity-60"
                >
                  <span className="min-w-0">
                    <span className="block text-baylor-green font-semibold break-words">
                      {person.name}
                    </span>
                    <span className="block text-sm text-gray-600 break-all">{person.email}</span>
                    {person.jobTitle && (
                      <span className="block text-xs text-gray-600">{person.jobTitle}</span>
                    )}
                  </span>
                  {!allowed ? (
                    <span className="text-xs">Owner only</span>
                  ) : chosen ? (
                    <Check className="text-baylor-green shrink-0" size={18} />
                  ) : (
                    <UserPlus size={18} className="text-gray-500 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </Modal>
  );
}

function Inbox() {
  const { user, userProfile, isOwner } = useAuth();
  const canManage = isOwner || userProfile?.accessManager === true;
  const { people, loadPeople, error } = usePeople();
  const { showNotification } = useUI();
  const requests = useRequests();
  const invites = useAccessCollection("accessInvites", true, isOwner ? null : "by", user.uid);
  const [granting, setGranting] = useState(false);
  const [decision, setDecision] = useState(null);
  const [busy, setBusy] = useState(false);
  const [approved, setApproved] = useState([]);
  const [time, setTime] = useState(Date.now);
  useEffect(() => {
    loadPeople();
  }, [loadPeople]);
  useEffect(() => {
    const timer = setInterval(() => setTime(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const choices = useMemo(
    () =>
      people
        .filter((p) => p.isActive !== false && isAddress(normalizeEmail(p.email)))
        .map((p) => ({
          id: p.id,
          name: [p.firstName, p.lastName].filter(Boolean).join(" ") || p.name || p.email,
          email: normalizeEmail(p.email),
          jobTitle: p.jobTitle || "",
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [people],
  );
  const open = invites.rows.filter((item) => item.expiresAt.toMillis() > time);
  const waiting = [...requests.rows].sort((a, b) => a.requestedAt.toMillis() - b.requestedAt.toMillis());
  async function decide() {
    const { action, row } = decision;
    setBusy(true);
    try {
      const result = await accessAction(action, {
        uid: row.id,
        requestId: row.requestId,
        email: row.email,
        version: row.version,
      });
      if (result.state === "approved") setApproved((prev) => [row.email, ...prev]);
      else
        showNotification(
          "success",
          "Access requests",
          result.state === "handled"
            ? "Already handled. No changes made."
            : action === "cancel"
              ? "Invitation canceled."
              : "Request declined.",
        );
    } catch (e) {
      showNotification("error", "Couldn’t update access", e.message);
    } finally {
      setBusy(false);
      setDecision(null);
    }
  }
  const label = { approve: "Approve access", decline: "Decline request", cancel: "Cancel invitation" }[
    decision?.action
  ];
  return (
    <div className="space-y-6">
      <PageHeader
        title="Access Requests"
        actions={
          <button className="btn-primary" onClick={() => setGranting(true)}>
            <UserPlus size={17} />
            Grant access
          </button>
        }
      />
      {approved.map((email) => (
        <div
          key={email}
          role="status"
          className="p-4 rounded-xl bg-emerald-50 border border-emerald-200"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm break-words min-w-0">
              <strong>{email}</strong> now has access.
            </p>
            <button
              aria-label="Dismiss confirmation"
              className="p-1"
              onClick={() => setApproved((prev) => prev.filter((e) => e !== email))}
            >
              <X size={16} />
            </button>
          </div>
          <DraftActions email={email} type="approved" />
        </div>
      ))}
      {canManage && !requests.loading && !requests.error && !waiting.length ? (
        <p className="text-sm text-muted">No pending requests.</p>
      ) : (
        <section className="space-y-3">
          <h2 className="text-xl">Awaiting approval {waiting.length > 0 && "(" + waiting.length + ")"}</h2>
          <div className="bg-white border border-gray-200 divide-y rounded-xl">
            <LoadStatus data={requests} empty="No pending requests." />
            {waiting.map((row) => {
              const person = choices.find((p) => p.email === row.email);
              return (
                <div key={row.id} className="flex flex-wrap gap-4 justify-between items-center p-5">
                  <div className="min-w-0 break-words">
                    <p className="font-bold text-lg text-baylor-green">{row.displayName}</p>
                    <p>{row.email}</p>
                    <p className="text-sm text-gray-600 mt-1">
                      Email verified · {formatTime(row.requestedAt)}
                    </p>
                    <p className="text-sm font-medium mt-1">
                      {person
                        ? "Directory match · " + [person.name, person.jobTitle].filter(Boolean).join(" · ")
                        : "No active directory match"}
                    </p>
                    {row.scope === "owner" && (
                      <p className="text-amber-800 text-sm">Owner review required</p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      className="btn-primary"
                      onClick={() => setDecision({ action: "approve", row })}
                    >
                      Approve access
                    </button>
                    {isOwner && (
                      <button
                        className="btn-ghost"
                        onClick={() => setDecision({ action: "decline", row })}
                      >
                        Decline
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {canManage && <MemberAccess pendingCount={waiting.length} inviteCount={open.length} />}
      {(!canManage || invites.loading || invites.error || open.length > 0) && (
        <section>
          <h2 className="text-xl">{isOwner ? "Open invitations" : "Your open invitations"}</h2>
          <div className="bg-white border border-gray-200 divide-y rounded-xl">
            <LoadStatus data={{ ...invites, rows: open }} empty="No open invitations." />
            {open.map((row) => (
              <div key={row.id} className="p-5 flex flex-wrap items-center gap-4 justify-between">
                <div className="min-w-0">
                  <p className="font-semibold break-words">{row.email}</p>
                  <p className="text-xs text-gray-600 mb-2">Expires {formatTime(row.expiresAt)}</p>
                  <DraftActions type="invite" email={row.email} expiresAt={row.expiresAt.toMillis()} />
                </div>
                <button className="btn-ghost" onClick={() => setDecision({ action: "cancel", row })}>
                  Cancel invitation
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
      {granting && (
        <GrantDialog
          people={choices}
          isOwner={isOwner}
          directoryError={error}
          onClose={() => {
            setGranting(false);
            setTime(Date.now());
          }}
        />
      )}
      <ConfirmDialog
        isOpen={Boolean(decision)}
        title={label + "?"}
        confirmText={busy ? "Saving…" : label}
        message={
          <span className="break-words">
            {decision?.row.email}{" "}
            {decision?.action === "approve"
              ? "will be able to view and edit shared department data."
              : decision?.action === "decline"
                ? "will need the owner’s help to get access."
                : "will need approval to join."}
          </span>
        }
        confirmDisabled={busy}
        variant={decision?.action === "approve" ? "info" : "warning"}
        onCancel={() => {
          if (!busy) setDecision(null);
        }}
        onConfirm={decide}
      />
    </div>
  );
}

export default function AccessRequestsPage() {
  const { user, canApprove, delegated, mail } = useAuth();
  if (!canApprove)
    return delegated ? (
      <div className="space-y-5">
        <PageHeader title="Access Requests" subtitle={mail?.syncFailed ? null : "Verify your email to approve requests."} />
        <div className="bg-white p-5 border border-gray-200 rounded-xl space-y-3">
          <p className="font-semibold break-words">{user.email}</p>
          <VerificationActions />
        </div>
      </div>
    ) : null;
  return <Inbox />;
}
