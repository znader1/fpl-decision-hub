import type {
  FixtureDifficultyResponse,
  FplPosition,
  FplSquad,
  FplTeamRecommendationPlayer,
  FplTransferVerdictMove,
  PoolPlayer,
} from "@/lib/fplAssistantApi";
import { bandToFdr, type PlannerRow } from "@/lib/fixturePlanner";

/** One trial transfer on the Fixture Planner: `outId` is always a player from
 *  the real squad, `inId` whoever replaces him now. Chains collapse (A→B then
 *  B→C is stored as A→C) and swapping back to A drops the entry. */
export interface PlannerSwap {
  outId: number;
  inId: number;
}

/** Max players from one club (FPL rule). */
export const MAX_PER_CLUB = 3;
/** Points per transfer beyond the free ones. */
export const HIT_POINTS = 4;

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Record a swap of the row currently showing `currentId` for `inId`. */
export function addSwap(swaps: PlannerSwap[], currentId: number, inId: number): PlannerSwap[] {
  const existing = swaps.find((s) => s.inId === currentId);
  if (existing) {
    if (existing.outId === inId) return swaps.filter((s) => s !== existing);
    return swaps.map((s) => (s === existing ? { outId: s.outId, inId } : s));
  }
  if (currentId === inId) return swaps;
  return [...swaps, { outId: currentId, inId }];
}

/** Undo the swap that brought `inId` in. */
export const removeSwap = (swaps: PlannerSwap[], inId: number): PlannerSwap[] => swaps.filter((s) => s.inId !== inId);

/** Drop swaps that no longer fit the squad (a player left it, or the pool lost one). */
export function validSwaps(swaps: PlannerSwap[], squadIds: Set<number>, poolById: Map<number, PoolPlayer>): PlannerSwap[] {
  const seenIn = new Set<number>();
  return swaps.filter((s) => {
    const ok = squadIds.has(s.outId) && !squadIds.has(s.inId) && poolById.has(s.inId) && !seenIn.has(s.inId);
    seenIn.add(s.inId);
    return ok;
  });
}

/** Sum of a pool player's xPts over the first `horizon` GWs; null when none known. */
export function poolTotal(p: PoolPlayer | undefined, gws: number[], horizon: number): number | null {
  if (!p) return null;
  const vals = gws
    .slice(0, horizon)
    .map((g) => p.xpts[String(g)])
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  return vals.length ? round1(vals.reduce((a, b) => a + b, 0)) : null;
}

/** The squad with every swap applied: the incoming player takes the outgoing
 *  one's slot (XI or bench, same bench order). He is never captain. */
export function squadWithSwaps(squad: FplSquad, swaps: PlannerSwap[], poolById: Map<number, PoolPlayer>): FplSquad {
  if (!swaps.length) return squad;
  const byOut = new Map(swaps.map((s) => [s.outId, s.inId]));
  const swap = <T extends FplTeamRecommendationPlayer>(p: T): T => {
    const inId = byOut.get(p.player_id);
    const inP = inId === undefined ? undefined : poolById.get(inId);
    if (!inP) return p;
    return {
      ...p,
      player_id: inP.player_id,
      web_name: inP.web_name,
      team_short: inP.team_short,
      team_name: inP.team_short,
      pos: inP.pos,
      is_captain: false,
      is_vice_captain: false,
      xpts: 0,
      next_fixtures: undefined,
      fixtures_horizon: undefined,
      score_breakdown: undefined,
      team: undefined,
      code: undefined,
      photo: undefined,
      photo_url: undefined,
      badge_url: undefined,
      alerts: undefined,
    };
  };
  const swappedOutCaptain = squad.captain_player_id !== undefined && byOut.has(squad.captain_player_id);
  return {
    ...squad,
    captain_player_id: swappedOutCaptain ? undefined : squad.captain_player_id,
    starting_xi: squad.starting_xi.map(swap),
    bench: squad.bench.map(swap),
  };
}

/** Planner rows for incoming players read their xPts from the pool (the squad's
 *  own come from the recommendation), and say who they replaced. */
export function overlaySwapRows(
  rows: PlannerRow[],
  swaps: PlannerSwap[],
  poolById: Map<number, PoolPlayer>,
  outNames: Map<number, string>,
): PlannerRow[] {
  if (!swaps.length) return rows;
  const byIn = new Map(swaps.map((s) => [s.inId, s.outId]));
  return rows.map((r) => {
    const outId = byIn.get(r.playerId);
    const p = outId === undefined ? undefined : poolById.get(r.playerId);
    if (outId === undefined || !p) return r;
    const cells = r.cells.map((c) => {
      const x = p.xpts[String(c.gw)];
      return { ...c, xpts: typeof x === "number" && Number.isFinite(x) ? x : undefined };
    });
    const visible = cells.filter((c) => c.inHorizon && typeof c.xpts === "number");
    const total = visible.length ? round1(visible.reduce((s, c) => s + (c.xpts as number), 0)) : null;
    return { ...r, isCaptain: false, cells, total, swappedFor: { id: outId, name: outNames.get(outId) ?? "" } };
  });
}

