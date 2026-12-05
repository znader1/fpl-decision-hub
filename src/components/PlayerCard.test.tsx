// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PlayerCard, type Player } from "./PlayerCard";

afterEach(cleanup);

const basePlayer: Player = {
  id: 1,
  name: "Haaland",
  team: "MCI",
  teamName: "Man City",
  points: 6.4,
};

const renderCard = (over: Partial<Player> = {}) =>
  render(<PlayerCard player={{ ...basePlayer, ...over }} />);

describe("one labelled number under the player", () => {
  const number = () => screen.getByTestId("card-number").textContent;

  it("shows this GW's xPts, labelled, when no actual points exist", () => {
    renderCard();
    expect(number()).toBe("6.4 xPts");
  });

  it("rounds the projection to one decimal so it fits a phone card", () => {
    renderCard({ points: 5.82 });
    expect(number()).toBe("5.8 xPts");
  });

  it("shows actual points for a finished gameweek, not the projection", () => {
    // Browsing back to a finished GW used to fall through to the projection
    // because the actual score was gated on isLiveGw.
    renderCard({ livePoints: 13, isLiveGw: false });
    expect(screen.getByTitle("Final points").textContent).toBe("13 pts");
    expect(number()).toBe("13 pts");
  });

  it("marks actual points as live during the current gameweek", () => {
    renderCard({ livePoints: 9, isLiveGw: true });
    expect(screen.getByTitle("Live points").textContent).toBe("9 pts");
  });

  it("keeps only one number on the card: the projection moves to the breakdown", () => {
    // "13 · 5.82" was two unlabelled numbers (2026-12 feedback).
    renderCard({ livePoints: 9, isLiveGw: true });
    expect(number()).not.toContain("xPts");
    expect(screen.queryByTitle("Projected points")).toBeNull();
  });

  it("keeps the team abbreviation off the points row so a finished GW fits a 58px card", () => {
    renderCard({ team: "BRE", livePoints: 1, points: 3.01 });
    expect(number()).not.toContain("BRE");
    expect(screen.getByText("BRE")).toBeTruthy();
  });

  it("hides a real score that belongs to a different gameweek", () => {
    // The caller suppresses livePoints when planning a future GW; the projection shows.
    renderCard({ livePoints: undefined, points: 4.2 });
    expect(screen.queryByTitle("Final points")).toBeNull();
    expect(screen.queryByTitle("Live points")).toBeNull();
    expect(number()).toBe("4.2 xPts");
  });

  it("renders a dash when neither a score nor a projection is available", () => {
    renderCard({ points: Number.NaN });
    expect(number()).toBe("—");
  });

  it("shows a zero score rather than treating it as missing", () => {
    renderCard({ livePoints: 0, isLiveGw: true });
    expect(screen.getByTitle("Live points").textContent).toBe("0 pts");
  });
});

describe("hover card information order", () => {
  const withBreakdown = {
    ...basePlayer,
    scoreBreakdown: {
      current_gw_xpts: 4.1,
      horizon_xpts: 12.3,
      components: { p_goal: 0.61, p_60: 0.78, model_exp_points: 5.24 },
      distribution: { modal_points: 2, p_return_6: 0.34, p_haul_10: 0.12, p80_low: 1, p80_high: 9 },
      recent_form: { window_gws: 5, samples: 1, avg_points: 2, avg_minutes: 66 },
      baseline: { long_term: 2, recent_gw: 2, blended: 2 },
    },
  } as Player;

  it("keeps the model's own inputs collapsed by default", () => {
    // The card was showing ~17 diagnostic numbers ahead of the answer.
    const { container } = render(<PlayerCard player={withBreakdown} />);
    const details = container.querySelector("details");
    // Rendered but closed: available on demand, not competing with the answer.
    expect(details === null || (details as HTMLDetailsElement).open === false).toBe(true);
  });
});

describe("xPts aura (Command Center)", () => {
  it("renders no aura by default", () => {
    renderCard();
    expect(screen.queryByTestId("xpts-aura")).toBeNull();
  });

  it("sizes the aura to 30 + xPts × 11 px, centred on the jersey", () => {
    renderCard({ aura: true, points: 6.4 });
    const aura = screen.getByTestId("xpts-aura") as HTMLElement;
    expect(aura.style.width).toBe("100px");
    expect(aura.style.height).toBe("100px");
    expect(aura.getAttribute("aria-hidden")).toBe("true");
  });

  it("uses the projection, not the live score, for the aura", () => {
    renderCard({ aura: true, points: 2, livePoints: 13 });
    expect((screen.getByTestId("xpts-aura") as HTMLElement).style.width).toBe("52px");
  });
});

describe("incoming-transfer pill", () => {
  it("shows IN +gain above a newly applied player", () => {
    renderCard({ inGain: 2.4 });
    expect(screen.getByText("IN +2.4")).toBeTruthy();
  });
  it("shows a bare IN when the player is new but the gain is unknown", () => {
    renderCard({ inGain: null });
    expect(screen.getByText("IN")).toBeTruthy();
  });
  it("shows nothing when the player was already in the squad", () => {
    renderCard();
    expect(screen.queryByText(/^IN /)).toBeNull();
  });
});

describe("fixture line height", () => {
  it("keeps one fixed-height fixture slot whether or not a fixture exists", () => {
    // A runner-up buy once had no fixture: the plain team line was shorter
    // than the chip, so his card sat out of line with the rest of the row.
    const { unmount } = renderCard({ fixture: { label: "H-FUL(D2)", opponent: "FUL", isHome: true, difficulty: 2 } });
    const withChip = screen.getByTestId("fixture-slot");
    expect(withChip.className).toMatch(/\bh-4\b/);
    unmount();
    renderCard();
    const without = screen.getByTestId("fixture-slot");
    expect(without.className).toMatch(/\bh-4\b/);
    expect(without.textContent).toBe("MCI");
  });
});

describe("singular point", () => {
  it("says 1 pt, not 1 pts", () => {
    renderCard({ livePoints: 1, isLiveGw: false });
    expect(screen.getByTestId("card-number").textContent).toBe("1 pt");
  });
});
