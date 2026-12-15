import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { cert, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getSecurityRules } from "firebase-admin/security-rules";
import { project } from "../server/firebase.js";
import { dashboardOrigin, normalizeEmail } from "../src/utils/access.js";
import { migrateAccess } from "./lib/migrate-access.js";

// This is a one-time release tool. Default mode only reads configuration and data.
const [address, mode] = process.argv.slice(2);
const approver = normalizeEmail(address);
const apply = mode === "--apply";
assert.ok(
  approver && (!mode || apply),
  "Usage: node scripts/release-access.mjs APPROVER_EMAIL [--apply]",
);
assert.ok(!process.env.FIRESTORE_EMULATOR_HOST && !process.env.FIREBASE_AUTH_EMULATOR_HOST);
const key = JSON.parse(readFileSync("firebase-service-account.json", "utf8"));
assert.equal(key.project_id, project);
const credential = cert(key);
const app = initializeApp({ projectId: project, credential });
const auth = getAuth(app);
const db = getFirestore(app);
const rules = getSecurityRules(app);
const configUrl = "https://identitytoolkit.googleapis.com/admin/v2/projects/" + project + "/config";
const host = new URL(dashboardOrigin).hostname;
const source = readFileSync("firestore.rules", "utf8");
const baseline = "9015ba85aa35303ad13336a261b12283bb8011e9fc8f0e24eda70a251068a04f";
const digest = (value) => createHash("sha256").update(value).digest("hex");

async function domains(next) {
  const { access_token } = await credential.getAccessToken();
  const response = await fetch(
    configUrl +
      (next ? "?updateMask=authorizedDomains&fields=authorizedDomains" : "?fields=authorizedDomains"),
    {
      method: next ? "PATCH" : "GET",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + access_token },
      ...(next ? { body: JSON.stringify({ authorizedDomains: next }) } : {}),
    },
  );
  assert.ok(response.ok, "Could not read/update authorized domains (HTTP " + response.status + ")");
  return (await response.json()).authorizedDomains;
}

async function recentUsers() {
  const threshold = new Date(Date.now() - 10 * 60 * 1000);
  const [profiles, presence] = await Promise.all([
    db.collection("users").where("lastActiveAt", ">=", threshold).select().get(),
    db.collection("userPresence").where("updatedAt", ">=", threshold).select().get(),
  ]);
  return new Set([...profiles.docs, ...presence.docs].map((doc) => doc.id)).size;
}

const [initial, allowed, current, recent] = await Promise.all([
  migrateAccess({ db, auth, approver }),
  domains(),
  rules.getFirestoreRuleset(),
  recentUsers(),
]);
const currentHash = digest(current.source[0].content);
const upToDate = currentHash === digest(source);
console.log({
  ...initial,
  productionDomain: allowed.includes(host),
  rulesCurrent: upToDate,
  recentUsers: recent,
});
assert.ok(
  current.source.length === 1 && (currentHash === baseline || upToDate),
  "Unexpected rules change. Review before proceeding.",
);

if (apply) {
  assert.equal(recent, 0, "There are recent sessions. Defer the release.");
  const endpoints = ["/api/access", "/api/operations"];
  const checks = await Promise.all(
    endpoints.map((endpoint) => fetch(dashboardOrigin + endpoint, { redirect: "error" })),
  );
  for (const [index, check] of checks.entries())
    assert.equal(check.status, 204, "Deploy and confirm " + endpoints[index] + " first.");
  if (!allowed.includes(host)) {
    await domains([...allowed, host]);
    const confirmed = await domains();
    assert.ok([...allowed, host].every((entry) => confirmed.includes(entry)));
  }
  if (!upToDate) {
    console.log("Prior Firebase ruleset", current.name);
    await rules.releaseFirestoreRulesetFromSource(source);
  }
  const released = await rules.getFirestoreRuleset();
  assert.equal(digest(released.source[0].content), digest(source));
  console.log("Rules and authorization domain confirmed.");
  await migrateAccess({ db, auth, approver, apply: true });
  const after = await migrateAccess({ db, auth, approver });
  assert.ok(after.migrated && after.delegateAssigned && !after.toArchive);
  assert.equal(initial.active, after.active);
  assert.equal(initial.disabled, after.disabled);
  console.log("Verified private archive and account continuity", after);
}
