import { describe, expect, it } from "vitest";
import {
  applyPatch,
  toPlanId,
  buildPlayerLookup,
  buildTodo,
  countChanges,
  makeMoves,
  transferPickPatch,
  pickIsStale,
  promotionStarter,
  planHitCost,
  moveBench,
  parseStoredPlan,
  planStorageKey,
  projectPlan,
  resolvePlan,
  samePlayers,
  seedPlan,
  swapCheck,
  swapPlayers,
  reconcilePromotion,
  suggestedBench,
  transferChoicePatch,
  adoptWildcardDraft,
  dropWildcardDraft,
  isNewWildcardDraft,
  wildcardSquadView,
  moveArmband,
  reconcileArmband,
  armbandPick,
  transfersDecided,
  wildcardMoves,
  customMovesPatch,
  type GwPlan,
} from "./gwPlan";
import { planToTeam } from "./planTeam";
import type {
  FplPosition,
  FplSquad,
  FplTeamRecommendation,
  FplTeamRecommendationBenchPlayer,
  FplTeamRecommendationPlayer,
  FplTransferVerdictDetail,
} from "./fplAssistantApi";

const mkPlayer = (id: number, pos: FplPosition, xpts: number, over: Partial<FplTeamRecommendationPlayer> = {}): FplTeamRecommendationPlayer => ({
  player_id: id,
  web_name: `P${id}`,
  pos,
  team_short: "AAA",
  team_name: "Team A",
  is_captain: false,
  is_vice_captain: false,
  multiplier: 1,
  xpts,
  ...over,
});

// XI: GK 1 · DEF 2,3,4 · MID 5,6,7,8 · FWD 9,10,11 (3-4-3). Bench: GK 12, 13 DEF, 14 MID, 15 FWD.
const XI = [
  mkPlayer(1, "GKP", 4),
  mkPlayer(2, "DEF", 3),
  mkPlayer(3, "DEF", 3),
  mkPlayer(4, "DEF", 3),
  mkPlayer(5, "MID", 7, { is_captain: true, multiplier: 2 }),
  mkPlayer(6, "MID", 6, { is_vice_captain: true }),
  mkPlayer(7, "MID", 5),
  mkPlayer(8, "MID", 4),
  mkPlayer(9, "FWD", 6),
  mkPlayer(10, "FWD", 5),
  mkPlayer(11, "FWD", 4),
];
const BENCH: FplTeamRecommendationBenchPlayer[] = [
  { ...mkPlayer(14, "MID", 2), bench_order: 2 },
  { ...mkPlayer(12, "GKP", 2), bench_order: 1 },
  { ...mkPlayer(15, "FWD", 1), bench_order: 4 },
  { ...mkPlayer(13, "DEF", 2), bench_order: 3 },
];
const SQUAD: FplSquad = { entry_id: 1, event_id: 29, starting_xi: XI, bench: BENCH, captain_player_id: 5, vice_player_id: 6 };
const posOf = (id: number): FplPosition => [...XI, ...BENCH].find((p) => p.player_id === id)!.pos;

const detail = (over: Partial<FplTransferVerdictDetail> = {}): FplTransferVerdictDetail => ({
  action: "spend",
  horizon: { start_gw: 29, end_gw: 31, n: 3 },
  ft_before: 1,
  ft_after: 0,
  threshold: 2,
  moves: [{ sell: { id: 11, name: "P11", team: "AAA", price: 6 }, buy: { id: 99, name: "Solanke", team: "BOU", price: 7 }, this_gw_gain: 1.5, horizon_gain: 2.4 }],
  this_gw_gain: 1.5,
  horizon_gain: 2.4,
  hit_cost: 0,
  plan_net: 2.4,
  roll_alternative: null,
  next_move: null,
  ...over,
});

const rec = (d: FplTransferVerdictDetail | undefined): FplTeamRecommendation =>
  ({
    ...SQUAD,
    horizon_gws: 3,
    formation: [3, 4, 3],
    projected_points_with_captain: 60,
    transfer_plan_horizon: d ? { verdict_detail: d } : undefined,
    transfers: { moves: [] },
  }) as unknown as FplTeamRecommendation;

describe("seedPlan", () => {
  it("takes the XI, the bench in bench_order, and the armbands from the squad", () => {
    const plan = seedPlan(SQUAD);
    expect(plan.xi).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(plan.bench).toEqual([12, 14, 13, 15]);
    expect(plan.cap).toBe(5);
    expect(plan.vice).toBe(6);
    expect(plan).toMatchObject({ transfer: null, chip: null, reviewed: {}, locked: false });
  });

  it("pins the goalkeeper to the first bench slot whatever his bench_order", () => {
    const gkLast: FplSquad = { ...SQUAD, bench: BENCH.map((p) => ({ ...p, bench_order: p.pos === "GKP" ? 4 : p.bench_order - 1 })) };
    expect(seedPlan(gkLast).bench).toEqual([12, 14, 13, 15]);
  });

  it("falls back to the is_captain flags when the ids are absent", () => {
    const plan = seedPlan({ ...SQUAD, captain_player_id: undefined, vice_player_id: undefined });
    expect(plan.cap).toBe(5);
    expect(plan.vice).toBe(6);
  });
});

describe("applyPatch", () => {
  const locked: GwPlan = { ...seedPlan(SQUAD), locked: true, reviewed: { captain: true } };
  it("reopens a saved plan on a material change", () => {
    expect(applyPatch(locked, { cap: 9 }).locked).toBe(false);
  });
  it("keeps a saved plan locked when only reviewed/locked change", () => {
    expect(applyPatch(locked, { reviewed: { captain: true, bench: true } }).locked).toBe(true);
    expect(applyPatch(locked, { locked: true }).locked).toBe(true);
  });
  it("accepts a functional patch", () => {
    expect(applyPatch(locked, (p) => ({ vice: p.cap })).vice).toBe(5);
  });
});

describe("samePlayers", () => {
  it("is true when the plan's 15 match the squad's 15 in any order", () => {
    expect(samePlayers(seedPlan(SQUAD), SQUAD)).toBe(true);
  });
  it("is false after the user made a transfer in the FPL app", () => {
    const changed = { ...SQUAD, starting_xi: [...XI.slice(0, 10), mkPlayer(77, "FWD", 5)] };
    expect(samePlayers(seedPlan(SQUAD), changed)).toBe(false);
  });
});

