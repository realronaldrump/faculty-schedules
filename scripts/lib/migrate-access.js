import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { FieldValue } from "firebase-admin/firestore";
import { addressKey } from "../../server/access.js";
import { normalizeEmail, isActive, isBaylor } from "../../src/utils/access.js";
import { OWNER_UID } from "../../src/utils/owner.js";

const timestamp = () => FieldValue.serverTimestamp();
async function identities(auth) {
  const users = new Map();
  let pageToken;
  do {
    const page = await auth.listUsers(1000, pageToken);
    for (const { uid, email, disabled, displayName } of page.users)
      users.set(uid, { email, disabled, displayName });
    pageToken = page.pageToken;
  } while (pageToken);
  return users;
}

async function privateRecords(db) {
  const log = db.collection("changeLog");
  const [accounts, oldAccess, settings] = await Promise.all([
    log.where("collection", "in", ["users", "accessControl"]).get(),
    log.where("documentId", "==", "accessControl").get(),
    db.doc("settings/accessControl").get(),
  ]);
  const records = new Map();
  for (const row of [...accounts.docs, ...oldAccess.docs]) records.set("log-" + row.id, row);
  if (settings.exists) records.set("retired-settings", settings);
  return records;
}

// A crash after copying is safe. The next run compares every byte of document data
// before continuing. Never overwrite an earlier archive or delete a changed source.
async function moveToArchive(db, entries) {
  const records = [...entries];
  for (let offset = 0; offset < records.length; offset += 40) {
    const group = records.slice(offset, offset + 40);
    const refs = group.map(([id]) => db.collection("accessArchive").doc(id));
    const existing = await db.getAll(...refs);
    const copy = db.batch();
    for (const [i, [, row]] of group.entries()) {
      if (!existing[i].exists)
        copy.create(refs[i], {
          record: row.data(),
          source: row.ref.path,
          archivedAt: timestamp(),
        });
    }
    await copy.commit();
    const saved = await db.getAll(...refs);
    const clean = db.batch();
    for (const [i, [, row]] of group.entries()) {
      const archive = saved[i].data();
      if (archive?.source !== row.ref.path || !isDeepStrictEqual(archive.record, row.data()))
        throw new Error("Archive verification failed. Shared copies retained for this group.");
      clean.delete(row.ref, { lastUpdateTime: row.updateTime });
    }
    await clean.commit();
  }
}

// Reads by default. The first run records only the identities already present at
// cutover. Rerunning never grants access again or holds newly created accounts.
export async function migrateAccess({ db, auth, approver, apply = false }) {
  const marker = db.doc("accessMigration/approval-v1");
  const [already, users, profiles, records] = await Promise.all([
    marker.get(),
    identities(auth),
    db.collection("users").get(),
    privateRecords(db),
  ]);
  const seen = new Set(profiles.docs.map((doc) => doc.id));
  const unpaired = [...users].filter(([uid]) => !seen.has(uid));
  const corrections = [];
  const active = [],
    disabled = [];
  for (const row of profiles.docs) {
    const profile = row.data();
    const identity = users.get(row.id);
    if (isActive(profile)) {
      assert.ok(
        identity && identity.email === profile.email && !identity.disabled && profile.uid === row.id,
        "Unexpected active identity. Investigate before deployment.",
      );
      active.push(row);
    }
    if (profile.disabled || profile.status === "disabled") disabled.push(row.id);
    const fallback = profile.email?.split("@")[0]?.toLowerCase();
    if (
      (!profile.displayName || profile.displayName.toLowerCase() === fallback) &&
      identity?.displayName?.trim() &&
      identity.displayName.toLowerCase() !== fallback
    )
      corrections.push([row, identity.displayName.trim()]);
  }
  assert.ok(
    active.some((row) => row.id === OWNER_UID),
    "Owner not active",
  );
  const delegate = active.find((row) => row.data().email === approver);
  assert.ok(
    delegate && delegate.id !== OWNER_UID && isBaylor(approver),
    "Expected an existing active Baylor approver",
  );
  const counts = {
    migrated: already.exists,
    active: active.length,
    disabled: disabled.length,
    unpaired: unpaired.length,
    toArchive: records.size,
    namesToRepair: corrections.length,
    delegateAssigned: Boolean(delegate.data().approverGrant),
  };
  if (!apply) return counts;

  await moveToArchive(db, records);
  if (!already.exists) {
    const boot = db.batch();
    for (const [uid, identity] of unpaired) {
      assert.ok(identity.email, "Missing email for old login");
      const hash = addressKey(normalizeEmail(identity.email));
      boot.set(db.doc("accessHolds/" + hash), { uid, createdAt: timestamp() });
    }
    for (const [row, displayName] of corrections) {
      if (row.id !== delegate.id)
        boot.update(row.ref, { displayName }, { lastUpdateTime: row.updateTime });
    }
    const correctedName = corrections.find(([row]) => row.id === delegate.id)?.[1];
    boot.update(
      delegate.ref,
      { approverGrant: randomUUID(), ...(correctedName ? { displayName: correctedName } : {}) },
      { lastUpdateTime: delegate.updateTime },
    );
    boot.create(db.collection("accessHistory").doc(), {
      actor: OWNER_UID,
      actorEmail: users.get(OWNER_UID).email,
      event: "delegate",
      uid: delegate.id,
      email: approver,
      at: timestamp(),
    });
    boot.create(marker, { completedAt: timestamp(), ...counts });
    await boot.commit();
  }
  const [remaining, refreshed] = await Promise.all([privateRecords(db), db.collection("users").get()]);
  assert.equal(remaining.size, 0, "Legacy records still present");
  const current = new Map(refreshed.docs.map((row) => [row.id, row.data()]));
  for (const id of disabled) assert.ok(!isActive(current.get(id)));
  for (const row of active) assert.ok(isActive(current.get(row.id)));
  if (!already.exists) assert.ok(current.get(delegate.id).approverGrant);
  return counts;
}
