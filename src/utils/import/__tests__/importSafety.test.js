import { beforeEach, describe, expect, it, vi } from "vitest";
import { rollbackTransaction } from "../rollback-utils";
import { reviewImportedItems } from "../import-review";
import { createImportWriter, deleteTransaction, getImportTransactions } from "../transaction-store";
import { ImportTransaction } from "../transaction-model";

const store = vi.hoisted(() => ({
  docs: new Map(),
  writes: [],
  query: vi.fn(),
  read: vi.fn(),
}));

vi.mock("../../../firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  doc: (_, name, id) => name + "/" + id,
  deleteField: () => "DELETE_FIELD",
  collection: (_, name) => name,
  where: (...args) => args,
  orderBy: (...args) => args,
  query: (name, filter) => ({ name, filter }),
  getDocs: store.query,
  runTransaction: async (_, run) => run({
    get: async (path) => {
      store.read(path);
      return {
        id: path.split("/").at(-1),
        data: () => store.docs.get(path),
        exists: () => store.docs.has(path),
      };
    },
    delete: (path) => store.writes.push(["delete", path]),
    set: (path, value) => store.writes.push(["set", path, value]),
    update: (path, value) => store.writes.push(["update", path, value]),
  }),
}));

const doc = (id, data) => ({ id, data: () => data });

function savedImport(changes, status = "committed") {
  const entry = new ImportTransaction("schedule", "Synthetic", "Fall 2026");
  entry.id = "test";
  entry.status = status;
  for (const { id, action, before, after, noop } of changes) {
    entry.addChange("schedules", action, after, before);
    const change = entry.getAllChanges().find((row) => !row.applied);
    Object.assign(change, { applied: true, documentId: id, noop });
  }
  store.docs.set("importTransactions/test", entry.toFirestore());
}

beforeEach(() => {
  store.docs.clear();
  store.writes.length = 0;
  store.query.mockReset();
  store.read.mockReset();
});

describe("Import rollback", () => {
  it("restores only fields actually imported and skips unchecked changes", async () => {
    const before = { cap: 20, phone: "original", dates: { start: "Aug" } };
    const after = { cap: 30, "dates.start": "Sep", extra: ["A", "B"], updatedAt: "imported" };
    savedImport([
      { id: "a", action: "modify", before, after },
      { id: "b", action: "modify", before, after: { phone: "skipped" }, noop: true },
    ]);
    store.docs.set("schedules/a", {
      cap: 30, phone: "later edit", dates: { start: "Sep", end: "Dec" },
      extra: ["A", "B"], updatedAt: "later",
    });

    const result = await rollbackTransaction("test");
    expect(store.writes).toEqual([
      ["update", "schedules/a", { cap: 20, "dates.start": "Aug", extra: "DELETE_FIELD" }],
      ["update", "importTransactions/test", expect.objectContaining({ status: "rolled_back" })],
    ]);
    expect(result.rollbackVerification).toMatchObject({ checked: 1, verified: true });
  });

  it.each([
    ["modify", { cap: 29 }],
    ["modify", undefined],
    ["add", { cap: 30, notes: "added later" }],
    ["delete", { cap: 20 }],
  ])("blocks the entire rollback on a conflicting %s", async (action, current) => {
    savedImport([
      { id: "a", action: "add", after: { cap: 30 } },
      { id: "b", action, before: { cap: 20 }, after: { cap: 30 } },
    ]);
    store.docs.set("schedules/a", { cap: 30 });
    if (current) store.docs.set("schedules/b", current);
    await expect(rollbackTransaction("test")).rejects.toThrow(/changed since the import/i);
    expect(store.writes).toEqual([]);
  });

  it("allows an unchanged creation with reordered fields and restores a removed record", async () => {
    savedImport([
      { id: "a", action: "add", after: { cap: 34, rooms: [{ id: "r" }] } },
      { id: "b", action: "delete", before: { id: "b", cap: 14 } },
    ]);
    store.docs.set("schedules/a", { rooms: [{ id: "r" }], cap: 34 });
    await rollbackTransaction("test");
    expect(store.writes).toContainEqual(["delete", "schedules/a"]);
    expect(store.writes).toContainEqual(["set", "schedules/b", { cap: 14 }]);
  });

  it("restores cleared cross-list links and leaves independent changes intact", async () => {
    savedImport([{ id: "a", action: "modify", before: { cap: 20 }, after: { cap: 30 } }]);
    const entry = ImportTransaction.fromFirestore(store.docs.get("importTransactions/test"));
    entry.recordCrossListUpdates([{ id: "peer", before: "xlist_old", after: undefined, updatedAt: "now" }]);
    store.docs.set("importTransactions/test", entry.toFirestore());
    store.docs.set("schedules/a", { cap: 30 });
    store.docs.set("schedules/peer", { notes: "later edit" });
    await rollbackTransaction("test");
    expect(store.writes).toContainEqual(["update", "schedules/peer", { linkGroupId: "xlist_old" }]);
  });

  it("does not replay an import already applied by someone else", async () => {
    const entry = new ImportTransaction("directory", "Preview", "Fall 2026");
    const writer = createImportWriter(entry);
    store.docs.set("importTransactions/" + entry.id, { ...entry.toFirestore(), status: "committed" });
    const apply = vi.fn();
    await writer.add({ action: "add", collection: "people", documentId: "a" }, apply);
    await expect(writer.flush()).rejects.toMatchObject({ needsNewPreview: true });
    expect(apply).not.toHaveBeenCalled();
    expect(store.writes).toEqual([]);
  });

  it("rejects stale history actions without rewriting the import", async () => {
    savedImport([], "rolled_back");
    await expect(rollbackTransaction("test")).rejects.toThrow(/no longer eligible/i);
    await expect(deleteTransaction("test")).rejects.toThrow(/unapplied previews/i);
    expect(store.writes).toEqual([]);
  });
});

describe("Import review", () => {
  it("reports only counts, keeping active sections, faculty and meeting rooms out of any removal list", async () => {
    const rows = [
      doc("a", { instructorId: "one", spaceIds: ["room1"], meetingPatterns: [{ spaceIds: ["room2"] }] }),
      doc("b", { instructorAssignments: [{ personId: "two" }] }),
    ];
    savedImport([{ id: "a", action: "add", after: {} }]);
    store.query.mockImplementation(async ({ name }) => ({
      docs: name === "schedules" ? rows : [doc("test", store.docs.get("importTransactions/test"))],
    }));
    const result = await reviewImportedItems("Fall 2026");
    expect(result).toEqual({
      term: "Fall 2026", sections: 2, confirmedImports: 1, instructors: 2, spaces: 2,
    });
    expect(store.writes).toEqual([]);
  });

  it("does not fall back to an unscoped scan or silently hide a failed history request", async () => {
    await expect(reviewImportedItems("")).rejects.toThrow(/choose a semester/i);
    expect(store.query).not.toHaveBeenCalled();
    store.query.mockRejectedValue(new Error("Network error"));
    await expect(getImportTransactions()).rejects.toThrow("Network error");
  });
});