describe("swapCheck", () => {
  const xi = seedPlan(SQUAD).xi;
  it("lets a goalkeeper swap only with a goalkeeper", () => {
    expect(swapCheck(xi, 12, 1, posOf)).toBeNull();
    expect(swapCheck(xi, 12, 2, posOf)).toMatch(/goalkeepers/i);
    expect(swapCheck(xi, 13, 1, posOf)).toMatch(/goalkeepers/i);
  });
  it("keeps at least 3 DEF, 2 MID and 1 FWD", () => {
    // DEF 2 out for MID 14 leaves 2 DEF.
    expect(swapCheck(xi, 14, 2, posOf)).toMatch(/3 defenders/);
    // FWD 11 out for DEF 13 is fine (4-4-2).
    expect(swapCheck(xi, 13, 11, posOf)).toBeNull();
    // Take the XI down to one forward then try to remove him.
    const oneFwd = [1, 2, 3, 4, 5, 6, 7, 8, 9, 13, 14];
    expect(swapCheck(oneFwd, 15, 9, posOf)).toBeNull(); // FWD for FWD
    expect(swapCheck(oneFwd, 12, 9, posOf)).toMatch(/goalkeepers/i);
    const xiNoMid = [1, 2, 3, 4, 5, 13, 9, 10, 11, 15, 14];
    expect(swapCheck(xiNoMid, 13, 5, posOf)).toMatch(/2 midfielders/);
  });
});

describe("swapPlayers / moveBench", () => {
  it("swaps the two ids in place", () => {
    const plan = seedPlan(SQUAD);
    const next = swapPlayers(plan, 13, 11);
    expect(next.xi).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13]);
    expect(next.bench).toEqual([12, 14, 11, 15]);
  });
  it("moves a sub up or down but never past the GK slot or the ends", () => {
    const plan = seedPlan(SQUAD); // [12, 14, 13, 15]
    expect(moveBench(plan, 2, -1).bench).toEqual([12, 13, 14, 15]);
    expect(moveBench(plan, 1, -1).bench).toEqual([12, 14, 13, 15]);
    expect(moveBench(plan, 3, 1).bench).toEqual([12, 14, 13, 15]);
    expect(moveBench(plan, 0, 1).bench).toEqual([12, 14, 13, 15]);
  });
});

describe("makeMoves / resolvePlan", () => {
  it("uses the verdict's moves on spend and the rejected alternative on roll", () => {
    expect(makeMoves(rec(detail())).map((m) => m.buy.id)).toEqual([99]);
    const roll = detail({ action: "roll", moves: [], roll_alternative: { net: 1, gw: 29, moves: detail().moves } });
    expect(makeMoves(rec(roll)).map((m) => m.buy.id)).toEqual([99]);
    expect(makeMoves(rec(undefined))).toEqual([]);
  });

  it("substitutes buy for sell everywhere when the plan says make, else leaves the squad alone", () => {
    const plan: GwPlan = { ...seedPlan(SQUAD), transfer: "make", cap: 11 };
    const r = resolvePlan(plan, makeMoves(rec(detail())));
    expect(r.xi).toContain(99);
    expect(r.xi).not.toContain(11);
    expect(r.cap).toBe(99);
    expect(r.incoming).toEqual({ 99: 1.5 });
    const rolled = resolvePlan({ ...plan, transfer: "roll" }, makeMoves(rec(detail())));
    expect(rolled.xi).toContain(11);
    expect(rolled.incoming).toEqual({});
  });

  it("toPlanId maps a buy back to the seller it replaced, so edits store pre-transfer ids", () => {
    const moves = makeMoves(rec(detail()));
    expect(toPlanId(99, moves)).toBe(11);
    expect(toPlanId(5, moves)).toBe(5);
  });

  it("treats make with nothing to make as undecided", () => {
    const r = resolvePlan({ ...seedPlan(SQUAD), transfer: "make" }, []);
    expect(r.xi).toEqual(seedPlan(SQUAD).xi);
  });
});

describe("buildPlayerLookup", () => {
  it("prefers the recommendation's record (plan-GW xpts) over the squad's", () => {
    const r = rec(detail());
    r.starting_xi = XI.map((p) => (p.player_id === 5 ? { ...p, xpts: 9 } : p));
    const lookup = buildPlayerLookup(SQUAD, r);
    expect(lookup[5].xpts).toBe(9);
    expect(lookup[12].pos).toBe("GKP");
  });

  it("synthesises the buy from the move when no step squad carries him", () => {
    const lookup = buildPlayerLookup(SQUAD, rec(detail()));
    expect(lookup[99]).toMatchObject({ web_name: "Solanke", team_short: "BOU", pos: "FWD" });
    // Seller's xPts plus the move's this-GW gain, flagged as an estimate.
    expect(lookup[99].xpts).toBeCloseTo(5.5);
  });

  it("takes the buy's real record from squad_with_transfers_steps when present", () => {
    const r = rec(detail());
    r.squad_with_transfers_steps = [
      { ...SQUAD, applied_count: 1, formation: [3, 4, 3], captain_player_id: 5, vice_player_id: 6, projected_points_with_captain: 61, starting_xi: [...XI.slice(0, 10), mkPlayer(99, "FWD", 6.2, { web_name: "Solanke", team_short: "BOU" })] },
    ];
    expect(buildPlayerLookup(SQUAD, r)[99].xpts).toBe(6.2);
  });

  it("runner-up buy uses its own xpts and pitch fixture when the backend sends them", () => {
    const d = detail();
    d.moves = [{ ...d.moves[0], buy: { ...d.moves[0].buy, xpts: 5.88, next_fixtures: "H-NFO(D3)", next_fixture: "NFO (H)" } }];
    const lookup = buildPlayerLookup(SQUAD, rec(d));
    expect(lookup[99].xpts).toBe(5.88);
    expect(lookup[99].next_fixtures).toBe("H-NFO(D3)");
  });

  it("falls back to seller + this_gw_gain and the copy label without the new fields", () => {
    const d = detail();
    d.moves = [{ ...d.moves[0], buy: { ...d.moves[0].buy, next_fixture: "NFO (H)" } }];
    const lookup = buildPlayerLookup(SQUAD, rec(d));
    expect(lookup[99].xpts).toBeCloseTo(5.5);
    expect(lookup[99].next_fixtures).toBe("NFO (H)");
  });
});

describe("projectPlan", () => {
  const lookup = buildPlayerLookup(SQUAD, undefined);
  const base = seedPlan(SQUAD);
  it("sums the XI and doubles the captain", () => {
    // XI sum = 4+9+22+15 = 50; captain 5 adds 7.
    expect(projectPlan(resolvePlan(base, []), lookup, base.chip)).toBe(57);
  });
  it("does not double a benched captain", () => {
    const benched = swapPlayers(base, 14, 5);
    // XI loses 7 gains 2 → 45; no captain bonus.
    expect(projectPlan(resolvePlan(benched, []), lookup, null)).toBe(45);
  });
  it("adds the bench for Bench Boost and the captain again for Triple Captain", () => {
    expect(projectPlan(resolvePlan(base, []), lookup, "bench_boost")).toBe(64);
    expect(projectPlan(resolvePlan(base, []), lookup, "triple_captain")).toBe(64);
  });
  it("adds the engine's Free Hit gain when known, and is null when a player's xPts is unknown", () => {
    expect(projectPlan(resolvePlan(base, []), lookup, "free_hit", 6.2)).toBeCloseTo(63.2);
    expect(projectPlan(resolvePlan(base, []), lookup, "free_hit")).toBe(57);
    const { 5: _drop, ...partial } = lookup;
    expect(projectPlan(resolvePlan(base, []), partial, null)).toBeNull();
  });
});

