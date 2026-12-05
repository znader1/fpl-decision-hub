// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { HorizonTransferPlan, RecommendationsPanel } from "./RecommendationsPanel";
import type { AdvisorRow } from "@/lib/znAdvisor";
import { SAMPLE_TEAM_RECOMMENDATION, type FplTeamRecommendation, type FplTransferPlanHorizon } from "@/lib/fplAssistantApi";

afterEach(cleanup);

const basePlan: FplTransferPlanHorizon = {
  valid: true,
  gws: [1],
  horizon_gws: 1,
  start_free_transfers: 2,
  ft_cap: 5,
  allow_hits: false,
  total_net_gain: 0,
  final_bank: 0,
  plan: [
    {
      gw: 1,
      action: "roll",
      free_transfers_before: 2,
      free_transfers_after: 3,
      hits: 0,
      hit_cost: 0,
      gw_gain: 0,
      net_gain: 0,
      bank_after: 0,
      moves: [],
      note: "No move clears the bar this GW.",
    },
  ],
};

describe("HorizonTransferPlan verdict banner", () => {
  it("renders roll verdict with FT progression", () => {
    render(
      <HorizonTransferPlan
        plan={{
          ...basePlan,
          verdict: "roll",
          reasoning: "Roll the FT (2→3).",
          first_gw_ft_before: 2,
          first_gw_ft_after: 3,
        }}
      />
    );
    const banner = screen.getByTestId("plan-verdict-banner");
    expect(banner.textContent).toMatch(/roll it/i);
    expect(screen.getByText(/roll the ft/i)).toBeTruthy();
    expect(banner.textContent).toMatch(/FT 2→3/);
  });

  it("renders spend verdict distinctly", () => {
    render(
      <HorizonTransferPlan
        plan={{
          ...basePlan,
          verdict: "spend",
          reasoning: "Move gains 3.2 xPts this GW — take it.",
        }}
      />
    );
    const banner = screen.getByTestId("plan-verdict-banner");
    expect(banner.textContent).toMatch(/make the move/i);
    expect(screen.getByText(/take it/i)).toBeTruthy();
  });

  it("renders injury-forced verdict distinctly", () => {
    render(
      <HorizonTransferPlan
        plan={{
          ...basePlan,
          verdict: "spend_forced_injury",
          reasoning: "Flagged player is a doubt — replace now.",
        }}
      />
    );
    const banner = screen.getByTestId("plan-verdict-banner");
    expect(banner.textContent).toMatch(/injury: act now/i);
    expect(screen.getByText(/flagged player/i)).toBeTruthy();
  });

  it("renders nothing extra when verdict absent", () => {
    render(<HorizonTransferPlan plan={basePlan} />);
    expect(screen.queryByTestId("plan-verdict-banner")).toBeNull();
  });

  it("renders no banner at all when plan is undefined", () => {
    const { container } = render(<HorizonTransferPlan plan={undefined} />);
    expect(container.querySelector('[data-testid="plan-verdict-banner"]')).toBeNull();
  });

  it("renders the banner alone when plan.plan is empty (e.g. a forced-injury verdict issued before a walk exists)", () => {
    render(
      <HorizonTransferPlan
        plan={{
          verdict: "spend_forced_injury",
          reasoning: "Flagged player is a doubt — replace now.",
          plan: [],
        }}
      />
    );
    const banner = screen.getByTestId("plan-verdict-banner");
    expect(banner.textContent).toMatch(/injury: act now/i);
    expect(screen.getByText(/flagged player/i)).toBeTruthy();
    // the detailed multi-GW plan card must not render when there's no plan walk
    expect(screen.queryByText(/multi-gw plan/i)).toBeNull();
  });

  it("renders every GW row inside the one closed staircase details, with no nested disclosure", () => {
    const { container } = render(
      <HorizonTransferPlan
        plan={{
          ...basePlan,
          verdict: "spend",
          gws: [1, 2, 3],
          horizon_gws: 3,
          plan: [
            {
              ...basePlan.plan[0],
              action: "transfer",
              moves: [
                {
                  position: "MID",
                  sell: { id: 1, name: "NowSell", team: "AAA", price: 5.0 },
                  buy: { id: 2, name: "NowBuy", team: "BBB", price: 5.5 },
                  score_gain: 4.2,
                },
              ],
            },
            { ...basePlan.plan[0], gw: 2 },
            { ...basePlan.plan[0], gw: 3 },
          ],
        }}
      />
    );
    // Only one details on the page: the whole staircase, closed by default.
    const detailsEls = container.querySelectorAll("details");
    expect(detailsEls).toHaveLength(1);
    expect(detailsEls[0].hasAttribute("open")).toBe(false);
    // All GWs render inside it (jsdom keeps closed <details> content in the DOM).
    expect(within(detailsEls[0] as HTMLElement).getByText("NowBuy")).toBeTruthy();
    expect(detailsEls[0].textContent).toContain("GW3");
  });

  it("flags a move that faces one of your own players", () => {
    render(
      <HorizonTransferPlan
        plan={{
          ...basePlan,
          verdict: "spend",
          plan: [
            {
              ...basePlan.plan[0],
              action: "transfer",
              moves: [
                {
                  position: "MID",
                  sell: { id: 1, name: "Seller", team: "AAA", price: 5.0 },
                  buy: { id: 2, name: "Buyer", team: "BBB", price: 5.5 },
                  score_gain: 4.2,
                  h2h_conflicts: ["Guéhi"],
                },
              ],
            },
          ],
        }}
      />
    );
    expect(screen.getByText(/faces your Guéhi/i)).toBeTruthy();
  });
});

