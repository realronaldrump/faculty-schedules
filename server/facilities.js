import { FieldValue } from "firebase-admin/firestore";
import { AccessError } from "./access.js";
import { toBuildingKey } from "../src/utils/temperatureUtils.js";
import { assignMeetingPatternSpaces } from "../src/utils/meetingPatternUtils.js";

function ensure(valid, message) {
  if (!valid) throw new AccessError(409, message);
}
function docKey(value) {
  ensure(
    typeof value === "string" && /^[\w :.-]{1,180}$/.test(value) && value !== "." && value !== "..",
    "Invalid room key.",
  );
  return value;
}
const byKey = (tx, db, name, key) => tx.get(db.collection(name).where("spaceKey", "==", key).limit(1));

function renameSpaces(data, from, room) {
  const ids = data.spaceIds || [],
    names = data.spaceDisplayNames || [];
  if (!ids.includes(from)) return data;
  return {
    ...data,
    spaceIds: ids.map((id) => (id === from ? room.spaceKey : id)),
    spaceDisplayNames: ids.map((id, i) => (id === from ? room.displayName : names[i] || id)),
  };
}

// Physical sensors and floor plans are building-specific. Never move a room
// away from a map or an import while either still owns its old location.
export async function moveRoom(tx, db, { oldId, oldKey, room }) {
  const source = db.collection("rooms").doc(docKey(oldId));
  const target = db.collection("rooms").doc(docKey(room?.spaceKey));
  const from = docKey(oldKey);
  ensure(
    from !== target.id &&
      room.spaceKey === room.buildingCode + ":" + room.spaceNumber &&
      room.displayName?.trim(),
    "Check the room number and building.",
  );
  const [previous, existing, alias] = await Promise.all([
    tx.get(source),
    tx.get(target),
    byKey(tx, db, "rooms", target.id),
  ]);
  const current = previous.data();
  ensure(
    current?.isActive !== false && current && (current.spaceKey || oldId) === from,
    "The room changed. Refresh and try again.",
  );
  ensure(!existing.exists && alias.empty, "That room already exists, including inactive rooms.");
  const [devices, map, ...history] = await Promise.all([
    tx.get(db.collection("temperatureDevices").where("mapping.spaceKey", "==", from).limit(1)),
    tx.get(
      db
        .collection("temperatureBuildingSettings")
        .doc(toBuildingKey(current.buildingCode || from.split(":")[0])),
    ),
    ...[
      "temperatureDevices",
      "temperatureImports",
      "temperatureRoomAggregates",
      "temperatureRoomSnapshots",
      "temperatureDeviceReadings",
    ].map((c) => byKey(tx, db, c, from)),
  ]);
  ensure(
    devices.empty && !map.data()?.markers?.[from] && history.every((s) => s.empty),
    "This room has a sensor, floor plan marker or temperature history. Keep the original room and add a separate space.",
  );
  const [sections, staff, extra, bookings] = await Promise.all([
    tx.get(db.collection("schedules").where("spaceIds", "array-contains", from)),
    tx.get(db.collection("people").where("officeSpaceId", "==", from)),
    tx.get(db.collection("people").where("officeSpaceIds", "array-contains", from)),
    tx.get(db.collection("reservations").where("spaceKey", "==", from)),
  ]);
  const people = new Map([...staff.docs, ...extra.docs].map((d) => [d.id, d]));
  ensure(
    sections.size + people.size + bookings.size + 2 <= 450,
    "This move is too large to complete safely. No records were moved.",
  );
  const stamp = new Date().toISOString();
  const fields = [
    "buildingCode",
    "buildingDisplayName",
    "buildingId",
    "spaceNumber",
    "spaceKey",
    "displayName",
    "capacity",
    "type",
    "equipment",
    "notes",
    "isReservable",
  ];
  const data = Object.fromEntries(fields.filter((k) => room[k] !== undefined).map((k) => [k, room[k]]));
  const { id: _oldId, ...original } = current;
  tx.create(target, { ...original, ...data, updatedAt: stamp });
  for (const d of sections.docs) {
    const s = d.data();
    const { spaceIds, spaceDisplayNames } = renameSpaces(s, from, room);
    const update = { spaceIds, spaceDisplayNames, updatedAt: stamp };
    if (s.meetingPatterns?.length)
      update.meetingPatterns = assignMeetingPatternSpaces(s.meetingPatterns, s).map((m) =>
        renameSpaces(m, from, room),
      );
    tx.update(d.ref, update);
  }
  for (const d of people.values()) {
    const person = d.data(),
      ids = person.officeSpaceIds || [];
    const patch = { updatedAt: stamp };
    if (person.officeSpaceId === from)
      Object.assign(patch, { officeSpaceId: room.spaceKey, office: room.displayName });
    if (ids.includes(from)) {
      patch.officeSpaceIds = ids.map((x) => (x === from ? room.spaceKey : x));
      patch.offices = ids.map((x, i) => (x === from ? room.displayName : person.offices?.[i] || x));
    }
    tx.update(d.ref, patch);
  }
  for (const d of bookings.docs)
    tx.update(d.ref, {
      spaceKey: room.spaceKey,
      roomDisplay: room.displayName,
      buildingCode: room.buildingCode,
      buildingDisplayName: room.buildingDisplayName || room.buildingCode,
    });
  tx.delete(source);
  return { state: "moved", schedules: sections.size, people: people.size, bookings: bookings.size };
}