describe("countChanges / buildTodo", () => {
  const base = seedPlan(SQUAD);
  const names = buildPlayerLookup(SQUAD, rec(detail()));
  const moves = makeMoves(rec(detail()));
  it("counts nothing on a fresh plan, even after a roll decision", () => {
    expect(countChanges(base, base, moves)).toBe(0);
    expect(countChanges({ ...base, transfer: "roll", chip: "none" }, base, moves)).toBe(0);
  });
  it("counts the transfer, each armband, the lineup and a played chip", () => {
    const edited: GwPlan = { ...swapPlayers(base, 13, 11), transfer: "make", cap: 9, vice: 5, chip: "bench_boost" };
    expect(countChanges(edited, base, moves)).toBe(5);
    expect(countChanges({ ...base, transfer: "make" }, base, [])).toBe(0);
  });
  it("writes the FPL-app to-do list from the diff", () => {
    const edited: GwPlan = { ...moveBench(base, 2, -1), transfer: "make", cap: 9, chip: "triple_captain" };
    const todo = buildTodo(edited, base, moves, names);
    expect(todo).toEqual([
      "Transfer out P11, bring in Solanke (free).",
      "Set P9 as captain and P6 as vice.",
      "Set your bench to P13, P14, P15.",
      "Activate Triple Captain.",
    ]);
    expect(buildTodo(base, base, moves, names)).toEqual(["No changes needed. Your FPL team already matches this plan."]);
  });
  it("names the hit when the move costs one", () => {
    const hitMoves = makeMoves(rec(detail({ ft_before: 0, hit_cost: 4 })));
    const todo = buildTodo({ ...base, transfer: "make" }, base, hitMoves, names, 4);
    expect(todo[0]).toBe("Transfer out P11, bring in Solanke (−4 hit).");
  });
});

describe("storage", () => {
  it("keys by entry and GW and round-trips only well-formed plans", () => {
    expect(planStorageKey(588004, 29)).toBe("fpl_gw_plan:588004:29");
    const stored = { plan: seedPlan(SQUAD), base: seedPlan(SQUAD) };
    expect(parseStoredPlan(JSON.stringify(stored))).toEqual(stored);
    expect(parseStoredPlan("{}")).toBeNull();
    expect(parseStoredPlan("not json")).toBeNull();
    expect(parseStoredPlan(JSON.stringify({ plan: { xi: "x" }, base: stored.base }))).toBeNull();
    // updatedAt is optional (rows written before account sync had none) and kept when present.
    expect(parseStoredPlan(JSON.stringify({ ...stored, updatedAt: "2026-10-11T10:00:00.000Z" }))).toEqual({ ...stored, updatedAt: "2026-10-11T10:00:00.000Z" });
    expect(parseStoredPlan(JSON.stringify({ ...stored, updatedAt: 42 }))).toEqual(stored);
  });
});

describe("transferChoicePatch", () => {
  // Bench DEF 13 is sold for a DEF who projects 5 — above every starting DEF (3).
  const benchMove = [{ sell: { id: 13, name: "P13", team: "AAA", price: 4 }, buy: { id: 98, name: "P98", team: "BBB", price: 5 }, this_gw_gain: 2, horizon_gain: 3.3 }];
  const lookup = { ...buildPlayerLookup(SQUAD, undefined), 98: mkPlayer(98, "DEF", 5) };
  const seed = seedPlan(SQUAD);

  it("starts a benched seller's buy over the weakest same-position starter, and rolling swaps them back", () => {
    const made = { ...seed, ...transferChoicePatch(seed, "make", benchMove, lookup) };
    expect(made.promoted).toEqual({ seller: 13, starter: 2, buy: 98, rule: 2 });
    expect(resolvePlan(made, benchMove).xi).toContain(98);
    expect(resolvePlan(made, benchMove).bench).toContain(2);
    const rolled = { ...made, ...transferChoicePatch(made, "roll", benchMove, lookup) };
    expect(rolled.xi).toEqual(seed.xi);
    expect(rolled.bench).toEqual(seed.bench);
    expect(rolled.promoted).toBeNull();
  });

  it("starts the buy even when he projects below every starter: a transfer is bought to play", () => {
    const weak = { ...lookup, 98: mkPlayer(98, "DEF", 2) };
    const made = { ...seed, ...transferChoicePatch(seed, "make", benchMove, weak) };
    expect(made.promoted).toEqual({ seller: 13, starter: 2, buy: 98, rule: 2 });
    expect(resolvePlan(made, benchMove).xi).toContain(98);
  });

  it("leaves the lineup alone when the seller already starts", () => {
    const starterMove = makeMoves(rec(detail()));
    expect(transferChoicePatch(seed, "make", starterMove, lookup)).toMatchObject({ xi: seed.xi, promoted: null });
  });
  it("does not undo a promotion the user has since changed on the bench step", () => {
    const made = { ...seed, ...transferChoicePatch(seed, "make", benchMove, lookup) };
    const edited = swapPlayers(made, 2, 3); // user brings 2 back on for 3
    const rolled = transferChoicePatch(edited, "roll", benchMove, lookup);
    expect(rolled).toMatchObject({ xi: edited.xi, bench: edited.bench, promoted: null });
  });
});

