// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EmailLists from "../EmailLists";

const load = vi.fn();
const notify = vi.fn();
const writeText = vi.fn();
const download = vi.fn();
const createPreset = vi.fn();
const jordan = { id: "1", name: "Jordan", email: "jr@example.edu" };
const alex = { id: "2", name: "Alex", email: "alex@example.edu" };
const data = {
  loadPrograms: load,
  facultyData: [jordan, alex, { id: "5", name: "Jaime", email: "JR@example.edu" }],
  staffData: [{ id: "3", name: "Pat", email: "" }],
  selectedSemesterMeta: { startDate: "2026-08-01", endDate: "2026-12-31" },
  studentData: [
    { ...alex, jobs: [{ startDate: "2026-09-01" }] },
    { ...jordan, jobs: [{ startDate: "2025-06-01", endDate: "2025-12-01" }] },
    { id: "4", name: "Taylor", isActive: false, email: "taylor@example.edu", jobs: [{}] },
  ],
};

vi.mock("../../../contexts/DataContext", () => ({ useData: () => data }));
vi.mock("../../../contexts/PeopleContext", () => ({ usePeople: () => ({ loadPeople: load }) }));
vi.mock("../../../contexts/UIContext", () => ({ useUI: () => ({ showNotification: notify }) }));
vi.mock("../../../contexts/TutorialContext", () => ({ useTutorial: () => ({ showTooltips: false }) }));
vi.mock("../../../hooks/useEmailListPresets", () => ({ default: () => ({ presets: [], createPreset }) }));
vi.mock("../../../utils/csvUtils", async (importOriginal) => ({
  ...await importOriginal(), downloadTextFile: (...args) => download(...args),
}));
vi.mock("../../FacultyContactCard", () => ({ default: () => null }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  render(<EmailLists />);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("email recipients", () => {
  it("limits select all, copy and CSV to visible recipients until explicitly expanded", async () => {
    const search = screen.getByLabelText("Search people");
    const selectAll = () => screen.getAllByLabelText("Select all visible people")[0];
    const copy = () => screen.getByRole("button", { name: "Copy Emails" });
    fireEvent.change(search, { target: { value: "Jordan" } });
    fireEvent.click(selectAll());
    fireEvent.change(search, { target: { value: "Alex" } });
    expect(selectAll()).not.toBeChecked();
    expect(selectAll()).not.toBePartiallyChecked();
    expect(screen.getByLabelText("Select Alex")).not.toBeChecked();
    expect(copy()).toBeDisabled();
    fireEvent.click(selectAll());
    expect(screen.getByLabelText("Select Alex")).toBeChecked();
    fireEvent.click(copy());
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(alex.email));
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(download.mock.calls[0][0]).toContain(alex.email);
    expect(download.mock.calls[0][0]).not.toContain(jordan.email);
    expect(screen.getByRole("heading", { name: "1 recipient" })).toBeVisible();
    fireEvent.click(screen.getByLabelText("Include 1 hidden selection"));
    expect(screen.getByRole("heading", { name: "2 recipients" })).toBeVisible();
    fireEvent.click(copy());
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("alex@example.edu, jr@example.edu"));
    fireEvent.click(selectAll());
    expect(copy()).toBeDisabled();
    fireEvent.change(search, { target: { value: "Jordan" } });
    expect(selectAll()).toBeChecked();
  });

  it("saves the same recipients previewed after filtering", async () => {
    fireEvent.click(screen.getAllByLabelText("Select all visible people")[0]);
    fireEvent.change(screen.getByLabelText("Search people"), { target: { value: "Alex" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Preset" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Preset Name"), { target: { value: "Class list" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save Preset" }));
    await waitFor(() => expect(createPreset).toHaveBeenCalledWith("Class list", ["2"]));
  });

  it("shows accurate preview counts, skips blanks and deduplicates emails", async () => {
    fireEvent.click(screen.getAllByLabelText("Select all visible people")[0]);
    expect(screen.getByRole("heading", { name: "2 recipients" })).toBeVisible();
    expect(screen.getByText("1 duplicate · 1 missing email")).toBeVisible();
    fireEvent.click(screen.getByText("Preview recipients"));
    expect(screen.getByText("Pat · No email")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Copy Emails" }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith("success", "Email List Copied", "Copied 2 addresses to the clipboard."));
    expect(writeText.mock.calls[0][0].split(", ")).toHaveLength(2);
  });

  it("defaults to active workers and drops opt-in recipients after switching back", () => {
    fireEvent.click(screen.getByRole("button", { name: "Student Workers" }));
    expect(screen.queryByLabelText("Select Taylor")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Select Jordan")).not.toBeInTheDocument();
    const include = screen.getByLabelText(/Include inactive/);
    fireEvent.click(include);
    fireEvent.click(screen.getByLabelText("Select all visible student workers"));
    expect(screen.getByLabelText("Select Taylor")).toBeChecked();
    expect(screen.getByLabelText("Select Jordan")).toBeChecked();
    fireEvent.click(include);
    fireEvent.click(screen.getByRole("button", { name: "Copy Emails" }));
    expect(writeText).toHaveBeenCalledWith("alex@example.edu");
    fireEvent.click(include);
    expect(screen.getByLabelText("Select Taylor")).not.toBeChecked();
    expect(screen.getByLabelText("Select Jordan")).not.toBeChecked();
  });
});
