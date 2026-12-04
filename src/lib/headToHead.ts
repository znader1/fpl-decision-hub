/* Pure view helpers for the League page's Head to head tab. The comparison
 * itself (groups, captains, edges) comes from the backend's /league/h2h; this
 * file only turns it into words. Colour is never the only signal (some users
 * are colour blind): every edge carries an arrow and "You"/"Them", every group
 * a symbol and a title. */

import type { HeadToHeadPlayer, HeadToHeadResponse } from "@/lib/fplAssistantApi";

export type H2HGroup = "same" | "mine" | "theirs";

/** The multiplier as a short tag: Bench / C / TC; plain XI says nothing. */
export const multTag = (m: number | null): string | null =>
  m == null ? null : m === 0 ? "Bench" : m === 2 ? "C" : m === 3 ? "TC" : null;

/** One line on the standings gap, from your point of view. */
export function gapLine(gap: number | null, opponentName: string): string | null {
  if (gap == null) return null;
  if (gap > 0) return `${opponentName} is ${gap} pts ahead of you.`;
  if (gap < 0) return `You're ${-gap} pts ahead of ${opponentName}.`;
  return `You're level with ${opponentName}.`;
}

export type EdgeView = { side: "you" | "them" | "even" | "none"; text: string };

/** "▲ You +4.0" / "▼ Them +2.5" / "= Even" / "—". */
export function edgeView(value: number | null, digits = 1): EdgeView {
  if (value == null) return { side: "none", text: "—" };
  const near = 0.5 * 10 ** -digits;
  if (Math.abs(value) < near) return { side: "even", text: "= Even" };
  const n = Math.abs(value).toFixed(digits);
  return value > 0 ? { side: "you", text: `▲ You +${n}` } : { side: "them", text: `▼ Them +${n}` };
}

/** The tag beside a player: in "Same" only when you use him differently. */
export function playerNote(p: HeadToHeadPlayer, group: H2HGroup): string | null {
  const mine = multTag(p.my_mult);
  const theirs = multTag(p.their_mult);
  if (group === "mine") return mine;
  if (group === "theirs") return theirs;
  if (p.my_mult !== p.their_mult) return `You ${mine ?? "XI"} · Them ${theirs ?? "XI"}`;
  return mine ? `Both ${mine}` : null;
}

export const sideName = (s: HeadToHeadResponse["opponent"]): string =>
  s.entry_name || s.player_name || `Entry #${s.entry_id}`;
