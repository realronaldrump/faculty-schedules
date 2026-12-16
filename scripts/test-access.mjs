import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { services, localProject } from "../server/firebase.js";
import { OWNER_UID } from "../src/utils/owner.js";
import { addressKey, runAccess } from "../server/access.js";

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST)
  throw new Error("This test requires both Firebase emulators.");
const { db, auth } = services();
assert.equal(db.projectId, localProject);
const tag = randomUUID().slice(0, 8);
const emailFor = (name) => name + tag + "@baylor.edu";
const user = async (name, extra = {}) => {
  const uid = name === "owner" ? OWNER_UID : name + tag;
  const email = emailFor(name);
  if (name === "owner")
    await auth.deleteUser(uid).catch((e) => {
      if (e.code !== "auth/user-not-found") throw e;
    });
  await auth.createUser({ uid, email, displayName: name, emailVerified: true });
  const identity = { uid, email, email_verified: true };
  await db
    .collection("users")
    .doc(uid)
    .set({ uid, email, status: "active", displayName: name, ...extra });
  return identity;
};
const act = (actor, action, data = {}) => runAccess({ db, auth, actor, input: { action, ...data } });
const [owner, delegate, member, newcomer] = await Promise.all([
  user("owner"),
  user("delegate", { approverGrant: "initial" }),
  user("member"),
  user("new", { status: "unverified" }),
]);
const read = async (collection, id) => (await db.collection(collection).doc(id).get()).data();
assert.deepEqual(await act(owner, "invite", { email: delegate.email, returnExisting: true }), {
  state: "active",
});
await assert.rejects(act(owner, "invite", { email: delegate.email }), { status: 409 });
assert.equal(await read("accessInvites", addressKey(delegate.email)), undefined);
assert.equal((await read("users", delegate.uid)).approverGrant, "initial");
console.log("Existing approver keeps access without an invitation");
await act(newcomer, "sync");
const request = await read("accessRequests", newcomer.uid);
assert.equal(request.scope, "department");
assert.equal(request.email, newcomer.email);
assert.equal(request.lastActiveAt, undefined);
const target = { uid: newcomer.uid, requestId: request.requestId };
await assert.rejects(act(member, "approve", target), { status: 403 });
await assert.rejects(act({ ...delegate, email_verified: false }, "approve", target), { status: 403 });
await act(delegate, "approve", target);
assert.equal((await read("users", newcomer.uid)).status, "active");
assert.equal(await read("accessRequests", newcomer.uid), undefined);
assert.equal((await act(owner, "approve", target)).state, "handled");
console.log("Verified approval checks passed");

const pre = await act(delegate, "invite", { email: emailFor("first").toUpperCase() });
assert.equal(pre.state, "invited");
const first = await user("first", { status: "unverified" });
await act({ ...first, email_verified: false }, "sync");
assert.equal((await read("users", first.uid)).status, "unverified");
assert.equal((await act(first, "sync")).state, "active");
assert.equal((await read("users", first.uid)).welcome, true);
assert.equal(await read("accessInvites", pre.inviteId), undefined);
console.log("Single-use invitation checks passed");

const future = await act(delegate, "invite", { email: emailFor("future") });
await assert.rejects(act(delegate, "disable", { uid: member.uid }), { status: 403 });
await act(owner, "revoke", { uid: delegate.uid });
assert.equal(await read("accessInvites", future.inviteId), undefined);
await assert.rejects(act(delegate, "invite", { email: emailFor("ignored") }), { status: 403 });
await act(owner, "delegate", { uid: delegate.uid });
await act(owner, "disable", { uid: delegate.uid });
assert.equal((await read("users", delegate.uid)).disabled, true);
await assert.rejects(act(owner, "invite", { email: delegate.email, returnExisting: true }), { status: 409 });
await assert.rejects(act(owner, "invite", { email: delegate.email }), { status: 409 });
assert.equal((await act(delegate, "sync")).state, "disabled");
await act(owner, "enable", { uid: delegate.uid });
assert.ok(!(await read("users", delegate.uid)).approverGrant);
await assert.rejects(act(owner, "disable", { uid: owner.uid }), { status: 403 });
console.log("Revocation and suspension checks passed");

await act(owner, "delegate", { uid: delegate.uid });
const another = await user("queue", { status: "unverified" });
await act(another, "sync");
const opts = { uid: another.uid, requestId: (await read("accessRequests", another.uid)).requestId };
const results = await Promise.all([act(owner, "approve", opts), act(delegate, "approve", opts)]);
assert.deepEqual(results.map((o) => o.state).sort(), ["approved", "handled"]);
const events = await db.collection("accessHistory").where("uid", "==", another.uid).get();
assert.equal(events.docs.filter((d) => d.data().event === "approved").length, 1);
console.log("Concurrent decisions recorded once");
const older = await user("orphan", { status: "review", ownerReview: true });
await act(older, "sync");
const onlyOwner = await read("accessRequests", older.uid);
assert.equal(onlyOwner.scope, "owner");
const held = { uid: older.uid, requestId: onlyOwner.requestId };
await assert.rejects(act(delegate, "approve", held), { status: 403 });
await act(owner, "decline", held);
assert.equal((await act(older, "sync")).state, "declined");
await assert.rejects(act(delegate, "invite", { email: "external@example.com" }), { status: 403 });
const canceled = await act(delegate, "invite", { email: emailFor("cancel") });
const version = (await read("accessInvites", canceled.inviteId)).version;
await act(delegate, "cancel", { email: emailFor("cancel"), version });
const afterCancel = await user("cancel", { status: "unverified" });
assert.equal((await act(afterCancel, "sync")).state, "pending");
const expired = await act(delegate, "invite", { email: emailFor("expired") });
await db
  .collection("accessInvites")
  .doc(expired.inviteId)
  .update({ expiresAt: new Date(0) });
const late = await user("expired", { status: "unverified" });
assert.equal((await act(late, "sync")).state, "pending");
const person = db.collection("people").doc(tag);
await person.set({ email: emailFor("directory") });
await act(delegate, "invite", { email: emailFor("directory"), personId: tag });
await person.update({ email: emailFor("changed") });
const changed = await user("directory", { status: "unverified" });
assert.equal((await act(changed, "sync")).state, "pending");
console.log("Owner review, decline, cancellation, expiry and directory change checks passed");
