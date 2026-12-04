import type { FplOptimizedSquad, FplTeamRecommendation, FplTeamRecommendationPlayer } from "@/lib/fplAssistantApi";
import { parseFixtureLabel as parseSharedFixtureLabel } from "./fixtureLabel";

export type CaptainGoal = "safe" | "chase";

export interface CaptainFixture {
  opponent: string;
  isHome?: boolean;
  difficulty?: number;
}

export interface CaptainCandidate {
  id: number;
  name: string;
  team: string;
  xpts: number;
  doubled: number;
  /** Likely-range ends; `xpts_p10/p90` when sent, else the 80% band from the distribution. */
  p10?: number;
  p90?: number;
  pHaul?: number;
  eoTop10k?: number;
  /** Overall ownership (selected_by_percent); the fallback basis when EO is absent. */
  ownershipPct?: number;
  rankGainIfHaul?: number;
  /** True when the haul would move the rank by a lot (handoff: teal value). */
  bigGain: boolean;
  fixture?: CaptainFixture;
  suggested: boolean;
  /** v2 flow: the player sits on the plan's bench, so he can't wear the armband yet. */
  benched: boolean;
  pos?: string;
  /** A defender/keeper offered only because he clears the best attacker by the margin. */
  lowCeiling?: boolean;
  /** The squad's armband before any plan edit; always a card, shown first. */
  current?: boolean;
}

export interface CaptainLab {
  candidates: CaptainCandidate[];
  znPickId: number | null;
  captainId: number | null;
  viceId: number | null;
  headline: string;
  subcopy: string;
  /** False when no candidate carries ownership data — both goals then agree. */
  rankAware: boolean;
  /** Which ownership figure drove the picks and labels the tile. */
  ownershipBasis: "top10k" | "overall" | null;
  /** The GW the top-10k sample was taken in, when the backend says. */
  eoEventId: number | null;
  /** Backend total re-based on the chosen captain. */
  projected: number;
}

const CANDIDATES = 3;
/** xPts a defender or keeper must clear the best attacker by to be offered as captain. [untested] judgement call. */
export const DEF_CAPTAIN_MARGIN = 2.0;
const BIG_GAIN_RANKS = 20_000;
const round1 = (n: number) => Math.round(n * 10) / 10;

/** "+711k" / "−3k" — the Captain step's rank-swing figure. */
export const fmtRankSwing = (n: number) => `${n >= 0 ? "+" : "−"}${Math.round(Math.abs(n) / 1000)}k`;

/** The pitch's parser (`src/lib/fixtureLabel.ts`), narrowed to the captain card's shape. */
export function parseFixtureLabel(label?: string | null): CaptainFixture | undefined {
  const f = parseSharedFixtureLabel(label);
  return f ? { opponent: f.opponent, isHome: f.isHome, difficulty: f.difficulty } : undefined;
}

const num = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

function toCandidate(p: FplTeamRecommendationPlayer): CaptainCandidate {
  const dist = p.score_breakdown?.distribution;
  const rankGain = num(p.rank_gain_if_haul);
  return {
    id: p.player_id,
    name: p.web_name,
    team: p.team_short,
    xpts: p.xpts,
    doubled: round1(p.xpts * 2),
    p10: num(p.xpts_p10) ?? num(dist?.p80_low),
    p90: num(p.xpts_p90) ?? num(dist?.p80_high),
    pHaul: num(dist?.p_haul_10),
    eoTop10k: num(p.eo_top10k),
    ownershipPct: num(p.ownership_pct),
    rankGainIfHaul: rankGain,
    bigGain: typeof rankGain === "number" && rankGain >= BIG_GAIN_RANKS,
    fixture: parseFixtureLabel(p.next_fixtures ?? p.fixtures_horizon?.[0]?.fixtures),
    suggested: Boolean(p.is_captain_suggested),
    benched: false,
    pos: p.pos,
    lowCeiling: p.pos === "DEF" || p.pos === "GKP",
  };
}

export interface CaptainLabOptions {
  /** Candidate pool (the plan's 15); defaults to the recommendation's XI. */
  pool?: FplTeamRecommendationPlayer[];
  /** Ids on the plan's bench — shown dimmed, never the ZN Pick. */
  benchedIds?: Set<number>;
  /** The plan's vice; when given it replaces the best-remaining derivation. */
  viceId?: number | null;
  /** The squad's captain before any plan edit; always gets a card. */
  currentCaptainId?: number | null;
}

const best = <T,>(xs: T[], score: (x: T) => number | undefined): T | undefined => {
  let top: T | undefined;
  let topScore = -Infinity;
  for (const x of xs) {
    const s = score(x);
    if (typeof s === "number" && s > topScore) {
      topScore = s;
      top = x;
    }
  }
  return top;
};

