/** ▲ / ▼ beside a gain or loss, so a reader who can't tell the teal from the
 *  orange still sees the direction (2026-12, colour-blind pass). Hidden from
 *  screen readers: the number's own +/− sign already says it. */
export function TrendArrow({ value, epsilon = 0.05 }: { value: number | null | undefined; epsilon?: number }) {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) < epsilon) return null;
  return (
    <span aria-hidden data-testid="trend-arrow" className="mr-0.5 align-[0.1em] text-[0.6em]">
      {value > 0 ? "▲" : "▼"}
    </span>
  );
}