export type Difficulty = "Easy" | "Medium" | "Hard";
/** Words, not colour: FDR 1–2 Easy, 3 Medium, 4–5 Hard. */
export const difficultyWord = (fdr: number): Difficulty => (fdr <= 2 ? "Easy" : fdr >= 4 ? "Hard" : "Medium");

export interface FixtureWord {
  gw: number;
  /** "ARS (H) Easy", "No game", or "ARS (H) Easy + CHE (A) Hard" on a double. */
  text: string;
}

/** A team's next fixtures written out, one entry per GW. */
export function fixtureWords(ticker: FixtureDifficultyResponse | null | undefined, team: string, gws: number[]): FixtureWord[] {
  const row = ticker?.teams.find((t) => t.team_short === team);
  return gws.map((gw) => {
    const cell = row?.gws[String(gw)];
    if (!cell) return { gw, text: "—" };
    if (cell.blank || cell.opponents.length === 0) return { gw, text: "No game" };
    return {
      gw,
      text: cell.opponents
        .map((o) => `${o.opp_short} (${o.home ? "H" : "A"}) ${difficultyWord(bandToFdr(o.band, o.difficulty))}`)
        .join(" + "),
    };
  });
}

export type SwapBlock = "budget" | "club" | null;

export interface SwapCandidate {
  player: PoolPlayer;
  total: number | null;
  /** total − the outgoing player's total over the same GWs; null when either is unknown. */
  gain: number | null;
  blocked: SwapBlock;
}

export interface SwapCandidatesInput {
  /** The player in the row being swapped (as shown now, so possibly an earlier swap-in). */
  outPlayer: PoolPlayer;
  /** Ids in the squad as shown now (after swaps). */
  squadIds: Set<number>;
  /** Club of every player in the squad as shown now. */
  squadTeams: string[];
  pool: PoolPlayer[];
  /** Money left in the bank after the swaps already made, £m. Null = unknown (no budget check). */
  bankM: number | null;
  gws: number[];
  horizon: number;
  query?: string;
}

// Letters NFD can't split (Ødegaard, Bækkelund...) are mapped by hand.
const EXTRA_FOLD: Record<string, string> = { "\u00f8": "o", "\u00e6": "ae", "\u00e5": "a", "\u00df": "ss", "\u0142": "l", "\u0111": "d", "\u0131": "i" };
const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u00f8\u00e6\u00e5\u00df\u0142\u0111\u0131]/g, (ch) => EXTRA_FOLD[ch] ?? ch);

/** Same-position players not already in the squad, best projected first.
 *  Unaffordable ones and a fourth player from one club stay listed but blocked. */
export function swapCandidates({ outPlayer, squadIds, squadTeams, pool, bankM, gws, horizon, query }: SwapCandidatesInput): SwapCandidate[] {
  const outTotal = poolTotal(outPlayer, gws, horizon);
  const budget = bankM === null ? null : round1(bankM + outPlayer.price_m);
  const clubCount = new Map<string, number>();
  for (const t of squadTeams) clubCount.set(t, (clubCount.get(t) ?? 0) + 1);
  // The outgoing player's own club loses one when he leaves.
  clubCount.set(outPlayer.team_short, (clubCount.get(outPlayer.team_short) ?? 1) - 1);
  const q = query ? fold(query.trim()) : "";
  return pool
    .filter((p) => p.pos === outPlayer.pos && !squadIds.has(p.player_id))
    .filter((p) => !q || fold(p.web_name).includes(q) || fold(p.team_short).includes(q))
    .map((p) => {
      const total = poolTotal(p, gws, horizon);
      const gain = total !== null && outTotal !== null ? round1(total - outTotal) : null;
      let blocked: SwapBlock = null;
      if (budget !== null && p.price_m > budget + 1e-9) blocked = "budget";
      else if ((clubCount.get(p.team_short) ?? 0) >= MAX_PER_CLUB) blocked = "club";
      return { player: p, total, gain, blocked };
    })
    .sort((a, b) => (b.total ?? -Infinity) - (a.total ?? -Infinity));
}

