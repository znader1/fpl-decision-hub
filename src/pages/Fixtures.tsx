import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { readPrioritizeInjured, znPickKey } from "@/lib/znPickCache";
import { CalendarCheck, CalendarRange, Loader2, RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Navbar } from "@/components/layout/Navbar";
import { FixturePlannerGrid } from "@/components/FixturePlannerGrid";
import { PlannerRail } from "@/components/PlannerRail";
import { SwapPlayerDialog } from "@/components/SwapPlayerDialog";
import { QueryErrorCard } from "@/components/QueryErrorCard";
import { useProfile } from "@/hooks/useProfile";
import { getInitialEntryId } from "@/lib/entryId";
import { bankMFromEntryHistory } from "@/lib/entryBank";
import { fmtGain } from "@/lib/format";
import {
  addSwap,
  overlaySwapRows,
  parseStoredSwaps,
  removeSwap,
  squadWithSwaps,
  swapStorageKey,
  swapSummary,
  toCustomMoves,
  validSwaps,
  type PlannerSwap,
  type SwapSummary,
} from "@/lib/plannerSwaps";
import { newerPlan, parseStoredPlan, planStorageKey, wildcardSquadView } from "@/lib/gwPlan";
import { supabasePlanRemote } from "@/lib/gwPlanRemote";
import { useAuth } from "@/contexts/AuthContext";
import {
  buildPlannerRows,
  chipWindowsInRange,
  columnTags,
  weakestLinks,
  type PlannerRow,
} from "@/lib/fixturePlanner";
import {
  fetchChipPlan,
  fetchFixtureDifficulty,
  fetchNextEvent,
  fetchPlayerPool,
  fetchSquad,
  fetchTeamRecommendation,
  type ChipPlanResponse,
  type FixtureDifficultyResponse,
  type FixtureTickerCell,
  type FplNextEventSummary,
  type FplSquad,
  type FplTeamRecommendation,
  type PlayerPoolResponse,
  type PoolPlayer,
} from "@/lib/fplAssistantApi";

/** The grid always shows six columns; the toggle only decides how many count. */
const GRID_GWS = 6;
const HORIZONS = [3, 6] as const;
type Horizon = (typeof HORIZONS)[number];


const parseHorizon = (raw: string | null): Horizon => (raw === "3" ? 3 : 6);

/* ── Legacy all-teams ticker (kept behind a <details>) ───────────────────── */

const BAND_LEGEND: Array<{ label: string; color: string }> = [
  { label: "Very easy", color: "#1a9850" },
  { label: "Easy", color: "#66bd63" },
  { label: "Medium", color: "#fee08b" },
  { label: "Hard", color: "#f46d43" },
  { label: "Very hard", color: "#d73027" },
];
const cellTextColor = (color: string) => (color.toLowerCase() === "#fee08b" ? "#1f1f1f" : "#ffffff");

const TickerCell = ({ cell }: { cell: FixtureTickerCell }) => {
  if (cell.blank || cell.opponents.length === 0) {
    return (
      <td className="px-1 py-1 text-center">
        <div className="rounded-md bg-white/5 text-white/30 text-[11px] py-1.5">—</div>
      </td>
    );
  }
  return (
    <td className="px-1 py-1 text-center">
      <div className="flex flex-col gap-0.5">
        {cell.opponents.map((opp, i) => (
          <div
            key={`${opp.opp_id}-${i}`}
            className="rounded-md text-[11px] font-semibold py-1.5 leading-none"
            style={{ backgroundColor: opp.color, color: cellTextColor(opp.color) }}
            title={`Difficulty ${opp.difficulty} (${opp.band.replace("_", " ")})`}
          >
            {opp.opp_short} ({opp.home ? "H" : "A"})
          </div>
        ))}
      </div>
    </td>
  );
};

