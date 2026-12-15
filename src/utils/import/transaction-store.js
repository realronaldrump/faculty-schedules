import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  setDoc,
} from "firebase/firestore";
import { db } from "../../firebase";
import { cleanObject, getValueByPath, MAX_BATCH_OPERATIONS, sameValue } from "./common";
import { ImportTransaction, TRACKED_IMPORT_COLLECTIONS } from "./transaction-model";

const transactionRef = (id) => doc(db, "importTransactions", id);
const fromSnapshot = (snapshot) => ImportTransaction.fromFirestore({
  ...snapshot.data(),
  id: snapshot.id,
});

export const saveTransactionToDatabase = async (transaction) => {
  await setDoc(transactionRef(transaction.id), cleanObject(transaction.toFirestore()), { merge: true });
};

const stalePreview = () => Object.assign(
  new Error("The preview or its records have changed. Check Import History before generating a new preview."),
  { needsNewPreview: true },
);

function unchanged(change, snapshot) {
  if (change.action === "add") return !snapshot.exists();
  if (!snapshot.exists() || !change.originalData) return false;
  const current = snapshot.data();
  if (change.action === "delete") {
    return sameValue({ ...current, id: snapshot.id }, change.originalData);
  }
  if (change.action !== "modify") return false;
  return Object.keys(change.newData).every((field) => field === "updatedAt" ||
    sameValue(getValueByPath(current, field), getValueByPath(change.originalData, field)));
}

// Reopening a saved preview must not clobber later edits. Check the import
// version and just the fields being applied in the same transaction as the
// writes. Every completed batch is independently recoverable after interruption.
export function createImportWriter(entry) {
  const ref = transactionRef(entry.id);
  let expectedStatus = entry.status;
  let expectedModified = entry.lastModified;
  const pending = [];

  const save = async (operations = []) => {
    const stored = ImportTransaction.fromFirestore(cleanObject(entry.toFirestore()));
    if (operations.length) {
      const ids = new Set(operations.map(({ change }) => change.id));
      for (const change of stored.getAllChanges()) {
        if (ids.has(change.id)) change.applied = true;
      }
      stored.status = "partial";
    }
    stored.updateStats();
    await runTransaction(db, async (tx) => {
      const [snapshot, ...targets] = await Promise.all([
        tx.get(ref),
        ...operations.map(({ change }) => tx.get(doc(db, change.collection, change.documentId))),
      ]);
      const previous = snapshot.data();
      if (previous?.status !== expectedStatus || previous.lastModified !== expectedModified ||
          operations.some(({ change }, index) => !unchanged(change, targets[index]))) {
        throw stalePreview();
      }
      for (const { apply } of operations) apply(tx);
      tx.set(ref, cleanObject(stored.toFirestore()), { merge: true });
    });
    expectedStatus = stored.status;
    expectedModified = stored.lastModified;
    for (const { change } of operations) change.applied = true;
  };

  const flush = async () => {
    if (pending.length) await save(pending.splice(0));
  };
  const add = async (change, apply) => {
    if (typeof change?.documentId !== "string" || !change.documentId.trim() ||
        change.documentId.includes("/") || !TRACKED_IMPORT_COLLECTIONS.includes(change.collection)) {
      throw new Error("Could not identify an imported record.");
    }
    pending.push({ change, apply });
    if (pending.length >= MAX_BATCH_OPERATIONS) await flush();
  };
  return { add, flush, finish: () => save() };
}

export const getImportTransaction = async (id) => {
  const snapshot = await getDoc(transactionRef(id));
  return snapshot.exists() ? fromSnapshot(snapshot) : null;
};

export const getImportTransactions = async () => {
  const snapshot = await getDocs(query(
    collection(db, "importTransactions"),
    orderBy("timestamp", "desc"),
  ));
  return snapshot.docs.map(fromSnapshot);
};

export const deleteTransaction = (id) => runTransaction(db, async (tx) => {
  const ref = transactionRef(id);
  const snapshot = await tx.get(ref);
  if (!snapshot.exists()) return;
  const entry = fromSnapshot(snapshot);
  if (entry.status !== "preview" || entry.getAllChanges().some((change) => change.applied)) {
    throw new Error("Only unapplied previews can be removed.");
  }
  tx.delete(ref);
});
