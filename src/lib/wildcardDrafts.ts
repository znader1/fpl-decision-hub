import type { DraftPitchPlayer } from "./draftPitch";
import { difficultyWord, type Difficulty } from "./plannerSwaps";
import type {
  FplSquad,
  FplTeamRecommendationPlayer,
  WildcardDraftPresetResult,
  WildcardPreset,
} from "./fplAssistantApi";

export type WildcardDraftPreset = WildcardDraftPresetResult;

export const WILDCARD_PRESET_STORAGE_KEY = "fpl_wildcard_preset";

export const ROLE_LABELS: Record<string, string> = {
  xi: "XI",
  pinned: "Pinned",
  gk2: "GK cover",
  def_cover: "DEF cover",
  dc_mid: "DC mid",
  free: "Free slot",
  enabler: "Enabler",
};

export const PRESET_BLURB: Record<WildcardPreset, string> = {
  aggressive: "Three premiums, cheapest playing bench, captaincy weighted up.",
  balanced: "Two premiums, a bench that plays: GK cover, DEF cover, a DC midfielder, one free slot.",
  gems: "At most one premium, six low-owned starters, trend weighted up.",
};

/** The backend labels a fixture "H-NFO(D3)" / "A-LIV(D4)" (older payloads:
 *  "BHA (H)"). The pitch card adds its own H/A prefix and (Dn) suffix, so the
 *  page must hand it the bare opponent. */
export function parseFixtureLabel(label: string): { opp: string; home: boolean; diff: number | null } | null {
  const raw = (label ?? "").trim();
  if (!raw) return null;
  const m = raw.match(/^([HA])-([A-Za-z0-9]+)(?:\(D(\d)\))?/);
  if (m) return { opp: m[2], home: m[1] === "H", diff: m[3] ? Number(m[3]) : null };
  const legacy = raw.match(/^([A-Za-z0-9]+)\s*\(([HA])\)/);
  if (legacy) return { opp: legacy[1], home: legacy[2] === "H", diff: null };
  return { opp: raw, home: false, diff: null };
}

export function toDraftPitchPlayers(squad: FplTeamRecommendationPlayer[]): DraftPitchPlayer[] {
  return squad.map((p) => {
    // Raw horizon xPts: the same unit as the tab header. The weighted figure
    // (future GWs discounted) is a scoring input, not a display number.
    const horizon = p.score_breakdown?.horizon_xpts ?? p.score_breakdown?.wildcard?.weighted_xpts ?? p.xpts ?? 0;
    const withPrice = p as FplTeamRecommendationPlayer & { price_m?: number };
    return {
      player_id: p.player_id,
      web_name: p.web_name,
      pos: p.pos,
      team_short: p.team_short,
      price_m: typeof withPrice.price_m === "number" ? withPrice.price_m : 0,
      xpts_horizon: typeof horizon === "number" ? horizon : 0,
      fixtures: (p.fixtures_horizon ?? []).flatMap((f) => {
        const parsed = parseFixtureLabel(f.fixtures);
        if (!parsed) return [];
        const diff = parsed.diff ?? (typeof f.diff_avg === "number" ? Math.round(f.diff_avg) : 3);
        return [{ gw: f.event_id, opp: parsed.opp, home: parsed.home, diff }];
      }),
    };
  });
}

/** One gameweek of a player's run, written out: "ARS (A) Hard", a double
 *  "COV (H) Easy + LEE (A) Medium", or "No game". Words, never colour alone. */
export interface FixtureRunCell {
  gw: number;
  text: string;
  /** The hardest fixture that week, Easy/Medium/Hard; null on a blank. */
  difficulty: Difficulty | null;
  xpts: number | null;
}

export function fixtureRun(p: FplTeamRecommendationPlayer): FixtureRunCell[] {
  return (p.fixtures_horizon ?? []).map((f) => {
    const xpts = typeof f.xpts === "number" ? Math.round(f.xpts * 10) / 10 : null;
    const labels = (f.fixtures ?? "").split("&").map((s) => s.trim()).filter(Boolean);
    if (labels.length === 0 || f.fixture_count === 0) return { gw: f.event_id, text: "No game", difficulty: null, xpts };
    let worst = 0;
    const parts = labels.map((l) => {
      const parsed = parseFixtureLabel(l);
      const fdr = parsed?.diff ?? (typeof f.diff_avg === "number" && f.diff_avg > 0 ? Math.round(f.diff_avg) : 3);
      worst = Math.max(worst, fdr);
      return parsed ? `${parsed.opp} (${parsed.home ? "H" : "A"}) ${difficultyWord(fdr)}` : l;
    });
    return { gw: f.event_id, text: parts.join(" + "), difficulty: difficultyWord(worst), xpts };
  });
}

