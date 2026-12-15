// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import Sidebar from "../Sidebar";

vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({}) }));
vi.mock("../../contexts/AccessContext", () => ({ useRequests: () => ({ count: 0 }) }));

it("keeps the Baylor mark, dashboard title and current semester together in both menus", () => {
  const menu = (semester, mobile = false) => (
    <MemoryRouter>
      <Sidebar
        navigationItems={[]}
        pinnedPages={[]}
        selectedSemester={semester}
        onClose={mobile ? vi.fn() : undefined}
      />
    </MemoryRouter>
  );
  const { rerender } = render(menu("Fall 2026"));
  expect(screen.getByRole("img", { name: "Baylor University" })).toBeVisible();
  expect(screen.getByText("HSD Dashboard")).toBeVisible();
  expect(screen.getByText("Fall 2026")).toBeVisible();
  rerender(menu("Spring 2027", true));
  expect(screen.getByText("HSD Dashboard")).toBeVisible();
  expect(screen.getByText("Spring 2027")).toBeVisible();
  expect(screen.queryByText("Fall 2026")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Close menu" })).toBeVisible();
});
