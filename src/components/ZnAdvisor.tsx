import { Check, Circle, CircleDashed, Shuffle } from "lucide-react";
import { advisorSummary, type AdvisorRow, type AdvisorStatus } from "@/lib/znAdvisor";

/** Each status carries a word and its own icon, so colour is never the only signal. */
const STATUS: Record<AdvisorStatus, { icon: React.ElementType; className: string }> = {
  "in-plan": { icon: Check, className: "text-primary" },
  differs: { icon: Shuffle, className: "text-warning" },
  open: { icon: Circle, className: "text-muted-foreground" },
  waiting: { icon: CircleDashed, className: "text-muted-foreground" },
};

/** ZN Pick's three calls for the week, decision first, each against the plan and
 *  one tap from the step that decides it. The reason sits behind "Why". */
export function ZnAdvisor({
  rows,
  onOpenStep,
}: {
  rows: AdvisorRow[];
  onOpenStep?: (step: AdvisorRow["step"]) => void;
}) {
  return (
    <section className="rounded-xl border border-primary/30 bg-primary/[0.05] p-3" data-testid="zn-advisor" aria-label="ZN advisor">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-bold text-foreground">ZN Pick says</h3>
        <span className="text-[11px] text-muted-foreground" data-testid="zn-advisor-summary">{advisorSummary(rows)}</span>
      </div>
      <ul className="flex flex-col divide-y divide-border/60">
        {rows.map((r) => {
          const s = STATUS[r.status];
          const Icon = s.icon;
          return (
            <li key={r.key} className="py-2 first:pt-0 last:pb-0" data-testid={`zn-advisor-${r.key}`}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-muted-foreground">{r.label}</p>
                  <p className="text-sm font-bold leading-snug text-foreground">{r.advice}</p>
                  {r.detail && <p className="text-[11px] text-muted-foreground">{r.detail}</p>}
                  <p className={`mt-0.5 flex items-center gap-1 text-[11px] font-semibold ${s.className}`}>
                    <Icon className="h-3 w-3 shrink-0" aria-hidden />
                    <span>{r.statusText}</span>
                  </p>
                </div>
                {onOpenStep && (
                  <button
                    type="button"
                    onClick={() => onOpenStep(r.step)}
                    className="shrink-0 rounded-md border border-border px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-muted/40"
                    aria-label={`${r.status === "in-plan" ? "Review" : "Decide"} ${r.label.toLowerCase()} in the ${r.label} step`}
                  >
                    {r.status === "in-plan" ? "Review" : "Decide"} →
                  </button>
                )}
              </div>
              {r.why && (
                <details className="mt-1 text-[11px] text-muted-foreground">
                  <summary className="cursor-pointer select-none">Why</summary>
                  <p className="mt-1 leading-relaxed">{r.why}</p>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
