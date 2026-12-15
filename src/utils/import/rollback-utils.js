import { deleteField, doc, runTransaction } from "firebase/firestore";
import { db } from "../../firebase";
import { getValueByPath, sameValue } from "./common";
import { ImportTransaction, TRACKED_IMPORT_COLLECTIONS } from "./transaction-model";

const rollbackStatuses = new Set(["committed", "partial", "failed", "failed_integrity"]);

function conflict(collection, field) {
  const target = field ? `${collection} (${field})` : collection;
  throw new Error(`Rollback stopped. A record in ${target} has changed since the import. No changes were made.`);
}

// Never undo a field the reviewer left unchecked. Older imports may have saved
// more than they applied, in which case a mismatch safely blocks the rollback.
function planUndo(change, current) {
  const { collection, action, originalData, newData } = change;
  if (action === "add") {
    if (!current || !sameValue(current, newData)) conflict(collection);
    return { action: "delete" };
  }
  if (!originalData || typeof originalData !== "object") {
    throw new Error("Rollback stopped because the original record is missing.");
  }
  if (action === "delete") {
    if (current) conflict(collection);
    const { id: _id, ...data } = originalData;
    return { action: "set", data };
  }
  if (action !== "modify" || !current || !newData) conflict(collection);

  const data = {};
  const writtenValues = { ...newData };
  for (const field of change.removedFields || []) writtenValues[field] = undefined;
  for (const [field, written] of Object.entries(writtenValues)) {
    if (field === "updatedAt") continue;
    const before = getValueByPath(originalData, field);
    if (sameValue(before, written)) continue;
    if (!sameValue(getValueByPath(current, field), written)) conflict(collection, field);
    data[field] = before === undefined ? deleteField() : before;
  }
  return { action: Object.keys(data).length ? "update" : "skip", data };
}

// Read all targets before writing any of them. Firestore retries this whole
// check if a document changes mid-flight, including the import record itself.
export const rollbackTransaction = (transactionId) => runTransaction(db, async (tx) => {
  const ref = doc(db, "importTransactions", transactionId);
  const snapshot = await tx.get(ref);
  if (!snapshot.exists()) throw new Error("Import not found.");
  const entry = ImportTransaction.fromFirestore(snapshot.data());
  if (!rollbackStatuses.has(entry.status)) {
    throw new Error("This import is no longer eligible for rollback.");
  }

  const changes = entry.getAllChanges().filter((change) => change.applied && !change.noop);
  const targets = changes.map((change) => {
    const id = change.documentId || change.originalData?.id;
    if (!TRACKED_IMPORT_COLLECTIONS.includes(change.collection) ||
        typeof id !== "string" || !id.trim() || id.includes("/")) {
      throw new Error("Rollback stopped because an imported record could not be identified.");
    }
    return doc(db, change.collection, id);
  });
  const current = await Promise.all(targets.map((target) => tx.get(target)));
  const plans = changes.map((change, index) => ({
    target: targets[index],
    ...planUndo(change, current[index].data()),
  }));

  for (const { target, action, data } of plans.reverse()) {
    if (action === "delete") tx.delete(target);
    if (action === "set") tx.set(target, data);
    if (action === "update") tx.update(target, data);
  }
  const timestamp = new Date().toISOString();
  const result = {
    status: "rolled_back",
    lastModified: timestamp,
    rollbackVerification: { checked: changes.length, verified: true, timestamp },
  };
  tx.update(ref, result);
  return Object.assign(entry, result);
});
