import { randomUUID, createHash } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { isActive, isAddress, isBaylor, isBlocked, normalizeEmail } from "../src/utils/access.js";
import { isOwnerUid } from "../src/utils/owner.js";

export class AccessError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const forbidden = "You don’t have permission to do that.";
const unavailable = "This account needs the dashboard owner’s attention.";
const requireAccess = (ok, status = 403, message = forbidden) => {
  if (!ok) throw new AccessError(status, message);
};
const id = (value) => {
  requireAccess(
    typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value),
    400,
    "Invalid record.",
  );
  return value;
};
export const addressKey = (email) => createHash("sha256").update(email).digest("hex");
const activeDelegate = (profile) => isActive(profile) && Boolean(profile.approverGrant);
const now = () => FieldValue.serverTimestamp();
const cleanName = (value) =>
  typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, 90) : "";
const verified = (account) => account.emailVerified && !account.disabled;

const memberActions = new Set(["listMembers", "disable", "enable"]);

// Only these fields cross the access API. The version protects an open
// confirmation from a later account change without exposing activity dates.
function memberRow(uid, profile) {
  if (!profile || profile.uid !== uid || !isAddress(profile.email)) return null;
  const removed = profile.status === "disabled" && profile.disabled === true && !profile.ownerReview;
  if (!isActive(profile) && !removed) return null;
  const { email, status, updatedAt } = profile;
  const displayName = cleanName(profile.displayName);
  const version = addressKey(JSON.stringify([uid, email, displayName, status, updatedAt]));
  return { id: uid, email, displayName, status, version };
}

async function getIdentity(auth, uid) {
  try {
    return await auth.getUser(uid);
  } catch (error) {
    if (error.code === "auth/user-not-found") throw new AccessError(409, unavailable);
    throw error;
  }
}

async function directoryMatches(tx, db, personId, email) {
  const person = (await tx.get(db.collection("people").doc(personId))).data();
  return (
    person && !person.mergedInto && person.isActive !== false && normalizeEmail(person.email) === email
  );
}

async function hasCurrentGrant(tx, users, invite) {
  const approver = (await tx.get(users.doc(invite.by))).data();
  return activeDelegate(approver) && approver.approverGrant === invite.grant;
}

export async function runAccess(context) {
  try {
    return await accessAttempt(context);
  } catch (error) {
    // After contention Firestore can close a transaction before its next read.
    // Retry once from scratch, only for a read or a versioned decision.
    const { action, requestId, version } = context.input;
    const retryable = action === "listMembers" || (action === "approve" && requestId) ||
      (memberActions.has(action) && version);
    if (!retryable || error.code !== 3 || error.details !== "Transaction is invalid or closed.")
      throw error;
    return accessAttempt(context);
  }
}

