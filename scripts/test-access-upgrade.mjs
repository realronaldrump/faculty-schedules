import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import {
  doc,
  getDocFromServer,
  onSnapshot,
  setDoc,
  updateDoc,
  serverTimestamp,
} from "firebase/firestore";

// Use the exact deployed rules as the starting point. No production connections.
const oldRules = execFileSync(
  "git",
  ["show", "e7b8e10614632d085d6ad738eeb4b59e26101ddd:firestore.rules"],
  { encoding: "utf8" },
);
const loadRules = (rules) =>
  initializeTestEnvironment({
    projectId: "demo-hsd-upgrade",
    firestore: { host: "127.0.0.1", port: 8080, rules },
  });
const before = await loadRules(oldRules);
const uid = "returning";
const email = "returning@baylor.edu";
let after;
let stop;
try {
  await before.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users", uid), {
      uid,
      email,
      displayName: "returning",
      status: "active",
      disabled: false,
    });
    await setDoc(doc(db, "people", "staff"), { firstName: "Previous", isUPD: false });
  });
  const client = before.authenticatedContext(uid, { email, email_verified: false }).firestore();
  const profile = doc(client, "users", uid);
  const staff = doc(client, "people", "staff");
  const seen = [];
  const errors = [];
  const waitForSnapshot = () => {
    let resolve, reject;
    const promise = new Promise((ok, fail) => {
      resolve = ok;
      reject = fail;
    });
    return { promise, resolve, reject };
  };
  const first = waitForSnapshot();
  const changed = waitForSnapshot();
  stop = onSnapshot(
    profile,
    (snapshot) => {
      seen.push(snapshot.data()?.status);
      if (snapshot.data()?.displayName === "Returning Staff") changed.resolve();
      first.resolve();
    },
    (error) => {
      errors.push(error.code);
      first.reject(error);
      changed.reject(error);
    },
  );
  await first.promise;
  assert.equal((await getDocFromServer(staff)).data().firstName, "Previous");
  after = await loadRules(readFileSync("firestore.rules", "utf8"));
  await after.withSecurityRulesDisabled((ctx) =>
    updateDoc(doc(ctx.firestore(), "users", uid), {
      approverGrant: "initial",
      displayName: "Returning Staff",
    }),
  );
  await changed.promise;
  await updateDoc(profile, { lastActiveAt: serverTimestamp() });
  await updateDoc(staff, { firstName: "Updated" });
  assert.equal((await getDocFromServer(staff)).data().firstName, "Updated");
  assert.ok(seen.length >= 2 && seen.every((s) => s === "active"));
  assert.deepEqual(errors, []);
  console.log(
    "Existing unverified session stayed active across the rules change, profile repair and grant. Reads and edits passed.",
  );
} finally {
  stop?.();
  await after?.cleanup();
  await before.cleanup();
}