function isoDay(value) {
  const day = typeof value === "string" && value.match(/^\d{4}-\d{2}-\d{2}(?=[ T]|$)/)?.[0];
  if (!day) return "";
  const d = new Date(day + "T00:00:00Z");
  return Number.isFinite(+d) && d.toISOString().startsWith(day) ? day : "";
}

const ambiguous = "The device history can’t be attributed to just this room. No data was deleted.";
export function readingBelongsToRoom(reading, logs, spaceKey, buildingCode) {
  const day = isoDay(reading.dateLocal);
  if (reading.buildingCode !== buildingCode) return false;
  ensure(day, ambiguous);
  const applicable = logs.filter((row) => {
    const start = isoDay(row.dateRange?.start),
      end = isoDay(row.dateRange?.end);
    ensure(start && end && end >= start, ambiguous);
    return start <= day && day <= end;
  });
  const target = applicable.some(
    (row) => row.spaceKey === spaceKey && row.buildingCode === buildingCode,
  );
  if (!target) return false;
  ensure(
    (!reading.spaceKey || reading.spaceKey === spaceKey) &&
      applicable.every((row) => row.spaceKey === spaceKey && row.buildingCode === buildingCode),
    ambiguous,
  );
  return true;
}

function dateBounds(remaining) {
  const local = [],
    utc = [];
  for (const row of remaining)
    for (const sample of Object.values(row.samples || {})) {
      if (sample.rawLocal) local.push(sample.rawLocal);
      if (sample.utc?.toMillis) utc.push(sample.utc);
    }
  local.sort();
  utc.sort((a, b) => a.toMillis() - b.toMillis());
  return {
    earliestLocalTimestamp: local[0] || null,
    latestLocalTimestamp: local.at(-1) || null,
    earliestUtc: utc[0] || null,
    latestUtc: utc.at(-1) || null,
    updatedAt: FieldValue.serverTimestamp(),
  };
}

export async function deleteRoomData(tx, db, input) {
  const spaceKey = docKey(input.spaceKey),
    buildingCode = docKey(input.buildingCode);
  ensure(spaceKey.split(":")[0] === buildingCode, ambiguous);
  const groups = await Promise.all(
    ["temperatureImports", "temperatureRoomSnapshots", "temperatureRoomAggregates"].map((c) =>
      tx.get(db.collection(c).where("spaceKey", "==", spaceKey)),
    ),
  );
  const remove = groups.flatMap((group) => group.docs);
  ensure(
    remove.every((d) => d.get("buildingCode") === buildingCode),
    ambiguous,
  );
  const devices = new Set();
  for (const row of groups[0].docs) {
    const start = isoDay(row.get("dateRange.start")),
      end = isoDay(row.get("dateRange.end"));
    ensure(row.get("deviceId") && start && end && start <= end, ambiguous);
    devices.add(row.get("deviceId"));
  }
  const updates = [];
  for (const id of devices) {
    const [logs, samples, device] = await Promise.all([
      tx.get(db.collection("temperatureImports").where("deviceId", "==", id)),
      tx.get(db.collection("temperatureDeviceReadings").where("deviceId", "==", id)),
      tx.get(db.collection("temperatureDevices").doc(docKey(id))),
    ]);
    const imports = logs.docs.map((d) => d.data());
    const remaining = [];
    for (const day of samples.docs) {
      if (readingBelongsToRoom(day.data(), imports, spaceKey, buildingCode)) remove.push(day);
      else remaining.push(day.data());
    }
    if (device.exists) updates.push([device.ref, dateBounds(remaining)]);
  }
  ensure(
    remove.length + updates.length <= 450,
    "Too many records to remove in one transaction. No data was deleted.",
  );
  for (const row of remove) tx.delete(row.ref);
  for (const [ref, bounds] of updates) tx.update(ref, bounds);
  return { state: "deleted", removed: remove.length };
}
