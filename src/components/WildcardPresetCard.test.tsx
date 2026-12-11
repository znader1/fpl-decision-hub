// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { WildcardPresetCard } from "./WildcardPresetCard";
import type { WildcardDraftPreset } from "@/lib/wildcardDrafts";
import type { FplTeamRecommendationPlayer } from "@/lib/fplAssistantApi";

afterEach(cleanup);

const player = (id: number, pos: FplTeamRecommendationPlayer["pos"], role: string): FplTeamRecommendationPlayer => ({
  player_id: id, web_name: `P${id}`, pos, team_short: "ARS", team_name: "Arsenal",
  is_captain: false, is_vice_captain: false, multiplier: 1, xpts: 4,
  score_breakdown: { horizon_xpts: 20, wildcard: { score: 20, role } },
});

const xi = [player(1, "GKP", "xi"), ...[2, 3, 4].map((i) => player(i, "DEF", "xi")), ...[5, 6, 7, 8].map((i) => player(i, "MID", "xi")), ...[9, 10, 11].map((i) => player(i, "FWD", "xi"))];
const bench = [player(12, "GKP", "gk2"), player(13, "DEF", "def_cover"), player(14, "MID", "dc_mid"), player(15, "DEF", "free")];

const preset: WildcardDraftPreset = {
  name: "balanced", label: "Balanced", ok: true, squad: [...xi, ...bench],
  xi_ids: xi.map((p) => p.player_id), captain_id: 9, vice_id: 5,
  objective_score_total: 70, xi_xpts_horizon: 61.2, bench_xpts_horizon: 8.1,
  squad_cost_m: 100.2, remaining_budget_m: 0.2, premiums: 2, avg_ownership: 21.3,
  transfers_from_current: 11, flags: 0, notes: ["dc_mid fallback: DEF"], pins_conflict: [],
  bench_roles: { 12: "gk2", 13: "def_cover", 14: "dc_mid", 15: "free" },
};

describe("WildcardPresetCard", () => {
  it("renders the pitch, the compact stat chips, the bench roles and the notes", () => {
    const { container } = render(<WildcardPresetCard preset={preset} budgetM={100.4} onUse={() => {}} pinned={new Set()} excluded={new Set()} onPin={() => {}} onExclude={() => {}} />);
    expect(container.querySelector("[data-testid='draft-pitch']")).not.toBeNull();
    expect(screen.getByText("2 premiums")).toBeTruthy();
    expect(screen.getByText("11 transfers")).toBeTruthy();
    expect(screen.getByText("Bench 8.1 xPts")).toBeTruthy();
    expect(screen.getByText("DC mid")).toBeTruthy();
    expect(screen.getByText("dc_mid fallback: DEF")).toBeTruthy();
  });

  it("calls onUse with the preset name", () => {
    const onUse = vi.fn();
    render(<WildcardPresetCard preset={preset} budgetM={100.4} onUse={onUse} pinned={new Set()} excluded={new Set()} onPin={() => {}} onExclude={() => {}} />);
    fireEvent.click(screen.getByText("Use this squad"));
    expect(onUse).toHaveBeenCalledWith("balanced");
  });

  it("pin and ban buttons report the player id", () => {
    const onPin = vi.fn();
    const onExclude = vi.fn();
    render(<WildcardPresetCard preset={preset} budgetM={100.4} onUse={() => {}} pinned={new Set([9])} excluded={new Set()} onPin={onPin} onExclude={onExclude} />);
    fireEvent.click(screen.getAllByLabelText("Pin P5")[0]);
    expect(onPin).toHaveBeenCalledWith(5);
    fireEvent.click(screen.getAllByLabelText("Ban P5")[0]);
    expect(onExclude).toHaveBeenCalledWith(5);
    expect(screen.getAllByLabelText("Unpin P9").length).toBeGreaterThan(0);
  });

  it("names a starter with a Hard first fixture and writes the 5-week run in words", () => {
    const run = (labels: string[]) => labels.map((l, i) => ({ event_id: 15 + i, fixtures: l, fixture_count: l ? 1 : 0, xpts: 4.14 - i * 0 }));
    const silva = { ...player(2, "DEF", "xi"), web_name: "Silva", team_short: "BOU", fixtures_horizon: run(["A-ARS(D5)", "H-COV(D2)", "A-TOT(D3)", "A-CRY(D4)", "H-AVL(D3)"]) };
    const p3 = { ...player(3, "DEF", "xi"), fixtures_horizon: run(["H-HUL(D2)", "", "A-LIV(D4)", "H-IPS(D2)", "H-SUN(D2)"]) };
    const squad = preset.squad.map((p) => (p.player_id === 2 ? silva : p.player_id === 3 ? p3 : p));
    render(<WildcardPresetCard preset={{ ...preset, squad }} budgetM={100.4} onUse={() => {}} pinned={new Set()} excluded={new Set()} onPin={() => {}} onExclude={() => {}} />);
    expect(screen.getByTestId("hard-now").textContent).toContain("Silva v ARS (A), picked for GW16, 17, 19");
    const table = screen.getByTestId("fixture-run");
    expect(table.textContent).toContain("Fixtures GW15–19");
    expect(table.textContent).toContain("ARS (A) Hard · 4.1");
    expect(table.textContent).toContain("COV (H) Easy");
    expect(table.textContent).toContain("No game");
  });

  it("shows no hard-fixture line or table without fixtures", () => {
    render(<WildcardPresetCard preset={preset} budgetM={100.4} onUse={() => {}} pinned={new Set()} excluded={new Set()} onPin={() => {}} onExclude={() => {}} />);
    expect(screen.queryByTestId("hard-now")).toBeNull();
    expect(screen.queryByTestId("fixture-run")).toBeNull();
  });
});