/** Everything the Captain Lab renders, from one recommendation + the user's goal and pick. */
export function buildCaptainLab(rec: FplTeamRecommendation, goal: CaptainGoal, manualCaptainId: number | null, opts: CaptainLabOptions = {}): CaptainLab {
  const benchedIds = opts.benchedIds ?? new Set<number>();
  // Captaincy is about ceiling: a defender's or keeper's points hang on a clean
  // sheet, so his haul is capped well below an attacker's. He is offered only in
  // the rare week he out-projects the best attacker by DEF_CAPTAIN_MARGIN (user
  // testing, 2026-11). Squads with too few attackers fall back to the whole pool.
  const fullPool = [...(opts.pool ?? rec.starting_xi)].sort((a, b) => b.xpts - a.xpts);
  const isAttacker = (p: FplTeamRecommendationPlayer) => p.pos === "MID" || p.pos === "FWD";
  const attackers = fullPool.filter(isAttacker);
  const bestAttacker = attackers[0]?.xpts ?? -Infinity;
  const allowed = attackers.length >= CANDIDATES ? fullPool.filter((p) => isAttacker(p) || p.xpts >= bestAttacker + DEF_CAPTAIN_MARGIN) : fullPool;
  const candidates = allowed
    .slice(0, CANDIDATES)
    .map((p) => ({ ...toCandidate(p), benched: benchedIds.has(p.player_id) }));
  const currentId = opts.currentCaptainId ?? null;
  if (currentId !== null && !candidates.some((c) => c.id === currentId)) {
    const cur = (opts.pool ?? rec.starting_xi).find((p) => p.player_id === currentId);
    if (cur) candidates.push({ ...toCandidate(cur), benched: benchedIds.has(cur.player_id) });
  }
  for (const c of candidates) if (c.id === currentId) c.current = true;
  const eligible = candidates.filter((c) => !c.benched);

  const hasTop10k = candidates.some((c) => typeof c.eoTop10k === "number" || typeof c.rankGainIfHaul === "number");
  const hasOverall = candidates.some((c) => typeof c.ownershipPct === "number");
  const ownershipBasis: CaptainLab["ownershipBasis"] = hasTop10k ? "top10k" : hasOverall ? "overall" : null;
  const rankAware = ownershipBasis !== null;
  // The backend's total doubles its own suggested captain, who may sit outside
  // the top three (DGW logic server-side) — look across the whole XI for him.
  const suggestedPlayer =
    rec.starting_xi.find((p) => p.is_captain_suggested) ?? rec.starting_xi.find((p) => p.player_id === rec.captain_player_id);
  const suggested = eligible.find((c) => c.suggested) ?? eligible[0];
  const fallback = suggested ?? null;
  const own = (c: CaptainCandidate) => (ownershipBasis === "top10k" ? c.eoTop10k : c.ownershipPct);

  let zn: CaptainCandidate | undefined;
  if (ownershipBasis === "top10k") {
    // Rank swings and xPts ceilings are different units: compare swings only
    // among players that have one, and fall back to the ceiling only when none does.
    // Without any swing (EO sampled, no rank model yet) chase = the ceiling the
    // fewest top-10k rivals share; EO above 100% (captained by all) is clamped
    // so such a pick is worth nothing as a climb rather than going negative.
    const anySwing = eligible.some((c) => typeof c.rankGainIfHaul === "number");
    const climb = (c: CaptainCandidate) =>
      typeof c.p90 === "number" && typeof c.eoTop10k === "number" ? c.p90 * (1 - Math.min(c.eoTop10k, 100) / 100) : undefined;
    zn = goal === "safe" ? best(eligible, (c) => c.eoTop10k) : best(eligible, (c) => (anySwing ? c.rankGainIfHaul : climb(c)));
  } else if (ownershipBasis === "overall") {
    // No rank model: protect = ride the crowd; chase = the ceiling the fewest rivals share.
    zn =
      goal === "safe"
        ? best(eligible, (c) => c.ownershipPct)
        : best(eligible, (c) => (typeof c.p90 === "number" && typeof c.ownershipPct === "number" ? c.p90 * (1 - c.ownershipPct / 100) : undefined));
  }
  zn = zn ?? fallback ?? undefined;
  const znPickId = zn?.id ?? null;

  // The plan may captain someone outside the top three; honour any pool member.
  const manualInPool = manualCaptainId !== null ? (opts.pool ?? rec.starting_xi).find((p) => p.player_id === manualCaptainId) : undefined;
  const captain = candidates.find((c) => c.id === manualCaptainId) ?? (manualInPool ? toCandidate(manualInPool) : undefined) ?? zn;
  const captainId = captain?.id ?? null;
  const vice = best(candidates.filter((c) => c.id !== captainId), (c) => c.xpts);
  const viceId = opts.viceId !== undefined ? opts.viceId : vice?.id ?? null;

  const topXpts = candidates[0];
  let headline = "Pick your captain.";
  let subcopy = "Run ZN Pick to see the candidates.";
  if (zn) {
    const ownText = (c: CaptainCandidate) => {
      const v = own(c);
      if (typeof v !== "number") return null;
      return ownershipBasis === "top10k" ? `${Math.round(v)}% EO in the top 10k` : `${Math.round(v)}% owned overall`;
    };
    if (goal === "safe") {
      headline = `Protect your rank with ${zn.name}.`;
      const o = ownText(zn);
      subcopy = o
        ? `${zn.name} is the crowd's captain (${o}). Matching them limits your downside if he hauls.`
        : `${zn.name} is the highest projected captain. Without ownership data, the safe and chasing picks are the same.`;
    } else {
      headline = `Captain ${zn.name} to climb the ranks.`;
      const topOwn = topXpts ? ownText(topXpts) : null;
      const swings = typeof zn.rankGainIfHaul === "number" && (!topXpts || typeof topXpts.rankGainIfHaul === "number");
      if (topXpts && topXpts.id !== zn.id && swings) {
        // The tiles show real swings; copy must quote them, not claim the EO makes a haul worthless.
        subcopy = `${topXpts.name} projects higher, but his haul moves you about ${fmtRankSwing(topXpts.rankGainIfHaul!)}. ${zn.name}'s moves you ${fmtRankSwing(zn.rankGainIfHaul!)}, the biggest climb on offer.`;
      } else if (topXpts && topXpts.id !== zn.id && topOwn) {
        subcopy = `${topXpts.name} projects higher, but ${topOwn} means a haul gains you little on the field. ${zn.name} offers the best upside for the risk.`;
      } else if (swings) {
        subcopy = `${zn.name} is the biggest rank swing if he hauls (${fmtRankSwing(zn.rankGainIfHaul!)}), and the highest projected besides.`;
      } else if (rankAware) {
        subcopy = `${zn.name} is the biggest rank swing if he hauls, and the field's favourite besides.`;
      } else {
        subcopy = `${zn.name} is the highest projected captain. Without ownership data, the safe and chasing picks are the same.`;
      }
    }
  }

  // The backend's total assumes its own suggested captain doubled; swap in ours.
  const base = rec.projected_points_with_captain;
  const projected =
    captain && suggestedPlayer && captain.id !== suggestedPlayer.player_id
      ? round1(base - suggestedPlayer.xpts + captain.xpts)
      : base;

  const eoEventId = num((opts.pool ?? rec.starting_xi).find((p) => typeof p.eo_top10k_event_id === "number")?.eo_top10k_event_id) ?? null;
  // The current captain leads the row: the pick to beat (user testing, 2026-11).
  // Done last so the copy above still reads candidates in xPts order.
  const ordered = [...candidates.filter((c) => c.current), ...candidates.filter((c) => !c.current)];
  return { candidates: ordered, znPickId, captainId, viceId, headline, subcopy, rankAware, ownershipBasis, eoEventId, projected };
}