describe("HorizonTransferPlan labels", () => {
  const spendPlan: FplTransferPlanHorizon = {
    ...basePlan,
    gws: [5, 6, 7],
    horizon_gws: 3,
    total_net_gain: 6.5,
    verdict: "spend",
    reasoning: "Move now.",
    plan: [
      {
        gw: 5, action: "transfer", free_transfers_before: 1, free_transfers_after: 0,
        hits: 0, hit_cost: 0, gw_gain: 2.8, net_gain: 2.8, bank_after: 1.0,
        moves: [{
          sell: { id: 1, name: "Szoboszlai", team: "LIV", price: 7 },
          buy: { id: 2, name: "Tavernier", team: "BOU", price: 6.1 },
          score_gain: 2.8, this_gw_gain: 0.9,
        }],
        note: "Szoboszlai → Tavernier",
      },
      { gw: 6, action: "roll", free_transfers_before: 1, free_transfers_after: 2, hits: 0, hit_cost: 0,
        gw_gain: 0, net_gain: 0, bank_after: 1.0, moves: [], note: "Roll." },
      { gw: 7, action: "roll", free_transfers_before: 2, free_transfers_after: 3, hits: 0, hit_cost: 0,
        gw_gain: 0, net_gain: 0, bank_after: 1.0, moves: [], note: "Roll." },
    ],
  };

  it("names the GW range, move count and net in a closed summary; keeps plan-net inside", () => {
    const { container } = render(<HorizonTransferPlan plan={spendPlan} />);
    const details = container.querySelector("details");
    expect(details).toBeTruthy();
    expect(details?.hasAttribute("open")).toBe(false);
    const summary = details!.querySelector("summary")!;
    expect(summary.textContent).toBe("Plan GW5–7 · 1 move · net +6.5");
    expect(summary.querySelector("span.whitespace-nowrap")?.textContent).toBe("GW5–7");
    // Exact string: the legacy banner also says "...using free transfers only."
    expect(screen.getByText("free transfers only")).toBeTruthy();
    // The net line mixes text nodes and a <b>, so read the element, not getByText.
    expect(screen.getByTestId("plan-net").textContent).toBe("Net +6.5 over GW5–7");
  });

  it("shows this-GW and horizon gains on a move row", () => {
    render(<HorizonTransferPlan plan={spendPlan} />);
    expect(screen.getByText(/\+0\.9 this GW · \+2\.8/)).toBeTruthy();
  });

  it("labels a hits plan with the move and hit counts", () => {
    const hits = { ...spendPlan, plan: [{ ...spendPlan.plan![0], hits: 1, hit_cost: 4, net_gain: -1.2 }] };
    render(<HorizonTransferPlan plan={hits} />);
    expect(screen.getByText(/1 move, 1 hit/)).toBeTruthy();
  });

  it("appends the hit count to the summary when hits > 0", () => {
    const hits = { ...spendPlan, plan: [{ ...spendPlan.plan![0], hits: 1, hit_cost: 4, net_gain: -1.2 }] };
    const { container } = render(<HorizonTransferPlan plan={hits} />);
    const summary = container.querySelector("details summary")!;
    expect(summary.textContent).toBe("Plan GW5–7 · 1 move · net +6.5 · 1 hit");
  });
});

