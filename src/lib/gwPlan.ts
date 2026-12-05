import {
  CHIP_LABELS,
  type ChipName,
  type FplPosition,
  type FplSquad,
  type FplTeamRecommendation,
  type FplTeamRecommendationPlayer,
  type FplTransferVerdictMove,
} from "./fplAssistantApi";

/**
 * The single client-side plan for one gameweek (v2 flow handoff §1). Every
 * step reads and writes this; nothing rebuilds the squad from the server.
 * Chips use the canonical vocabulary (never bb/fh/tc) — see CLAUDE.md.
 */
export type PlanStep = "squad" | "chip" | "transfers" | "captain" | "bench" | "confirm";
/** Chip first: a Wildcard / Free Hit replaces the squad and Triple Captain picks
 *  the captain, so the later steps work on what the chip leaves (user, 2026-11). */
export const PLAN_STEPS: PlanStep[] = ["squad", "chip", "transfers", "captain", "bench", "confirm"];
export const STEP_LABELS: Record<PlanStep, string> = {
  squad: "Squad",
  transfers: "Transfers",
  captain: "Captain",
  bench: "Bench",
  chip: "Chip",
  confirm: "Review",
};
export type PlanDecisionKey = Exclude<PlanStep, "squad" | "confirm">;
export const isPlanStep = (v: string | undefined): v is PlanStep => PLAN_STEPS.includes(v as PlanStep);

export type PlanChip = "none" | ChipName | null;

export interface GwPlan {
  /** 11 starters, as the user has them (not the optimiser's XI). */
  xi: number[];
  /** [GK, sub1, sub2, sub3]. */
  bench: number[];
  /** Ties to `verdict_detail`: "make" applies its moves, "roll" banks the FT. */
  transfer: "make" | "roll" | null;
  cap: number;
  vice: number;
  chip: PlanChip;
  reviewed: Partial<Record<PlanDecisionKey, true>>;
  /** "Saved". Any material edit clears it. */
  locked: boolean;
  /** Set when "make" started a benched seller's buy over the weakest legal
   *  starter (plan ids); "roll" / undecided swaps them back. Absent on older plans. */
  promoted?: { seller: number; starter: number; buy?: number; rule?: 2 } | null;
  /** A runner-up ("Also considered") the user chose over ZN Pick's move; "make"
   *  applies it instead of the verdict's moves. Null / absent = ZN Pick's move. */
  pick?: { sell: number; buy: number } | null;
  /** The user's own moves, brought over from the Fixture Planner's trial swaps
   *  ("Use in my plan"). While set, "make" applies these instead of ZN Pick's
   *  or a runner-up; `hitCost` is what they cost on the free transfers the
   *  Planner saw. Choosing any card on the Transfers step clears it. */
  custom?: CustomMoves | null;
  /** While the plan plays Wildcard: the draft's 15 records, so the saved plan can
   *  show the draft (names, fixtures, xPts) after a reload without rerunning ZN
   *  Pick. xi/bench/cap/vice hold the draft's lineup; `base` keeps the real squad. */
  wildcardSquad?: FplTeamRecommendationPlayer[] | null;
  /** How the armband was settled against the "make" moves selling `sells`:
   *  moved off a sold captain / vice (capSold / viceSold) to the best starter
   *  left, or the user's own pick of a buy (both false). Plan ids. Leaving
   *  "make" gives the old armband back if untouched. */
  armband?: Armband | null;
  /** ZN Pick's choices the plan took by itself (captain plan id, lineup key):
   *  they keep following ZN Pick until the user changes them. */
  zn?: { cap?: number; lineup?: string } | null;
  /** The moves "make" applied, as ZN Pick last gave them, and their hit. ZN
   *  Pick's answer isn't kept across a reload or a tab switch, so without this
   *  a saved transfer showed nothing until a rerun, and a rerun could change
   *  it. A saved (locked) plan keeps these over a fresh answer. */
  made?: { moves: FplTransferVerdictMove[]; hitCost: number } | null;
}

export interface CustomMoves {
  moves: FplTransferVerdictMove[];
  hitCost: number;
  /** GWs the moves' `horizon_gain` covers (the Planner's horizon). */
  horizonGws: number;
}

export interface Armband {
  sells: number[];
  capSold: boolean;
  viceSold: boolean;
  cap: number;
  vice: number;
  prevCap: number;
  prevVice: number;
}

export type PlanPatch = Partial<GwPlan> | ((plan: GwPlan) => Partial<GwPlan>);

const NON_MATERIAL: ReadonlySet<keyof GwPlan> = new Set(["reviewed", "locked", "made"]);

export function seedPlan(squad: FplSquad): GwPlan {
  const xi = squad.starting_xi.map((p) => p.player_id);
  // FPL keeps the reserve keeper in the first bench slot; some payloads order
  // him last, so pin him by position and sort only the outfield subs.
  const sorted = [...squad.bench].sort((a, b) => a.bench_order - b.bench_order);
  const bench = [...sorted.filter((p) => p.pos === "GKP"), ...sorted.filter((p) => p.pos !== "GKP")].map((p) => p.player_id);
  const all = [...squad.starting_xi, ...squad.bench];
  const cap = squad.captain_player_id ?? all.find((p) => p.is_captain)?.player_id ?? xi[0];
  const vice = squad.vice_player_id ?? all.find((p) => p.is_vice_captain)?.player_id ?? xi.find((id) => id !== cap) ?? xi[0];
  return { xi, bench, transfer: null, cap, vice, chip: null, reviewed: {}, locked: false };
}

/** Merge a patch; a material change (anything but reviewed/locked) reopens a saved plan. */
export function applyPatch(plan: GwPlan, patch: PlanPatch): GwPlan {
  const p = typeof patch === "function" ? patch(plan) : patch;
  const material = (Object.keys(p) as (keyof GwPlan)[]).some((k) => !NON_MATERIAL.has(k));
  const next = { ...plan, ...p };
  return material ? { ...next, locked: false } : next;
}