/**
 * The pitch's ZN Pick view with the Captain step's ZN Pick wearing the armband
 * (the engine's own suggestion is plain highest-xPts and ignores the Protect /
 * Chase goal), so the two never name different captains. The total is moved by
 * the captain's xPts difference. Unchanged when he doesn't start in that view.
 */
export function withZnCaptain(rec: FplTeamRecommendation, capId: number | null): FplTeamRecommendation {
  if (capId === null) return rec;
  const relabel = <T extends FplOptimizedSquad | FplTeamRecommendation>(team: T): T => {
    const starter = team.starting_xi.find((p) => p.player_id === capId);
    if (!starter) return team;
    const oldCapId =
      ("horizon_gws" in team ? team.starting_xi.find((p) => p.is_captain_suggested)?.player_id : undefined) ?? team.captain_player_id;
    if (oldCapId === capId) return team;
    const oldCap = team.starting_xi.find((p) => p.player_id === oldCapId);
    const viceId = team.vice_player_id === capId ? oldCapId : team.vice_player_id;
    const mark = <P extends FplTeamRecommendationPlayer>(p: P): P => ({
      ...p,
      is_captain_suggested: p.player_id === capId,
      is_vice_suggested: p.player_id === viceId,
      is_captain: p.player_id === capId,
      is_vice_captain: p.player_id === viceId,
      multiplier: p.player_id === capId ? 2 : p.multiplier === 0 ? 0 : 1,
    });
    return {
      ...team,
      captain_player_id: capId,
      vice_player_id: viceId,
      projected_points_with_captain: oldCap ? round1(team.projected_points_with_captain - oldCap.xpts + starter.xpts) : team.projected_points_with_captain,
      starting_xi: team.starting_xi.map(mark),
      bench: team.bench.map(mark),
    };
  };
  const out = relabel(rec);
  return rec.squad_with_transfers ? { ...out, squad_with_transfers: relabel(rec.squad_with_transfers) } : out;
}