export interface HardNowPick {
  player_id: number;
  web_name: string;
  /** "ARS (A)" — this week's hard fixture. */
  opponent: string;
  /** GWs after this one where the player has an Easy or Medium game. */
  laterGws: number[];
}

/** Starters whose first gameweek is Hard: the page says so in words, with
 *  the weeks they were picked for, so a pick like a Bournemouth defender
 *  away at Arsenal does not look like a mistake. */
export function hardNowPicks(preset: WildcardDraftPreset): HardNowPick[] {
  const xi = new Set(preset.xi_ids);
  return preset.squad.flatMap((p) => {
    if (!xi.has(p.player_id)) return [];
    const run = fixtureRun(p);
    if (run.length === 0 || run[0].difficulty !== "Hard") return [];
    const opponent = run[0].text.replace(/ Hard$/, "").split(" + ")[0];
    const laterGws = run.slice(1).filter((c) => c.difficulty === "Easy" || c.difficulty === "Medium").map((c) => c.gw);
    return [{ player_id: p.player_id, web_name: p.web_name, opponent, laterGws }];
  });
}

/** "GW16–19" for a run of consecutive weeks, "GW16, 18" otherwise. */
export function gwList(gws: number[]): string {
  if (gws.length === 0) return "";
  const consecutive = gws.every((g, i) => i === 0 || g === gws[i - 1] + 1);
  if (consecutive && gws.length > 1) return `GW${gws[0]}–${gws[gws.length - 1]}`;
  return `GW${gws.join(", ")}`;
}

/** XI ids present in every preset that built. */
export function coreFrom(presets: WildcardDraftPreset[]): number[] {
  const built = presets.filter((p) => p.ok && p.xi_ids.length > 0);
  if (built.length === 0) return [];
  let core = new Set(built[0].xi_ids);
  for (const p of built.slice(1)) core = new Set(p.xi_ids.filter((id) => core.has(id)));
  return [...core].sort((a, b) => a - b);
}

export interface PresetSummary {
  xi: number;
  bench: number;
  cost: number;
  budget: number;
  left: number;
  premiums: number;
  ownership: number | null;
  transfers: number | null;
  flags: number;
}

export function summary(preset: WildcardDraftPreset, budgetM: number): PresetSummary {
  return {
    xi: preset.xi_xpts_horizon ?? 0,
    bench: preset.bench_xpts_horizon ?? 0,
    cost: preset.squad_cost_m ?? 0,
    budget: budgetM,
    left: preset.remaining_budget_m ?? Math.max(0, Math.round((budgetM - (preset.squad_cost_m ?? 0)) * 10) / 10),
    premiums: preset.premiums ?? 0,
    ownership: preset.avg_ownership ?? null,
    transfers: preset.transfers_from_current ?? null,
    flags: preset.flags ?? 0,
  };
}

export const WILDCARD_PINS_STORAGE_KEY = "fpl_wildcard_pinned_ids";
export const WILDCARD_BANS_STORAGE_KEY = "fpl_wildcard_excluded_ids";

export interface WildcardHandoff {
  preset: WildcardPreset;
  pinnedIds: number[];
  excludedIds: number[];
  horizonGws: number | null;
  playEventId: number | null;
}

const readIdList = (key: string): number[] => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is number => Number.isInteger(v)) : [];
  } catch {
    return [];
  }
};

/** Everything the plan flow needs to rebuild the squad the user chose on
 *  the wildcard page: preset, pins, bans, horizon and the play GW. */
export function storeHandoff(h: {
  preset: WildcardPreset;
  pinnedIds: number[];
  excludedIds: number[];
  horizonGws: number;
  playEventId: number | null;
  /** The exact draft on screen: the plan adopts these 15 rather than rebuilding. */
  squad?: FplSquad | null;
}): void {
  try {
    localStorage.setItem(WILDCARD_PRESET_STORAGE_KEY, h.preset);
    localStorage.setItem(WILDCARD_PINS_STORAGE_KEY, JSON.stringify(h.pinnedIds));
    localStorage.setItem(WILDCARD_BANS_STORAGE_KEY, JSON.stringify(h.excludedIds));
    localStorage.setItem("fpl_chip_strategy", "wildcard");
    localStorage.setItem("fpl_horizon_gws", String(h.horizonGws));
    if (h.playEventId) localStorage.setItem("fpl_chip_play_event_id", String(h.playEventId));
    if (h.squad) localStorage.setItem(WILDCARD_HANDOFF_SQUAD_KEY, JSON.stringify(h.squad));
    else localStorage.removeItem(WILDCARD_HANDOFF_SQUAD_KEY);
    localStorage.setItem(WILDCARD_HANDOFF_PENDING_KEY, "1");
  } catch {
    /* no storage */
  }
}