/** The plan still describes this squad (the user hasn't transferred in the FPL app since it was seeded). */
export function samePlayers(plan: GwPlan, squad: FplSquad): boolean {
  const a = [...plan.xi, ...plan.bench].sort((x, y) => x - y);
  const b = [...squad.starting_xi, ...squad.bench].map((p) => p.player_id).sort((x, y) => x - y);
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

// ---- lineup rules -----------------------------------------------------------

const MIN_BY_POS: Partial<Record<FplPosition, [number, string]>> = {
  DEF: [3, "You need at least 3 defenders."],
  MID: [2, "You need at least 2 midfielders."],
  FWD: [1, "You need at least 1 forward."],
};

/** Null when `benchId` may replace `starterId` in `xi`; otherwise the rule that stops it. */
export function swapCheck(xi: number[], benchId: number, starterId: number, posOf: (id: number) => FplPosition): string | null {
  const bp = posOf(benchId);
  const sp = posOf(starterId);
  if ((bp === "GKP") !== (sp === "GKP")) return "Goalkeepers can only swap with goalkeepers.";
  const counts: Partial<Record<FplPosition, number>> = {};
  for (const id of xi) {
    const pos = id === starterId ? bp : posOf(id);
    counts[pos] = (counts[pos] ?? 0) + 1;
  }
  for (const [pos, [min, msg]] of Object.entries(MIN_BY_POS) as [FplPosition, [number, string]][]) {
    if ((counts[pos] ?? 0) < min) return msg;
  }
  return null;
}

export function swapPlayers(plan: GwPlan, benchId: number, starterId: number): GwPlan {
  return {
    ...plan,
    xi: plan.xi.map((id) => (id === starterId ? benchId : id)),
    bench: plan.bench.map((id) => (id === benchId ? starterId : id)),
  };
}

/** Move the sub at `index` by `dir` (±1). The GK slot (0) is pinned, the ends stop. */
export function moveBench(plan: GwPlan, index: number, dir: -1 | 1): GwPlan {
  const to = index + dir;
  if (index <= 0 || to <= 0 || to >= plan.bench.length) return plan;
  const bench = [...plan.bench];
  [bench[index], bench[to]] = [bench[to], bench[index]];
  return { ...plan, bench };
}

// ---- transfers --------------------------------------------------------------

/** FPL's XI limits per outfield position (1 GKP is fixed). */
const XI_LIMITS: Record<Exclude<FplPosition, "GKP">, [number, number]> = { DEF: [3, 5], MID: [2, 5], FWD: [1, 3] };

/**
 * The starter a promoted buy replaces: the weakest (this-GW xPts) non-captain
 * starter whose removal, with a `buyPos` player added, leaves a legal XI. Any
 * outfield position qualifies — a FWD buy can push out a MID — so the user's
 * best starters stay on (user testing, GW11: Evanilson pushed out Barry, not
 * Schade). A GKP buy only replaces the GKP. Undefined when nothing fits.
 */
export function promotionStarter(
  xi: number[],
  buyPos: FplPosition,
  cap: number,
  lookup: PlayerLookup,
  /** Plan id → id on screen (a sold starter shows as his buy); ranks by the shown player. */
  shown: (id: number) => number = (id) => id,
): number | undefined {
  const posOf = (id: number) => lookup[id]?.pos;
  const xp = (id: number) => lookup[shown(id)]?.xpts ?? Infinity;
  const counts: Partial<Record<FplPosition, number>> = {};
  for (const id of xi) {
    const pos = posOf(id);
    if (pos) counts[pos] = (counts[pos] ?? 0) + 1;
  }
  const legal = (out: FplPosition) => {
    if (buyPos === "GKP" || out === "GKP") return buyPos === out;
    const after = { ...counts };
    after[out] = (after[out] ?? 0) - 1;
    after[buyPos] = (after[buyPos] ?? 0) + 1;
    return (Object.entries(XI_LIMITS) as [FplPosition, [number, number]][]).every(([pos, [lo, hi]]) => {
      const n = after[pos] ?? 0;
      return n >= lo && n <= hi;
    });
  };
  return xi
    .filter((id) => id !== cap && posOf(id) !== undefined && legal(posOf(id)!))
    .sort((a, b) => xp(a) - xp(b))[0];
}

/**
 * The plan patch for a transfer decision. A buy is meant to play, so "make"
 * starts a benched seller's buy over `promotionStarter` (weakest legal
 * non-captain starter, any outfield position); leaving "make" swaps that
 * pair back if the user hasn't moved them since.
 */
export function transferChoicePatch(
  plan: GwPlan,
  choice: GwPlan["transfer"],
  moves: FplTransferVerdictMove[],
  lookup: PlayerLookup,
): Partial<GwPlan> {
  let { xi, bench } = plan;
  let promoted = plan.promoted ?? null;
  if (promoted && choice !== "make") {
    if (xi.includes(promoted.seller) && bench.includes(promoted.starter)) {
      ({ xi, bench } = swapPlayers(plan, promoted.starter, promoted.seller));
    }
    promoted = null;
  }
  if (choice === "make" && !promoted) {
    const swap = new Map(moves.map((m) => [m.sell.id, m.buy.id]));
    const shown = (id: number) => swap.get(id) ?? id;
    for (const m of moves) {
      if (!bench.includes(m.sell.id) || bench[0] === m.sell.id) continue;
      // A transfer is bought to play (user testing, 2026-11): the buy starts
      // whatever this week's projection says, over the weakest same-position starter.
      const pos = lookup[m.buy.id]?.pos ?? (m.position as FplPosition | undefined) ?? lookup[m.sell.id]?.pos;
      if (!pos) continue;
      const weakest = promotionStarter(xi, pos, plan.cap, lookup, shown);
      if (weakest === undefined) continue;
      ({ xi, bench } = swapPlayers({ ...plan, xi, bench }, m.sell.id, weakest));
      promoted = { seller: m.sell.id, starter: weakest, buy: m.buy.id, rule: 2 };
      break;
    }
  }
  let { cap, vice } = plan;
  let armband = plan.armband ?? null;
  if (armband && choice !== "make") {
    // Untouched since the sale: the old captain is back in the squad, so is his armband.
    if (cap === armband.cap && vice === armband.vice) ({ prevCap: cap, prevVice: vice } = armband);
    armband = null;
  }
  if (choice === "make" && !armband) {
    const moved = moveArmband({ ...plan, xi, bench }, moves, lookup);
    if (moved) ({ cap, vice, armband } = moved);
  }
  return { transfer: choice, xi, bench, promoted, cap, vice, armband };
}

/**
 * A sold captain must not pass the armband to whoever replaces him (a defender
 * bought for a forward would inherit it): it goes to the best projected starter
 * after the moves, the vice to the next best. Null when neither is sold or the
 * starters have no projections.
 */
export function moveArmband(
  plan: GwPlan,
  moves: FplTransferVerdictMove[],
  lookup: PlayerLookup,
): { cap: number; vice: number; armband: Armband } | null {
  const sells = sellIds(moves);
  const capSold = sells.includes(plan.cap);
  const viceSold = sells.includes(plan.vice);
  if (!capSold && !viceSold) return null;
  const swap = new Map(moves.map((m) => [m.sell.id, m.buy.id]));
  const xp = (id: number) => lookup[swap.get(id) ?? id]?.xpts;
  const ranked = plan.xi.filter((id) => typeof xp(id) === "number").sort((a, b) => (xp(b) as number) - (xp(a) as number));
  if (ranked.length < 2) return null;
  // The seller's slot ranks on the buy's projection: the buy can win the armband.
  const cap = capSold ? ranked[0] : plan.cap;
  const vice = viceSold || plan.vice === cap ? ranked.find((id) => id !== cap)! : plan.vice;
  return { cap, vice, armband: { sells, capSold, viceSold, cap, vice, prevCap: plan.cap, prevVice: plan.vice } };
}

const sellIds = (moves: FplTransferVerdictMove[]) => moves.map((m) => m.sell.id).sort((a, b) => a - b);

/**
 * Keeps the armband in step when a rerun changes the "make" moves (a horizon
 * change, a stale pick): a record for other moves is undone if untouched, and
 * a newly sold captain / vice is moved. Null when nothing needs to change.
 */
export function reconcileArmband(plan: GwPlan, moves: FplTransferVerdictMove[], lookup: PlayerLookup): Partial<GwPlan> | null {
  if (plan.transfer !== "make" || moves.length === 0) return null;
  const sells = sellIds(moves);
  const a = plan.armband ?? null;
  if (a && a.sells.length === sells.length && a.sells.every((id, i) => id === sells[i])) return null;
  let { cap, vice } = plan;
  if (a && cap === a.cap && vice === a.vice) ({ prevCap: cap, prevVice: vice } = a);
  const moved = moveArmband({ ...plan, cap, vice }, moves, lookup);
  if (moved) return { cap: moved.cap, vice: moved.vice, armband: moved.armband };
  return a ? { cap, vice, armband: null } : null;
}

/** The Captain step's pick (plan id). Picking a buy while "make" is on records
 *  the armband as settled, so a rerun of the same moves doesn't move it again. */
export function armbandPick(plan: GwPlan, role: "cap" | "vice", pid: number, moves: FplTransferVerdictMove[]): Partial<GwPlan> {
  const next = role === "cap" ? { cap: pid, vice: plan.vice === pid ? plan.cap : plan.vice } : { vice: pid };
  const cap = next.cap ?? plan.cap;
  const vice = next.vice ?? plan.vice;
  const sells = sellIds(moves);
  if (plan.transfer !== "make" || plan.armband || (!sells.includes(cap) && !sells.includes(vice))) return next;
  return { ...next, armband: { sells, capSold: false, viceSold: false, cap, vice, prevCap: plan.cap, prevVice: plan.vice } };
}

/**
 * Keeps a "make" plan's promotion in step with the moves on screen: a rerun
 * (horizon change, new recommendation) may bring a different move, and a plan
 * saved before promotions existed has none. Null when nothing needs to change.
 */
export function reconcilePromotion(plan: GwPlan, moves: FplTransferVerdictMove[], lookup: PlayerLookup): Partial<GwPlan> | null {
  if (plan.transfer !== "make" || moves.length === 0) return null;
  const pr = plan.promoted;
  if (pr && moves.some((m) => m.sell.id === pr.seller && (pr.buy === undefined || m.buy.id === pr.buy))) {
    // Same move. A promotion made under the old same-position rule (no `rule`
    // tag) may have benched the wrong starter: re-pick it once, and only while
    // the user hasn't touched that pair. Tagged promotions are never re-picked,
    // so later lineup edits are the user's to keep.
    if (pr.rule === 2) return null;
    if (!plan.xi.includes(pr.seller) || !plan.bench.includes(pr.starter)) return null;
    const move = moves.find((m) => m.sell.id === pr.seller)!;
    const pos = lookup[move.buy.id]?.pos ?? (move.position as FplPosition | undefined) ?? lookup[pr.seller]?.pos;
    if (!pos) return null;
    const undone = swapPlayers(plan, pr.starter, pr.seller);
    const swap = new Map(moves.map((m) => [m.sell.id, m.buy.id]));
    const want = promotionStarter(undone.xi, pos, plan.cap, lookup, (id) => swap.get(id) ?? id);
    if (want === undefined || want === pr.starter) return null;
    const { xi, bench } = swapPlayers(undone, pr.seller, want);
    return { xi, bench, promoted: { ...pr, starter: want, rule: 2 } };
  }
  // A promotion the user already undid by hand (seller back on the bench) is theirs to keep.
  const base = pr ? { ...plan, ...transferChoicePatch(plan, null, moves, lookup), transfer: plan.transfer } : plan;
  const next = transferChoicePatch(base, "make", moves, lookup);
  const same =
    next.promoted?.seller === pr?.seller &&
    next.promoted?.starter === pr?.starter &&
    next.xi!.every((id, i) => id === plan.xi[i]) &&
    next.bench!.every((id, i) => id === plan.bench[i]);
  return same ? null : next;
}

/** Outfield subs ordered by this week's xPts (GK slot pinned): the bench order
 *  ZN Pick would set. Plan ids in, plan ids out; `xptsOf` reads the shown player. */
export function suggestedBench(bench: number[], xptsOf: (planId: number) => number | undefined): number[] {
  const [gk, ...subs] = bench;
  return [gk, ...[...subs].sort((a, b) => (xptsOf(b) ?? -Infinity) - (xptsOf(a) ?? -Infinity))];
}

/** The moves "Make the move" applies: the verdict's on spend, the rejected walk's
 *  on roll, or the one runner-up the user picked instead. */
export function makeMoves(
  rec: FplTeamRecommendation | undefined,
  pick?: GwPlan["pick"],
  custom?: GwPlan["custom"],
): FplTransferVerdictMove[] {
  // The user's own Planner moves need no recommendation at all.
  if (custom?.moves.length) return custom.moves;
  const d = rec?.transfer_plan_horizon?.verdict_detail;
  if (!d) return [];
  if (pick) {
    const alt = (d.runner_ups ?? []).find((m) => m.sell.id === pick.sell && m.buy.id === pick.buy);
    if (alt) return [alt];
  }
  return d.action === "roll" ? d.roll_alternative?.moves ?? [] : d.moves;
}

/** A "make" plan reads its stored moves: with no answer from ZN Pick to read
 *  (after a reload or a tab switch), or once saved, so a rerun never changes
 *  a saved transfer under the user. */
export function usesMadeMoves(plan: GwPlan, rec: FplTeamRecommendation | undefined): boolean {
  if (plan.transfer !== "make" || plan.custom?.moves.length || !plan.made?.moves.length) return false;
  return plan.locked || !rec?.transfer_plan_horizon?.verdict_detail;
}

/** The moves a plan's transfer decision applies: the Planner's own moves, the
 *  stored ones (usesMadeMoves), else ZN Pick's answer (or the chosen runner-up). */
export function planMovesFor(
  plan: GwPlan,
  rec: FplTeamRecommendation | undefined,
  pick: GwPlan["pick"],
): FplTransferVerdictMove[] {
  if (usesMadeMoves(plan, rec)) return plan.made!.moves;
  return makeMoves(rec, pick, plan.custom);
}

/** The `made` patch that records what an unsaved "make" plan applies now, or
 *  null when it is already recorded (or there is nothing to record). */
export function madeMovesPatch(
  plan: GwPlan,
  rec: FplTeamRecommendation | undefined,
  pick: GwPlan["pick"],
): Partial<GwPlan> | null {
  if (plan.transfer !== "make" || plan.locked || plan.custom?.moves.length) return null;
  if (!rec?.transfer_plan_horizon?.verdict_detail) return null;
  const moves = makeMoves(rec, pick);
  const hitCost = planHitCost({ ...plan, made: null }, rec);
  const made = moves.length ? { moves, hitCost } : null;
  return JSON.stringify(made) === JSON.stringify(plan.made ?? null) ? null : { made };
}

/** The plan's runner-up pick is gone from a fresh recommendation (a rerun ranked
 *  other moves): "make" would silently apply ZN Pick's move under a stale pick. */
export function pickIsStale(plan: GwPlan, rec: FplTeamRecommendation | undefined): boolean {
  const d = rec?.transfer_plan_horizon?.verdict_detail;
  if (!plan.pick || !d) return false;
  return !(d.runner_ups ?? []).some((m) => m.sell.id === plan.pick!.sell && m.buy.id === plan.pick!.buy);
}

/** The hit a "make" plan pays: the verdict's own, or −4 for a runner-up with no FT left. */
export function planHitCost(plan: GwPlan, rec: FplTeamRecommendation | undefined): number {
  if (plan.custom?.moves.length) return plan.custom.hitCost;
  if (usesMadeMoves(plan, rec)) return plan.made!.hitCost;
  const d = rec?.transfer_plan_horizon?.verdict_detail;
  if (!d) return 0;
  return plan.pick ? (d.ft_before === 0 ? 4 : 0) : d.hit_cost;
}

/**
 * The plan patch for picking a transfer card: ZN Pick's move, a runner-up
 * (`pick`), "roll" or undecided. Undoes the old move's promotion before
 * applying the new one, so switching between moves never strands a starter.
 */
export function transferPickPatch(
  plan: GwPlan,
  choice: GwPlan["transfer"],
  pick: GwPlan["pick"],
  rec: FplTeamRecommendation | undefined,
  lookup: PlayerLookup,
): Partial<GwPlan> {
  const cleared = { ...plan, ...transferChoicePatch(plan, null, [], lookup) };
  const nextPick = choice === "make" ? pick ?? null : null;
  return { ...transferChoicePatch(cleared, choice, makeMoves(rec, nextPick), lookup), pick: nextPick, custom: null };
}

/**
 * The plan patch for "Use in my plan" on the Fixture Planner: the user's own
 * moves become the plan's transfer ("make"), replacing ZN Pick's move or a
 * runner-up. Promotion and armband follow the same rules as any "make".
 */
export function customMovesPatch(plan: GwPlan, custom: CustomMoves, lookup: PlayerLookup): Partial<GwPlan> {
  const cleared = { ...plan, ...transferChoicePatch(plan, null, [], lookup) };
  return { ...transferChoicePatch(cleared, "make", custom.moves, lookup), pick: null, custom };
}

export interface ResolvedPlan {
  xi: number[];
  bench: number[];
  cap: number;
  vice: number;
  /** Incoming players → this-GW gain of the move that brought them in (the "IN" pill). */
  incoming: Record<number, number>;
}

/** The plan with its transfer decision applied: sell → buy everywhere. */
export function resolvePlan(plan: GwPlan, moves: FplTransferVerdictMove[], lookup?: PlayerLookup): ResolvedPlan {
  if (plan.transfer !== "make" || moves.length === 0) {
    return { xi: plan.xi, bench: plan.bench, cap: plan.cap, vice: plan.vice, incoming: {} };
  }
  const swap = new Map(moves.map((m) => [m.sell.id, m.buy.id]));
  const sub = (id: number) => swap.get(id) ?? id;
  const incoming: Record<number, number> = {};
  // The pill shows what the pitch gained: buy minus whoever he actually
  // replaced in the XI (the promoted starter, else the seller). Without a
  // lookup, or with a buy still on the bench, the engine's estimate stands.
  const x = (id: number) => lookup?.[id]?.xpts;
  for (const m of moves) {
    const pr = plan.promoted;
    const replaced = pr && pr.seller === m.sell.id && plan.xi.includes(pr.seller) && plan.bench.includes(pr.starter) ? pr.starter : plan.xi.includes(m.sell.id) ? m.sell.id : undefined;
    const buyX = x(m.buy.id);
    const outX = replaced !== undefined ? x(replaced) : undefined;
    incoming[m.buy.id] = typeof buyX === "number" && typeof outX === "number" ? buyX - outX : m.this_gw_gain;
  }
  return { xi: plan.xi.map(sub), bench: plan.bench.map(sub), cap: sub(plan.cap), vice: sub(plan.vice), incoming };
}

/** The id the plan stores for a player on screen: a buy maps back to the seller
 *  he replaced, so a later "roll" leaves the lineup edits intact. */
export const toPlanId = (id: number, moves: FplTransferVerdictMove[]) => moves.find((m) => m.buy.id === id)?.sell.id ?? id;

// ---- wildcard draft -----------------------------------------------------------

const idSet = (ids: number[]) => [...ids].sort((a, b) => a - b).join(",");

/** The patch that makes a wildcard draft (a recommendation run with the wildcard
 *  strategy) the plan's squad. Null when it isn't a full 15. */
export function adoptWildcardDraft(rec: FplSquad): Partial<GwPlan> | null {
  if ((rec.starting_xi?.length ?? 0) !== 11 || (rec.bench?.length ?? 0) !== 4) return null;
  const { xi, bench, cap, vice } = seedPlan(rec);
  return { xi, bench, cap, vice, transfer: null, promoted: null, pick: null, custom: null, armband: null, reviewed: {}, wildcardSquad: [...rec.starting_xi, ...rec.bench] };
}

/** The draft holds other players than the plan (a new draft, not a lineup edit). */
export function isNewWildcardDraft(plan: GwPlan, rec: FplSquad): boolean {
  const recIds = [...(rec.starting_xi ?? []), ...(rec.bench ?? [])].map((p) => p.player_id);
  return idSet(recIds) !== idSet([...plan.xi, ...plan.bench]);
}

/** Back to the real squad once the plan no longer plays Wildcard. */
export function dropWildcardDraft(base: GwPlan): Partial<GwPlan> {
  return { xi: base.xi, bench: base.bench, cap: base.cap, vice: base.vice, promoted: null, armband: null, reviewed: {}, wildcardSquad: null };
}

/** The saved wildcard squad as a squad payload (Fixtures planner), or null. */
/** The newer of two stored plans (this browser's and the account's). An
 *  untouched seed has no updatedAt and loses to anything with one. */
export function newerPlan(a: StoredPlan | null, b: StoredPlan | null): StoredPlan | null {
  if (!a) return b;
  if (!b) return a;
  return (b.updatedAt ?? "") > (a.updatedAt ?? "") ? b : a;
}

export function wildcardSquadView(plan: GwPlan | null | undefined, entryId: number, eventId: number): FplSquad | null {
  if (!plan || plan.chip !== "wildcard" || !plan.wildcardSquad?.length) return null;
  const byId = new Map(plan.wildcardSquad.map((p) => [p.player_id, p]));
  const xi = plan.xi.map((id) => byId.get(id));
  const bench = plan.bench.map((id) => byId.get(id));
  if (xi.some((p) => !p) || bench.some((p) => !p)) return null;
  return {
    entry_id: entryId,
    event_id: eventId,
    captain_player_id: plan.cap,
    vice_player_id: plan.vice,
    starting_xi: xi.map((p) => ({ ...(p as FplTeamRecommendationPlayer), is_captain: p!.player_id === plan.cap, is_vice_captain: p!.player_id === plan.vice })),
    bench: bench.map((p, i) => ({ ...(p as FplTeamRecommendationPlayer), bench_order: i + 1, is_captain: false, is_vice_captain: false })),
  };
}

// ---- player records ---------------------------------------------------------

export type PlayerLookup = Record<number, FplTeamRecommendationPlayer>;

/**
 * Every player the plan might show, by id. Recommendation records win (they
 * carry the plan GW's xPts; the squad's are for the GW on screen), then the
 * applied-step squads (real records for the buys), then a record synthesised
 * from the move itself for a buy no step squad carries — its xPts is the
 * seller's plus the move's this-GW gain, an estimate.
 */
export function buildPlayerLookup(
  squad: FplSquad | undefined,
  rec: FplTeamRecommendation | undefined,
  wildcardSquad?: FplTeamRecommendationPlayer[] | null,
  custom?: CustomMoves | null,
  made?: FplTransferVerdictMove[] | null,
): PlayerLookup {
  const out: PlayerLookup = {};
  const add = (players: FplTeamRecommendationPlayer[] | undefined | null) => {
    for (const p of players ?? []) out[p.player_id] = p;
  };
  add(squad?.starting_xi);
  add(squad?.bench);
  // A saved wildcard draft: its records stand in until a fresh run replaces them.
  add(wildcardSquad);
  add(rec?.starting_xi);
  add(rec?.bench);
  for (const step of rec?.squad_with_transfers_steps ?? []) {
    for (const p of [...step.starting_xi, ...step.bench]) if (!out[p.player_id]) out[p.player_id] = p;
  }
  if (rec?.squad_with_transfers) {
    for (const p of [...rec.squad_with_transfers.starting_xi, ...rec.squad_with_transfers.bench]) if (!out[p.player_id]) out[p.player_id] = p;
  }
  const d = rec?.transfer_plan_horizon?.verdict_detail;
  for (const m of [...(custom?.moves ?? []), ...(made ?? []), ...makeMoves(rec), ...(d?.runner_ups ?? [])]) {
    if (out[m.buy.id]) continue;
    const seller = out[m.sell.id];
    out[m.buy.id] = {
      player_id: m.buy.id,
      web_name: m.buy.name,
      pos: (m.position as FplPosition | undefined) ?? seller?.pos ?? "MID",
      team_short: m.buy.team,
      team_name: m.buy.team,
      is_captain: false,
      is_vice_captain: false,
      multiplier: 1,
      // The backend's own projection when it sends one; older payloads only
      // allow the estimate (seller's xPts plus the move's this-GW gain).
      xpts: typeof m.buy.xpts === "number" ? m.buy.xpts : (seller?.xpts ?? 0) + m.this_gw_gain,
      next_fixtures: m.buy.next_fixtures ?? m.buy.next_fixture,
    };
  }
  return out;
}

// ---- projection -------------------------------------------------------------

/**
 * Client-side projected points for the resolved plan: XI xPts plus the captain
 * again (only while he starts), plus the chip: Bench Boost adds the bench,
 * Triple Captain the captain once more, Free Hit the engine's gain when known.
 * Null when any starter has no xPts yet.
 */
export function projectPlan(r: ResolvedPlan, lookup: PlayerLookup, chip: PlanChip, freeHitGain?: number | null): number | null {
  let total = 0;
  for (const id of r.xi) {
    const x = lookup[id]?.xpts;
    if (typeof x !== "number" || !Number.isFinite(x)) return null;
    total += x;
  }
  const capIn = r.xi.includes(r.cap);
  const capX = lookup[r.cap]?.xpts ?? 0;
  if (capIn) total += capX;
  if (chip === "triple_captain" && capIn) total += capX;
  if (chip === "bench_boost") for (const id of r.bench) total += lookup[id]?.xpts ?? 0;
  if (chip === "free_hit" && typeof freeHitGain === "number") total += freeHitGain;
  return Math.round(total * 10) / 10;
}

// ---- diff against the no-change plan ----------------------------------------

const sameOrder = (a: number[], b: number[]) => a.length === b.length && a.every((id, i) => id === b[i]);

export const lineupChanged = (plan: GwPlan, base: GwPlan) => !sameOrder(plan.xi, base.xi) || !sameOrder(plan.bench, base.bench);

/** How many things the user would have to change in the FPL app — the navbar pill's number. */
export function countChanges(plan: GwPlan, base: GwPlan, moves: FplTransferVerdictMove[]): number {
  let n = 0;
  if (plan.transfer === "make" && moves.length > 0) n += 1;
  if (plan.cap !== base.cap) n += 1;
  if (plan.vice !== base.vice) n += 1;
  if (lineupChanged(plan, base)) n += 1;
  if (plan.chip && plan.chip !== "none") n += 1;
  return n;
}

/** The teal "do this in the FPL app" list on the saved review. */
/** The wildcard draft's changes against the real squad (plan ids = player ids). */
export function wildcardMoves(plan: GwPlan, base: GwPlan): { out: number[]; in: number[] } | null {
  if (plan.chip !== "wildcard" || !plan.wildcardSquad?.length) return null;
  const now = new Set([...plan.xi, ...plan.bench]);
  const had = new Set([...base.xi, ...base.bench]);
  return {
    out: [...base.xi, ...base.bench].filter((id) => !now.has(id)),
    in: [...plan.xi, ...plan.bench].filter((id) => !had.has(id)),
  };
}

/** Transfers are settled: a make/roll choice, or a Wildcard draft (its moves are free). */
export const transfersDecided = (plan: GwPlan) => plan.transfer !== null || (plan.chip === "wildcard" && Boolean(plan.wildcardSquad?.length));

export function buildTodo(plan: GwPlan, base: GwPlan, moves: FplTransferVerdictMove[], lookup: PlayerLookup, hitCost = 0): string[] {
  const name = (id: number) => lookup[id]?.web_name ?? `#${id}`;
  const todo: string[] = [];
  if (plan.transfer === "make" && moves.length > 0) {
    const cost = hitCost > 0 ? `−${hitCost} hit` : "free";
    for (const m of moves) todo.push(`Transfer out ${m.sell.name}, bring in ${m.buy.name} (${cost}).`);
  }
  const wc = wildcardMoves(plan, base);
  if (wc && wc.out.length > 0) todo.push(`Wildcard: transfer out ${wc.out.map(name).join(", ")}; bring in ${wc.in.map(name).join(", ")} (free).`);
  const r = resolvePlan(plan, moves);
  if (r.cap !== base.cap || r.vice !== base.vice) todo.push(`Set ${name(r.cap)} as captain and ${name(r.vice)} as vice.`);
  if (lineupChanged(plan, base)) todo.push(`Set your bench to ${r.bench.slice(1).map(name).join(", ")}.`);
  if (plan.chip && plan.chip !== "none") todo.push(`Activate ${CHIP_LABELS[plan.chip]}.`);
  if (todo.length === 0) todo.push("No changes needed. Your FPL team already matches this plan.");
  return todo;
}

// ---- storage ----------------------------------------------------------------

export const planStorageKey = (entryId: number, gw: number) => `fpl_gw_plan:${entryId}:${gw}`;

export interface StoredPlan {
  plan: GwPlan;
  base: GwPlan;
  /** ISO time of the last edit; absent on an untouched seed (so the account's
   *  copy always beats it) and on rows written before account sync existed. */
  updatedAt?: string;
}

const isIdList = (v: unknown, n?: number): v is number[] =>
  Array.isArray(v) && v.every((x) => typeof x === "number") && (n === undefined || v.length === n);

function isGwPlan(v: unknown): v is GwPlan {
  if (!v || typeof v !== "object") return false;
  const p = v as Record<string, unknown>;
  return (
    isIdList(p.xi) &&
    isIdList(p.bench) &&
    (p.transfer === "make" || p.transfer === "roll" || p.transfer === null) &&
    typeof p.cap === "number" &&
    typeof p.vice === "number" &&
    (p.chip === null || p.chip === "none" || (typeof p.chip === "string" && p.chip in CHIP_LABELS)) &&
    typeof p.reviewed === "object" &&
    p.reviewed !== null &&
    typeof p.locked === "boolean"
  );
}

export function parseStoredPlan(raw: string | null): StoredPlan | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { plan?: unknown; base?: unknown; updatedAt?: unknown };
    if (!isGwPlan(v?.plan) || !isGwPlan(v?.base)) return null;
    return typeof v.updatedAt === "string" ? { plan: v.plan, base: v.base, updatedAt: v.updatedAt } : { plan: v.plan, base: v.base };
  } catch {
    return null;
  }
}

