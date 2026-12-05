import type { TeamRecommendationParams } from "./fplAssistantApi";

/**
 * One cache for ZN Pick's plain answer (no chip) per entry, GW, horizon and
 * the injured setting. The plan flow writes it after every run and reads it
 * when it has no answer of its own (a reload, or back from another tab); the
 * Fixture Planner reads and fills the same entry, so the two pages show one
 * answer instead of two slow calls that could disagree.
 */
export const ZN_PICK_STALE_MS = 10 * 60_000;
export const ZN_PICK_GC_MS = 30 * 60_000;

export const znPickKey = (entryId: number, gw: number | null | undefined, horizonGws: number, prioritizeInjured: boolean) =>
  ["zn-pick", entryId, gw ?? null, horizonGws, prioritizeInjured] as const;

/** The request the cache stands for: no chip, transfers on, nothing applied,
 *  no wildcard inputs. Anything else is a different answer. */
export function isPlainPick(p: TeamRecommendationParams): boolean {
  return (
    (p.chipStrategy ?? "none") === "none" &&
    p.includeTransfers !== false &&
    !p.applyTransferCount &&
    !p.pinnedIds?.length &&
    !p.excludedIds?.length
  );
}

/** The cache key for a request, or null when it isn't a plain pick. */
export function znPickKeyFor(p: TeamRecommendationParams) {
  return isPlainPick(p) ? znPickKey(p.entryId, p.eventId, p.horizonGws, p.prioritizeInjured !== false) : null;
}

/** The Parameters form's "Prioritise removing injured players" (default on). */
export function readPrioritizeInjured(): boolean {
  try {
    return localStorage.getItem("fpl_prioritize_injured") !== "false";
  } catch {
    return true;
  }
}
