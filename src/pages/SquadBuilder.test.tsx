// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import SquadBuilder, { builderTabFrom } from "./SquadBuilder";

vi.mock("@/components/layout/Navbar", () => ({ Navbar: () => <nav /> }));
vi.mock("./Wildcard", () => ({ default: ({ embedded }: { embedded?: boolean }) => <div>wildcard view {String(embedded)}</div> }));
vi.mock("./SquadPicker", () => ({ default: ({ embedded }: { embedded?: boolean }) => <div>draft view {String(embedded)}</div> }));

afterEach(cleanup);

function Where() {
  const loc = useLocation();
  return <output data-testid="where">{loc.pathname + loc.search}</output>;
}

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/app/squad-builder" element={<><SquadBuilder /><Where /></>} />
      </Routes>
    </MemoryRouter>,
  );

describe("Squad builder", () => {
  it("reads the tab from the URL, wildcard by default", () => {
    expect(builderTabFrom(null)).toBe("wildcard");
    expect(builderTabFrom("draft")).toBe("draft");
    expect(builderTabFrom("nonsense")).toBe("wildcard");
  });

  it("shows the wildcard squads first, embedded, and switches to the draft tab", async () => {
    renderAt("/app/squad-builder");
    expect(await screen.findByText("wildcard view true")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Draft from scratch" }));
    expect(await screen.findByText("draft view true")).toBeTruthy();
    expect(screen.getByTestId("where").textContent).toBe("/app/squad-builder?tab=draft");
    expect(screen.getByRole("tab", { name: "Draft from scratch" }).getAttribute("aria-selected")).toBe("true");
  });
});
