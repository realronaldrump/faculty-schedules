import fs from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";

const projectId = "faculty-schedules-rules-test";
const rules = fs.readFileSync("firestore.rules", "utf8");
const OWNER_UID = "fjQuh4iAMFYi8URf35Yv5RRijKw2";

const testEnv = await initializeTestEnvironment({
  projectId,
  firestore: { host: "127.0.0.1", port: 8080, rules },
});

try {
  // Isolate repeat runs. Activity documents are intentionally append-only.
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const firestore = context.firestore();
    const profile = (uid, extra) =>
      setDoc(doc(firestore, "users", uid), {
        uid,
        email: `${uid}@example.edu`,
        ...extra,
      });
    await profile("approved", { status: "active", disabled: false });
    await profile("editor", { status: "active", disabled: false });
    await profile("delegate", { status: "active", approverGrant: "grant", accessManager: true, disabled: false });
    await setDoc(doc(firestore, "accessRequests", "pending"), { scope: "department" });
    await setDoc(doc(firestore, "accessRequests", "external"), { scope: "owner" });
    await setDoc(doc(firestore, "accessInvites", "own"), { by: "delegate" });
    await setDoc(doc(firestore, "accessInvites", "other"), { by: "owner" });
    await profile("pending", { status: "pending", disabled: false });
    await profile("disabled", { status: "disabled", disabled: true });
    await profile("no-status", { roles: ["admin"] });
    // Regression: a person still carrying the retired isUPD flag must remain
    // editable (this blocked every save on 16 records in Oct 2026).
    await setDoc(doc(firestore, "people", "student"), {
      firstName: "Test",
      lastName: "Student",
      isUPD: false,
      baylorId: "123",
    });
    await setDoc(doc(firestore, "userActivityEvents", "event"), {
      uid: "approved",
      pageId: "dashboard",
    });
  });

  const db = (uid) =>
    uid
      ? testEnv.authenticatedContext(uid, { email: `${uid}@example.edu` }).firestore()
      : testEnv.unauthenticatedContext().firestore();
  const approved = db("approved");
  const owner = db(OWNER_UID);

  // App data: approved accounts (and the owner) read and write everything.
  await assertSucceeds(getDoc(doc(approved, "people", "student")));
  await assertSucceeds(
    updateDoc(doc(approved, "people", "student"), { jobs: [{ jobTitle: "Lab Tech" }] }),
  );
  for (const collection of ["changeLog", "editHistory", "settings", "schedules"]) {
    await assertSucceeds(setDoc(doc(approved, collection, "rules-check"), { ok: true }));
    await assertSucceeds(deleteDoc(doc(approved, collection, "rules-check")));
  }
  await assertSucceeds(setDoc(doc(owner, "settings", "owner-check"), { ok: true }));

  await assertFails(setDoc(doc(approved,"reservations","new"),{status:"confirmed"}));
  await assertFails(deleteDoc(doc(owner,"reservations","cancel")));
  await assertSucceeds(getDocs(collection(approved,"reservations")));
  await assertSucceeds(setDoc(doc(approved,"programs","one"),{name:"Demo"}));
  await assertFails(deleteDoc(doc(approved,"programs","one")));

  for(const collectionName of ["temperatureDeviceReadings","temperatureRoomSnapshots","temperatureRoomAggregates","temperatureImports"]) {
    await assertSucceeds(setDoc(doc(approved,collectionName,"sample"),{ok:true}));
    await assertFails(deleteDoc(doc(approved,collectionName,"sample")));
  }

  // Everyone else is denied app data, and unknown collections stay closed.
  for (const uid of [null, "pending", "disabled", "no-status", "unknown"]) {
    await assertFails(getDoc(doc(db(uid), "people", "student")));
    await assertFails(setDoc(doc(db(uid), "people", "intruder"), { ok: true }));
  }
  await assertFails(setDoc(doc(approved, "unlisted", "x"), { ok: true }));

  // Delegates can see pending Baylor requests only after verifying their own address.
  const delegate = testEnv
    .authenticatedContext("delegate", {
      email: "delegate@example.edu",
      email_verified: true,
    })
    .firestore();
  const queue = (client) =>
    query(collection(client, "accessRequests"), where("scope", "==", "department"));
  await assertSucceeds(getDocs(queue(delegate)));
  await assertFails(getDocs(queue(db("delegate"))));
  await assertFails(getDocs(queue(approved)));
  await assertFails(getDocs(collection(delegate, "accessRequests")));
  await assertSucceeds(
    getDocs(query(collection(delegate, "accessInvites"), where("by", "==", "delegate"))),
  );
  await assertFails(getDoc(doc(delegate, "accessInvites", "other")));
  await assertFails(getDoc(doc(approved, "accessInvites", "own")));
  await assertFails(getDoc(doc(delegate, "accessHolds", "anything")));
  await assertFails(getDoc(doc(delegate, "accessMigration", "approval-v1")));
  await assertFails(getDoc(doc(delegate, "accessRequests", "external")));
  await assertSucceeds(getDocs(collection(owner, "accessRequests")));

  // Accounts: only the trusted access service can change status or capabilities.
  await assertFails(
    setDoc(doc(db("newcomer"), "users", "newcomer"), {
      uid: "newcomer",
      email: "newcomer@example.edu",
      status: "pending",
      disabled: false,
    }),
  );
  await assertFails(
    setDoc(doc(db("sneaky"), "users", "sneaky"), {
      uid: "sneaky",
      email: "sneaky@example.edu",
      status: "active",
      disabled: false,
    }),
  );
  await assertFails(updateDoc(doc(db("pending"), "users", "pending"), { status: "active" }));
  await assertFails(updateDoc(doc(db("pending"), "users", "pending"), { lastActiveAt: "now" }));
  await assertFails(getDoc(doc(approved, "users", "pending")));
  await assertFails(updateDoc(doc(approved, "users", "pending"), { status: "active" }));
  await assertSucceeds(getDoc(doc(owner, "users", "pending")));
  await assertFails(updateDoc(doc(owner, "users", "pending"), { status: "active" }));
  await assertFails(updateDoc(doc(owner, "users", "approved"), { status: "disabled", disabled: true }));
  for (const c of [
    "users",
    "accessHistory",
    "accessArchive",
    "userPresence",
    "userActivityDaily",
    "userActivityEvents",
    "userActivityMeta",
    "userActivityPageDaily",
    "userActivityAnalyticsDaily",
    "tutorialProgress",
  ]) {
    await assertFails(getDoc(doc(delegate, c, "pending")));
    await assertFails(getDocs(collection(delegate, c)));
    await assertSucceeds(getDocs(collection(owner, c)));
  }
  for (const who of [delegate, owner, approved]) {
    for (const collectionName of ["accessRequests", "accessInvites", "accessHistory", "accessArchive"]) {
      await assertFails(setDoc(doc(who, collectionName, "forged"), { scope: "department" }));
    }
    await assertFails(setDoc(doc(who, "changeLog", "profile"), { collection: "users" }));
    await assertFails(setDoc(doc(who, "settings", "accessControl"), { rolePermissions: {} }));
  }
  await assertSucceeds(updateDoc(doc(approved, "users", "approved"), { welcome: false }));
  await assertFails(updateDoc(doc(approved, "users", "approved"), { approverGrant: "yes" }));
  await assertFails(updateDoc(doc(approved, "users", "approved"), { accessManager: true }));
  await assertFails(updateDoc(doc(delegate, "users", "delegate"), { accessManager: false }));
  await assertFails(updateDoc(doc(delegate, "users", OWNER_UID), { disabled: true }));
  await assertFails(updateDoc(doc(delegate, "users", "approved"), { status: "disabled", disabled: true }));
  await assertFails(updateDoc(doc(delegate, "users", "pending"), { status: "active" }));
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const store = context.firestore();
    await updateDoc(doc(store, "users", "approved"), { status: "disabled", disabled: true });
    await updateDoc(doc(store, "users", "delegate"), { approverGrant: null });
    await setDoc(doc(store, "users", "verifiedOnly"), {
      uid: "verifiedOnly",
      email: "verifiedOnly@example.edu",
      status: "active",
      needsVerification: true,
    });
  });
  await assertFails(getDoc(doc(approved, "people", "student")));
  await assertFails(getDocs(queue(delegate)));
  await assertFails(getDoc(doc(db("verifiedOnly"), "people", "student")));
  const confirmed = testEnv
    .authenticatedContext("verifiedOnly", {
      email: "verifiedOnly@example.edu",
      email_verified: true,
    })
    .firestore();
  await assertSucceeds(getDoc(doc(confirmed, "people", "student")));
  const changed = testEnv
    .authenticatedContext("verifiedOnly", {
      email: "changed@example.edu",
      email_verified: true,
    })
    .firestore();
  await assertFails(getDoc(doc(changed, "people", "student")));

  // Telemetry stays owner-only to read; users write only their own records.
  await assertFails(getDoc(doc(db("pending"), "userActivityEvents", "event")));
  await assertSucceeds(getDoc(doc(owner, "userActivityEvents", "event")));
  // Activity history is kept indefinitely: nobody, not even the owner, deletes it.
  await assertFails(deleteDoc(doc(owner, "userActivityEvents", "event")));
  await assertFails(deleteDoc(doc(owner, "userActivityDaily", "2026-10-08_approved")));
  await assertFails(deleteDoc(doc(owner, "userActivityAnalyticsDaily", "2026-10-08")));
  // No profile exists until the server registers the new user.
  await assertFails(setDoc(doc(db("newcomer"), "tutorialProgress", "newcomer"), { uid: "newcomer" }));
  await assertFails(
    setDoc(doc(db("newcomer"), "userActivityEvents", "newcomer-event"), {
      uid: "newcomer",
      pageId: "dashboard",
    }),
  );
  const editor = db("editor");
  await assertSucceeds(setDoc(doc(editor, "tutorialProgress", "editor"), { uid: "editor" }));
  await assertFails(setDoc(doc(editor, "tutorialProgress", "someone-else"), { uid: "editor" }));
  await assertSucceeds(
    setDoc(doc(editor, "userActivityEvents", "editor-event"), {
      uid: "editor",
      pageId: "dashboard",
    }),
  );
  await assertSucceeds(getDoc(doc(owner, "tutorialProgress", "editor")));

  console.log("Firestore rules regression checks passed.");
} finally {
  await testEnv.cleanup();
}
