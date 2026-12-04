import type { FplPlayerAlert } from "@/lib/fplAssistantApi";

const STATUS_WORD: Record<string, string> = { d: "Doubt", i: "Out", u: "Out", n: "Out", s: "Ban" };

/** The pitch card's corner badge as words (2026-12, colour-blind pass): the
 *  backend's availability alert ("Availability risk (d)." or "Chance of playing
 *  next round is 75%.") becomes "Doubt" / "Out" / "Ban" / "75%". Null when the
 *  player has no availability alert, so other alerts keep the plain count. */
export function availabilityBadge(alerts: FplPlayerAlert[] | undefined): string | null {
  const a = (alerts ?? []).find((x) => x.category === "availability" && typeof x.text === "string");
  if (!a?.text) return null;
  const pct = a.text.match(/(\d{1,3})%/);
  if (pct) return `${pct[1]}%`;
  const status = a.text.match(/\(([a-z])\)/i);
  if (status) return STATUS_WORD[status[1].toLowerCase()] ?? "Flag";
  return "Flag";
}