describe("RecommendationsPanel transfers tab wiring", () => {
  const rec = {
    event_id: 5,
    // The Summary tab mounts first, so the fixture carries the few fields it reads.
    formation: [3, 4, 3],
    horizon_gws: 3,
    transfers: { moves: [] },
    starting_xi: [],
    bench: [],
    transfer_plan_horizon: {
      verdict: "spend",
      reasoning: "Move now.",
      horizon_gws: 3,
      allow_hits: false,
      verdict_detail: {
        action: "spend",
        horizon: { start_gw: 5, end_gw: 7, n: 3 },
        ft_before: 1,
        ft_after: 0,
        threshold: 2,
        moves: [{
          sell: { id: 1, name: "S1", team: "LIV", price: 7 },
          buy: { id: 2, name: "B2", team: "BOU", price: 6.1 },
          position: "MID",
          this_gw_gain: 0.9,
          horizon_gain: 2.8,
        }],
        this_gw_gain: 0.9,
        horizon_gain: 2.8,
        hit_cost: 0,
        plan_net: 2.8,
        roll_alternative: null,
        next_move: null,
      },
    },
  } as unknown as FplTeamRecommendation;

  it("routes the card's Apply to onApplyTransferAtIndex through the Transfers tab", () => {
    const onApply = vi.fn();
    const onReset = vi.fn();
    render(
      <RecommendationsPanel
        recommendation={rec}
        appliedTransferCount={0}
        onApplyTransferAtIndex={onApply}
        onResetAppliedTransfers={onReset}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /transfers/i }));
    fireEvent.click(screen.getByRole("button", { name: /apply this move/i }));
    expect(onApply).toHaveBeenCalledWith(0);
  });

  it("explains here and sends the decision to the plan step when onOpenStep is set", () => {
    // 2026-12: the plan flow is the one place to decide; the panel shows the
    // reasoning, no Apply, and one button into the step.
    const onOpenStep = vi.fn();
    render(<RecommendationsPanel recommendation={rec} appliedTransferCount={0} onOpenStep={onOpenStep} />);
    expect(screen.getByRole("button", { name: /this week/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^transfers/i }));
    expect(screen.queryByRole("button", { name: /apply this move/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /decide in the transfers step/i }));
    expect(onOpenStep).toHaveBeenCalledWith("transfers");
    fireEvent.click(screen.getByRole("button", { name: /chips/i }));
    fireEvent.click(screen.getByRole("button", { name: /decide in the chip step/i }));
    expect(onOpenStep).toHaveBeenCalledWith("chip");
  });
});

describe("Summary tab with a GW plan", () => {
  const rec = {
    ...SAMPLE_TEAM_RECOMMENDATION,
    projected_points_with_captain: 58.5,
  } as FplTeamRecommendation;

  it("shows the plan's captain, vice and projection, not the engine's", () => {
    render(
      <RecommendationsPanel
        recommendation={rec}
        planSummary={{
          projected: 59.5,
          delta: 1.2,
          captain: { name: "PlanCap", team: "EVE", xpts: 5.8 },
          vice: { name: "PlanVice", team: "CHE" },
          chip: null,
          formation: [4, 4, 2],
        }}
      />,
    );
    expect(screen.getByText("Your plan · projected xPts")).toBeTruthy();
    expect(screen.getByText("59.5")).toBeTruthy();
    expect(screen.queryByText("58.5")).toBeNull();
    expect(screen.getByText("PlanCap")).toBeTruthy();
    expect(screen.getByText("PlanVice")).toBeTruthy();
    expect(screen.getByText("4-4-2")).toBeTruthy();
    expect(screen.getByText(/vs\. your squad with no changes/)).toBeTruthy();
  });
});

