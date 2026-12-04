import { ArrowLeftRight, Undo2 } from "lucide-react";
import { JerseyIcon } from "@/components/JerseyIcon";
import { FixtureChip } from "@/components/FixtureChip";
import { totalTone, type ColumnTag, type PlannerRow } from "@/lib/fixturePlanner";

interface FixturePlannerGridProps {
  rows: PlannerRow[];
  gws: number[];
  horizon: number;
  tags: Array<{ gw: number; tag: ColumnTag }>;
  /** Shows a "Swap" button on each row (trial transfers). */
  onSwap?: (row: PlannerRow) => void;
  /** Shows "Undo" on a swapped-in row. */
  onUndoSwap?: (row: PlannerRow) => void;
}

const TOTAL_TONE: Record<ReturnType<typeof totalTone>, string> = {
  hot: "text-primary",
  cold: "text-fdr-4",
  neutral: "text-foreground",
};

const CELL_BG: Record<number, string> = {
  1: "bg-fdr-1/[0.14]",
  2: "bg-fdr-2/[0.14]",
  3: "bg-fdr-3/[0.14]",
  4: "bg-fdr-4/[0.14]",
  5: "bg-fdr-5/[0.14]",
};

/** The 6-GW heatmap of all 15: one row per player, one tinted cell per GW with
 *  the fixture chip(s) over that GW's xPts, and the horizon total on the right. */
export function FixturePlannerGrid({ rows, gws, horizon, tags, onSwap, onUndoSwap }: FixturePlannerGridProps) {
  const tagByGw = new Map(tags.map((t) => [t.gw, t.tag]));
  return (
    <table data-testid="planner-grid" className="w-full border-separate [border-spacing:4px_0] text-sm" style={{ minWidth: (onSwap ? 220 : 170) + gws.length * 72 + 64 }}>
      <thead>
        <tr>
          <th scope="col" className={`${onSwap ? "w-[220px]" : "w-[170px]"} pb-1.5 text-left align-bottom text-[11px] font-semibold uppercase tracking-[.08em] text-muted-foreground`}>
            Player
          </th>
          {gws.map((gw, i) => {
            const tag = tagByGw.get(gw) ?? null;
            return (
              <th
                key={gw}
                scope="col"
                className={`pb-1.5 align-bottom text-center ${i < horizon ? "" : "opacity-35"}`}
              >
                <div className="flex h-[18px] items-center justify-center">
                  {tag && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold tracking-[.04em] text-white ${
                        tag === "DGW" ? "bg-accent" : "bg-fdr-4"
                      }`}
                    >
                      {tag}
                    </span>
                  )}
                </div>
                <span className="text-xs font-bold text-foreground">GW{gw}</span>
              </th>
            );
          })}
          <th scope="col" className="w-16 pb-1.5 pr-1 text-right align-bottom text-[11px] font-semibold uppercase tracking-[.08em] text-muted-foreground">
            xPts
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          // Average over the cells that actually have xPts: a 3-GW answer shown
          // as placeholder under a 6-GW horizon must not read as half the pace.
          const withXpts = r.cells.filter((c) => c.inHorizon && typeof c.xpts === "number").length || 1;
          const toneKey = totalTone(r.total === null ? null : r.total / withXpts);
          const tone = TOTAL_TONE[toneKey];
          return (
            <tr
              key={r.playerId}
              data-gap={r.gapBefore}
              className="group rounded-[10px] transition-colors hover:bg-muted/50"
            >
              <td className={`rounded-l-[10px] py-1 pl-1.5 pr-1 ${r.gapBefore ? (r.gapBefore === 14 ? "pt-[18px]" : "pt-3") : ""}`}>
                <div className="flex items-center gap-2">
                  <JerseyIcon team={r.team} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className={`truncate text-[13px] font-semibold ${r.isBench ? "text-muted-foreground" : "text-foreground"}`}>
                      {r.swappedFor && (
                        <span className="mr-1 rounded border border-primary/60 px-1 text-[11px] font-bold tracking-[.04em] text-primary">IN</span>
                      )}
                      {r.name}
                      {r.isCaptain ? " (C)" : ""}
                    </div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {r.isBench ? `Bench · ${r.pos}` : r.pos}
                      {r.swappedFor ? ` · for ${r.swappedFor.name}` : ""}
                    </div>
                  </div>
                  {(onSwap || (r.swappedFor && onUndoSwap)) && (
                    <div className="flex shrink-0 flex-col items-end gap-0.5">
                      {onSwap && (
                        <button
                          type="button"
                          onClick={() => onSwap(r)}
                          aria-label={`Swap ${r.name}`}
                          className="inline-flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
                        >
                          <ArrowLeftRight className="h-3 w-3" aria-hidden /> Swap
                        </button>
                      )}
                      {r.swappedFor && onUndoSwap && (
                        <button
                          type="button"
                          onClick={() => onUndoSwap(r)}
                          aria-label={`Undo: bring back ${r.swappedFor.name}`}
                          className="inline-flex items-center gap-1 px-1.5 text-[11px] font-semibold text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                        >
                          <Undo2 className="h-3 w-3" aria-hidden /> Undo
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </td>
              {r.cells.map((c) => {
                const fdr = c.fixtures[0]?.fdr;
                return (
                  <td key={c.gw} className={`py-1 ${r.gapBefore ? (r.gapBefore === 14 ? "pt-[18px]" : "pt-3") : ""}`}>
                    <div
                      data-testid="planner-cell"
                      className={`flex min-h-[46px] flex-col items-center justify-center gap-[3px] rounded-lg px-0.5 py-1.5 transition-opacity duration-200 ${
                        c.unknown ? "bg-muted/30" : c.blank ? "bg-fdr-4/[0.06]" : CELL_BG[fdr ?? 3]
                      } ${c.inHorizon ? "" : "opacity-30"}`}
                    >
                      {c.unknown ? (
                        <span className="text-[11px] text-muted-foreground" title="No fixture data for this team yet">—</span>
                      ) : c.blank ? (
                        <span className="text-[11px] font-bold tracking-[.06em] text-fdr-4">BLANK</span>
                      ) : (
                        <>
                          <span className="flex flex-wrap items-center justify-center gap-0.5">
                            {c.fixtures.map((f, i) => (
                              <FixtureChip key={i} opponent={f.opponent} isHome={f.isHome} difficulty={f.fdr} />
                            ))}
                          </span>
                          <span className="text-[11px] font-bold tabular-nums text-foreground">
                            {typeof c.xpts === "number" ? c.xpts.toFixed(1) : "—"}
                          </span>
                        </>
                      )}
                    </div>
                  </td>
                );
              })}
              <td
                data-testid="row-total"
                className={`rounded-r-[10px] py-1 pr-1 text-right text-[15px] font-black tabular-nums ${tone} ${
                  r.gapBefore ? (r.gapBefore === 14 ? "pt-[18px]" : "pt-3") : ""
                }`}
              >
                {r.total === null ? "—" : r.total.toFixed(1)}
                {/* Words, not colour alone: strong and weak totals say so. */}
                {r.total !== null && toneKey !== "neutral" && (
                  <span data-testid="total-tag" className="block text-[11px] font-semibold tracking-normal">
                    {toneKey === "hot" ? "▲ Top" : "▼ Weak"}
                  </span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