describe("runner-up picks", () => {
  // Starter 11 → Solanke is ZN Pick's move; bench DEF 13 → 98 is a runner-up.
  const alt = { sell: { id: 13, name: "P13", team: "AAA", price: 4 }, buy: { id: 98, name: "P98", team: "BBB", price: 5 }, this_gw_gain: 1, horizon_gain: 1.5, clears_bar: false };
  const r = rec(detail({ runner_ups: [alt] }));
  const lookup = buildPlayerLookup(SQUAD, r);
  const seed = seedPlan(SQUAD);

  it("makeMoves applies the picked runner-up instead of the verdict's moves", () => {
    expect(makeMoves(r, { sell: 13, buy: 98 })).toEqual([alt]);
    expect(makeMoves(r, { sell: 13, buy: 4242 })).toEqual(makeMoves(r));
    expect(makeMoves(r, null)).toEqual(makeMoves(r));
  });

  it("buildPlayerLookup carries a record for every runner-up buy", () => {
    expect(lookup[98]).toMatchObject({ web_name: "P98", team_short: "BBB" });
  });

  it("switching between ZN Pick's move and a runner-up re-syncs the lineup", () => {
    const altPlan = { ...seed, ...transferPickPatch(seed, "make", { sell: 13, buy: 98 }, r, lookup) };
    expect(altPlan).toMatchObject({ transfer: "make", pick: { sell: 13, buy: 98 } });
    expect(resolvePlan(altPlan, makeMoves(r, altPlan.pick)).xi).toContain(98);
    const zn = { ...altPlan, ...transferPickPatch(altPlan, "make", null, r, lookup) };
    expect(zn.pick).toBeNull();
    expect(zn.xi).toEqual(seed.xi);
    expect(zn.bench).toEqual(seed.bench);
    expect(zn.promoted).toBeNull();
    const rolled = { ...altPlan, ...transferPickPatch(altPlan, "roll", { sell: 13, buy: 98 }, r, lookup) };
    expect(rolled).toMatchObject({ transfer: "roll", pick: null, xi: seed.xi });
  });

  it("flags a pick a rerun no longer lists, and charges a runner-up's hit only without an FT", () => {
    const altPlan = { ...seed, transfer: "make" as const, pick: { sell: 13, buy: 98 } };
    expect(pickIsStale(altPlan, r)).toBe(false);
    expect(pickIsStale(altPlan, rec(detail({ runner_ups: [] })))).toBe(true);
    expect(pickIsStale(altPlan, undefined)).toBe(false); // no answer yet is not a rerun
    expect(pickIsStale({ ...seed, transfer: "make" }, rec(detail({ runner_ups: [] })))).toBe(false);
    expect(planHitCost(altPlan, r)).toBe(0);
    expect(planHitCost(altPlan, rec(detail({ ft_before: 0, hit_cost: 4, runner_ups: [alt] })))).toBe(4);
  });

  it("round-trips the pick through storage", () => {
    const stored = { plan: { ...seed, transfer: "make" as const, pick: { sell: 13, buy: 98 } }, base: seed };
    expect(parseStoredPlan(JSON.stringify(stored))?.plan.pick).toEqual({ sell: 13, buy: 98 });
  });

});

describe("reconcilePromotion", () => {
  const benchMove = [{ sell: { id: 13, name: "P13", team: "AAA", price: 4 }, buy: { id: 98, name: "P98", team: "BBB", price: 5 }, this_gw_gain: 2, horizon_gain: 3.3 }];
  const otherMove = [{ sell: { id: 15, name: "P15", team: "AAA", price: 4 }, buy: { id: 97, name: "Wood", team: "NFO", price: 6 }, this_gw_gain: 1, horizon_gain: 2 }];
  const lookup = { ...buildPlayerLookup(SQUAD, undefined), 98: mkPlayer(98, "DEF", 5), 97: mkPlayer(97, "FWD", 9) };
  const seed = seedPlan(SQUAD);

  it("promotes a plan saved as make before promotions existed", () => {
    const patch = reconcilePromotion({ ...seed, transfer: "make" }, benchMove, lookup);
    expect(patch?.promoted).toEqual({ seller: 13, starter: 2, buy: 98, rule: 2 });
  });
  it("is a no-op once in step, and when not making", () => {
    const made = { ...seed, ...transferChoicePatch(seed, "make", benchMove, lookup) };
    expect(reconcilePromotion(made, benchMove, lookup)).toBeNull();
    expect(reconcilePromotion({ ...seed, transfer: "roll" }, benchMove, lookup)).toBeNull();
  });
  it("undoes a stale promotion and applies the new move's when a rerun changes the moves", () => {
    const made = { ...seed, ...transferChoicePatch(seed, "make", benchMove, lookup) };
    const next = { ...made, ...reconcilePromotion(made, otherMove, lookup) };
    expect(next.xi).toContain(2); // the DEF benched for P98 is back
    expect(next.promoted).toEqual({ seller: 15, starter: 11, buy: 97, rule: 2 });
    expect(next.transfer).toBe("make");
  });
});

describe("suggestedBench", () => {
  it("orders outfield subs by xPts and keeps the keeper first", () => {
    const xpts: Record<number, number> = { 12: 2, 13: 1, 14: 4, 15: 3 };
    expect(suggestedBench([12, 13, 14, 15], (id) => xpts[id])).toEqual([12, 14, 15, 13]);
  });
});