export interface SwapSummary {
  count: number;
  /** Bank after every swap, £m; null when the bank is unknown. */
  bankAfterM: number | null;
  /** Null when free transfers are unknown. */
  freeTransfers: number | null;
  hits: number;
  hitCost: number;
  /** Σ(in − out) over the horizon, both sides from the pool; null if any side is unknown. */
  gain: number | null;
  net: number | null;
}

export function swapSummary(
  swaps: PlannerSwap[],
  poolById: Map<number, PoolPlayer>,
  bankM: number | null,
  freeTransfers: number | null,
  gws: number[],
  horizon: number,
): SwapSummary {
  let spend = 0;
  let gain: number | null = 0;
  for (const s of swaps) {
    const out = poolById.get(s.outId);
    const inn = poolById.get(s.inId);
    spend += (inn?.price_m ?? 0) - (out?.price_m ?? 0);
    const a = poolTotal(inn, gws, horizon);
    const b = poolTotal(out, gws, horizon);
    gain = gain === null || a === null || b === null ? null : gain + a - b;
  }
  const count = swaps.length;
  const hits = freeTransfers === null ? 0 : Math.max(0, count - freeTransfers);
  const hitCost = hits * HIT_POINTS;
  const g = gain === null ? null : round1(gain);
  return {
    count,
    bankAfterM: bankM === null ? null : round1(bankM - spend),
    freeTransfers,
    hits,
    hitCost,
    gain: g,
    net: g === null ? null : round1(g - hitCost),
  };
}

/** localStorage key for one entry's trial swaps on one planning GW (and squad view). */
export const swapStorageKey = (entryId: number, gw: number, view: "squad" | "wildcard") =>
  `fpl_planner_swaps:${entryId}:${gw}${view === "wildcard" ? ":wc" : ""}`;

export function parseStoredSwaps(raw: string | null): PlannerSwap[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter(
      (s): s is PlannerSwap =>
        !!s && typeof (s as PlannerSwap).outId === "number" && typeof (s as PlannerSwap).inId === "number",
    );
  } catch {
    return [];
  }
}

export const POSITION_WORD: Record<FplPosition, string> = { GKP: "goalkeeper", DEF: "defender", MID: "midfielder", FWD: "forward" };

const fixtureLabel = (ticker: FixtureDifficultyResponse | null | undefined, team: string, gw: number | undefined): string | undefined => {
  if (gw === undefined) return undefined;
  const cell = ticker?.teams.find((t) => t.team_short === team)?.gws[String(gw)];
  if (!cell || cell.blank || cell.opponents.length === 0) return undefined;
  // The pitch card's own format (see fixtureLabel.ts): "H-BOU(D2)", doubles joined.
  return cell.opponents.map((o) => `${o.home ? "H" : "A"}-${o.opp_short}(D${bandToFdr(o.band, o.difficulty)})`).join(" ");
};

/** The trial swaps as plan moves ("Use in my plan"): sell = the real squad
 *  player, buy = the pool player, gains player for player from the pool
 *  (this GW = the first column, horizon = the first `horizon` GWs). */
export function toCustomMoves(
  swaps: PlannerSwap[],
  poolById: Map<number, PoolPlayer>,
  ticker: FixtureDifficultyResponse | null | undefined,
  gws: number[],
  horizon: number,
  hitCost: number,
): { moves: FplTransferVerdictMove[]; hitCost: number; horizonGws: number } {
  const first = gws[0];
  const x = (p: PoolPlayer | undefined) => {
    const v = first === undefined ? undefined : p?.xpts[String(first)];
    return typeof v === "number" && Number.isFinite(v) ? v : undefined;
  };
  const moves: FplTransferVerdictMove[] = [];
  for (const s of swaps) {
    const out = poolById.get(s.outId);
    const inn = poolById.get(s.inId);
    if (!out || !inn) continue;
    const outX = x(out);
    const inX = x(inn);
    moves.push({
      position: inn.pos,
      sell: { id: out.player_id, name: out.web_name, team: out.team_short, price: out.price_m, xpts: outX, next_fixtures: fixtureLabel(ticker, out.team_short, first) },
      buy: { id: inn.player_id, name: inn.web_name, team: inn.team_short, price: inn.price_m, xpts: inX, next_fixtures: fixtureLabel(ticker, inn.team_short, first) },
      this_gw_gain: round1((inX ?? 0) - (outX ?? 0)),
      horizon_gain: round1((poolTotal(inn, gws, horizon) ?? 0) - (poolTotal(out, gws, horizon) ?? 0)),
    });
  }
  return { moves, hitCost, horizonGws: Math.min(horizon, gws.length) };
}