// ---- ZN Pick's lineup ---------------------------------------------------------

export interface ZnLineup {
  /** Shown ids (buys as buys): ZN Pick's eleven and bench [GK, subs by xPts]. */
  xi: number[];
  bench: number[];
  formation: [number, number, number];
  /** Starters ZN Pick brings in / leaves out, against the plan's eleven. */
  starts: number[];
  drops: number[];
  /** This-GW xPts the eleven gains (before the captain). Can be below zero
   *  when the change exists to stop own players facing each other. */
  gain: number;
  /** Own GK/DEF ↔ attacker pairs that face each other in the plan's eleven
   *  but not in ZN Pick's, and the ones still left in ZN Pick's. */
  avoids: LineupClash[];
  clashes: LineupClash[];
}

// ---- head-to-head hedge ------------------------------------------------------

/** An own keeper/defender and an own attacker whose teams play each other this
 *  week: the attacker scoring costs the defender his clean sheet. */
export interface LineupClash {
  defender: number;
  attacker: number;
}

/** xPts one clash costs when ZN Pick chooses between elevens. Mirrors the
 *  backend's LINEUP_H2H_CONFLICT_PENALTY (soft: chosen by the owner 2026-12-05,
 *  a close alternative wins, a clearly better player still starts). */
export const LINEUP_CLASH_PENALTY = 0.75;

