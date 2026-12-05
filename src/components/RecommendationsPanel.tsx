import { useState } from "react";
import {
  ArrowRightLeft,
  Sparkles,
  TrendingUp,
  CalendarClock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TransferPlanner } from "./TransferPlanner";
import { DecisionCard, fmtGain, gwRange } from "./DecisionCard";
import { JerseyIcon } from "./JerseyIcon";
import { ZnAdvisor } from "./ZnAdvisor";
import type { AdvisorRow } from "@/lib/znAdvisor";
import { ChipRoadmapPanel } from "./ChipRoadmapPanel";
import { CHIP_LABELS, type ChipName, type ChipPlanResponse, type FplSquad, type FplTeamRecommendation, type FplTransferMove, type FplTransferPlanHorizon } from "@/lib/fplAssistantApi";

interface RecommendationsPanelProps {
  squad?: FplSquad;
  recommendation?: FplTeamRecommendation;
  isRecommending?: boolean;
  horizonGws?: number;
  appliedTransferCount?: number;
  isApplyingTransfer?: boolean;
  onResetAppliedTransfers?: () => void;
  onApplyTransferAtIndex?: (index: number) => void;
  chipPlan?: ChipPlanResponse | null;
  isChipPlanLoading?: boolean;
  isChipPlanError?: boolean;
  /** The user's GW plan, when there is one: the Summary shows it instead of the
   *  engine's own lineup, so it agrees with the plan rail and the pitch. */
  planSummary?: PlanSummary | null;
  /** When set, the Transfers and Chips tabs explain and link to the plan step
   *  instead of deciding here: the plan flow is the one place to decide
   *  (2026-12 simplification). */
  onOpenStep?: (step: "transfers" | "captain" | "chip") => void;
  /** ZN Pick's three calls against the plan (buildZnAdvisor): the "ZN Pick says"
   *  card that leads This week. Built from the same answer as the plan steps. */
  advisor?: AdvisorRow[] | null;
}

export interface PlanSummary {
  projected: number | null;
  /** vs. the squad with no changes. */
  delta?: number;
  captain: { name: string; team: string; xpts?: number };
  vice: { name: string; team: string };
  chip: string | null;
  formation: number[];
}

type Tab = "summary" | "transfers" | "chips";

/* ── helpers ──────────────────────────────────────────────────────────────── */
const findPlayer = (team: FplSquad, id: number) =>
  team.starting_xi.find((p) => p.player_id === id) ??
  team.bench.find((p) => p.player_id === id);

const findName = (rec: FplTeamRecommendation, id: number) =>
  findPlayer(rec, id)?.web_name ?? String(id);

const fmt1 = (v?: number) => {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  return (Math.round(v * 10) / 10).toString();
};

const fmtDelta = (v?: number) => {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const rounded = Math.round(v * 10) / 10;
  return `${rounded >= 0 ? "+" : ""}${rounded}`;
};

const getSuggestedCaptain = (rec: FplTeamRecommendation) => {
  const all = [...rec.starting_xi, ...rec.bench];
  return all.find((p) => p.is_captain_suggested) ?? findPlayer(rec, rec.captain_player_id);
};

const chipLabel = (v?: string | null) => {
  if (!v || v === "none") return null;
  return Object.prototype.hasOwnProperty.call(CHIP_LABELS, v) ? CHIP_LABELS[v as ChipName] : v;
};

/* ── sub-components ───────────────────────────────────────────────────────── */

