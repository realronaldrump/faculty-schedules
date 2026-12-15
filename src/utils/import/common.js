import { writeBatch } from "firebase/firestore";
import { db } from "../../firebase";

export const MAX_BATCH_OPERATIONS = 450;

export const cleanObject = (obj) => {
  if (typeof obj !== "object" || obj === null) {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(cleanObject).filter((item) => item !== undefined);
  }
  const cleaned = {};
  Object.entries(obj).forEach(([key, value]) => {
    if (value !== undefined) {
      cleaned[key] = cleanObject(value);
    }
  });
  return cleaned;
};

export const getValueByPath = (obj, path) => {
  if (!path) return undefined;
  return path.split(".").reduce((acc, key) => {
    if (acc === undefined || acc === null) return undefined;
    return acc[key];
  }, obj);
};

export function sameValue(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (typeof a.isEqual === "function") return a.isEqual(b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]));
}

// Lineage is supplemental. Operational records use createImportWriter, which
// commits each batch together with its rollback information.
export const createBatchWriter = () => {
  let batch = writeBatch(db);
  let opCount = 0;

  const flush = async () => {
    if (!opCount) return;
    await batch.commit();
    batch = writeBatch(db);
    opCount = 0;
  };

  const add = async (apply) => {
    apply(batch);
    opCount += 1;
    if (opCount >= MAX_BATCH_OPERATIONS) await flush();
  };
  return { add, flush };
};