/** Opponent team shorts in a `next_fixtures` label ("H-MCI(D3)", or a double). */
export const fixtureOpponents = (label?: string | null): string[] =>
  typeof label === "string" ? [...label.matchAll(/\b[HA]-([A-Z]{2,4})/g)].map((m) => m[1]) : [];

const DEFENSIVE: FplPosition[] = ["GKP", "DEF"];

/** The own GK/DEF ↔ MID/FWD pairs in an eleven whose teams meet this week. */
export function lineupClashes(xi: number[], lookup: PlayerLookup): LineupClash[] {
  const out: LineupClash[] = [];
  const meets = (a: FplTeamRecommendationPlayer, b: FplTeamRecommendationPlayer) =>
    (!!b.team_short && fixtureOpponents(a.next_fixtures).includes(b.team_short)) ||
    (!!a.team_short && fixtureOpponents(b.next_fixtures).includes(a.team_short));
  for (const d of xi) {
    const dp = lookup[d];
    if (!dp || !DEFENSIVE.includes(dp.pos)) continue;
    for (const a of xi) {
      const ap = lookup[a];
      if (!ap || DEFENSIVE.includes(ap.pos)) continue;
      if (meets(dp, ap)) out.push({ defender: d, attacker: a });
    }
  }
  return out;
}

