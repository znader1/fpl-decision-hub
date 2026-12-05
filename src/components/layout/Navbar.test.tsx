// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Navbar, activeTabFor } from "./Navbar";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1" }, signOut: vi.fn() }),
}));
vi.mock("./DeadlineCountdown", () => ({
  DeadlineCountdown: () => <div data-testid="deadline-pill">GW29 deadline</div>,
}));

afterEach(cleanup);

const renderAt = (path: string, stats?: { label: string; value: string }[], planStatus?: { changes: number; locked: boolean }) => {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Navbar stats={stats} planStatus={planStatus} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe("Navbar on app routes", () => {
  it("keeps the bar to tabs, plan status and deadline: Bank and Sign out sit in the menu", () => {
    renderAt("/app", [{ label: "Bank", value: "£1.4m" }]);
    expect(screen.getByTestId("deadline-pill")).toBeTruthy();
    // Closed menu: neither Bank nor Sign out shows in the bar itself.
    expect(screen.queryByText("£1.4m")).toBeNull();
    expect(screen.queryByText("Sign out")).toBeNull();
    expect(screen.getByTestId("account-menu").getAttribute("aria-label")).toBe("Open menu");
  });

  it("keeps the active tab visible and marks it", () => {
    renderAt("/app/league");
    const tabs = screen.getByTestId("app-tabs");
    const active = tabs.querySelector('[aria-current="page"]');
    expect(active?.textContent).toBe("League");
    expect(tabs.textContent).toContain("Squad");
  });
});

describe("Navbar tab strip", () => {
  it("has four tabs, with one Squad builder in place of Draft squad and Wildcard", () => {
    renderAt("/app");
    const labels = [...screen.getByTestId("app-tabs").querySelectorAll("a")].map((a) => a.textContent);
    expect(labels).toEqual(["Squad", "Planner", "League", "Squad builder"]);
  });

  it("lights Squad builder on the old wildcard and draft addresses", () => {
    expect(activeTabFor("/app/wildcard")).toBe("/app/squad-builder");
    expect(activeTabFor("/app/squad-picker")).toBe("/app/squad-builder");
    expect(activeTabFor("/app/plan/captain")).toBe("/app");
  });
});

describe("Navbar on the landing page", () => {
  it("renders no deadline pill", () => {
    renderAt("/");
    expect(screen.queryByTestId("deadline-pill")).toBeNull();
  });
});

describe("Navbar plan status pill (v2 flow)", () => {
  it("reads No changes yet / n unsaved changes / Plan saved, with a short form for phones", () => {
    const { rerender } = renderAt("/app", undefined, { changes: 0, locked: false });
    expect(screen.getByTestId("plan-status").textContent).toContain("No changes yet");
    cleanup();
    renderAt("/app", undefined, { changes: 2, locked: false });
    const pill = screen.getByTestId("plan-status");
    expect(pill.textContent).toContain("2 unsaved changes");
    expect(pill.textContent).toContain("2 unsaved");
    expect(pill.getAttribute("data-tone")).toBe("warning");
    cleanup();
    renderAt("/app", undefined, { changes: 1, locked: false });
    expect(screen.getByTestId("plan-status").textContent).toContain("1 unsaved change");
    cleanup();
    renderAt("/app", undefined, { changes: 2, locked: true });
    expect(screen.getByTestId("plan-status").textContent).toContain("Plan saved");
    expect(screen.getByTestId("plan-status").getAttribute("data-tone")).toBe("saved");
    void rerender;
  });

  it("renders no pill without a plan status", () => {
    renderAt("/app");
    expect(screen.queryByTestId("plan-status")).toBeNull();
  });

  it("has no Captain tab and lights Squad on every plan step, the captain's included", () => {
    renderAt("/app/plan/bench");
    expect(screen.getByTestId("app-tabs").querySelector('[aria-current="page"]')?.textContent).toBe("Squad");
    cleanup();
    renderAt("/app/plan/captain");
    const tabs = screen.getByTestId("app-tabs");
    expect(tabs.querySelector('[aria-current="page"]')?.textContent).toBe("Squad");
    expect(tabs.textContent).not.toContain("Captain");
  });
});