/** Set by "Use this squad"; the plan reads it once to play the wildcard with that draft. */
export const WILDCARD_HANDOFF_PENDING_KEY = "fpl_wildcard_handoff_pending";

const WILDCARD_HANDOFF_SQUAD_KEY = "fpl_wildcard_handoff_squad";

const isHandoffSquad = (v: unknown): v is FplSquad => {
  const s = v as Partial<FplSquad> | null;
  return Boolean(s && Array.isArray(s.starting_xi) && Array.isArray(s.bench) && s.starting_xi.length === 11 && s.bench.length === 4);
};

/** Once per "Use this squad" click (clears as it reads): null when there is no
 *  pending hand-off, else the draft that was on screen (null if not stored). */
export function takeHandoffRequest(): { squad: FplSquad | null } | null {
  try {
    const pending = localStorage.getItem(WILDCARD_HANDOFF_PENDING_KEY) === "1";
    const raw = localStorage.getItem(WILDCARD_HANDOFF_SQUAD_KEY);
    localStorage.removeItem(WILDCARD_HANDOFF_PENDING_KEY);
    localStorage.removeItem(WILDCARD_HANDOFF_SQUAD_KEY);
    if (!pending) return null;
    let squad: unknown = null;
    try {
      squad = raw ? JSON.parse(raw) : null;
    } catch {
      squad = null;
    }
    return { squad: isHandoffSquad(squad) ? squad : null };
  } catch {
    return null;
  }
}

/** A preset from /wildcard/drafts as a squad payload: its XI in order, the
 *  rest on the bench keeper first. Null unless it is a full, consistent 15. */
export function presetToSquad(preset: WildcardDraftPreset, entryId: number, eventId: number): FplSquad | null {
  if (!preset.ok || preset.squad.length !== 15) return null;
  const byId = new Map(preset.squad.map((p) => [p.player_id, p]));
  const xi = preset.xi_ids.map((id) => byId.get(id));
  if (xi.length !== 11 || xi.some((p) => !p)) return null;
  const inXi = new Set(preset.xi_ids);
  const rest = preset.squad.filter((p) => !inXi.has(p.player_id));
  const bench = [...rest.filter((p) => p.pos === "GKP"), ...rest.filter((p) => p.pos !== "GKP")];
  const cap = preset.captain_id ?? null;
  const vice = preset.vice_id ?? null;
  return {
    entry_id: entryId,
    event_id: eventId,
    ...(cap !== null && { captain_player_id: cap }),
    ...(vice !== null && { vice_player_id: vice }),
    starting_xi: (xi as FplTeamRecommendationPlayer[]).map((p) => ({ ...p, is_captain: p.player_id === cap, is_vice_captain: p.player_id === vice })),
    bench: bench.map((p, i) => ({ ...p, bench_order: i + 1, is_captain: false, is_vice_captain: false })),
  };
}

export function readHandoff(): WildcardHandoff {
  let horizon: number | null = null;
  let play: number | null = null;
  try {
    const h = Number(localStorage.getItem("fpl_horizon_gws"));
    horizon = Number.isInteger(h) && h > 0 ? h : null;
    const p = Number(localStorage.getItem("fpl_chip_play_event_id"));
    play = Number.isInteger(p) && p > 0 ? p : null;
  } catch {
    /* no storage */
  }
  return {
    preset: readStoredPreset(),
    pinnedIds: readIdList(WILDCARD_PINS_STORAGE_KEY),
    excludedIds: readIdList(WILDCARD_BANS_STORAGE_KEY),
    horizonGws: horizon,
    playEventId: play,
  };
}

export function readStoredPreset(): WildcardPreset {
  try {
    const raw = localStorage.getItem(WILDCARD_PRESET_STORAGE_KEY);
    if (raw === "aggressive" || raw === "balanced" || raw === "gems") return raw;
  } catch {
    /* no storage */
  }
  return "balanced";
}

export function storePreset(preset: WildcardPreset): void {
  try {
    localStorage.setItem(WILDCARD_PRESET_STORAGE_KEY, preset);
  } catch {
    /* no storage */
  }
}