function EmptyState({ icon: Icon, text }: { icon: React.ElementType; text: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
      <div className="h-10 w-10 rounded-full bg-muted/30 flex items-center justify-center">
        <Icon className="h-5 w-5 text-muted-foreground/50" />
      </div>
      <p className="text-sm text-muted-foreground max-w-[200px] leading-relaxed">{text}</p>
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub?: string;
  accent?: boolean;
}) {
  return (
    <div className={`rounded-xl border p-3 flex flex-col gap-0.5 ${accent ? "border-primary/30 bg-primary/[0.08]" : "border-border bg-card"}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={`text-lg font-black leading-none ${accent ? "text-primary" : "text-foreground"}`}>{value}</p>
      {sub && <p className="text-[11px] text-muted-foreground mt-0.5">{sub}</p>}
    </div>
  );
}

/* ── Summary tab ──────────────────────────────────────────────────────────── */
function SummaryTab({
  planSummary,
  recommendation,
  squad,
  horizonGws,
  isRecommending,
  advisor,
  onOpenStep,
}: {
  planSummary?: PlanSummary | null;
  recommendation?: FplTeamRecommendation;
  squad?: FplSquad;
  horizonGws?: number;
  isRecommending: boolean;
  advisor?: AdvisorRow[] | null;
  onOpenStep?: (step: "transfers" | "captain" | "chip") => void;
}) {
  if (isRecommending) {
    return (
      <div className="flex flex-col gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-16 rounded-xl bg-muted/20 animate-pulse" />
        ))}
      </div>
    );
  }

  if (!recommendation) {
    return (
      <EmptyState
        icon={Sparkles}
        text="Run a recommendation to see projected points, captain pick, and formation."
      />
    );
  }

  // With a plan, every figure here is the plan's (same numbers as the plan
  // rail); without one, the engine's own pick as before.
  const engineCaptain = getSuggestedCaptain(recommendation);
  const ps = planSummary ?? null;
  const captainName = ps ? ps.captain.name : engineCaptain?.web_name ?? findName(recommendation, recommendation.captain_player_id);
  const captainTeam = ps ? ps.captain.team : engineCaptain?.team_short ?? "";
  const captainXpts = ps ? ps.captain.xpts : engineCaptain?.xpts;
  const viceName = ps ? ps.vice.name : findName(recommendation, recommendation.vice_player_id);
  const viceTeam = ps ? ps.vice.team : recommendation.starting_xi.find((p) => p.player_id === recommendation.vice_player_id)?.team_short ?? "";
  const chip = ps ? ps.chip : chipLabel(recommendation.chip_strategy?.selected);
  const projectedValue = ps ? ps.projected ?? undefined : recommendation.projected_points_with_captain;
  const formation = ps ? ps.formation : recommendation.formation;
  const delta = ps ? fmtDelta(ps.delta) : fmtDelta(recommendation.transfer_impact?.delta_projected_points_with_captain);
  const withTransfers = fmt1(recommendation.transfer_impact?.with_transfers_projected_points_with_captain);
  const scoringGuide =
    recommendation.scoring_guide?.headline || (recommendation.scoring_guide?.bullets?.length ?? 0) > 0
      ? recommendation.scoring_guide
      : null;

  const hasAdvisor = Boolean(advisor?.length);
  return (
    <div className="flex flex-col gap-3">
      {/* Decision first: ZN Pick's three calls, each against the plan. */}
      {hasAdvisor && <ZnAdvisor rows={advisor!} onOpenStep={onOpenStep} />}

      {/* Projected xPts hero. Phones only: on desktop the left rail already
          shows the same projected total (2026-12). */}
      <div className="rounded-xl border border-primary/30 bg-primary/[0.08] p-4 flex items-center justify-between lg:hidden">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-primary/70 mb-0.5">{ps ? "Your plan · projected xPts" : "Projected xPts"}</p>
          <p className="text-4xl font-black text-primary leading-none">
            {fmt1(projectedValue)}
          </p>
          {ps && delta && (
            <p className="text-xs text-muted-foreground mt-1">
              <span className={`font-bold ${delta.startsWith("-") ? "text-destructive" : "text-accent"}`}>{delta}</span> vs. your squad with no changes
            </p>
          )}
          {!ps && delta && (
            <p className="text-xs text-muted-foreground mt-1">
              With transfers: <span className="text-foreground font-semibold">{withTransfers}</span>
              <span className={`ml-1 font-bold ${delta.startsWith("+") ? "text-accent" : "text-destructive"}`}>
                ({delta})
              </span>
            </p>
          )}
        </div>
        <TrendingUp className="h-8 w-8 text-primary/30" />
      </div>

      {/* Captain + Vice: the advisor names the captain when there is one. */}
      {!hasAdvisor && (
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-border bg-card p-3 flex items-center gap-2">
          <div className="relative shrink-0">
            <JerseyIcon team={captainTeam} size="sm" isCaptain />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Captain</p>
            <p className="text-sm font-bold text-foreground truncate">{captainName}</p>
            {typeof captainXpts === "number" && <p className="text-[11px] text-primary">{fmt1(captainXpts)} xPts</p>}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-3 flex items-center gap-2">
          <JerseyIcon team={viceTeam} size="sm" />
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Vice</p>
            <p className="text-sm font-bold text-foreground truncate">{viceName}</p>
          </div>
        </div>
      </div>

      )}

      {/* Formation and chip on one line; horizon and bank moved out (the
          Parameters and the account menu carry them). With the advisor, the chip
          is its row and the line names the plan's vice instead. */}
      <p className="text-xs text-muted-foreground" data-testid="summary-line">
        Formation <b className="font-semibold text-foreground">{formation.join("-")}</b>
        {hasAdvisor ? (
          <>{" · "}Vice <b className="font-semibold text-foreground">{viceName}</b></>
        ) : (
          <>{" · "}Chip <b className="font-semibold text-foreground">{chip ?? "None"}</b></>
        )}
      </p>

      <SquadFlags recommendation={recommendation} />
      {/* The working behind it, folded away: decision first, details on tap. */}
      {((recommendation.chip_strategy?.stack_odds?.length ?? 0) > 0 || recommendation.chip_strategy?.explanation || scoringGuide) && (
        <details className="rounded-xl border border-border bg-card px-3 py-2.5 text-xs">
          <summary className="cursor-pointer font-semibold text-foreground">More detail</summary>
          <div className="mt-2 space-y-2 leading-relaxed text-muted-foreground">
            {recommendation.chip_strategy?.explanation && <p>{recommendation.chip_strategy.explanation}</p>}
            {recommendation.chip_strategy?.stack_odds?.map((s) => (
              <p key={s.team}>
                <b className="text-foreground">Stack odds:</b> {s.n}× {s.team_short ?? s.team} ({s.players.join(", ")}):{" "}
                <b className="text-foreground">{Math.round(s.p_all_return * 100)}%</b> all return ·{" "}
                <b className="text-foreground">{Math.round(s.p_all_blank * 100)}%</b> all blank
              </p>
            ))}
            {scoringGuide && (
              <div>
                {scoringGuide.headline && <p className="font-semibold text-foreground">{scoringGuide.headline}</p>}
                {scoringGuide.bullets?.map((b, i) => <p key={i}>• {b}</p>)}
              </div>
            )}
          </div>
        </details>
      )}

    </div>
  );
}

/** The old Watchlist tab's flags, read-only, under the summary. Each carries its
 *  severity as a word so colour is never the only signal. */
function SquadFlags({ recommendation }: { recommendation: FplTeamRecommendation }) {
  const insights = recommendation.squad_insights?.summary_points ?? [];
  // Notes alone ask for nothing (e.g. "No major squad warning flags detected"):
  // the list shows only when something is Act or Watch (2026-12-05).
  if (!insights.some((i) => i.severity === "high" || i.severity === "medium")) return null;
  const word = (sev?: string) => (sev === "high" ? "Act" : sev === "medium" ? "Watch" : "Note");
  return (
    <ul className="flex flex-col gap-1.5" aria-label="Flags">
      {insights.map((item, i) => (
        <li
          key={i}
          className={`flex gap-2 rounded-lg border px-2.5 py-2 text-xs leading-relaxed ${
            item.severity === "high"
              ? "border-destructive/30 bg-destructive/[0.06]"
              : item.severity === "medium"
                ? "border-amber-500/30 bg-amber-500/[0.06]"
                : "border-border"
          }`}
        >
          <span className="shrink-0 font-bold text-foreground">{word(item.severity)}</span>
          <span className="text-muted-foreground">{item.text}</span>
        </li>
      ))}
    </ul>
  );
}

/* ── Transfers tab ────────────────────────────────────────────────────────── */
function TransfersTab({
  recommendation,
  isRecommending,
  appliedTransferCount,
  isApplyingTransfer,
  onResetAppliedTransfers,
  onApplyTransferAtIndex,
}: {
  recommendation?: FplTeamRecommendation;
  isRecommending: boolean;
  appliedTransferCount: number;
  isApplyingTransfer: boolean;
  onResetAppliedTransfers?: () => void;
  onApplyTransferAtIndex?: (index: number) => void;
}) {
  if (isRecommending) {
    return <EmptyState icon={ArrowRightLeft} text="Computing transfer suggestions…" />;
  }

  if (!recommendation) {
    return (
      <EmptyState
        icon={ArrowRightLeft}
        text="Run a recommendation to see suggested transfers and their point impact."
      />
    );
  }

  // Seller-side horizon xPts for the move cards' comparison bars. Only squad
  // players carry a breakdown, which is all the cards need: buyer = seller + gain.
  const horizonXptsById: Record<number, number> = {};
  for (const p of [...recommendation.starting_xi, ...recommendation.bench]) {
    const h = p.score_breakdown?.horizon_xpts;
    if (typeof h === "number" && Number.isFinite(h)) horizonXptsById[p.player_id] = h;
  }

  return (
    <div className="space-y-4">
      <TransferPlanner
        transfers={recommendation.transfers}
        isLoading={isRecommending}
        horizonGws={recommendation.horizon_gws}
        planSlot={
          <HorizonTransferPlan
            plan={recommendation.transfer_plan_horizon}
            appliedTransferCount={appliedTransferCount}
            isApplying={isApplyingTransfer}
            onApplyTransferAtIndex={onApplyTransferAtIndex}
            onResetAppliedTransfers={onResetAppliedTransfers}
            horizonXptsById={horizonXptsById}
            beamMoves={recommendation.transfers?.moves}
          />
        }
      />
    </div>
  );
}

/* ── Multi-GW roll/bank plan (additive) ───────────────────────────────────── */
export function HorizonTransferPlan({
  plan,
  appliedTransferCount,
  isApplying,
  onApplyTransferAtIndex,
  onResetAppliedTransfers,
  horizonXptsById,
  beamMoves,
}: {
  plan?: FplTransferPlanHorizon;
  appliedTransferCount?: number;
  isApplying?: boolean;
  onApplyTransferAtIndex?: (index: number) => void;
  onResetAppliedTransfers?: () => void;
  horizonXptsById?: Record<number, number>;
  beamMoves?: FplTransferMove[];
}) {
  const verdictBanner = plan?.verdict ? (
    <DecisionCard
      plan={plan}
      appliedTransferCount={appliedTransferCount}
      isApplying={isApplying}
      onApplyTransferAtIndex={onApplyTransferAtIndex}
      onResetAppliedTransfers={onResetAppliedTransfers}
      horizonXptsById={horizonXptsById}
      beamMoves={beamMoves}
    />
  ) : null;
  if (!plan?.plan?.length) return verdictBanner;
  const allRoll = plan.plan.every((g) => g.action === "roll");
  // The header used to read "1 FT/GW, roll or bank" even when every gameweek in
  // the plan was taking a hit, which flatly contradicted the rows beneath it.
  const totalHits = plan.plan.reduce((sum, g) => sum + (g.hits ?? 0), 0);
  const totalHitCost = plan.plan.reduce((sum, g) => sum + (g.hit_cost ?? 0), 0);
  const totalMoves = plan.plan.reduce((sum, g) => sum + (g.moves?.length ?? 0), 0);
  const gws = plan.gws ?? plan.plan.map((g) => g.gw);
  const range = gwRange({ start_gw: gws[0] ?? null, end_gw: gws[gws.length - 1] ?? null });
  const hasNet = typeof plan.total_net_gain === "number";
  return (
    <>
      {verdictBanner}
      {/* The whole staircase is working, not the decision — collapse it behind
          one disclosure so the tab isn't dense with every GW visible at once. */}
      <details className="rounded-lg border bg-card p-3">
        <summary className="cursor-pointer flex items-center gap-2 text-sm font-semibold">
          <CalendarClock className="h-4 w-4 text-muted-foreground shrink-0" />
          <span>
            Plan <span className="whitespace-nowrap">{range}</span> · {totalMoves} move{totalMoves === 1 ? "" : "s"}
            {hasNet ? ` · net ${fmtGain(plan.total_net_gain as number)}` : ""}
            {totalHits > 0 ? ` · ${totalHits} hit${totalHits === 1 ? "" : "s"}` : ""}
          </span>
        </summary>
        <div className="mt-2 space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="outline" className="text-[11px]">
              {totalHits > 0
                ? `${totalMoves} move${totalMoves === 1 ? "" : "s"}, ${totalHits} hit${totalHits === 1 ? "" : "s"}`
                : "free transfers only"}
            </Badge>
            {hasNet && (
              <span className="ml-auto text-xs" data-testid="plan-net">
                Net{" "}
                <b className={(plan.total_net_gain as number) >= 0 ? "text-emerald-600 dark:text-emerald-300" : "text-red-600 dark:text-red-400"}>
                  {fmtGain(plan.total_net_gain as number)}
                </b>{" "}
                over {range}
              </span>
            )}
          </div>
          {allRoll && (
            <div className="text-[11px] text-muted-foreground">
              No transfer clears the bar over this horizon — roll and bank the free transfers.
            </div>
          )}
          {totalHits > 0 && (
            // Hits are the expensive part of any plan and were only visible per
            // row. State the bill once, up front.
            <div className="text-[11px] text-muted-foreground">
              Costs {totalHitCost} pts in hits across {range}. The net figure above
              is after that cost.
            </div>
          )}
          {(() => {
        const renderGw = (g: NonNullable<FplTransferPlanHorizon["plan"]>[number]) => (
          <div key={g.gw} className="border-t pt-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold w-12">GW{g.gw}</span>
              <span className={`px-1.5 rounded text-[11px] ${g.action === "roll"
                ? "bg-muted text-muted-foreground"
                : g.hits > 0 ? "bg-orange-600/80 text-white" : "bg-emerald-600/80 text-white"}`}>
                {g.action === "roll" ? "roll" : g.hits > 0 ? `transfer +${g.hits} hit` : "transfer"}
              </span>
              <span className="text-muted-foreground">FT {g.free_transfers_before}→{g.free_transfers_after}</span>
              {g.action === "transfer" && (
                <span className={`ml-auto ${g.net_gain >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                  net {g.net_gain >= 0 ? "+" : ""}{g.net_gain.toFixed(1)}
                  {g.hits > 0 && <span className="text-muted-foreground"> (−{g.hit_cost} hit)</span>}
                </span>
              )}
            </div>
            {g.action === "roll" ? (
              <div className="text-[11px] text-muted-foreground mt-1">{g.note}</div>
            ) : (
              <ul className="text-[11px] mt-1 space-y-0.5">
                {g.moves.map((m, i) => (
                  <li key={i} className="flex gap-1 flex-wrap">
                    <span className="text-red-600">{m.sell.name}</span>
                    <span className="text-muted-foreground">({m.sell.team} £{m.sell.price})</span>
                    <span>→</span>
                    <span className="text-emerald-700 font-medium">{m.buy.name}</span>
                    <span className="text-muted-foreground">({m.buy.team} £{m.buy.price})</span>
                    {(m.h2h_conflicts?.length ?? 0) > 0 && (
                      <span
                        className="rounded bg-amber-500/15 px-1 text-[11px] text-amber-600"
                        title="Faces your own player this GW — their returns cancel each other's"
                      >
                        faces your {m.h2h_conflicts!.join(", ")}
                      </span>
                    )}
                    <span className="ml-auto text-emerald-600 dark:text-emerald-300" title="this GW · over the remaining plan">
                      {gws.length > 1 && typeof m.this_gw_gain === "number" ? `${fmtGain(m.this_gw_gain)} this GW · ` : ""}{fmtGain(m.score_gain)}{gws.length === 1 ? " this GW" : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
        // The whole staircase now lives behind the outer <details> above, so
        // every GW row renders flat — no nested "show the rest" disclosure.
        return plan.plan.map(renderGw);
        })()}
        </div>
      </details>
    </>
  );
}

/** The panel explains; the plan steps decide. One button into the step. */
function DecideInStep({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="decide-in-step"
      className="mb-4 flex w-full items-center justify-between rounded-lg border border-primary/40 bg-primary/10 px-3 py-2.5 text-left text-sm font-semibold text-foreground hover:bg-primary/15"
    >
      {label}
      <span aria-hidden>→</span>
    </button>
  );
}

/* ── Main panel ───────────────────────────────────────────────────────────── */
export const RecommendationsPanel = ({
  squad,
  recommendation,
  isRecommending = false,
  horizonGws,
  appliedTransferCount = 0,
  isApplyingTransfer = false,
  onResetAppliedTransfers,
  onApplyTransferAtIndex,
  chipPlan,
  isChipPlanLoading = false,
  isChipPlanError = false,
  planSummary = null,
  onOpenStep,
  advisor = null,
}: RecommendationsPanelProps) => {
  const [activeTab, setActiveTab] = useState<Tab>("summary");

  const tabs: { id: Tab; label: string; icon: React.ElementType }[] = [
    { id: "summary", label: "This week", icon: TrendingUp },
    { id: "transfers", label: "Transfers", icon: ArrowRightLeft },
    { id: "chips", label: "Chips", icon: Sparkles },
  ];

  // The badge counts ZN Pick's own moves (the verdict the Transfers step shows),
  // not the beam list behind it, which also holds alternatives (2026-12-05: a
  // one-move plan showed "3").
  const verdict = recommendation?.transfer_plan_horizon?.verdict_detail;
  const moveCount = verdict
    ? verdict.action === "roll" ? 0 : verdict.moves.length
    : recommendation?.transfers?.moves?.length ?? 0;

  // Read-only "Why" panel: it explains ZN Pick's answer, so until there is
  // one (or one is on its way) it takes no room at all (2026-12).
  if (!recommendation && !isRecommending) return null;

  return (
    <aside
      aria-label="Why: ZN Pick's reasoning"
      data-testid="why-panel"
      className="w-full shrink-0 bg-card border-t lg:border-t-0 lg:border-l border-border flex flex-col lg:w-[340px]"
    >
      {/* Tab bar */}
      <div className="flex border-b border-border shrink-0">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 flex flex-col items-center gap-0.5 py-3 text-[11px] font-semibold transition-colors relative ${
                isActive
                  ? "text-primary"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
              {tab.id === "transfers" && moveCount > 0 && (
                <span className="absolute top-2 right-[18%] h-4 w-4 rounded-full bg-primary text-[11px] font-bold text-white flex items-center justify-center">
                  {moveCount}
                </span>
              )}
              {tab.id === "chips" &&
                (chipPlan?.recommendations.some((r) => !r.provisional) ?? false) && (
                  <span className="absolute top-2 right-[18%] h-2 w-2 rounded-full bg-primary" />
                )}
              {isActive && (
                <span className="absolute bottom-0 left-1/4 right-1/4 h-0.5 rounded-full bg-primary" />
              )}
            </button>
          );
        })}
      </div>

      {/* Tab content */}
      <div className="flex-1 overflow-y-auto p-4">
        {activeTab === "summary" && (
          <SummaryTab
            planSummary={planSummary}
            recommendation={recommendation}
            squad={squad}
            horizonGws={horizonGws}
            isRecommending={isRecommending}
            advisor={advisor}
            onOpenStep={onOpenStep}
          />
        )}
        {activeTab === "transfers" && onOpenStep && (
          <DecideInStep label="Decide in the Transfers step" onClick={() => onOpenStep("transfers")} />
        )}
        {activeTab === "chips" && onOpenStep && (
          <DecideInStep label="Decide in the Chip step" onClick={() => onOpenStep("chip")} />
        )}
        {activeTab === "transfers" && (
          <TransfersTab
            recommendation={recommendation}
            isRecommending={isRecommending}
            appliedTransferCount={appliedTransferCount}
            isApplyingTransfer={isApplyingTransfer}
            onResetAppliedTransfers={onResetAppliedTransfers}
            onApplyTransferAtIndex={onApplyTransferAtIndex}
          />
        )}
        {activeTab === "chips" && (
          <ChipRoadmapPanel
            plan={chipPlan}
            isLoading={isChipPlanLoading}
            isError={isChipPlanError}
          />
        )}
      </div>
    </aside>
  );
};