const combos = <T,>(items: T[], k: number): T[][] => {
  if (k === 0) return [[]];
  const out: T[][] = [];
  items.forEach((x, i) => {
    for (const rest of combos(items.slice(i + 1), k - 1)) out.push([x, ...rest]);
  });
  return out;
};

const FORMATIONS: [number, number, number][] = [[3, 4, 3], [3, 5, 2], [4, 3, 3], [4, 4, 2], [4, 5, 1], [5, 3, 2], [5, 4, 1]];

const sameSet = (a: number[], b: number[]) => a.length === b.length && idSet(a) === idSet(b);
const ELEVEN_MIN: Record<Exclude<FplPosition, "GKP">, number> = { DEF: 3, MID: 2, FWD: 1 };

/**
 * The eleven ZN Pick would start from the plan's fifteen. When the engine
 * answered for exactly these fifteen (its own squad or one of its transfer
 * steps), its eleven is used, so the plan and the pitch's ZN Pick view agree;
 * otherwise (a roll, a picked runner-up, a wildcard draft) the best legal
 * eleven by this week's xPts. Null when it matches the plan's eleven, gains
 * nothing, or any of the fifteen has no projection.
 */
export function znLineup(r: ResolvedPlan, lookup: PlayerLookup, rec?: FplTeamRecommendation): ZnLineup | null {
  const all = [...r.xi, ...r.bench];
  if (all.length !== 15 || all.some((id) => typeof lookup[id]?.xpts !== "number")) return null;
  const xp = (id: number) => lookup[id]!.xpts;
  const pos = (id: number) => lookup[id]!.pos;
  const byXpts = (a: number, b: number) => xp(b) - xp(a);

  let xi: number[] | undefined;
  const engineSquads = rec ? [rec, ...(rec.squad_with_transfers_steps ?? [])] : [];
  for (const s of engineSquads) {
    const ids = [...s.starting_xi, ...s.bench].map((p) => p.player_id);
    if (s.starting_xi.length === 11 && sameSet(ids, all)) {
      xi = s.starting_xi.map((p) => p.player_id);
      break;
    }
  }
  if (!xi) {
    // Squad caps (5 DEF, 5 MID, 3 FWD) equal the eleven's maximums, so the best
    // keeper, each position's minimum, then the best of the rest is optimal.
    const gks = all.filter((id) => pos(id) === "GKP").sort(byXpts);
    const out = all.filter((id) => pos(id) !== "GKP");
    if (gks.length < 1) return null;
    const picked: number[] = [gks[0]];
    for (const [p, n] of Object.entries(ELEVEN_MIN)) picked.push(...out.filter((id) => pos(id) === p).sort(byXpts).slice(0, n));
    picked.push(...out.filter((id) => !picked.includes(id)).sort(byXpts).slice(0, 11 - picked.length));
    if (picked.length !== 11) return null;
    xi = picked;
    // Head-to-head hedge: every legal eleven from the fifteen (≤ 600 per
    // formation), xPts less LINEUP_CLASH_PENALTY per clash. The plain pick
    // above stands unless a hedged eleven scores strictly better.
    const value = (ids: number[]) => ids.reduce((t, id) => t + xp(id), 0) - LINEUP_CLASH_PENALTY * lineupClashes(ids, lookup).length;
    if (lineupClashes(xi, lookup).length > 0) {
      let bestVal = value(xi);
      const of = (p: FplPosition) => all.filter((id) => pos(id) === p);
      for (const [d, m, f] of FORMATIONS) {
        const [ds, ms, fs] = [combos(of("DEF"), d), combos(of("MID"), m), combos(of("FWD"), f)];
        for (const g of gks) for (const a of ds) for (const b of ms) for (const c of fs) {
          const ids = [g, ...a, ...b, ...c];
          const v = value(ids);
          if (v > bestVal + 1e-9) {
            bestVal = v;
            xi = ids;
          }
        }
      }
    }
  }
  if (sameSet(xi, r.xi)) return null;
  const starts = xi.filter((id) => !r.xi.includes(id));
  const drops = r.xi.filter((id) => !xi!.includes(id));
  const sum = (ids: number[]) => ids.reduce((t, id) => t + xp(id), 0);
  const gain = Math.round((sum(starts) - sum(drops)) * 100) / 100;
  const clashes = lineupClashes(xi, lookup);
  const planClashes = lineupClashes(r.xi, lookup);
  const key = (c: LineupClash) => `${c.defender}-${c.attacker}`;
  const avoids = planClashes.filter((c) => !clashes.some((k) => key(k) === key(c)));
  // A change is worth proposing when it gains xPts, or gives up less than the
  // clashes it removes are worth.
  if (gain + LINEUP_CLASH_PENALTY * (planClashes.length - clashes.length) <= 1e-9) return null;
  const rest = all.filter((id) => !xi!.includes(id));
  const bench = [...rest.filter((id) => pos(id) === "GKP"), ...rest.filter((id) => pos(id) !== "GKP").sort(byXpts)];
  const count = (p: FplPosition) => xi.filter((id) => pos(id) === p).length;
  const order = [...xi].sort((a, b) => ["GKP", "DEF", "MID", "FWD"].indexOf(pos(a)) - ["GKP", "DEF", "MID", "FWD"].indexOf(pos(b)));
  return { xi: order, bench, formation: [count("DEF"), count("MID"), count("FWD")], starts, drops, gain, avoids, clashes };
}

