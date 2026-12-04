// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HeadToHeadPanel } from "./HeadToHeadPanel";
import type { HeadToHeadResponse } from "@/lib/fplAssistantApi";

const fetchHeadToHead = vi.fn();
vi.mock("@/lib/fplAssistantApi", async (orig) => ({
  ...(await orig<typeof import("@/lib/fplAssistantApi")>()),
  fetchHeadToHead: (...a: unknown[]) => fetchHeadToHead(...a),
}));

const player = (id: number, name: string, my: number | null, their: number | null, xpts = 5, points: number | null = 2) =>
  ({ id, name, pos: "MID", team: "LIV", xpts, my_mult: my, their_mult: their, points });

const side = (entry_id: number, entry_name: string, total: number, active_chip: HeadToHeadResponse["me"]["active_chip"] = null) => ({
  entry_id, entry_name, player_name: `${entry_name} boss`, rank: 1, total, event_points: 50, event_transfers_cost: 0, active_chip, has_picks: true,
});

const response = (opponent = side(7, "Top", 800, "triple_captain")): HeadToHeadResponse => ({
  league: { id: 99, name: "Mates" },
  event_id: 13,
  xpts_event_id: 14,
  xpts_source: "model",
  standings: [
    { entry_id: 7, player_name: "A", entry_name: "Top", rank: 1, total: 800 },
    { entry_id: 5, player_name: "B", entry_name: "Mine", rank: 2, total: 780 },
    { entry_id: 9, player_name: "C", entry_name: "Third", rank: 3, total: 760 },
  ],
  me: side(5, "Mine", 780),
  opponent,
  gap: opponent.total - 780,
  comparison: {
    same: [player(1, "Salah", 2, 1)],
    only_me: [player(2, "Mbeumo", 1, null)],
    only_them: [player(3, "Haaland", null, 3)],
    my_captain: player(1, "Salah", 2, 1),
    their_captain: player(3, "Haaland", null, 3),
    same_captain: false,
    x_diff: -4.2,
    pts_diff: 6,
  },
});

const renderPanel = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <HeadToHeadPanel entryId={5} leagueId={99} />
    </QueryClientProvider>,
  );

beforeEach(() => fetchHeadToHead.mockReset());
afterEach(cleanup);

describe("HeadToHeadPanel", () => {
  it("leads with the verdict and labels every edge in words", async () => {
    fetchHeadToHead.mockResolvedValue(response());
    renderPanel();
    const verdict = await screen.findByTestId("h2h-verdict");
    expect(verdict.textContent).toContain("Top is 20 pts ahead of you.");
    expect(verdict.textContent).toContain("1 of 15");
    expect(verdict.textContent).toContain("Top played Triple Captain.");
    expect(screen.getByText("▼ Them +4.2")).toBeTruthy();
    expect(screen.getByText("▲ You +6")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Only them" })).getByText("Haaland")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Same" })).getByText("You C · Them XI")).toBeTruthy();
    // First call lets the backend pick the opponent.
    expect(fetchHeadToHead.mock.calls[0][0]).toMatchObject({ entry_id: 5, league_id: 99, opponent_id: null });
  });

  it("refetches for the manager picked in the selector, never offering yourself", async () => {
    fetchHeadToHead.mockResolvedValueOnce(response()).mockResolvedValueOnce(response(side(9, "Third", 760)));
    renderPanel();
    const select = (await screen.findByLabelText("Compare with")) as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(["7", "9"]);
    fireEvent.change(select, { target: { value: "9" } });
    await waitFor(() => expect(fetchHeadToHead.mock.calls[1][0]).toMatchObject({ opponent_id: 9 }));
    expect((await screen.findByTestId("h2h-verdict")).textContent).toContain("You're 20 pts ahead of Third.");
  });

  it("says so when FPL has no picks to compare", async () => {
    fetchHeadToHead.mockResolvedValue({ ...response(), comparison: null, opponent: { ...side(7, "Top", 800), has_picks: false } });
    renderPanel();
    expect(await screen.findByText(/FPL has no GW13 picks for Top yet/)).toBeTruthy();
  });
});
