// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, fireEvent, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Dashboard from "../Dashboard";

const navigateMock = vi.fn();
let mockPinnedPages = [];

vi.mock("react-router-dom", () => ({
  useNavigate: () => navigateMock,
}));

vi.mock("../../contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { displayName: "Alex Taylor" },
    userProfile: {},
    isOwner: false,
  }),
}));

vi.mock("../../contexts/UIContext", () => ({
  useUI: () => ({
    pinnedPages: mockPinnedPages,
    togglePinPage: vi.fn(),
    isPinned: (pageId) => mockPinnedPages.includes(pageId),
  }),
}));

afterEach(cleanup);

describe("Dashboard", () => {
  beforeEach(() => {
    navigateMock.mockClear();
    mockPinnedPages = [];
  });

  it("renders the launchpad header and search input", () => {
    render(<Dashboard />);

    expect(
      screen.getByRole("heading", { name: "Welcome back, Alex", level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/search destinations/i)).toBeInTheDocument();
  });

  it("focuses dashboard search with / without taking over text entry or dialogs", () => {
    const { unmount } = render(<><Dashboard /><textarea aria-label="Notes" /></>);
    const search = screen.getByLabelText(/search destinations/i);
    expect(fireEvent.keyDown(document.body, { key: "/", ctrlKey: true })).toBe(true);
    expect(search).not.toHaveFocus();
    expect(fireEvent.keyDown(document.body, { key: "/" })).toBe(false);
    expect(search).toHaveFocus();
    expect(fireEvent.keyDown(search, { key: "/" })).toBe(true);
    const notes = screen.getByLabelText("Notes");
    notes.focus();
    fireEvent.keyDown(notes, { key: "/" });
    expect(notes).toHaveFocus();
    const dialog = document.createElement("dialog");
    dialog.open = true;
    document.body.append(dialog);
    expect(fireEvent.keyDown(document.body, { key: "/" })).toBe(true);
    expect(search).not.toHaveFocus();
    dialog.remove();
    unmount();
    expect(fireEvent.keyDown(document.body, { key: "/" })).toBe(true);
  });

  it("filters destinations based on search", () => {
    render(<Dashboard />);

    const input = screen.getByLabelText(/search destinations/i);
    fireEvent.change(input, { target: { value: "Acronyms" } });

    const resultsLabel = screen.getByText(/search results/i);
    const resultsPanel = resultsLabel?.parentElement?.parentElement;
    expect(resultsPanel).toBeTruthy();
    expect(
      within(resultsPanel).getByRole("button", { name: /acronyms/i }),
    ).toBeInTheDocument();
  });

  it("navigates to a result on click", () => {
    render(<Dashboard />);

    const input = screen.getByLabelText(/search destinations/i);
    fireEvent.change(input, { target: { value: "Today" } });

    const resultsLabel = screen.getByText(/search results/i);
    const resultsPanel = resultsLabel?.parentElement?.parentElement;
    expect(resultsPanel).toBeTruthy();
    const resultButton = within(resultsPanel).getByRole("button", {
      name: /today/i,
    });

    fireEvent.click(resultButton);

    expect(navigateMock).toHaveBeenCalledWith("/live-view");
  });

  it("places the getting started pin target on an unpinned page", () => {
    mockPinnedPages = ["dashboard"];

    render(<Dashboard />);

    // The pin target only exists once its section is open.
    const sectionHeader = document.querySelector('[data-tutorial="section-card"]');
    expect(document.querySelector('[data-tutorial="pin-button"]')).toBeNull();
    sectionHeader.closest("details").open = true;
    fireEvent(sectionHeader.closest("details"), new Event("toggle"));

    const tutorialPinButton = document.querySelector('[data-tutorial="pin-button"]');
    expect(sectionHeader).toHaveAttribute("data-tutorial-ready", "true");
    expect(tutorialPinButton).toBeInTheDocument();
    expect(tutorialPinButton).toHaveAttribute("title", "Pin for quick access");
  });
});

it.each([["Payroll","/scheduling/student-workers?tab=payroll"],["Reservations","/scheduling/rooms?tab=reservations"],["Group Meetings","/scheduling/faculty?tab=meetings"]])("opens %s directly from search",(term,path)=>{
  navigateMock.mockClear();
  render(<Dashboard/>);
  const field=screen.getByLabelText(/search destinations/i);
  fireEvent.change(field,{target:{value:term}});
  fireEvent.keyDown(field,{key:"Enter"});
  expect(navigateMock).toHaveBeenCalledWith(path);
});
