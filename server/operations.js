import { moveRoom, deleteRoomData } from "./facilities.js";
import { localCampusTime } from "../src/utils/campusTime.js";
import { FieldValue } from "firebase-admin/firestore";
import { AccessError, addressKey } from "./access.js";
import { isOwnerUid } from "../src/utils/owner.js";
import { isActive, normalizeEmail } from "../src/utils/access.js";
import { assignMeetingPatternSpaces } from "../src/utils/meetingPatternUtils.js";
import { normalizeTermDateValue } from "../src/utils/termUtils.js";
import { dayMetadata } from "../src/utils/icsUtils.js";
import { isMeetingInScope } from "../src/utils/scheduleMeetings.js";
import { formatMinutesToTime, parseTime } from "../src/utils/timeUtils.js";

export function check(ok, message, status = 409) {
  if (!ok) throw new AccessError(status, message);
}
export function key(value) {
  check(
    typeof value === "string" &&
      value.length > 0 &&
      value.length < 500 &&
      !value.includes("/") &&
      !Array.from(value).some((c) => c.charCodeAt(0) < 32) &&
      !/^\.{1,2}$/.test(value),
    "Invalid record.",
    400,
  );
  return value;
}
const text = (s, n = 180) => (typeof s === "string" ? s.trim().slice(0, n) : "");

async function removeProgram(tx, db, programId) {
  const ref = db.collection("programs").doc(key(programId));
  const program = (await tx.get(ref)).data();
  check(program, "This program no longer exists.");
  const directors = ["directors", "updId", "updIds", "gpdId", "gpdIds"].some((k) =>
    Array.isArray(program[k]) ? program[k].length : Boolean(program[k]),
  );
  check(!directors, "Reassign the program directors first.");
  const refs = await Promise.all(
    ["people", "courses", "schedules"].flatMap((c) => [
      tx.get(db.collection(c).where("programId", "==", programId).limit(1)),
      tx.get(db.collection(c).where("programIds", "array-contains", programId).limit(1)),
    ]),
  );
  check(
    refs.every((s) => s.empty),
    "Reassign all linked people and courses before deleting this program.",
  );
  tx.delete(ref);
  return { state: "deleted" };
}

const slotLock = (db, room, date) =>
  db.collection("reservationLocks").doc(addressKey(room + "|" + date));
const markChanged = (tx, ref) => tx.set(ref, { revision: FieldValue.increment(1) });