describe("formation-aware promotion (GW11 owner squad)", () => {
  // XI 3-5-2: Verbruggen; Van Hecke, De Cuyper, Calafiori; Schade, Rogers, Mbeumo,
  // Ødegaard, Palmer (V); Haaland (C), Barry. Bench: Kinsky, Shaw, Hume, Brobbey.
  const P = (id: number, pos: FplPosition, x: number) => mkPlayer(id, pos, x);
  const lookup = {
    1: P(1, "GKP", 6.5), 2: P(2, "DEF", 6.69), 3: P(3, "DEF", 5.88), 4: P(4, "DEF", 4.56),
    5: P(5, "MID", 2.68), 6: P(6, "MID", 4.45), 7: P(7, "MID", 3.99), 8: P(8, "MID", 4.48), 9: P(9, "MID", 4.12),
    10: P(10, "FWD", 5.66), 11: P(11, "FWD", 6.4),
    12: P(12, "GKP", 6.49), 13: P(13, "DEF", 0), 14: P(14, "DEF", 3.85), 15: P(15, "FWD", 1.78),
    79: P(79, "FWD", 5.88),
  };
  const SCHADE = 5, BARRY = 11, HAALAND = 10, BROBBEY = 15, EVANILSON = 79;
  const plan: GwPlan = {
    xi: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], bench: [12, 13, 14, 15],
    transfer: null, cap: HAALAND, vice: 9, chip: null, reviewed: {}, locked: false,
  };
  const move = [{ sell: { id: BROBBEY, name: "Brobbey", team: "AJA", price: 5.5 }, buy: { id: EVANILSON, name: "Evanilson", team: "BOU", price: 6.5 }, this_gw_gain: 4.1, horizon_gain: 0.2 }];

  it("a bench FWD buy displaces the weakest legal outfield starter, not the other FWD", () => {
    const made = { ...plan, ...transferChoicePatch(plan, "make", move, lookup) };
    expect(made.promoted).toMatchObject({ seller: BROBBEY, starter: SCHADE, buy: EVANILSON });
    expect(made.xi).toContain(BARRY);
    expect(made.xi).toContain(BROBBEY);
    expect(made.bench).toContain(SCHADE);
  });

  it("respects formation limits (DEF ≤ 5, MID ≥ 2)", () => {
    // 5-2-3: a DEF buy can't add a sixth defender or drop to one midfielder.
    const lk = { ...lookup, 20: P(20, "DEF", 3), 21: P(21, "DEF", 5), 22: P(22, "DEF", 5), 23: P(23, "DEF", 5), 24: P(24, "DEF", 5),
      25: P(25, "MID", 1), 26: P(26, "MID", 6), 27: P(27, "FWD", 6), 28: P(28, "FWD", 6), 29: P(29, "FWD", 6) };
    expect(promotionStarter([1, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29], "DEF", 27, lk)).toBe(20);
  });

  it("never displaces the captain", () => {
    const lk = { ...lookup, [HAALAND]: P(HAALAND, "FWD", 0.5) };
    expect(promotionStarter(plan.xi, "FWD", HAALAND, lk)).toBe(SCHADE);
  });

  it("IN pill equals the pitch gain: buy minus the displaced starter", () => {
    const made = { ...plan, ...transferChoicePatch(plan, "make", move, lookup) };
    expect(resolvePlan(made, move, lookup).incoming[EVANILSON]).toBeCloseTo(5.88 - 2.68);
  });

  it("starter seller: IN pill is buy minus seller", () => {
    const sellBarry = [{ ...move[0], sell: { ...move[0].sell, id: BARRY } }];
    const made = { ...plan, ...transferChoicePatch(plan, "make", sellBarry, lookup) };
    expect(made.promoted).toBeNull();
    expect(resolvePlan(made, sellBarry, lookup).incoming[EVANILSON]).toBeCloseTo(5.88 - 6.4);
  });

  it("without a lookup the pill keeps the engine's this_gw_gain", () => {
    const made = { ...plan, ...transferChoicePatch(plan, "make", move, lookup) };
    expect(resolvePlan(made, move).incoming[EVANILSON]).toBe(4.1);
  });

  it("reconcilePromotion migrates an old same-position promotion", () => {
    const old: GwPlan = { ...swapPlayers(plan, BROBBEY, BARRY), transfer: "make", promoted: { seller: BROBBEY, starter: BARRY, buy: EVANILSON } };
    const patch = reconcilePromotion(old, move, lookup);
    expect(patch?.promoted).toMatchObject({ seller: BROBBEY, starter: SCHADE, buy: EVANILSON });
    expect(patch?.xi).toContain(BARRY);
    expect(patch?.bench).toContain(SCHADE);
  });

  it("reconcilePromotion keeps a lineup the user edited since", () => {
    const old: GwPlan = { ...swapPlayers(plan, BROBBEY, BARRY), transfer: "make", promoted: { seller: BROBBEY, starter: BARRY, buy: EVANILSON } };
    const edited = swapPlayers(old, BARRY, 7); // user brings Barry back on for Mbeumo
    expect(reconcilePromotion(edited, move, lookup)).toBeNull();
  });

  it("reconcilePromotion leaves a new-rule promotion alone after the user starts someone weaker", () => {
    const made = { ...plan, transfer: "make" as const, ...transferChoicePatch(plan, "make", move, lookup) };
    const edited = swapPlayers(made, 13, 6); // user starts Shaw (0 xPts) over Rogers
    expect(reconcilePromotion(edited, move, lookup)).toBeNull();
  });

  it("the migration is one-shot: a migrated plan is never re-picked", () => {
    const old: GwPlan = { ...swapPlayers(plan, BROBBEY, BARRY), transfer: "make", promoted: { seller: BROBBEY, starter: BARRY, buy: EVANILSON } };
    const migrated = { ...old, ...reconcilePromotion(old, move, lookup) };
    const shifted = { ...lookup, 7: P(7, "MID", 1.0) }; // Mbeumo's xPts drop on a rerun
    expect(reconcilePromotion(migrated, move, shifted)).toBeNull();
  });

  it("no IN gain on a buy the user moved to the bench", () => {
    const made = { ...plan, ...transferChoicePatch(plan, "make", move, lookup) };
    const benched = swapPlayers(made, 13, BROBBEY); // Shaw on, Evanilson (seller slot) off
    expect(resolvePlan(benched, move, lookup).incoming[EVANILSON]).toBe(4.1);
  });

  it("with two moves, a bench seller's buy never benches the other move's buy", () => {
    // Sell starter Schade for a 7-pointer MID, and bench Brobbey for Evanilson.
    const both = [
      { sell: { id: SCHADE, name: "Schade", team: "BRE", price: 6 }, buy: { id: 80, name: "Saka", team: "ARS", price: 10 }, this_gw_gain: 4.3, horizon_gain: 6 },
      move[0],
    ];
    const lk = { ...lookup, 80: P(80, "MID", 7) };
    const made = { ...plan, ...transferChoicePatch(plan, "make", both, lk) };
    expect(made.xi).toContain(SCHADE); // Schade's slot holds Saka
    expect(made.promoted?.starter).toBe(7); // Mbeumo, the weakest shown starter
  });

  it("rolling after a FWD-for-MID promotion restores the original lineup", () => {
    const made = { ...plan, ...transferChoicePatch(plan, "make", move, lookup) };
    const rolled = { ...made, ...transferChoicePatch(made, "roll", move, lookup) };
    expect(rolled.xi).toEqual(plan.xi);
    expect(rolled.bench).toEqual(plan.bench);
  });
});