/**
 * The plan patch for "Use ZN Pick's lineup" (shown ids mapped back to plan ids).
 * An armband left on the bench moves to the best starters, captain first.
 */
export function znLineupPatch(plan: GwPlan, zn: ZnLineup, moves: FplTransferVerdictMove[], lookup: PlayerLookup): Partial<GwPlan> {
  const swap = new Map(moves.map((m) => [m.sell.id, m.buy.id]));
  const shown = (pid: number) => (plan.transfer === "make" ? swap.get(pid) ?? pid : pid);
  const xi = zn.xi.map((id) => toPlanId(id, plan.transfer === "make" ? moves : []));
  const bench = zn.bench.map((id) => toPlanId(id, plan.transfer === "make" ? moves : []));
  const ranked = [...xi].sort((a, b) => (lookup[shown(b)]?.xpts ?? 0) - (lookup[shown(a)]?.xpts ?? 0));
  const cap = xi.includes(plan.cap) ? plan.cap : ranked[0];
  const vice = xi.includes(plan.vice) && plan.vice !== cap ? plan.vice : ranked.find((id) => id !== cap)!;
  return { xi, bench, cap, vice };
}

// ---- ZN Pick chosen by default --------------------------------------------------

/** Order-sensitive key of an eleven + bench (the eleven as a set, the bench in order). */
export const lineupKey = (p: { xi: number[]; bench: number[] }) => `${idSet(p.xi)}|${p.bench.join(",")}`;

