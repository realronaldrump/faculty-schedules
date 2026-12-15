import assert from "node:assert/strict";
import { services, localProject } from "../server/firebase.js";
import { OWNER_UID } from "../src/utils/owner.js";
import { runAccess } from "../server/access.js";
import { migrateAccess } from "./lib/migrate-access.js";

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST)
  throw new Error("Use the two local emulators.");
const { db, auth } = services();
assert.equal(db.projectId, localProject);

const seed = async (name) => {
  const uid = name === "owner" ? OWNER_UID : "migration-" + name;
  const email = name + "@baylor.edu";
  await auth.deleteUser(uid).catch((e) => {
    if (e.code !== "auth/user-not-found") throw e;
  });
  await auth.createUser({ uid, email, emailVerified: true, displayName: "Test " + name });
  if (name === "old") await db.doc("users/" + uid).delete();
  else
    await db.doc("users/" + uid).set({
      email,
      uid,
      displayName: name,
      status: name === "blocked" ? "disabled" : "active",
      disabled: name === "blocked",
    });
  return { uid, email, email_verified: true };
};
const [owner, approver, blocked, prior] = await Promise.all(
  ["owner", "approver", "blocked", "old"].map(seed),
);
const options = { db, auth, approver: approver.email };
const row = {
  collection: "users",
  documentId: approver.uid,
  originalData: { email: approver.email, lastLoginAt: new Date() },
};
await db.doc("changeLog/old-user").set(row);
await db.doc("settings/accessControl").set({ rolePermissions: {} });
await db.doc("changeLog/semester").set({ collection: "settings", documentId: "app" });
await db.doc("accessMigration/approval-v1").delete();
await db.doc("accessArchive/log-old-user").delete();
await db.doc("accessArchive/retired-settings").delete();
const inspect = await migrateAccess({ ...options, apply: false });
assert.ok(inspect.toArchive >= 2);
assert.ok((await db.doc("changeLog/old-user").get()).exists);
assert.equal((await db.doc("users/" + approver.uid).get()).data().approverGrant, undefined);
await migrateAccess({ ...options, apply: true });
assert.equal(
  (await db.doc("accessArchive/log-old-user").get()).data().record.originalData.email,
  approver.email,
);
assert.equal((await db.doc("changeLog/old-user").get()).exists, false);
assert.equal((await db.doc("settings/accessControl").get()).exists, false);
assert.equal((await db.doc("changeLog/semester").get()).exists, true);
assert.equal((await db.doc("users/" + blocked.uid).get()).data().disabled, true);
assert.equal((await db.doc("users/" + approver.uid).get()).data().displayName, "Test approver");
assert.ok((await db.doc("users/" + approver.uid).get()).data().approverGrant);
assert.equal((await db.doc("users/" + prior.uid).get()).exists, false);
await assert.rejects(
  runAccess({ db, auth, actor: approver, input: { action: "invite", email: prior.email } }),
  { status: 409 },
);
await runAccess({ db, auth, actor: prior, input: { action: "sync" } });
assert.equal((await db.doc("accessRequests/" + prior.uid).get()).data().scope, "owner");
await runAccess({ db, auth, actor: owner, input: { action: "revoke", uid: approver.uid } });
const repeat = await migrateAccess({ ...options, apply: true });
assert.equal(repeat.toArchive, 0);
assert.equal((await db.doc("users/" + approver.uid).get()).data().approverGrant, undefined);
console.log("Migration, archive, disabled logins, prior account holds and idempotence passed");
