// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImportTransaction } from "../../../utils/import/transaction-model";
import ImportWizard from "../ImportWizard";

const mocks = vi.hoisted(() => ({
  previewImportChanges: vi.fn(),
  getImportTransaction: vi.fn(),
  getImportTransactions: vi.fn(),
  commitTransaction: vi.fn(),
  getPeople: vi.fn(),
  notify: vi.fn(),
  search: "",
}));
vi.mock("react-router-dom", () => ({ useLocation: () => ({ search: mocks.search }) }));
vi.mock("../../../contexts/ScheduleContext", () => ({
  useSchedules: () => ({ selectedSemester: "Fall 2026" }),
}));
vi.mock("../../../contexts/PeopleContext", () => ({
  usePeople: () => ({ people: [], loadPeople: mocks.getPeople }),
}));
vi.mock("../../../contexts/UIContext", () => ({ useUI: () => ({ showNotification: mocks.notify }) }));
vi.mock("../../../utils/import/core", () => mocks);
vi.mock("../../../utils/activityTracking", () => ({ trackAction: vi.fn(), trackFailure: vi.fn() }));

const click = (name) => fireEvent.click(screen.getByRole("button", { name }));
const loadFile = async () => {
  const file = new File(["First Name,Last Name,Email\nJane,Doe,jane@example.edu"], "directory.csv");
  fireEvent.change(screen.getByLabelText(/select csv file/i), { target: { files: [file] } });
  await screen.findByRole("button", { name: /generate preview/i });
};

describe("Import Wizard", () => {
  beforeEach(() => {
    mocks.search = "";
    const preview = new ImportTransaction("directory", "People", "Fall 2026");
    preview.addChange("people", "add", { firstName: "Jane", lastName: "Doe" });
    mocks.previewImportChanges.mockResolvedValue(preview);
    mocks.getImportTransaction.mockResolvedValue(preview);
    mocks.getImportTransactions.mockResolvedValue([preview]);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it("returns to validation with the file and preserves selections on Cancel, Close or Escape", async () => {
    render(<ImportWizard />);
    await loadFile();
    click(/generate preview/i);
    const choice = await screen.findByRole("checkbox", { name: /include jane doe/i });
    expect(choice).toBeChecked();
    fireEvent.click(choice);
    expect(choice).not.toBeChecked();
    click(/^cancel$/i);
    expect(screen.getByText("directory.csv")).toBeVisible();
    expect(screen.getByText("jane@example.edu")).toBeVisible();
    click(/resume preview/i);
    expect(screen.getByRole("checkbox", { name: /include jane doe/i })).not.toBeChecked();
    click(/^close$/i);
    click(/resume preview/i);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    click(/start over/i);
    expect(screen.getByLabelText(/select csv file/i)).toBeInTheDocument();
    expect(mocks.previewImportChanges).toHaveBeenCalledOnce();
    expect(mocks.commitTransaction).not.toHaveBeenCalled();
  });

  it("keeps validation after a failed save and retries without re-upload", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.previewImportChanges.mockRejectedValueOnce(Object.assign(new Error("unavailable"), { code: "unavailable" }));
    render(<ImportWizard />);
    await loadFile();
    click(/generate preview/i);
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not save/i);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    click(/generate preview/i);
    expect(await screen.findByRole("dialog", { name: "Import Preview" })).toBeVisible();
  });

  it("can resume a preview opened by direct link without an uploaded file", async () => {
    mocks.search = "?transaction=saved&view=resolve";
    render(<ImportWizard />);
    await screen.findByRole("dialog", { name: "Import Preview" });
    click(/^cancel$/i);
    click(/resume preview/i);
    expect(screen.getByRole("dialog", { name: "Import Preview" })).toBeVisible();
    expect(mocks.getImportTransaction).toHaveBeenCalledWith("saved");
    expect(mocks.previewImportChanges).not.toHaveBeenCalled();
  });

  it("resumes saved previews from history", async () => {
    render(<ImportWizard />);
    click(/import history/i);
    await screen.findByRole("button", { name: /resume preview/i });
    click(/resume preview/i);
    expect(screen.getByRole("dialog", { name: "Import Preview" })).toBeVisible();
    expect(mocks.previewImportChanges).not.toHaveBeenCalled();
  });
});