describe("wildcard draft as the plan's squad", () => {
  // Draft: ids 101-115 laid out like SQUAD (captain 105, vice 106).
  const shift = <T extends FplTeamRecommendationPlayer>(p: T): T => ({ ...p, player_id: p.player_id + 100, web_name: `W${p.player_id}` });
  const DRAFT: FplSquad = { entry_id: 1, event_id: 29, starting_xi: XI.map(shift), bench: BENCH.map(shift), captain_player_id: 105, vice_player_id: 106 };
  const base = seedPlan(SQUAD);

  it("adopts the draft's lineup and keeps its records", () => {
    const patch = adoptWildcardDraft(DRAFT)!;
    expect(patch.xi).toEqual(XI.map((p) => p.player_id + 100));
    expect(patch.bench).toEqual([112, 114, 113, 115]); // keeper first, then bench_order
    expect(patch).toMatchObject({ cap: 105, vice: 106, transfer: null, pick: null });
    expect(patch.wildcardSquad?.map((p) => p.player_id).sort((a, b) => a - b)).toEqual(Array.from({ length: 15 }, (_, i) => 101 + i));
  });
  it("refuses a partial draft", () => {
    expect(adoptWildcardDraft({ ...DRAFT, bench: DRAFT.bench.slice(0, 3) })).toBeNull();
  });
  it("a new draft is new; a lineup edit on the same 15 is not", () => {
    const plan = { ...base, ...adoptWildcardDraft(DRAFT)!, chip: "wildcard" as const };
    expect(isNewWildcardDraft(base, DRAFT)).toBe(true);
    expect(isNewWildcardDraft(swapPlayers(plan, 114, 105), DRAFT)).toBe(false);
  });
  it("dropping the wildcard puts the real squad back", () => {
    const plan = { ...base, ...adoptWildcardDraft(DRAFT)!, chip: "wildcard" as const };
    const back = applyPatch(plan, dropWildcardDraft(base));
    expect(back).toMatchObject({ xi: base.xi, bench: base.bench, cap: base.cap, vice: base.vice, wildcardSquad: null });
  });
  it("a saved plan shows the draft after a reload: lookup and squad view", () => {
    const plan = { ...base, ...adoptWildcardDraft(DRAFT)!, chip: "wildcard" as const };
    const saved = parseStoredPlan(JSON.stringify({ plan, base }))!.plan;
    expect(buildPlayerLookup(SQUAD, undefined, saved.wildcardSquad)[105]?.web_name).toBe("W5");
    const view = wildcardSquadView(saved, 1, 29)!;
    expect(view.starting_xi.map((p) => p.player_id)).toEqual(saved.xi);
    expect(view.bench.map((p) => p.bench_order)).toEqual([1, 2, 3, 4]);
    expect(view.captain_player_id).toBe(105);
    expect(wildcardSquadView({ ...saved, chip: null }, 1, 29)).toBeNull();
    expect(wildcardSquadView(base, 1, 29)).toBeNull();
  });
  it("after a reload with no recommendation, the pitch and the to-do list show the draft", () => {
    const plan = { ...base, ...adoptWildcardDraft(DRAFT)!, chip: "wildcard" as const };
    const saved = parseStoredPlan(JSON.stringify({ plan, base }))!.plan;
    const lookup = buildPlayerLookup(SQUAD, undefined, saved.wildcardSquad);
    const team = planToTeam(SQUAD, resolvePlan(saved, [], lookup), lookup);
    expect(team.starting_xi.map((p) => p.player_id)).toEqual(saved.xi);
    expect(team.starting_xi.find((p) => p.is_captain)?.player_id).toBe(105);
    const todo = buildTodo(saved, base, [], lookup);
    expect(todo[0]).toBe(
      "Wildcard: transfer out P1, P2, P3, P4, P5, P6, P7, P8, P9, P10, P11, P12, P14, P13, P15; bring in W1, W2, W3, W4, W5, W6, W7, W8, W9, W10, W11, W12, W14, W13, W15 (free).",
    );
    expect(todo).toContain("Activate Wildcard.");
  });
});

describe("armband after a sale", () => {
  // Captain 5 (MID, 7) is sold for DEF 97 (3); vice 6 (MID, 6) is the best left.
  const capSale = [{ sell: { id: 5, name: "P5", team: "AAA", price: 8 }, buy: { id: 97, name: "P97", team: "BBB", price: 5 }, this_gw_gain: 0.5, horizon_gain: 2.5 }];
  const lookup = { ...buildPlayerLookup(SQUAD, undefined), 97: mkPlayer(97, "DEF", 3) };
  const seed = seedPlan(SQUAD);

  it("does not hand the armband to the buy: it goes to the best starter left, the vice to the next", () => {
    const made = { ...seed, ...transferChoicePatch(seed, "make", capSale, lookup) };
    expect(made).toMatchObject({ cap: 6, vice: 9, armband: { cap: 6, vice: 9, prevCap: 5, prevVice: 6 } });
    expect(resolvePlan(made, capSale).cap).toBe(6);
    expect(resolvePlan(made, capSale).cap).not.toBe(97);
  });

  it("rolling gives the old captain his armband back", () => {
    const made = { ...seed, ...transferChoicePatch(seed, "make", capSale, lookup) };
    const rolled = { ...made, ...transferChoicePatch(made, "roll", capSale, lookup) };
    expect(rolled).toMatchObject({ cap: 5, vice: 6, armband: null });
  });

  it("keeps a captain the user picked after the sale when rolling", () => {
    const made = { ...seed, ...transferChoicePatch(seed, "make", capSale, lookup) };
    const picked = { ...made, cap: 9, vice: 6 };
    expect(transferChoicePatch(picked, "roll", capSale, lookup)).toMatchObject({ cap: 9, vice: 6, armband: null });
  });

  it("moves only the vice when the vice is sold", () => {
    const viceSale = [{ ...capSale[0], sell: { id: 6, name: "P6", team: "AAA", price: 6 } }];
    expect(moveArmband(seed, viceSale, lookup)).toMatchObject({ cap: 5, vice: 9 });
  });

  it("lets the buy win the armband when he projects best, and still records the sale", () => {
    const star = { ...lookup, 97: mkPlayer(97, "MID", 9) };
    expect(moveArmband(seed, capSale, star)).toMatchObject({ cap: 5, vice: 6, armband: { capSold: true, prevCap: 5 } });
    expect(resolvePlan({ ...seed, transfer: "make", cap: 5 }, capSale).cap).toBe(97);
  });

  it("follows a rerun that changes the moves", () => {
    const other = makeMoves(rec(detail())); // sells 11, not the captain
    const made = { ...seed, ...transferChoicePatch(seed, "make", capSale, lookup) };
    // The captain is no longer sold: the armband goes back and the record clears.
    expect(reconcileArmband(made, other, lookup)).toEqual({ cap: 5, vice: 6, armband: null });
    // Now a rerun sells him: the armband moves.
    const plain = { ...seed, transfer: "make" as const };
    expect(reconcileArmband(plain, capSale, lookup)).toMatchObject({ cap: 6, vice: 9, armband: { capSold: true } });
    // Same moves as the record: nothing to do.
    expect(reconcileArmband(made, capSale, lookup)).toBeNull();
    expect(reconcileArmband({ ...seed, transfer: "make" }, other, lookup)).toBeNull();
  });

  it("keeps the user's own pick of the buy: no move on the next reconcile", () => {
    const plain = { ...seed, transfer: "make" as const };
    const picked = { ...plain, ...armbandPick(plain, "cap", 5, capSale) }; // 5 = the buy's slot
    expect(picked.armband).toMatchObject({ capSold: false, viceSold: false, sells: [5] });
    expect(reconcileArmband(picked, capSale, lookup)).toBeNull();
    expect(armbandPick(seed, "cap", 9, [])).toEqual({ cap: 9, vice: 6 });
  });

  it("leaves the armband alone when neither is sold or nothing is projected", () => {
    expect(moveArmband(seed, makeMoves(rec(detail())), lookup)).toBeNull();
    expect(moveArmband(seed, capSale, {})).toBeNull();
  });
});