function AllTeamsTicker({ data }: { data: FixtureDifficultyResponse }) {
  return (
    <details className="mt-6 rounded-xl border border-border bg-card">
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-foreground">
        All teams
        <span className="ml-2 text-xs font-normal text-muted-foreground">xG-model difficulty, easiest run first</span>
      </summary>
      <div className="border-t border-border p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {BAND_LEGEND.map((b) => (
            <span key={b.label} className="flex items-center gap-1 text-[11px] text-white/60">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: b.color }} />
              {b.label}
            </span>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-white/10 text-xs text-muted-foreground">
                <th className="px-3 py-2 text-left font-medium">Team</th>
                {data.gws.map((gw) => (
                  <th key={gw} className="px-1 py-2 text-center font-medium">GW{gw}</th>
                ))}
                <th className="px-3 py-2 text-right font-medium">Avg</th>
              </tr>
            </thead>
            <tbody>
              {data.teams.map((team) => (
                <tr key={team.team_id} className="border-b border-white/5 last:border-0">
                  <td className="px-3 py-1 font-bold">{team.team_short}</td>
                  {data.gws.map((gw) => (
                    <TickerCell key={gw} cell={team.gws[String(gw)] ?? { opponents: [], difficulty: null, count: 0, blank: true }} />
                  ))}
                  <td className="px-3 py-1 text-right tabular-nums text-white/70">{team.avg_difficulty.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 text-sm">
          <div>
            <p className="text-xs text-muted-foreground mb-1">Easiest runs</p>
            <p className="font-semibold">{data.easiest_runs.join(" · ")}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground mb-1">Hardest runs</p>
            <p className="font-semibold">{data.hardest_runs.join(" · ")}</p>
          </div>
        </div>
        {data.meta && (
          <p className="mt-3 text-[11px] text-white/40">
            Model {data.meta.model}
            {data.meta.knowledge_as_of ? ` · knowledge file as of ${data.meta.knowledge_as_of}` : ""}
          </p>
        )}
      </div>
    </details>
  );
}

/* ── Trial swaps summary ───────────────────────────────────────────────────── */

function SwapSummaryBar({
  summary,
  horizon,
  wildcard,
  onReset,
  onUse,
}: {
  summary: SwapSummary;
  horizon: number;
  wildcard: boolean;
  onReset: () => void;
  /** "Use in my plan": absent on the wildcard view (the draft is its transfers). */
  onUse?: () => void;
}) {
  const { count, bankAfterM, freeTransfers, hits, hitCost, gain, net } = summary;
  const overBudget = bankAfterM !== null && bankAfterM < 0;
  const parts: string[] = [`${count} trial transfer${count === 1 ? "" : "s"}`];
  if (wildcard) parts.push("wildcard squad, no hits");
  else if (freeTransfers !== null) {
    const free = Math.min(count, freeTransfers);
    parts.push(hits > 0 ? `${free} free + ${hits} × −4 hit${hits === 1 ? "" : "s"}` : `${free === 1 ? "free" : "all free"} (${freeTransfers} FT banked)`);
  }
  if (bankAfterM !== null && !overBudget) parts.push(`£${bankAfterM.toFixed(1)}m left in the bank`);
  return (
    <div data-testid="swap-summary" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2">
      <div className="min-w-0 text-sm">
        <div className="font-semibold text-foreground">
          {gain === null ? "" : `${fmtGain(gain)} xPts over ${horizon} GWs`}
          {gain !== null && hitCost > 0 && net !== null ? `, ${fmtGain(net)} after the −${hitCost}` : ""}
          {gain === null ? "Trial swaps" : ""}
        </div>
        <div className="text-[12px] text-muted-foreground">
          {parts.join(" · ")}. Player for player, before any lineup change. Nothing is sent to FPL.
        </div>
        {overBudget && (
          <div className="mt-0.5 inline-flex items-center gap-1 text-[12px] font-semibold text-warning">
            <TriangleAlert className="h-3.5 w-3.5" aria-hidden /> Over budget by £{Math.abs(bankAfterM as number).toFixed(1)}m
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {onUse && (
          <Button size="sm" className="h-7 gap-1 px-2.5 text-xs" onClick={onUse} disabled={overBudget}>
            <CalendarCheck className="h-3.5 w-3.5" aria-hidden /> Use in my plan
          </Button>
        )}
        <Button size="sm" variant="outline" className="h-7 gap-1 px-2.5 text-xs" onClick={onReset}>
          <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reset
        </Button>
      </div>
    </div>
  );
}

/* ── Planner page ──────────────────────────────────────────────────────────── */

const Fixtures = () => {
  const [entryId, setEntryId] = useState(getInitialEntryId);
  const { profile } = useProfile();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const horizon = parseHorizon(searchParams.get("h"));
  const setHorizon = (h: Horizon) => {
    const next = new URLSearchParams(searchParams);
    if (h === 6) next.delete("h");
    else next.set("h", String(h));
    setSearchParams(next, { replace: true });
  };

  useEffect(() => {
    if (entryId > 0) return;
    if (profile?.entryId && profile.entryId > 0) setEntryId(profile.entryId);
  }, [entryId, profile?.entryId]);

  const nextEventQuery = useQuery<FplNextEventSummary>({
    queryKey: ["next-event"],
    queryFn: ({ signal }) => fetchNextEvent(signal),
    staleTime: 5 * 60_000,
  });
  // Planning basis: the next deadline's GW. /squad substitutes the latest picks
  // for a GW that hasn't locked, which is exactly what a planner wants.
  const hasEntry = entryId > 0;
  // /events/next can 5xx on a Fly cold start while /fixtures/difficulty is fine:
  // the ticker then runs without gw_start and its own first GW becomes the basis.
  const nextEventFailed = nextEventQuery.isError;
  const tickerQuery = useQuery<FixtureDifficultyResponse>({
    queryKey: ["fixture-difficulty", nextEventQuery.data?.event_id ?? (nextEventFailed ? "fallback" : null), GRID_GWS],
    queryFn: ({ signal }) =>
      fetchFixtureDifficulty(
        typeof nextEventQuery.data?.event_id === "number" ? { gw_start: nextEventQuery.data.event_id, horizon_gws: GRID_GWS } : { horizon_gws: GRID_GWS },
        signal,
      ),
    enabled: typeof nextEventQuery.data?.event_id === "number" || nextEventFailed,
    staleTime: 30 * 60_000,
  });
  const gw = nextEventQuery.data?.event_id ?? (nextEventFailed ? (tickerQuery.data?.gws?.[0] ?? null) : null);

  const squadQuery = useQuery<FplSquad>({
    queryKey: ["squad", entryId, gw],
    queryFn: ({ signal }) => fetchSquad({ entryId, eventId: gw as number }, signal),
    enabled: hasEntry && gw !== null,
  });
  const chipPlanQuery = useQuery<ChipPlanResponse>({
    queryKey: ["chipPlan", entryId],
    queryFn: ({ signal }) => fetchChipPlan(entryId, undefined, signal),
    enabled: hasEntry && gw !== null,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  // The slow one (Fly cold start + optimiser). Keyed by horizon because the
  // backend computes per-GW xPts and the transfer verdict over that window.
  // Shared with the plan flow's ZN Pick (znPickKey): same request, one answer.
  const prioritizeInjured = readPrioritizeInjured();
  const recQuery = useQuery<FplTeamRecommendation>({
    queryKey: znPickKey(entryId, gw, horizon, prioritizeInjured),
    queryFn: ({ signal }) =>
      fetchTeamRecommendation(
        {
          entryId,
          eventId: gw as number,
          horizonGws: horizon,
          chipStrategy: "none",
          strategy: "none",
          includeTransfers: true,
          applyTransferCount: 0,
          prioritizeInjured,
        },
        signal,
      ),
    enabled: hasEntry && gw !== null && squadQuery.isSuccess,
    retry: 1,
    // Flipping 3 ↔ 6 refires the slow call; the other horizon's answer already
    // holds per-GW xPts for every column, so keep the cells filled meanwhile.
    placeholderData: () => {
      const other = HORIZONS.find((h) => h !== horizon);
      return other === undefined ? undefined : queryClient.getQueryData<FplTeamRecommendation>(znPickKey(entryId, gw, other, prioritizeInjured));
    },
  });

  const gws = useMemo(() => {
    if (tickerQuery.data?.gws?.length) return tickerQuery.data.gws.slice(0, GRID_GWS);
    if (gw === null) return [];
    return Array.from({ length: GRID_GWS }, (_, i) => gw + i).filter((g) => g <= 38);
  }, [tickerQuery.data, gw]);

  // A plan saved with a wildcard draft (Squad page): plan that squad's fixtures,
  // with a switch back to the real one. The newer of this browser's copy and
  // the account's, so a plan made on another device shows here too.
  const { user } = useAuth();
  const localPlan = useMemo(() => {
    if (!hasEntry || gw === null) return null;
    try {
      return parseStoredPlan(localStorage.getItem(planStorageKey(entryId, gw)));
    } catch {
      return null;
    }
  }, [hasEntry, entryId, gw]);
  const accountPlanQuery = useQuery({
    queryKey: ["gw-plan-account", user?.id ?? null, entryId, gw],
    queryFn: () => supabasePlanRemote.load({ userId: user!.id, entryId, gw: gw as number }),
    enabled: Boolean(user?.id) && hasEntry && gw !== null,
    retry: false,
  });
  const wildcardSquad = useMemo(
    () => (gw === null ? null : wildcardSquadView(newerPlan(localPlan, accountPlanQuery.data ?? null)?.plan, entryId, gw)),
    [localPlan, accountPlanQuery.data, entryId, gw],
  );
  const [showWildcard, setShowWildcard] = useState(true);
  const onWildcard = Boolean(wildcardSquad && showWildcard);
  const plannerSquad = onWildcard ? wildcardSquad : squadQuery.data;

  // Every player with price and per-GW xPts: what the Swap picker searches.
  const poolQuery = useQuery<PlayerPoolResponse>({
    queryKey: ["player-pool", gws[0] ?? null, GRID_GWS],
    queryFn: ({ signal }) => fetchPlayerPool({ gw_start: gws[0], horizon_gws: GRID_GWS }, signal),
    enabled: hasEntry && gws.length > 0,
    staleTime: 15 * 60_000,
    retry: 1,
  });
  const poolById = useMemo(() => new Map((poolQuery.data?.players ?? []).map((p) => [p.player_id, p])), [poolQuery.data]);

  // Trial swaps: this browser only, per entry, planning GW and squad view.
  const swapKey = hasEntry && gw !== null ? swapStorageKey(entryId, gw, onWildcard ? "wildcard" : "squad") : null;
  const [swapState, setSwapState] = useState<{ key: string | null; swaps: PlannerSwap[] }>({ key: null, swaps: [] });
  useEffect(() => {
    if (swapState.key === swapKey) return;
    let stored: PlannerSwap[] = [];
    try {
      stored = swapKey ? parseStoredSwaps(localStorage.getItem(swapKey)) : [];
    } catch {
      stored = [];
    }
    setSwapState({ key: swapKey, swaps: stored });
  }, [swapKey, swapState.key]);
  const setSwaps = (next: PlannerSwap[]) => {
    setSwapState({ key: swapKey, swaps: next });
    if (!swapKey) return;
    try {
      if (next.length) localStorage.setItem(swapKey, JSON.stringify(next));
      else localStorage.removeItem(swapKey);
    } catch {
      /* private mode: the trial just isn't remembered */
    }
  };
  const baseIds = useMemo(
    () => new Set([...(plannerSquad?.starting_xi ?? []), ...(plannerSquad?.bench ?? [])].map((p) => p.player_id)),
    [plannerSquad],
  );
  const swaps = useMemo(
    () => (swapState.key === swapKey && poolById.size ? validSwaps(swapState.swaps, baseIds, poolById) : []),
    [swapState, swapKey, baseIds, poolById],
  );

  const rows = useMemo(() => {
    if (!plannerSquad) return [];
    const shown = squadWithSwaps(plannerSquad, swaps, poolById);
    const built = buildPlannerRows({ squad: shown, ticker: tickerQuery.data, gws, horizon, recommendation: recQuery.data });
    const outNames = new Map([...plannerSquad.starting_xi, ...plannerSquad.bench].map((p) => [p.player_id, p.web_name]));
    return overlaySwapRows(built, swaps, poolById, outNames);
  }, [plannerSquad, swaps, poolById, tickerQuery.data, gws, horizon, recQuery.data]);

  const bankM = onWildcard ? null : bankMFromEntryHistory(squadQuery.data?.entry_history);
  const verdict = recQuery.data?.transfer_plan_horizon;
  const freeTransfers = onWildcard ? null : (verdict?.verdict_detail?.ft_before ?? verdict?.first_gw_ft_before ?? verdict?.start_free_transfers ?? null);
  const summary = useMemo(
    () => swapSummary(swaps, poolById, bankM, freeTransfers, gws, horizon),
    [swaps, poolById, bankM, freeTransfers, gws, horizon],
  );
  const [swapRow, setSwapRow] = useState<PlannerRow | null>(null);
  const shownIds = useMemo(() => new Set(rows.map((r) => r.playerId)), [rows]);
  const shownTeams = useMemo(() => rows.map((r) => r.team), [rows]);
  const swapOut: PoolPlayer | null = swapRow ? (poolById.get(swapRow.playerId) ?? null) : null;
  const tags = useMemo(() => columnTags({ gws, rows, calendar: chipPlanQuery.data?.calendar }), [gws, rows, chipPlanQuery.data]);
  const chips = useMemo(() => chipWindowsInRange(chipPlanQuery.data, gws, rows), [chipPlanQuery.data, gws, rows]);
  const links = useMemo(() => {
    const byId: Record<number, number> = {};
    for (const r of rows) if (r.total !== null) byId[r.playerId] = r.total;
    // The weakest links come from ZN Pick's run on the real squad: not this draft.
    return onWildcard ? [] : weakestLinks(recQuery.data, byId);
  }, [recQuery.data, rows, onWildcard]);

  const toggle = (
    <ToggleGroup
      type="single"
      value={String(horizon)}
      onValueChange={(v) => v && setHorizon(parseHorizon(v))}
      aria-label="Planning horizon"
      className="min-w-[160px] whitespace-nowrap rounded-lg border border-border bg-card p-0.5"
    >
      {HORIZONS.map((h) => (
        <ToggleGroupItem
          key={h}
          value={String(h)}
          className="h-7 flex-1 rounded-md px-3 text-xs font-semibold data-[state=on]:bg-primary data-[state=on]:text-white"
        >
          {h} GWs
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );

  // Both feeds gate the grid: squad-only would paint fifteen rows of "—".
  const loadingGrid = hasEntry && ((nextEventQuery.isPending && !nextEventFailed) || squadQuery.isPending || tickerQuery.isPending);
  const recState = recQuery.isError ? "error" : recQuery.isSuccess && !recQuery.isPlaceholderData ? "ready" : "loading";

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar extras={toggle} />
      <div className="mx-auto max-w-[1280px] px-4 pt-20 pb-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight">
              <CalendarRange className="h-6 w-6 text-primary" />
              Fixture Planner
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {onWildcard
                ? `Your saved wildcard squad over the next ${GRID_GWS} gameweeks.`
                : `Your 15 over the next ${GRID_GWS} gameweeks — xPts per fixture, chip weeks and the weakest links to fix. Press Swap on anyone to try another player.`}
            </p>
            {wildcardSquad && (
              <button
                type="button"
                onClick={() => setShowWildcard((v) => !v)}
                className="mt-1 text-xs font-semibold text-primary underline-offset-2 hover:underline"
              >
                {showWildcard ? "Show my current squad" : "Show my wildcard squad"}
              </button>
            )}
          </div>
          <div className="lg:hidden">{toggle}</div>
        </div>

        {!hasEntry ? (
          <Card className="mx-auto max-w-sm p-8 text-center">
            <h3 className="mb-1 font-bold text-foreground">Link your FPL team</h3>
            <p className="mb-5 text-sm text-muted-foreground">The planner needs your squad. Link it on the Squad page first.</p>
            <Button asChild>
              <Link to="/app">Open squad</Link>
            </Button>
          </Card>
        ) : nextEventQuery.isError && tickerQuery.isError ? (
          <div className="mx-auto max-w-md">
            <QueryErrorCard
              title="Couldn't reach the FPL Assistant"
              message="The server may be waking up. Try again in a moment."
              onRetry={() => {
                nextEventQuery.refetch();
                tickerQuery.refetch();
              }}
              retrying={nextEventQuery.isFetching || tickerQuery.isFetching}
            />
          </div>
        ) : nextEventQuery.isSuccess && gw === null ? (
          <Card className="mx-auto max-w-sm p-8 text-center">
            <h3 className="mb-1 font-bold text-foreground">Season hasn't started</h3>
            <p className="text-sm text-muted-foreground">No upcoming gameweek to plan for yet.</p>
          </Card>
        ) : squadQuery.isError ? (
          <div className="mx-auto max-w-md">
            <QueryErrorCard
              message={squadQuery.error instanceof Error ? squadQuery.error.message : String(squadQuery.error)}
              onRetry={() => squadQuery.refetch()}
              retrying={squadQuery.isFetching}
            />
          </div>
        ) : tickerQuery.isError ? (
          <div className="mx-auto max-w-md">
            <QueryErrorCard
              title="Couldn't load fixtures"
              message={tickerQuery.error instanceof Error ? tickerQuery.error.message : String(tickerQuery.error)}
              onRetry={() => tickerQuery.refetch()}
              retrying={tickerQuery.isFetching}
            />
          </div>
        ) : loadingGrid ? (
          <Card className="flex items-center justify-center gap-2 p-10 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading your squad and fixtures…
          </Card>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <Card className="overflow-x-auto p-4">
              {swaps.length > 0 && (
                <SwapSummaryBar
                  summary={summary}
                  horizon={horizon}
                  wildcard={onWildcard}
                  onReset={() => setSwaps([])}
                  onUse={
                    onWildcard || gw === null
                      ? undefined
                      : () =>
                          navigate("/app/plan/transfers", {
                            state: { plannerMoves: { gw, custom: toCustomMoves(swaps, poolById, tickerQuery.data, gws, horizon, summary.hitCost) } },
                          })
                  }
                />
              )}
              {poolQuery.isError && (
                <p className="mb-2 text-[11px] text-muted-foreground">
                  Swapping players needs the player list, which didn't load.{" "}
                  <button type="button" className="underline" onClick={() => poolQuery.refetch()}>Retry</button>
                </p>
              )}
              <FixturePlannerGrid
                rows={rows}
                gws={gws}
                horizon={horizon}
                tags={tags}
                onSwap={poolById.size ? (r) => setSwapRow(r) : undefined}
                onUndoSwap={(r) => setSwaps(removeSwap(swaps, r.playerId))}
              />
              <SwapPlayerDialog
                open={swapOut !== null}
                onOpenChange={(o) => !o && setSwapRow(null)}
                outPlayer={swapOut}
                squadIds={shownIds}
                squadTeams={shownTeams}
                pool={poolQuery.data?.players ?? []}
                bankM={summary.bankAfterM}
                gws={gws}
                horizon={horizon}
                ticker={tickerQuery.data}
                onPick={(inId) => {
                  if (swapRow) setSwaps(addSwap(swaps, swapRow.playerId, inId));
                  setSwapRow(null);
                }}
              />
              {recQuery.isError && (
                <p className="mt-3 text-[11px] text-muted-foreground">
                  Per-GW xPts and totals need the recommendation engine, which didn't answer.{" "}
                  <button type="button" className="underline" onClick={() => recQuery.refetch()}>Retry</button>
                </p>
              )}
            </Card>
            <PlannerRail
              chips={chips}
              links={links}
              horizon={horizon}
              recommendationState={recState}
              onRetryRecommendation={() => recQuery.refetch()}
            />
          </div>
        )}

        {tickerQuery.data && hasEntry && <AllTeamsTicker data={tickerQuery.data} />}
      </div>
    </div>
  );
};

export default Fixtures;
