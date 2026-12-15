import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commitTransaction, previewImportChanges } from "../core";
import { runPostImportCleanup } from "../../dataHygiene";
import { ImportTransaction } from "../transaction-model";

const store = vi.hoisted(() => ({
  docs: new Map(),
  persist: vi.fn(),
  writes: [],
}));

vi.mock("../../../firebase", () => ({
  db: {},
  COLLECTIONS: { SCHEDULES: "schedules", ROOMS: "rooms", PEOPLE: "people", COURSES: "courses", TERMS: "terms" },
}));
vi.mock("../../changeLogger", () => ({
  logCreate: vi.fn(), logImport: vi.fn(), logUpdate: vi.fn(), logMerge: vi.fn(),
}));
vi.mock("../import-run-tracking", () => ({ persistImportRunTracking: vi.fn() }));
vi.mock("firebase/firestore", () => {
  const getSnapshot = (path) => ({
    id: path.split("/").at(-1),
    exists: () => store.docs.has(path),
    data: () => structuredClone(store.docs.get(path)),
  });
  return {
    doc: (_, collection, id) => collection + "/" + id,
    documentId: () => "id",
    collection: (_, name) => name,
    where: vi.fn(),
    query: (name) => name,
    getDoc: async (path) => getSnapshot(path),
    runTransaction: async (_, run) => run({
      get: async (path) => getSnapshot(path),
      set: async (path, value) => {
        if (path.startsWith("importTransactions/")) await store.persist(path, value);
        else store.docs.set(path, { ...store.docs.get(path), ...value });
      },
      update: (path, value) => {
        store.writes.push(["update", path]);
        store.docs.set(path, { ...store.docs.get(path), ...value });
      },
    }),
    getDocs: async (name) => ({
      docs: [...store.docs.keys()].filter((path) => path.startsWith(name + "/")).map(getSnapshot),
    }),
    setDoc: store.persist,
    writeBatch: () => ({
      update(path, fields) {
        store.writes.push(["update", path]);
        store.docs.set(path, { ...store.docs.get(path), ...fields });
      },
      delete(path) {
        store.writes.push(["delete", path]);
        store.docs.delete(path);
      },
      set(path, fields) {
        store.writes.push(["set", path]);
        store.docs.set(path, { ...store.docs.get(path), ...fields });
      },
      commit: vi.fn(),
    }),
  };
});

const term = { term: "Fall 2026", termCode: "202640" };
const section = (crn, extra) => ({
  ...term, crn, section: "01", courseCode: "ABC " + crn, ...extra,
});

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  store.docs.clear();
  store.writes.length = 0;
  store.persist.mockReset();
  store.persist.mockImplementation(async (path, value) => store.docs.set(path, structuredClone(value)));
});
afterEach(() => vi.restoreAllMocks());

describe("Persisted imports", () => {
  it("stops the wizard when a preview cannot be saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    store.persist.mockRejectedValueOnce(new Error("Preview could not be stored."));
    await expect(previewImportChanges([], "directory", term.term)).rejects.toThrow(/could not be stored/i);
    expect(store.writes).toEqual([]);
  });

  it("records only the fields and changes actually applied", async () => {
    const tx = new ImportTransaction("directory", "Directory", term.term);
    const before = { id: "a", firstName: "Alex", lastName: "Brown", email: "alex@example.edu", phone: "123" };
    const updatedAt = "2026-10-01T12:00:00.000Z";
    const id = tx.addChange("people", "modify", { phone: "456", email: "untouched@example.edu", updatedAt }, before);
    tx.addChange("people", "modify", { phone: "321" }, { ...before, id: "b" });
    store.docs.set("importTransactions/" + tx.id, tx.toFirestore());
    store.docs.set("people/a", before);
    store.docs.set("people/b", { ...before, id: "b" });
    const result = await commitTransaction(tx.id, [id], { [id]: ["phone"] });
    expect(result.stats.totalChanges).toBe(1);
    expect(store.docs.get("people/a")).toMatchObject({ email: before.email, phone: "456" });
    const saved = store.docs.get("importTransactions/" + tx.id);
    expect(saved.changes.people.modified[0].newData).toEqual({ phone: "456", updatedAt });
    expect(saved.changes.people.modified[1].applied).toBe(false);
  });

  it("blocks a saved preview when an imported field was edited later", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const tx = new ImportTransaction("directory", "Directory", term.term);
    const before = { id: "a", firstName: "Alex", lastName: "Brown", email: "alex@example.edu", phone: "123" };
    tx.addChange("people", "modify", { phone: "456", updatedAt: "2026-12-01T12:00:00.000Z" }, before);
    store.docs.set("importTransactions/" + tx.id, tx.toFirestore());
    store.docs.set("people/a", { ...before, phone: "789" });
    await expect(commitTransaction(tx.id)).rejects.toMatchObject({ needsNewPreview: true });
    expect(store.docs.get("people/a").phone).toBe("789");
    expect(store.writes).toEqual([]);
  });

  it("keeps duplicate merges for review and records only related cross-list updates", async () => {
    const tx = new ImportTransaction("schedule", "Schedule", term.term);
    const before = section("12345", { id: "a", maxEnrollment: 10, crossListCrns: ["12346"] });
    tx.addChange("schedules", "modify", { maxEnrollment: 12 }, before);
    store.docs.set("importTransactions/" + tx.id, tx.toFirestore());
    store.docs.set("schedules/a", before);
    store.docs.set("schedules/b", section("12346"));
    store.docs.set("schedules/c", section("66666"));
    store.docs.set("schedules/d", section("66666"));
    store.docs.set("schedules/e", section("77777", { crossListCrns: ["77778"] }));
    store.docs.set("schedules/f", section("77778"));
    const result = await commitTransaction(tx.id);
    const link = store.docs.get("schedules/a").linkGroupId;
    expect(link).toMatch(/^xlist_/);
    expect(store.docs.get("schedules/b").linkGroupId).toBe(link);
    expect(store.docs.get("schedules/e").linkGroupId).toBeUndefined();
    expect(store.docs.get("schedules/f").linkGroupId).toBeUndefined();
    expect(result.integrityFinalizeReport.scheduleDuplicatesWouldMerge).toBe(1);
    expect(store.writes.some(([op]) => op === "delete")).toBe(false);
    const saved = store.docs.get("importTransactions/" + tx.id);
    expect(saved.changes.schedules.modified.map((row) => row.newData.linkGroupId)).toEqual([link, link]);

    const second = await runPostImportCleanup({
      termCode: term.termCode, touchedScheduleIds: ["a"], mergeScheduleDuplicates: false,
    });
    expect(second.crossListAutoLink.schedulesUpdated).toBe(0);
    expect(second.scheduleDuplicatesMerged).toBe(0);
  });
});
