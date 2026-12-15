// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BaylorIDManager from "../BaylorIDManager";

const loadPeopleMock = vi.fn();
const handleBaylorIdUpdateMock = vi.fn();
const showNotificationMock = vi.fn();

let peopleMock = [];

vi.mock("../../../contexts/PeopleContext", () => ({
  usePeople: () => ({
    people: peopleMock,
    loadPeople: loadPeopleMock,
  }),
}));

vi.mock("../../../hooks", () => ({
  usePeopleOperations: () => ({
    handleBaylorIdUpdate: handleBaylorIdUpdateMock,
  }),
}));

vi.mock("../../../contexts/UIContext", () => ({
  useUI: () => ({
    showNotification: showNotificationMock,
  }),
}));

vi.mock("../../FacultyContactCard", () => ({
  default: () => null,
}));

describe("BaylorIDManager", () => {
  beforeEach(() => {
    peopleMock = [
      {
        id: "person_with_id",
        name: "Jane Student",
        email: "jane@example.edu",
        baylorId: "123456789",
        roles: ["student"],
        isActive: true,
      },
      {
        id: "person_without_id",
        name: "No Id",
        email: "noid@example.edu",
        baylorId: null,
        roles: ["student"],
        isActive: true,
      },
    ];
    loadPeopleMock.mockResolvedValue(undefined);
    handleBaylorIdUpdateMock.mockReset().mockResolvedValue({});
    showNotificationMock.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("removes an assigned Baylor ID through explicit confirmation without sending the ID value", async () => {
    render(<BaylorIDManager embedded />);

    expect(screen.getByText("123456789")).toBeInTheDocument();
    expect(screen.getByText("Not assigned")).toBeInTheDocument();

    fireEvent.click(screen.getByTitle("Permanently remove Baylor ID"));

    expect(screen.getByRole("dialog")).toHaveTextContent("Jane Student");
    expect(screen.getByRole("dialog")).not.toHaveTextContent("123456789");

    fireEvent.click(screen.getByRole("button", { name: /remove id/i }));

    await waitFor(() => {
      expect(handleBaylorIdUpdateMock).toHaveBeenCalledWith(
        "person_with_id",
        null,
        { remove: true },
      );
    });
  });

  it("saves the current draft Baylor ID instead of the original value", async () => {
    render(<BaylorIDManager embedded />);

    fireEvent.click(screen.getByTitle("Edit Baylor ID"));
    fireEvent.change(screen.getByPlaceholderText("9 digits"), {
      target: { value: "987654321" },
    });
    fireEvent.click(screen.getByTitle("Save"));

    await waitFor(() => {
      expect(handleBaylorIdUpdateMock).toHaveBeenCalledWith(
        "person_with_id",
        "987654321",
      );
    });
  });

  it("requires confirmation for a cleared draft and preserves the existing ID on cancel", () => {
    render(<BaylorIDManager embedded />);
    fireEvent.click(screen.getByTitle("Edit Baylor ID"));
    const input = screen.getByPlaceholderText("9 digits");
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.click(screen.getByTitle("Save"));
    expect(screen.getByRole("dialog")).toHaveTextContent("Remove Baylor ID");
    expect(handleBaylorIdUpdateMock).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(handleBaylorIdUpdateMock).not.toHaveBeenCalled();
  });

  it.each(["0123456789", "letters", "abc123456789"])("rejects invalid input %s without changing it", (value) => {
    render(<BaylorIDManager embedded />);
    fireEvent.click(screen.getByTitle("Edit Baylor ID"));
    const input = screen.getByPlaceholderText("9 digits");
    fireEvent.change(input, { target: { value } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input).toHaveValue(value);
    expect(screen.getByRole("alert")).toHaveTextContent("9 digits");
    expect(handleBaylorIdUpdateMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