// The browser supplies an intent, never its own privileges or verification state.
// Every decision re-reads both profiles in the same transaction as the audit entry.
async function accessAttempt({ db, auth, actor, input }) {
  const { action } = input;
  const owner = isOwnerUid(actor.uid);
  const email = normalizeEmail(actor.email);
  const users = db.collection("users");
  const requests = db.collection("accessRequests");
  const invites = db.collection("accessInvites");
  const history = db.collection("accessHistory");
  const selfRef = users.doc(id(actor.uid));
  requireAccess(email && isAddress(email));
  const self = await getIdentity(auth, actor.uid);
  requireAccess(!self.disabled && normalizeEmail(self.email) === email);
  const confirmed = actor.email_verified === true && verified(self);
  requireAccess(
    action === "sync" || owner ||
      (confirmed && (memberActions.has(action) || ["approve", "invite", "cancel"].includes(action))),
  );

  return db.runTransaction(async (tx) => {
    const profile = (await tx.get(selfRef)).data();
    const audit = (event, address, uid = null, extra = {}) => {
      tx.create(history.doc(), {
        event,
        email: address,
        uid,
        actor: actor.uid,
        actorEmail: email,
        at: now(),
        ...extra,
      });
    };
    if (profile) requireAccess(profile.email === email, 409, unavailable);

    if (action === "sync") {
      if (isBlocked(profile)) return { state: profile.status };
      if (isActive(profile)) {
        if (confirmed && !profile.verifiedAt) tx.update(selfRef, { verifiedAt: now() });
        return { state: "active" };
      }
      if (profile?.status === "pending" && profile.requestId) return { state: "pending" };
      const displayName =
        cleanName(profile?.displayName) ||
        cleanName(self.displayName) ||
        cleanName(input.displayName) ||
        email.split("@")[0];
      const base = {
        uid: actor.uid,
        email,
        displayName,
        disabled: false,
        updatedAt: now(),
        createdAt: profile?.createdAt || now(),
        needsVerification: true,
      };
      if (!confirmed) {
        if (!profile) tx.create(selfRef, { ...base, status: "unverified" });
        return { state: "unverified" };
      }
      const matches = await tx.get(users.where("email", "==", email));
      const previous = matches.docs.some((row) => row.id !== actor.uid);
      const holds = db.collection("accessHolds");
      const prior = await tx.get(holds.doc(addressKey(email)));
      const priorUid = await tx.get(holds.where("uid", "==", actor.uid).limit(1));
      const restricted = previous || profile?.ownerReview === true || prior.exists || !priorUid.empty;
      const ref = invites.doc(addressKey(email));
      const invite = (await tx.get(ref)).data();
      if (invite) {
        const permitted =
          !restricted &&
          invite.email === email &&
          invite.expiresAt.toMillis() > Date.now() &&
          (!invite.personId || (await directoryMatches(tx, db, invite.personId, email))) &&
          (isOwnerUid(invite.by) || (isBaylor(email) && (await hasCurrentGrant(tx, users, invite))));
        tx.delete(ref);
        if (permitted) {
          tx.set(
            selfRef,
            { ...base, status: "active", welcome: true, verifiedAt: now(), approvedAt: now() },
            { merge: true },
          );
          tx.delete(requests.doc(actor.uid));
          audit("joined", email, actor.uid, { invitedBy: invite.by });
          return { state: "active" };
        }
        audit("inviteInvalidated", email, actor.uid);
      }
      const scope = isBaylor(email) && !restricted ? "department" : "owner";
      const requestId = randomUUID();
      tx.set(
        selfRef,
        { ...base, status: "pending", verifiedAt: now(), requestId, ownerReview: restricted },
        { merge: true },
      );
      tx.set(requests.doc(actor.uid), { email, displayName, requestedAt: now(), scope, requestId });
      audit("requested", email, actor.uid);
      return { state: "pending" };
    }

    requireAccess(owner || (activeDelegate(profile) && confirmed));
    if (memberActions.has(action)) requireAccess(owner || profile.accessManager === true);
    if (action === "listMembers") {
      const rows = await tx.get(
        users.where("status", "in", ["active", "disabled"])
          .select("uid", "email", "displayName", "status", "disabled", "ownerReview", "updatedAt"),
      );
      const members = rows.docs.map((doc) => memberRow(doc.id, doc.data())).filter(Boolean);
      return { state: "listed", members };
    }

    if (action === "invite" || action === "cancel") {
      const address = normalizeEmail(input.email);
      requireAccess(isAddress(address), 400, "Enter a valid email address.");
      requireAccess(owner || isBaylor(address), 403, "Only the owner can invite outside Baylor.");
      requireAccess(address !== email, 409, "You already have access.");
      const ref = invites.doc(addressKey(address));
      const existing = (await tx.get(ref)).data();
      if (action === "cancel") {
        if (!existing || existing.version !== input.version) return { state: "handled" };
        requireAccess(owner || existing.by === actor.uid);
        tx.delete(ref);
        audit("canceled", address);
        return { state: "canceled" };
      }

      const prior = await tx.get(db.collection("accessHolds").doc(addressKey(address)));
      requireAccess(!prior.exists, 409, unavailable);
      const matches = await tx.get(users.where("email", "==", address));
      for (const doc of matches.docs) {
        const account = doc.data();
        requireAccess(!account.ownerReview && !isBlocked(account), 409, unavailable);
        // Older tabs interpret every success as an invitation, even when no
        // invitation was created. Only return the active state to newer tabs.
        if (isActive(account)) {
          if (input.returnExisting === true) return { state: "active" };
          throw new AccessError(409, "Already has dashboard access.");
        }
        requireAccess(account.status === "unverified", 409, "Check Access Requests for this address.");
      }
      const personId = input.personId ? id(input.personId) : null;
      if (personId) {
        requireAccess(
          await directoryMatches(tx, db, personId, address),
          409,
          "The directory entry changed. Refresh and check the address.",
        );
      }
      if (existing?.expiresAt.toMillis() > Date.now()) {
        throw new AccessError(409, "This address already has a current invitation.");
      }
      const version = randomUUID();
      const expiresAt = Timestamp.fromMillis(Date.now() + 7 * 86400000);
      tx.set(ref, {
        email: address,
        by: actor.uid,
        personId,
        version,
        grant: owner ? null : profile.approverGrant,
        createdAt: now(),
        expiresAt,
      });
      audit("invited", address);
      return { state: "invited", inviteId: ref.id, expiresAt:expiresAt.toMillis() };
    }

    const uid = id(input.uid);
    requireAccess(!isOwnerUid(uid));
    requireAccess(uid !== actor.uid || (action === "disable" && input.removeSelf === true));
    const targetRef = users.doc(uid);
    const target = (await tx.get(targetRef)).data();
    requireAccess(target, 409, unavailable);
    if (action === "approve") {
      const req = (await tx.get(requests.doc(uid))).data();
      if (!req || req.requestId !== input.requestId || req.requestId !== target.requestId)
        return { state: "handled" };
      requireAccess(target.status === "pending" && !target.disabled && req.email === target.email);
      requireAccess(
        owner || (req.scope === "department" && isBaylor(target.email) && !target.ownerReview),
      );
      const identity = await getIdentity(auth, uid);
      requireAccess(
        verified(identity) && normalizeEmail(identity.email) === target.email,
        409,
        unavailable,
      );
      tx.update(targetRef, {
        status: "active",
        approvedAt: now(),
        updatedAt: now(),
        welcome: true,
        ownerReview: false,
        requestId: FieldValue.delete(),
      });
      tx.delete(requests.doc(uid));
      if (owner) tx.delete(db.collection("accessHolds").doc(addressKey(target.email)));
      audit("approved", target.email, uid);
      return { state: "approved", email: target.email };
    }
    requireAccess(owner || memberActions.has(action));
    if (memberActions.has(action) && (!owner || input.version !== undefined)) {
      const row = memberRow(uid, target);
      requireAccess(row);
      requireAccess(row.version === input.version, 409, "Access changed. Check the list and try again.");
    }
    const changes = { updatedAt: now() };
    switch (action) {
      case "disable":
        requireAccess(isActive(target), 409, "This account is no longer active.");
        Object.assign(changes, { status: "disabled", disabled: true, disabledAt: now() });
        break;
      case "decline":
        requireAccess(
          target.status === "pending" && target.requestId && target.requestId === input.requestId,
          409,
          "This request was already handled.",
        );
        Object.assign(changes, { status: "declined", requestId: FieldValue.delete() });
        break;
      case "enable": {
        requireAccess(isBlocked(target), 409, "Check the account status and try again.");
        const identity = await getIdentity(auth, uid);
        requireAccess(
          !identity.disabled && normalizeEmail(identity.email) === target.email,
          409,
          unavailable,
        );
        if (target.needsVerification) requireAccess(verified(identity), 409, unavailable);
        Object.assign(changes, {
          status: "active",
          disabled: false,
          approvedAt: now(),
          disabledAt: FieldValue.delete(),
          approverGrant: FieldValue.delete(),
          accessManager: FieldValue.delete(),
          ownerReview: false,
        });
        if (target.status === "declined") changes.welcome = true;
        break;
      }
      case "allowManagement":
      case "limitManagement":
        requireAccess(activeDelegate(target), 409, "This account can no longer approve.");
        changes.accessManager = action === "allowManagement" ? true : FieldValue.delete();
        break;
      case "delegate":
        requireAccess(isActive(target) && !target.approverGrant, 409, "Check the account status.");
        changes.approverGrant = randomUUID();
        changes.accessManager = FieldValue.delete();
        break;
      case "revoke":
        requireAccess(activeDelegate(target), 409, "This account can no longer approve.");
        break;
      default:
        throw new AccessError(400, "Unknown action.");
    }
    if (["disable", "revoke", "decline"].includes(action)) {
      const outstanding = await tx.get(invites.where("by", "==", uid));
      for (const invite of outstanding.docs) {
        tx.delete(invite.ref);
        audit("canceled", invite.data().email);
      }
      changes.approverGrant = FieldValue.delete();
      changes.accessManager = FieldValue.delete();
      tx.delete(requests.doc(uid));
      tx.delete(invites.doc(addressKey(target.email)));
    }
    tx.update(targetRef, changes);
    audit(action, target.email, uid);
    return { state: action };
  });
}
