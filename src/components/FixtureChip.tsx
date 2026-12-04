import { difficultyWord } from "@/lib/plannerSwaps";

interface FixtureChipProps {
  /** Pre-formatted label (e.g. a backend `next_fixtures` string); used only
   *  when the parts below are missing. */
  label?: string;
  opponent?: string;
  isHome?: boolean;
  /** 1 (easiest) … 5 (hardest); untinted when absent. */
  difficulty?: number;
  /** Extra fixtures in the same GW ("+1" on a double). */
  extraCount?: number;
  /** Narrow cards (the pitch): the Easy/Medium/Hard word shows from `sm` up
   *  and stays in the tooltip and accessible name below it. */
  compact?: boolean;
  className?: string;
}

const TONE: Record<number, string> = {
  1: "bg-fdr-1/15 text-fdr-1",
  2: "bg-fdr-2/15 text-fdr-2",
  3: "bg-fdr-3/15 text-fdr-3",
  // Hard fixtures also get a ring, so they stand out without colour.
  4: "bg-fdr-4/15 text-fdr-4 ring-1 ring-inset ring-fdr-4/70",
  5: "bg-fdr-5/20 text-fdr-5 ring-1 ring-inset ring-fdr-5/80",
};

/** `BOU (H) Easy` pill tinted by difficulty — the one fixture label used on the
 *  pitch cards, the captain step and the planner grid. Colour is never the only
 *  signal: the difficulty is written as a word. */
export function FixtureChip({ label, opponent, isHome, difficulty, extraCount, compact = false, className = "" }: FixtureChipProps) {
  const fdr = typeof difficulty === "number" && Number.isFinite(difficulty) ? Math.round(difficulty) : undefined;
  const word = fdr === undefined ? undefined : difficultyWord(fdr);
  const venue = isHome === true ? " (H)" : isHome === false ? " (A)" : "";
  const base = opponent ? `${opponent}${venue}` : label ?? "";
  const meta = typeof extraCount === "number" && extraCount > 0 ? ` +${extraCount}` : "";
  const tone = fdr && TONE[fdr] ? TONE[fdr] : "bg-muted/60 text-muted-foreground";
  const full = `${base}${meta}${word ? ` ${word}` : ""}`;
  return (
    <span
      className={`inline-block max-w-full truncate rounded-full px-1 py-0.5 text-[10px] font-medium sm:px-1.5 ${tone} ${className}`}
      title={word ? `${full} fixture (difficulty ${fdr} of 5)` : undefined}
      aria-label={full}
    >
      {base}
      {meta}
      {word && <span className={compact ? "hidden sm:inline" : undefined}> {word}</span>}
    </span>
  );
}