describe("ZN advisor on This week (2026-12-05)", () => {
  it("badges the Transfers tab with ZN Pick's own move count, not the beam list", () => {
    const rec = {
      ...SAMPLE_TEAM_RECOMMENDATION,
      transfers: { ...SAMPLE_TEAM_RECOMMENDATION.transfers, moves: [{}, {}, {}] },
      transfer_plan_horizon: { verdict: "spend", verdict_detail: { action: "spend", moves: [{}] } },
    } as unknown as FplTeamRecommendation;
    render(<RecommendationsPanel recommendation={rec} />);
    expect(screen.getByRole("button", { name: /^transfers/i }).textContent).toBe("Transfers1");
  });

  it("hides the flags when they are only notes", () => {
    const rec = { ...SAMPLE_TEAM_RECOMMENDATION, squad_insights: { summary_points: [{ text: "No major squad warning flags detected.", severity: "low" }] } } as unknown as FplTeamRecommendation;
    render(<RecommendationsPanel recommendation={rec} />);
    expect(screen.queryByRole("list", { name: "Flags" })).toBeNull();
  });

  const advisor: AdvisorRow[] = [
    { key: "transfers", label: "Transfers", step: "transfers", advice: "Haaland → Solanke", detail: "+2.4 pts over GW29–31 · free transfer", why: "Solanke faces WHU (H).", status: "in-plan", statusText: "In your plan" },
    { key: "captain", label: "Captain", step: "captain", advice: "Salah (LIV)", status: "differs", statusText: "Your plan: Palmer" },
    { key: "chip", label: "Chip", step: "chip", advice: "Save your chips", status: "open", statusText: "Not decided yet" },
  ];
  const planSummary = {
    projected: 59.5,
    captain: { name: "Palmer", team: "CHE", xpts: 6.1 },
    vice: { name: "PlanVice", team: "CHE" },
    chip: null,
    formation: [4, 4, 2],
  };

  it("leads with ZN Pick's three calls, each with a status word and a link to its step", () => {
    const onOpenStep = vi.fn();
    render(<RecommendationsPanel recommendation={SAMPLE_TEAM_RECOMMENDATION} planSummary={planSummary} advisor={advisor} onOpenStep={onOpenStep} />);
    const card = screen.getByTestId("zn-advisor");
    expect(within(card).getByText("Haaland → Solanke")).toBeTruthy();
    expect(within(card).getByText("In your plan")).toBeTruthy();
    expect(within(card).getByText("Your plan: Palmer")).toBeTruthy();
    expect(screen.getByTestId("zn-advisor-summary").textContent).toBe("1 of 3 in your plan");
    // The reason is behind "Why", not in the open.
    expect(within(card).getByText("Why").closest("details")?.open).toBe(false);
    fireEvent.click(within(screen.getByTestId("zn-advisor-captain")).getByRole("button", { name: /captain step/i }));
    expect(onOpenStep).toHaveBeenCalledWith("captain");
    // The captain/vice tiles and the old AI chat box are gone; the vice is on the summary line.
    expect(screen.queryByTestId("ai-advisor-details")).toBeNull();
    expect(screen.queryByText(/why these picks/i)).toBeNull();
    expect(screen.getByTestId("summary-line").textContent).toMatch(/Vice PlanVice/);
  });
});

describe("Why panel (2026-12)", () => {
  it("takes no room until ZN Pick has answered or is working", () => {
    const { container, rerender } = render(<RecommendationsPanel />);
    expect(container.innerHTML).toBe("");
    rerender(<RecommendationsPanel isRecommending />);
    expect(screen.getByTestId("why-panel")).toBeTruthy();
  });

  it("has three read-only tabs: This week, Transfers, Chips (no Watchlist)", () => {
    render(<RecommendationsPanel recommendation={SAMPLE_TEAM_RECOMMENDATION} />);
    const panel = screen.getByTestId("why-panel");
    expect(within(panel).getByRole("button", { name: /this week/i })).toBeTruthy();
    expect(within(panel).getByRole("button", { name: /^transfers/i })).toBeTruthy();
    expect(within(panel).getByRole("button", { name: /chips/i })).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: /watchlist/i })).toBeNull();
  });

  it("lists the old Watchlist flags under the summary with a word for the severity", () => {
    const rec = {
      ...SAMPLE_TEAM_RECOMMENDATION,
      squad_insights: { summary_points: [{ text: "Saka is a doubt.", severity: "high" }, { text: "Two Arsenal defenders.", severity: "low" }] },
    } as unknown as FplTeamRecommendation;
    render(<RecommendationsPanel recommendation={rec} />);
    const flags = screen.getByRole("list", { name: "Flags" });
    expect(flags.textContent).toContain("ActSaka is a doubt.");
    expect(flags.textContent).toContain("NoteTwo Arsenal defenders.");
  });
});
