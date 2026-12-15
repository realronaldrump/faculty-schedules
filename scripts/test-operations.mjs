import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { services, localProject } from "../server/firebase.js";
import { operate } from "../server/operations.js";
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST)
  throw new Error("Use both emulators.");
const { db,auth } = services();
assert.equal(db.projectId, localProject);
const tag = randomUUID().slice(0, 8).toUpperCase();
const actor = { uid: "user-" + tag, email: tag.toLowerCase()+"@example.edu", email_verified: true };
await auth.createUser({uid:actor.uid,email:actor.email,emailVerified:true});
const act = (action, input = {}) => operate(db, actor, { ...input, action });
const date = "2097-02-04";
const spaceKey = "TEST:" + tag;
const booking = { spaceKey, date, title: "Demo", startMinutes: 720, endMinutes: 780 };
const room = {
  spaceKey,
  displayName: "Demo Room",
  isActive: true,
  isReservable: true,
  spaceNumber: tag,
  buildingCode: "TEST",
};
const term = { term: "Spring 2097", termCode: "209710", startDate: "2097-01-01", endDate: "2097-05-01" };
await assert.rejects(act("book", booking), { status: 403 });
await Promise.all([
  db.doc("users/" + actor.uid).set({ ...actor, status: "active" }),
  db.doc("rooms/" + spaceKey).set(room),
  db.doc("terms/" + term.termCode).set(term),
  db.doc("programs/" + tag).set({ name: "Hidden program" }),
  db.doc("people/" + tag).set({ programId: tag, isActive: false, isAdjunct: true }),
]);
await assert.rejects(act("deleteProgram", { programId: tag }), { status: 409 });
await db.doc("people/" + tag).update({ programId: "" });
await act("deleteProgram", { programId: tag });
assert.equal((await db.doc("programs/" + tag).get()).exists, false);
const section = db.doc("schedules/" + tag);
const meeting = {
  day: "UMTWRFS"[new Date(date + "T12:00:00Z").getUTCDay()],
  startTime: "12:00 PM",
  endTime: "1:00 PM",
  spaceIds: [spaceKey],
};
await section.set({ ...term, courseCode: "TST 1234", spaceIds: [spaceKey], meetingPatterns: [meeting] });
await assert.rejects(act("book", booking), { status: 409 });
await assert.rejects(act("book", { ...booking, date: "2097-11-01" }), { status: 409 });
await section.update({ meetingPatterns: [{ ...meeting, endDate: "2097-01-31" }] });
assert.equal((await act("availability", booking)).classes.length, 0);
await section.update({ status: "Canceled", meetingPatterns: [meeting] });
const simultaneous = await Promise.allSettled([act("book", booking), act("book", booking)]);
assert.equal(simultaneous.filter((r) => r.status === "fulfilled").length, 1);
assert.equal(simultaneous.find((r) => r.status === "rejected").reason.status, 409);
const first = simultaneous.find((r) => r.status === "fulfilled").value;
await act("cancelBooking", { id: first.id });
const again = await act("book", booking);
assert.ok(again.id);
console.log("Program references, semester, class dates, simultaneous bookings and cancellation passed.");

const moved = {
  ...room,
  spaceKey: "NEXT:" + tag,
  buildingCode: "NEXT",
  buildingDisplayName: "New Building",
  displayName: "New Building " + tag,
};
const person = db.doc("people/" + tag);
await person.set({
  officeSpaceId: spaceKey,
  officeSpaceIds: [spaceKey],
  office: room.displayName,
  offices: [room.displayName],
});
const move = () => act("moveRoom", { oldId: spaceKey, oldKey: spaceKey, room: moved });
const sensor = db.doc("temperatureDevices/" + tag);
await sensor.set({ mapping: { spaceKey } });
await assert.rejects(move(), { status: 409 });
assert.equal((await db.doc("rooms/" + spaceKey).get()).exists, true);
await sensor.delete();
await move();
assert.equal((await section.get()).get("meetingPatterns")[0].spaceIds[0], moved.spaceKey);
assert.equal((await person.get()).get("office"), moved.displayName);
assert.equal((await db.doc("reservations/" + again.id).get()).get("spaceKey"), moved.spaceKey);
assert.equal((await db.doc("rooms/" + spaceKey).get()).exists, false);
console.log("Atomic room move and sensor protections passed");

const { OWNER_UID } = await import("../src/utils/owner.js");
const owner = { uid: OWNER_UID, email: "owner@example.edu" };
const location = { spaceKey: moved.spaceKey, buildingCode: moved.buildingCode };
const clearRoom = () => operate(db, owner, { action: "deleteRoomData", ...location });
const readings = db.doc("temperatureDeviceReadings/" + tag + "d1");
const other = db.doc("temperatureDeviceReadings/" + tag + "d2");
const firstLog = db.doc("temperatureImports/" + tag + "one");
const otherLog = db.doc("temperatureImports/" + tag + "two");
const day = "2026-01-01",
  next = "2026-01-02";
await firstLog.set({ ...location, deviceId: tag });
await readings.set({ deviceId: tag, dateLocal: day, buildingCode: location.buildingCode });
await other.set({ deviceId: tag, dateLocal: next, buildingCode: location.buildingCode });
await assert.rejects(act("deleteRoomData", location), { status: 403 });
await assert.rejects(clearRoom(), { status: 409 });
assert.ok((await readings.get()).exists);
await firstLog.update({ dateRange: { start: day, end: day } });
await otherLog.set({
  deviceId: tag,
  buildingCode: location.buildingCode,
  spaceKey: "NEXT:OTHER",
  dateRange: { start: day, end: next },
});
await assert.rejects(clearRoom(), { status: 409 });
await otherLog.update({ dateRange: { start: next, end: next } });
await clearRoom();
assert.equal((await readings.get()).exists, false);
assert.equal((await other.get()).exists, true);
assert.equal((await otherLog.get()).exists, true);
console.log("Missing date ranges, reused devices and owner-only room cleanup passed.");