function inTerm(term, date) {
  const start = normalizeTermDateValue(term.startDate),
    end = normalizeTermDateValue(term.endDate);
  return start && end && date >= start && date <= end;
}
async function booking(tx, db, actor, input) {
  const { action, date, startMinutes: start, endMinutes: end } = input;
  const spaceKey = key(input.spaceKey);
  const weekday = new Date(date + "T12:00:00Z");
  check(
    typeof date === "string" &&
      /^\d{4}-\d\d-\d\d$/.test(date) &&
      Number.isFinite(+weekday) &&
      weekday.toISOString().slice(0, 10) === date,
    "Choose a valid date.",
    400,
  );
  const now = localCampusTime();
  check(date >= now.date, "Choose today or a future date.");
  const saving = action === "book";
  const lock = slotLock(db, spaceKey, date);
  if (saving) {
    check(
      Number.isInteger(start) &&
        Number.isInteger(end) &&
        start >= 0 &&
        end > start &&
        end < 1440 &&
        text(input.title),
      "Check the event title and times.",
      400,
    );
    check(date !== now.date || start >= now.minutes, "Choose a time that hasn’t passed.");
    // Reading and updating this record serializes even two first bookings, when
    // a query for existing events for this room and date would return no rows.
    await tx.get(lock);
  }
  const [rooms, terms] = await Promise.all([
    tx.get(db.collection("rooms").where("spaceKey", "==", spaceKey).limit(2)),
    tx.get(db.collection("terms")),
  ]);
  const room = rooms.docs[0]?.data();
  check(
    rooms.size === 1 &&
      room?.isActive !== false &&
      room?.isReservable === true &&
      !/^(remote|virtual|online)$/i.test(room.spaceType || room.type),
    "This room is unavailable.",
  );
  const valid = terms.docs.map((doc) => doc.data()).filter((t) => inTerm(t, date));
  check(valid.length, "No semester covers this date. Check semester dates in App Settings.");
  const names = valid.map((t) => t.term).filter(Boolean);
  const codes = valid.map((t) => String(t.termCode || "")).filter(Boolean);
  const classes = [];
  const schedule = await tx.get(
    db.collection("schedules").where("spaceIds", "array-contains", spaceKey),
  );
  for (const doc of schedule.docs) {
    const s = doc.data();
    if (!names.includes(s.term) && !codes.includes(String(s.termCode))) continue;
    for (const m of assignMeetingPatternSpaces(s.meetingPatterns, s)) {
      if (!m.spaceIds?.includes(spaceKey) || !isMeetingInScope(s, date, m)) continue;
      if (dayMetadata[String(m.day || "").toUpperCase()]?.js !== weekday.getUTCDay()) continue;
      const a = parseTime(m.startTime),
        b = parseTime(m.endTime);
      check(
        a !== null && b !== null && a < b,
        "A class has an incomplete time. Check the room schedule.",
      );
      check(!saving || a >= end || b <= start, "A class meets in this room at that time.");
      classes.push({
        Course: s.courseCode || "Class",
        Section: s.section || "",
        Day: m.day,
        Room: room.displayName,
        "Start Time": m.startTime,
        "End Time": m.endTime,
      });
    }
  }
  if (!saving) return { state: "checked", classes, semester: names.join(", ") };
  const docs = await tx.get(db.collection("reservations").where("date", "==", date));
  for (const doc of docs.docs) {
    const r = doc.data();
    if (r.spaceKey === spaceKey && r.status !== "cancelled")
      check(
        r.startMinutes >= end || r.endMinutes <= start,
        "This room has already been booked for that time.",
      );
  }
  const ref = db.collection("reservations").doc();
  tx.create(ref, {
    spaceKey,
    date,
    status: "confirmed",
    roomDisplay: room.displayName || spaceKey,
    buildingCode: room.buildingCode || "",
    buildingDisplayName: room.buildingDisplayName || "",
    startMinutes: start,
    endMinutes: end,
    startTime: formatMinutesToTime(start),
    endTime: formatMinutesToTime(end),
    title: text(input.title),
    requesterName: text(input.requesterName),
    requesterEmail: actor.email,
    purpose: text(input.purpose, 1000),
    headcount: Number.isInteger(input.headcount) && input.headcount >= 0 ? input.headcount : null,
    createdBy: actor.email,
    createdAt: new Date().toISOString(),
  });
  markChanged(tx, lock);
  return { state: "booked", id: ref.id };
}

async function cancelBooking(tx, db, id) {
  const ref = db.collection("reservations").doc(key(id));
  const existing = (await tx.get(ref)).data();
  if (existing) {
    markChanged(tx, slotLock(db, existing.spaceKey, existing.date));
    tx.delete(ref);
  }
  return { state: "canceled" };
}

export function operate(db, actor, input) {
  return db.runTransaction(async (tx) => {
    const self = (await tx.get(db.collection("users").doc(key(actor.uid)))).data();
    check(
      isOwnerUid(actor.uid) ||
        (isActive(self) &&
          self.email === normalizeEmail(actor.email) &&
          (!self.needsVerification || actor.email_verified === true)),
      "Please sign in with an approved account.",
      403,
    );
    switch (input.action) {
      case "moveRoom":
        return moveRoom(tx, db, input);
      case "deleteRoomData":
        check(isOwnerUid(actor.uid), "Only the owner can delete temperature data.", 403);
        return deleteRoomData(tx, db, input);
      case "deleteProgram":
        return removeProgram(tx, db, input.programId);
      case "availability":
      case "book":
        return booking(tx, db, actor, input);
      case "cancelBooking":
        return cancelBooking(tx, db, input.id);
      default:
        throw new AccessError(400, "Unknown operation.");
    }
  });
}