describe("wildcard transfers", () => {
  const base = seedPlan(SQUAD);
  const draft: GwPlan = { ...base, chip: "wildcard", xi: [...base.xi.slice(0, 10), 99], wildcardSquad: [mkPlayer(99, "FWD", 6)] };

  it("lists the draft's changes against the real squad", () => {
    expect(wildcardMoves(draft, base)).toEqual({ out: [base.xi[10]], in: [99] });
    expect(wildcardMoves({ ...draft, chip: "none" }, base)).toBeNull();
  });

  it("counts a wildcard draft as the transfers decision", () => {
    expect(transfersDecided(base)).toBe(false);
    expect(transfersDecided({ ...base, transfer: "roll" })).toBe(true);
    expect(transfersDecided(draft)).toBe(true);
    expect(transfersDecided({ ...draft, wildcardSquad: null })).toBe(false);
  });
});

import { znLineup, znLineupPatch } from "./gwPlan";

describe("znLineup (ZN Pick's eleven for the plan's fifteen)", () => {
  const seed = seedPlan(SQUAD);
  const base = buildPlayerLookup(SQUAD, undefined);
  const withX = (over: Record<number, number>) => {
    const out = { ...base };
    for (const [id, x] of Object.entries(over)) out[Number(id)] = { ...out[Number(id)], xpts: x };
    return out;
  };

  it("is null when the plan already starts the best eleven", () => {
    expect(znLineup(resolvePlan(seed, []), base)).toBeNull();
  });
  it("starts a better sub in his own position", () => {
    const zn = znLineup(resolvePlan(seed, []), withX({ 13: 4.5 }))!;
    expect(zn.starts).toEqual([13]);
    expect(zn.drops).toEqual([4]);
    expect(zn.gain).toBe(1.5);
    expect(zn.formation).toEqual([3, 4, 3]);
    expect(zn.bench[0]).toBe(12);
  });
  it("changes the formation when that projects more (3-4-3 → 3-5-2)", () => {
    const zn = znLineup(resolvePlan(seed, []), withX({ 14: 4.6, 11: 3.5 }))!;
    expect(zn.starts).toEqual([14]);
    expect(zn.drops).toEqual([11]);
    expect(zn.formation).toEqual([3, 5, 2]);
  });
  it("uses the engine's own eleven when it answered for these fifteen", () => {
    const engine = { ...rec(undefined), starting_xi: [...XI.filter((p) => p.player_id !== 4), mkPlayer(13, "DEF", 3.5)], bench: [] } as FplTeamRecommendation;
    engine.bench = [...BENCH.filter((p) => p.player_id !== 13), { ...mkPlayer(4, "DEF", 3), bench_order: 3 }];
    const zn = znLineup(resolvePlan(seed, []), withX({ 13: 3.5 }), engine)!;
    expect(zn.starts).toEqual([13]);
    expect(zn.drops).toEqual([4]);
  });
  it("the patch moves an armband left on the bench to the best starters", () => {
    const capOnFwd = { ...seed, cap: 11, vice: 5 };
    const lookup = withX({ 14: 4.6, 11: 3.5 });
    const zn = znLineup(resolvePlan(capOnFwd, []), lookup)!;
    const patch = znLineupPatch(capOnFwd, zn, [], lookup);
    expect(patch.xi).toContain(14);
    expect(patch.bench).toContain(11);
    expect(patch.cap).toBe(5);
    expect(patch.vice).toBe(6);
  });
  it("maps buys back to the sellers the plan stores", () => {
    const moves = detail().moves;
    const made = { ...seed, transfer: "make" as const };
    const lookup = { ...withX({ 13: 4.5 }), 99: mkPlayer(99, "FWD", 5.5) };
    const zn = znLineup(resolvePlan(made, moves), lookup)!;
    expect(zn.xi).toContain(99);
    const patch = znLineupPatch(made, zn, moves, lookup);
    expect(patch.xi).toContain(11);
    expect(patch.xi).not.toContain(99);
  });
});

describe("Planner moves (Use in my plan)", () => {
  const custom = {
    moves: [{ position: "FWD", sell: { id: 11, name: "P11", team: "AAA", price: 6 }, buy: { id: 77, name: "Wissa", team: "NEW", price: 6, xpts: 6.5 }, this_gw_gain: 2.5, horizon_gain: 5 }],
    hitCost: 0,
    horizonGws: 6,
  };

  it("are the moves 'make' applies, ahead of ZN Pick's and a picked runner-up, with or without a recommendation", () => {
    expect(makeMoves(rec(detail()), { sell: 3, buy: 4 }, custom)).toBe(custom.moves);
    expect(makeMoves(undefined, null, custom)).toBe(custom.moves);
    expect(makeMoves(rec(detail()), null, { ...custom, moves: [] })[0].buy.name).toBe("Solanke");
  });

  it("become the plan's transfer, and picking any card clears them", () => {
    const plan = seedPlan(SQUAD);
    const lookup = buildPlayerLookup(SQUAD, undefined, null, custom);
    expect(lookup[77]).toMatchObject({ web_name: "Wissa", pos: "FWD", team_short: "NEW", xpts: 6.5 });
    const made = { ...plan, ...customMovesPatch({ ...plan, pick: { sell: 3, buy: 4 } }, custom, lookup) };
    expect(made).toMatchObject({ transfer: "make", pick: null, custom });
    expect(resolvePlan(made, makeMoves(undefined, made.pick, made.custom), lookup).xi).toContain(77);
    expect(planHitCost({ ...made, custom: { ...custom, hitCost: 4 } }, rec(detail()))).toBe(4);
    const back = { ...made, ...transferPickPatch(made, "make", null, rec(detail()), lookup) };
    expect(back.custom).toBeNull();
    expect(makeMoves(rec(detail()), back.pick, back.custom)[0].buy.name).toBe("Solanke");
  });

  it("survive a save and reload", () => {
    const plan = { ...seedPlan(SQUAD), transfer: "make" as const, custom };
    const raw = JSON.stringify({ plan, base: seedPlan(SQUAD), updatedAt: "2026-12-04T22:00:00Z" });
    expect(parseStoredPlan(raw)?.plan.custom).toEqual(custom);
  });
});

import { fixtureOpponents, lineupClashes } from "./gwPlan";

