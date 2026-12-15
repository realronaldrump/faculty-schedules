// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PersonDirectory from "../PersonDirectory";
import ProgramManagement from "../../analytics/ProgramManagement";
import BuildingDirectory from "../../resources/BuildingDirectory";
import {
  adjunctDirectoryConfig,
  facultyDirectoryConfig,
  staffDirectoryConfig,
} from "../../person-directory-configs/configs-core";

const loadPrograms = vi.fn();
const loadPeople = vi.fn();
const showNotification = vi.fn();
const deleteProgramSafely = vi.fn();
const logDelete = vi.fn();
let data;
vi.mock("../../../contexts/DataContext", () => ({ useData: () => data }));
vi.mock("../../../contexts/PeopleContext", () => ({ usePeople: () => ({ loadPeople, allPeople: data.rawPeople }) }));
vi.mock("../../../contexts/UIContext", () => ({ useUI: () => ({ showNotification }) }));
vi.mock("../../../utils/activityTracking", () => ({ trackFailure: vi.fn() }));
vi.mock("../../../utils/operationsClient", () => ({ deleteProgramSafely: (id) => deleteProgramSafely(id) }));
vi.mock("../../../utils/changeLogger", () => ({ logDelete: (...args) => logDelete(...args) }));
vi.mock("../../../firebase", () => ({ COLLECTIONS: { PROGRAMS: "programs" } }));
vi.mock("../../FacultyContactCard", () => ({ default: () => null }));
vi.mock("../../../hooks", async () => ({
  useDirectoryHandlers: (await vi.importActual("../../../hooks/useDirectoryHandlers")).default,
  useDirectoryState: (await vi.importActual("../../../hooks/useDirectoryState")).default,
  usePeopleOperations: () => ({}),
}));

beforeEach(() => {
  vi.clearAllMocks();
  data = {
    spacesByKey: new Map(), spacesList: [], rawPeople: [],
    programs: [{ id: "p", name: "Architecture", directors: [] }],
    facultyData: [], staffData: [], loadPrograms,
  };
});
afterEach(cleanup);

describe("directory drafts", () => {
  it.each([
    ["Faculty", facultyDirectoryConfig],
    ["Adjunct", adjunctDirectoryConfig],
    ["Staff", staffDirectoryConfig],
  ])("keeps new %s drafts through validation and write errors", async (role, config) => {
    const update = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    render(<MemoryRouter><PersonDirectory config={config} data={[]} onUpdate={update} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Add " + role }));
    const save = screen.getByRole("button", { name: "Save new person" });
    const name = screen.getByLabelText("Full name");
    fireEvent.change(name, { target: { value: "Taylor Tester" } });
    fireEvent.change(screen.getByPlaceholderText("Job Title"), { target: { value: "Example Title" } });
    fireEvent.click(save);
    expect(screen.getByRole("alert")).toHaveTextContent("Enter an email address");
    expect(name).toHaveValue("Taylor Tester");
    expect(update).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "taylor@example.edu" } });
    fireEvent.click(save);
    expect(await screen.findByRole("alert")).toHaveTextContent("Your changes are still here");
    expect(screen.getByDisplayValue("Example Title")).toBeInTheDocument();
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByLabelText("Full name")).not.toBeInTheDocument());
    expect(update).toHaveBeenCalledTimes(2);
  });

  it("keeps an edited staff draft on a rejected save and prevents duplicate submits", async () => {
    const record = { id: "staff", firstName: "Alice", lastName: "A", email: "a@example.edu", roles: ["staff"] };
    let reject;
    const update = vi.fn(() => new Promise((_, fail) => { reject = fail; }));
    render(<MemoryRouter><PersonDirectory config={staffDirectoryConfig} data={[record]} onUpdate={update} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "Edit Alice A" }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "edited@example.edu" } });
    const save = screen.getByRole("button", { name: "Save changes" });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(update).toHaveBeenCalledTimes(1);
    reject(new Error("offline"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Save failed");
    expect(screen.getByLabelText("Email")).toHaveValue("edited@example.edu");
    expect(save).toBeEnabled();
  });
});

describe("directory links and filters", () => {
  it.each([
    { isAdjunct: true, programId: "p" },
    { isActive: false, programId: "p" },
    { programIds: ["p"] },
  ])("blocks deletion with a hidden roster member %j", (person) => {
    data.rawPeople = [{ id: "linked", ...person }];
    render(<ProgramManagement />);
    fireEvent.click(screen.getByLabelText("Delete program Architecture"));
    expect(showNotification).toHaveBeenCalledWith("warning", "Program still in use", expect.any(String));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(deleteProgramSafely).not.toHaveBeenCalled();
  });

  it("blocks directors with no affiliation and refreshes after confirmed deletion", async () => {
    data.programs.push({ id: "q", name: "Design", directors: [{ personId: "x", role: "upd" }] });
    render(<ProgramManagement />);
    fireEvent.click(screen.getByLabelText("Delete program Design"));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByLabelText("Delete program Architecture"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete Program" }));
    await waitFor(() => expect(loadPrograms).toHaveBeenLastCalledWith({ force: true }));
    expect(deleteProgramSafely).toHaveBeenCalledWith("p");
    expect(logDelete).toHaveBeenCalledTimes(1);
  });

  it("keeps a program when a new assignment was added after loading the list", async () => {
    deleteProgramSafely.mockRejectedValueOnce(new Error("Program is now linked."));
    render(<ProgramManagement />);
    fireEvent.click(screen.getByLabelText("Delete program Architecture"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete Program" }));
    await waitFor(() => expect(showNotification).toHaveBeenCalledWith("error", "Program not deleted", "Program is now linked."));
    expect(logDelete).not.toHaveBeenCalled();
  });

  it("limits the unassigned filter to faculty without a program", () => {
    data.facultyData = [{ id: "f", name: "A Tester" }];
    render(<ProgramManagement />);
    fireEvent.click(screen.getByLabelText("Program"));
    fireEvent.click(screen.getByRole("option", { name: "Unassigned" }));
    expect(screen.queryByLabelText("Delete program Architecture")).toBeNull();
    expect(screen.getByText("Unassigned Faculty")).toBeVisible();
  });

  it("recovers when no one in the selected building matches the role toggles", () => {
    data.facultyData = [{ id: "a", name: "Faculty Tester", isRemote: true }];
    render(<BuildingDirectory />);
    fireEvent.click(screen.getByLabelText("Building"));
    fireEvent.click(screen.getByRole("option", { name: "Remote" }));
    fireEvent.click(screen.getByLabelText("Faculty"));
    expect(screen.getByText("No Results Found")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByLabelText("Building")).toHaveTextContent("All Buildings");
    expect(screen.getByLabelText("Faculty")).toBeChecked();
  });
});
