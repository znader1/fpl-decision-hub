import { describe, expect, it } from "vitest";
import { advisorSummary, buildZnAdvisor, type AdvisorInput } from "./znAdvisor";
import { seedPlan, type GwPlan } from "./gwPlan";
import { transferOptions, type ChipOption } from "./planFlow";
import type { CaptainLab } from "./captainLab";
import {
  SAMPLE_SQUAD,
  SAMPLE_TEAM_RECOMMENDATION,
  type FplTransferVerdictDetail,
  type FplTransferVerdictMove,
} from "./fplAssistantApi";

const haalandOut: FplTransferVerdictMove = {
  sell: { id: 430, name: "Haaland", team: "MCI", price: 14, next_fixture: "LIV (A)" },
  buy: { id: 9, name: "Solanke", team: "BOU", price: 7, next_fixture: "WHU (H)" },
  this_gw_gain: 0.8,
  horizon_gain: 2.4,
};
const riceOut: FplTransferVerdictMove = {
  sell: { id: 21, name: "Rice", team: "ARS", price: 6 },
  buy: { id: 50, name: "Rogers", team: "AVL", price: 5.5 },
  this_gw_gain: 0.2,
  horizon_gain: 1.1,
};
const detail = (over: Partial<FplTransferVerdictDetail> = {}): FplTransferVerdictDetail => ({
  action: "spend",
  horizon: { start_gw: 29, end_gw: 31, n: 3 },
  ft_before: 1,
  ft_after: 0,
  threshold: 2,
  moves: [haalandOut],
  this_gw_gain: 0.8,
  horizon_gain: 2.4,
  hit_cost: 0,
  plan_net: 2.4,
  roll_alternative: { net: 1.1, gw: 30, moves: [] },
  next_move: null,
  ...over,
});
const opts = (d: FplTransferVerdictDetail) =>
  transferOptions({ ...SAMPLE_TEAM_RECOMMENDATION, transfer_plan_horizon: { verdict: d.action, verdict_detail: d } });

const seed = seedPlan(SAMPLE_SQUAD);
const plan = (over: Partial<GwPlan> = {}): GwPlan => ({ ...seed, ...over });
const lab = {
  candidates: [
    { id: 1, name: "Salah", team: "LIV", xpts: 7.2, doubled: 14.4, bigGain: false },
    { id: 2, name: "Palmer", team: "CHE", xpts: 6.1, doubled: 12.2, bigGain: false },
  ],
  znPickId: 1,
  subcopy: "Salah projects highest.",
} as unknown as CaptainLab;
const chips: ChipOption[] = [
  { chip: "none", title: "Save chips", zn: true, gain: 0, why: "Bench Boost is worth +9 in GW33.", used: false },
  { chip: "bench_boost", title: "Bench Boost", zn: false, gain: 4.1, why: "", used: false },
];
const input = (over: Partial<AdvisorInput> = {}): AdvisorInput => ({
  plan: plan(),
  planMoves: [],
  transferOpts: opts(detail()),
  captainLab: lab,
  planCaptainId: null,
  nameOf: (id) => ({ 1: "Salah", 2: "Palmer" })[id],
  chipOpts: chips,
  ...over,
});
const row = (i: AdvisorInput, key: string) => buildZnAdvisor(i).find((r) => r.key === key)!;

describe("buildZnAdvisor transfers", () => {
  it("names ZN Pick's move, the gain over the horizon, and that it is not decided", () => {
    const r = row(input(), "transfers");
    expect(r.advice).toBe("Haaland → Solanke");
    expect(r.detail).toBe("+2.4 pts over GW29–31 · free transfer");
    expect(r.why).toMatch(/LIV \(A\)|WHU \(H\)|Beats/);
    expect(r.status).toBe("open");
  });

  it("is in the plan when the plan makes the same moves", () => {
    const r = row(input({ plan: plan({ transfer: "make" }), planMoves: [haalandOut] }), "transfers");
    expect(r).toMatchObject({ status: "in-plan", statusText: "In your plan" });
  });

  it("names the plan's own move when it differs from ZN Pick's", () => {
    const r = row(input({ plan: plan({ transfer: "make" }), planMoves: [riceOut] }), "transfers");
    expect(r).toMatchObject({ status: "differs", statusText: "Your plan: Rice → Rogers" });
    expect(r.advice).toBe("Haaland → Solanke");
  });

  it("on a roll verdict, says roll and agrees with a rolling plan", () => {
    const d = detail({ action: "roll", moves: [], ft_after: 2, roll_alternative: { net: 0.4, gw: 29, moves: [riceOut] } });
    const r = row(input({ transferOpts: opts(d), plan: plan({ transfer: "roll" }) }), "transfers");
    expect(r.advice).toBe("Roll the free transfer");
    expect(r.detail).toMatch(/^Bank it: 2 FTs in GW30/);
    expect(r.status).toBe("in-plan");
    const made = row(input({ transferOpts: opts(d), plan: plan({ transfer: "make" }), planMoves: [riceOut] }), "transfers");
    expect(made).toMatchObject({ status: "differs", statusText: "Your plan: Rice → Rogers" });
  });

  it("waits for ZN Pick when there is no answer", () => {
    expect(row(input({ transferOpts: null }), "transfers")).toMatchObject({ advice: "Run ZN Pick", status: "waiting" });
    expect(row(input({ transferOpts: null, pending: true }), "transfers").advice).toBe("ZN Pick is working…");
  });

  it("with no answer, a decided plan still says what it does", () => {
    const r = row(input({ transferOpts: null, plan: plan({ transfer: "make", locked: true }), planMoves: [riceOut] }), "transfers");
    expect(r).toMatchObject({ advice: "Rice → Rogers", status: "in-plan", statusText: "In your plan · run ZN Pick to compare" });
    expect(row(input({ captainLab: null, planCaptainId: 2 }), "captain")).toMatchObject({ advice: "Palmer", status: "in-plan" });
  });

  it("on a wildcard plan the draft is the transfer", () => {
    expect(row(input({ plan: plan({ chip: "wildcard" }) }), "transfers").advice).toBe("Wildcard squad");
  });
});

describe("buildZnAdvisor captain and chip", () => {
  it("captain: the lab's ZN Pick against the plan's armband", () => {
    expect(row(input(), "captain")).toMatchObject({ advice: "Salah (LIV)", status: "open" });
    expect(row(input({ planCaptainId: 1 }), "captain").status).toBe("in-plan");
    expect(row(input({ planCaptainId: 2 }), "captain")).toMatchObject({ status: "differs", statusText: "Your plan: Palmer" });
    expect(row(input({ captainLab: null, planCaptainId: null }), "captain").status).toBe("waiting");
  });

  it("chip: the Chip step's ZN card against the plan's chip", () => {
    expect(row(input(), "chip")).toMatchObject({ advice: "Save your chips", status: "open", why: "Bench Boost is worth +9 in GW33." });
    expect(row(input({ plan: plan({ chip: "none" }) }), "chip").status).toBe("in-plan");
    expect(row(input({ plan: plan({ chip: "bench_boost" }) }), "chip")).toMatchObject({ status: "differs", statusText: "Your plan: Bench Boost" });
    expect(row(input({ chipOpts: [] }), "chip").status).toBe("waiting");
  });

  it("summary counts the calls already in the plan", () => {
    const rows = buildZnAdvisor(input({ plan: plan({ transfer: "make", chip: "none" }), planMoves: [haalandOut], planCaptainId: 2 }));
    expect(advisorSummary(rows)).toBe("2 of 3 in your plan");
  });
});