describe("ZN Pick's lineup avoids own players facing each other", () => {
  const seed = seedPlan(SQUAD);
  // Defender 4 (BRE) faces forward 11 (MCI); bench defender 13 is 0.3 behind 4.
  const lookup = (p4: number) => {
    const out = { ...buildPlayerLookup(SQUAD, undefined) };
    out[4] = { ...out[4], xpts: p4, team_short: "BRE", next_fixtures: "H-MCI(D3)" };
    out[11] = { ...out[11], xpts: 4, team_short: "MCI", next_fixtures: "A-BRE(D3)" };
    out[13] = { ...out[13], xpts: 2.7, team_short: "NEW", next_fixtures: "H-ARS(D4)" };
    return out;
  };

  it("reads opponents from a single or double fixture label", () => {
    expect(fixtureOpponents("H-MCI(D3)")).toEqual(["MCI"]);
    expect(fixtureOpponents("H-MCI(D3), A-ARS(D4)")).toEqual(["MCI", "ARS"]);
    expect(fixtureOpponents(undefined)).toEqual([]);
  });
  it("finds the pair in an eleven", () => {
    expect(lineupClashes(seed.xi, lookup(3))).toEqual([{ defender: 4, attacker: 11 }]);
  });
  it("benches the clashing defender when the alternative is close (soft 0.75)", () => {
    const zn = znLineup(resolvePlan(seed, []), lookup(3))!;
    expect(zn.starts).toEqual([13]);
    expect(zn.drops).toEqual([4]);
    expect(zn.gain).toBe(-0.3);
    expect(zn.avoids).toEqual([{ defender: 4, attacker: 11 }]);
    expect(zn.clashes).toEqual([]);
  });
  it("still starts a clearly better player, and proposes nothing", () => {
    expect(znLineup(resolvePlan(seed, []), lookup(4))).toBeNull();
  });
});

import { lineupKey, znCaptainDefault, znLineupDefault } from "./gwPlan";

describe("ZN Pick chosen by default (Captain and Bench steps)", () => {
  const seed = seedPlan(SQUAD); // cap 5, vice 6

  it("captain: ZN Pick's pick goes in on an untouched step, and follows a goal change", () => {
    const first = { ...seed, ...znCaptainDefault(seed, 9, [])! };
    expect(first.cap).toBe(9);
    expect(first.zn?.cap).toBe(9);
    const again = { ...first, ...znCaptainDefault(first, 6, [])! };
    expect(again.cap).toBe(6);
    expect(znCaptainDefault(again, 6, [])).toBeNull();
  });
  it("captain: never overrides the user's own pick", () => {
    const first = { ...seed, ...znCaptainDefault(seed, 9, [])! };
    const mine = { ...first, cap: 10 };
    expect(znCaptainDefault(mine, 6, [])).toBeNull();
    expect(znCaptainDefault({ ...seed, reviewed: { captain: true } }, 9, [])).toBeNull();
    expect(znCaptainDefault({ ...seed, locked: true }, 9, [])).toBeNull();
    expect(znCaptainDefault(seed, 13, [])).toBeNull(); // benched: not a captain
  });
  it("lineup: ZN Pick's eleven and bench go in on an untouched step, then stay put", () => {
    const target = { xi: seed.xi.map((id) => (id === 4 ? 13 : id)), bench: [12, 4, 14, 15] };
    const applied = { ...seed, ...znLineupDefault(seed, target)! };
    expect(applied.xi).toContain(13);
    expect(applied.zn?.lineup).toBe(lineupKey(applied));
    expect(znLineupDefault(applied, null)).toBeNull();
  });
  it("lineup: a hand edit or a reviewed step is left alone", () => {
    const target = { bench: [12, 13, 14, 15] };
    const applied = { ...seed, ...znLineupDefault(seed, target)! };
    const edited = { ...applied, bench: [12, 15, 14, 13] };
    expect(znLineupDefault(edited, target)).toBeNull();
    expect(znLineupDefault({ ...seed, reviewed: { bench: true } }, target)).toBeNull();
  });
  it("lineup: records ZN Pick's lineup when the plan already has it", () => {
    expect(znLineupDefault(seed, null)).toEqual({ zn: { lineup: lineupKey(seed) } });
  });
});

import { madeMovesPatch, planMovesFor, usesMadeMoves } from "./gwPlan";

describe("made moves (a saved transfer survives a reload)", () => {
  const make: GwPlan = { ...seedPlan(SQUAD), transfer: "make" };
  const other = detail({
    moves: [{ sell: { id: 10, name: "P10", team: "AAA", price: 6 }, buy: { id: 77, name: "Isak", team: "NEW", price: 8 }, this_gw_gain: 1, horizon_gain: 3 }],
    hit_cost: 4,
  });

  it("records ZN Pick's moves and hit on an unsaved make plan, once", () => {
    const patch = madeMovesPatch(make, rec(detail()), null);
    expect(patch?.made?.moves.map((m) => m.buy.id)).toEqual([99]);
    expect(patch?.made?.hitCost).toBe(0);
    expect(madeMovesPatch({ ...make, ...patch }, rec(detail()), null)).toBeNull();
  });

  it("records nothing for roll, a saved plan, Planner moves or with no answer", () => {
    expect(madeMovesPatch({ ...make, transfer: "roll" }, rec(detail()), null)).toBeNull();
    expect(madeMovesPatch({ ...make, locked: true }, rec(detail()), null)).toBeNull();
    expect(madeMovesPatch(make, undefined, null)).toBeNull();
    const custom = { moves: detail().moves, hitCost: 0, horizonGws: 3 };
    expect(madeMovesPatch({ ...make, custom }, rec(detail()), null)).toBeNull();
  });

  it("uses the stored moves when ZN Pick hasn't answered (reload, tab switch)", () => {
    const saved = { ...make, made: { moves: detail().moves, hitCost: 0 } };
    expect(usesMadeMoves(saved, undefined)).toBe(true);
    expect(planMovesFor(saved, undefined, null).map((m) => m.buy.id)).toEqual([99]);
    const lookup = buildPlayerLookup(SQUAD, undefined, null, null, saved.made.moves);
    expect(lookup[99]?.web_name).toBe("Solanke");
    expect(resolvePlan(saved, planMovesFor(saved, undefined, null), lookup).xi).toContain(99);
  });

  it("a saved plan keeps its moves and hit over a fresh answer; an unsaved one follows ZN Pick", () => {
    const saved = { ...make, locked: true, made: { moves: detail().moves, hitCost: 0 } };
    expect(planMovesFor(saved, rec(other), null).map((m) => m.buy.id)).toEqual([99]);
    expect(planHitCost(saved, rec(other))).toBe(0);
    const open = { ...saved, locked: false };
    expect(planMovesFor(open, rec(other), null).map((m) => m.buy.id)).toEqual([77]);
    expect(planHitCost(open, rec(other))).toBe(4);
  });

  it("recording the moves doesn't reopen a saved plan", () => {
    expect(applyPatch({ ...make, locked: true }, { made: null }).locked).toBe(true);
  });
});