/**
 * The Captain step's default: ZN Pick's captain (plan id). Applied while the
 * captain is still the plan's own untouched one (step not yet reviewed) or the
 * one ZN Pick set earlier (so a goal change follows); never over a captain the
 * user picked. Null when nothing changes.
 */
export function znCaptainDefault(plan: GwPlan, znCap: number | null, moves: FplTransferVerdictMove[]): Partial<GwPlan> | null {
  if (plan.locked || znCap === null || !plan.xi.includes(znCap)) return null;
  const auto = plan.zn?.cap;
  const follows = auto === undefined ? !plan.reviewed.captain : plan.cap === auto;
  if (!follows) return null;
  if (plan.cap === znCap) return auto === znCap ? null : { zn: { ...plan.zn, cap: znCap } };
  return { ...armbandPick(plan, "cap", znCap, moves), zn: { ...plan.zn, cap: znCap } };
}

/**
 * The Bench step's default: ZN Pick's eleven and bench order (`target`, plan
 * ids; null when the plan already has them). Applied while the lineup is
 * untouched (step not yet reviewed) or still the one ZN Pick set. A captain the
 * new eleven benches moves with it, and a ZN-set captain stays ZN-set.
 */
export function znLineupDefault(plan: GwPlan, target: Partial<GwPlan> | null): Partial<GwPlan> | null {
  if (plan.locked) return null;
  const auto = plan.zn?.lineup;
  const follows = auto === undefined ? !plan.reviewed.bench : lineupKey(plan) === auto;
  if (!follows) return null;
  if (!target?.xi && !target?.bench) {
    const key = lineupKey(plan);
    return auto === key ? null : { zn: { ...plan.zn, lineup: key } };
  }
  const next = { ...plan, ...target };
  const capFollows = plan.zn?.cap !== undefined && plan.zn.cap === plan.cap;
  return { ...target, zn: { ...plan.zn, lineup: lineupKey(next), ...(capFollows ? { cap: next.cap } : {}) } };
}
