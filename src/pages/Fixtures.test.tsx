// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Fixtures from "./Fixtures";
import { SAMPLE_TEAM_RECOMMENDATION } from "@/lib/fplAssistantApi";

const api = {
  fetchNextEvent: vi.fn(),
  fetchSquad: vi.fn(),
  fetchFixtureDifficulty: vi.fn(),
  fetchChipPlan: vi.fn(),
  fetchTeamRecommendation: vi.fn(),
  fetchPlayerPool: vi.fn(),
};
vi.mock("@/lib/fplAssistantApi", async (orig) => ({
  ...(await orig<typeof import("@/lib/fplAssistantApi")>()),
  fetchNextEvent: (...a: unknown[]) => api.fetchNextEvent(...a),
  fetchSquad: (...a: unknown[]) => api.fetchSquad(...a),
  fetchFixtureDifficulty: (...a: unknown[]) => api.fetchFixtureDifficulty(...a),
  fetchChipPlan: (...a: unknown[]) => api.fetchChipPlan(...a),
  fetchTeamRecommendation: (...a: unknown[]) => api.fetchTeamRecommendation(...a),
  fetchPlayerPool: (...a: unknown[]) => api.fetchPlayerPool(...a),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, signOut: vi.fn() }) }));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ profile: null }) }));
vi.mock("@/lib/gwPlanRemote", () => ({ supabasePlanRemote: { load: vi.fn(async () => null), save: vi.fn(async () => undefined) } }));

const gws = [29, 30, 31, 32, 33, 34];
const cell = (opp: string) => ({ opponents: [{ opp_id: 1, opp_short: opp, home: true, difficulty: 2, band: "easy", color: "#0f0" }], difficulty: 2, count: 1, blank: false });
const teams = [...new Set([...SAMPLE_TEAM_RECOMMENDATION.starting_xi, ...SAMPLE_TEAM_RECOMMENDATION.bench].map((p) => p.team_short)), "ZZZ"];
const ticker = {
  gw_start: 29, horizon_gws: 6, gws,
  teams: teams.map((t, i) => ({ team_id: i, team_short: t, avg_difficulty: 2, sum_difficulty: 12, n_fixtures: 6, band: "easy", color: "#0f0",
    gws: Object.fromEntries(gws.map((g) => [String(g), cell("OPP")])) })),
  easiest_runs: [], hardest_runs: [],
};

const squadPlayers = [...SAMPLE_TEAM_RECOMMENDATION.starting_xi, ...SAMPLE_TEAM_RECOMMENDATION.bench];
const flat = (x: number) => Object.fromEntries(gws.map((g) => [String(g), x]));
const target = SAMPLE_TEAM_RECOMMENDATION.starting_xi.find((p) => !p.is_captain && p.pos !== "GKP")!;
const pool = {
  gws,
  xpts_source: "model",
  players: [
    ...squadPlayers.map((p) => ({ player_id: p.player_id, web_name: p.web_name, pos: p.pos, team_short: p.team_short, price_m: 5.0, status: "a", xpts: flat(3), xpts_total: 18 })),
    { player_id: 9001, web_name: "Newman", pos: target.pos, team_short: "ZZZ", price_m: 5.0, status: "d", chance: 75, xpts: flat(6), xpts_total: 36 },
  ],
};

const PlanProbe = () => {
  const state = useLocation().state as { plannerMoves?: unknown } | null;
  return <pre data-testid="plan-probe">{JSON.stringify(state?.plannerMoves ?? null)}</pre>;
};

const renderPage = (path = "/app/fixtures") => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/app/fixtures" element={<Fixtures />} />
          <Route path="/app/plan/transfers" element={<PlanProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  localStorage.setItem("fpl_entry_id", "588004");
  api.fetchNextEvent.mockResolvedValue({ event_id: 29, deadline_time_utc: null });
  api.fetchSquad.mockResolvedValue(SAMPLE_TEAM_RECOMMENDATION);
  api.fetchFixtureDifficulty.mockResolvedValue(ticker);
  api.fetchChipPlan.mockResolvedValue({ entry_id: 588004, current_gw: 29, chips_remaining: [], horizon_model_gws: 6, recommendations: [], nudge: null, transfer_context: { planned_transfers_net_gain: 0, wc_alternative_gw: null } });
  api.fetchTeamRecommendation.mockImplementation(() => new Promise(() => {}));
  api.fetchPlayerPool.mockResolvedValue(pool);
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  Object.values(api).forEach((m) => m.mockReset());
});

describe("Fixture Planner page", () => {
  it("renders all 15 squad rows over six GW columns from the ticker before the recommendation lands", async () => {
    renderPage();
    await waitFor(() => expect(within(screen.getByTestId("planner-grid")).getAllByRole("row").length).toBe(16));
    expect(within(screen.getByTestId("planner-grid")).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Player", "GW29", "GW30", "GW31", "GW32", "GW33", "GW34", "xPts"]);
    expect(within(screen.getByTestId("planner-grid")).getAllByText(/\(C\)$/)).toHaveLength(1);
    expect(screen.getByText(/Loading your moves/)).toBeTruthy();
    expect(api.fetchFixtureDifficulty).toHaveBeenCalledWith(expect.objectContaining({ gw_start: 29, horizon_gws: 6 }), expect.anything());
  });

  it("asks the recommendation for the chosen horizon and reads ?h=", async () => {
    renderPage("/app/fixtures?h=3");
    await waitFor(() => expect(api.fetchTeamRecommendation).toHaveBeenCalled());
    expect(api.fetchTeamRecommendation.mock.calls[0][0]).toMatchObject({ entryId: 588004, eventId: 29, horizonGws: 3, includeTransfers: true });
    expect(screen.getAllByRole("radio", { name: "3 GWs" })[0].getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Weakest links · next 3 GWs")).toBeTruthy();
  });

  it("switches the horizon from the toggle", async () => {
    renderPage();
    await waitFor(() => expect(api.fetchTeamRecommendation).toHaveBeenCalled());
    fireEvent.click(screen.getAllByRole("radio", { name: "3 GWs" })[0]);
    await waitFor(() => expect(api.fetchTeamRecommendation).toHaveBeenCalledTimes(2));
    expect(api.fetchTeamRecommendation.mock.calls[1][0]).toMatchObject({ horizonGws: 3 });
  });

  it("keeps the all-teams ticker behind a closed details", async () => {
    renderPage();
    await waitFor(() => expect(screen.getByTestId("planner-grid")).toBeTruthy());
    const details = screen.getByText("All teams").closest("details");
    expect(details).toBeTruthy();
    expect(details?.hasAttribute("open")).toBe(false);
  });

  it("falls back to the ticker's own start GW when /events/next fails", async () => {
    api.fetchNextEvent.mockRejectedValue(new Error("502"));
    renderPage();
    await waitFor(() => expect(within(screen.getByTestId("planner-grid")).getAllByRole("row").length).toBe(16));
    expect(within(screen.getByTestId("planner-grid")).getByText("GW29")).toBeTruthy();
    expect(screen.queryByText(/couldn't reach/i)).toBeNull();
    expect(api.fetchFixtureDifficulty.mock.calls[0][0]).toEqual({ horizon_gws: 6 });
    expect(api.fetchSquad).toHaveBeenCalledWith(expect.objectContaining({ eventId: 29 }), expect.anything());
  });

  it("swaps a player for another, shows the trial's gain, remembers it and undoes it", async () => {
    const { unmount } = renderPage();
    const grid = await screen.findByTestId("planner-grid");
    fireEvent.click(await within(grid).findByRole("button", { name: `Swap ${target.web_name}` }));
    const list = await screen.findByRole("list", { name: "Players you can bring in" });
    const newman = within(list).getAllByTestId("swap-candidate")[0];
    expect(newman.textContent).toContain("Newman");
    expect(newman.textContent).toContain("75% fit");
    expect(newman.textContent).toContain("GW29 OPP (H) Easy");
    expect(newman.textContent).toContain("+18.0 vs out");
    fireEvent.click(within(newman).getByRole("button", { name: "Bring in" }));

    await waitFor(() => expect(within(grid).getByText("Newman")).toBeTruthy());
    expect(within(grid).getByText("IN")).toBeTruthy();
    expect(within(grid).getByText(new RegExp(`for ${target.web_name}`))).toBeTruthy();
    expect(screen.getByTestId("swap-summary").textContent).toContain("+18.0 xPts over 6 GWs");
    expect(screen.getByTestId("swap-summary").textContent).toContain("1 trial transfer");
    expect(localStorage.getItem("fpl_planner_swaps:588004:29")).toBe(JSON.stringify([{ outId: target.player_id, inId: 9001 }]));

    unmount();
    renderPage();
    const again = await screen.findByTestId("planner-grid");
    await waitFor(() => expect(within(again).getByText("Newman")).toBeTruthy());
    fireEvent.click(within(again).getByRole("button", { name: `Undo: bring back ${target.web_name}` }));
    await waitFor(() => expect(within(again).queryByText("Newman")).toBeNull());
    expect(screen.queryByTestId("swap-summary")).toBeNull();
    expect(localStorage.getItem("fpl_planner_swaps:588004:29")).toBeNull();
  });

  it("hands the swaps to the plan's Transfers step with Use in my plan", async () => {
    localStorage.setItem("fpl_planner_swaps:588004:29", JSON.stringify([{ outId: target.player_id, inId: 9001 }]));
    renderPage();
    const bar = await screen.findByTestId("swap-summary");
    fireEvent.click(within(bar).getByRole("button", { name: /Use in my plan/ }));
    const handed = JSON.parse((await screen.findByTestId("plan-probe")).textContent ?? "null");
    expect(handed.gw).toBe(29);
    expect(handed.custom.horizonGws).toBe(6);
    expect(handed.custom.moves).toHaveLength(1);
    expect(handed.custom.moves[0]).toMatchObject({ sell: { id: target.player_id }, buy: { id: 9001, name: "Newman" }, this_gw_gain: 3, horizon_gain: 18 });
  });

  it("hides Swap when the player list fails and offers a retry", async () => {
    api.fetchPlayerPool.mockRejectedValue(new Error("502"));
    renderPage();
    const grid = await screen.findByTestId("planner-grid");
    expect(await screen.findByText(/needs the player list/)).toBeTruthy();
    expect(within(grid).queryByRole("button", { name: /^Swap / })).toBeNull();
  });

  it("prompts to link a team when no entry id is known", async () => {
    localStorage.clear();
    renderPage();
    expect(await screen.findByText(/Link your FPL team/)).toBeTruthy();
    expect(api.fetchSquad).not.toHaveBeenCalled();
  });
});
