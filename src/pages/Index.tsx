import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { percentileFromQuantiles } from "@/lib/fieldPercentile";
import { CommandRail } from "@/components/CommandRail";
import { deriveWeekDecisions } from "@/lib/weekDecisions";
import { GwPlanValueProvider, useGwPlanStore } from "@/contexts/GwPlanContext";
import {
  adoptWildcardDraft,
  buildPlayerLookup,
  customMovesPatch,
  dropWildcardDraft,
  isNewWildcardDraft,
  buildTodo,
  countChanges,
  isPlanStep,
  madeMovesPatch,
  moveBench,
  planMovesFor,
  usesMadeMoves,
  projectPlan,
  resolvePlan,
  swapCheck,
  swapPlayers,
  reconcilePromotion,
  reconcileArmband,
  armbandPick,
  wildcardMoves,
  suggestedBench,
  transferPickPatch,
  pickIsStale,
  planHitCost,
  toPlanId,
  type PlanChip,
  type PlanStep,
  znLineup,
  znLineupPatch,
  lineupClashes,
  znCaptainDefault,
  znLineupDefault,
  type CustomMoves,
} from "@/lib/gwPlan";
import { planToTeam } from "@/lib/planTeam";
import {
  autoSubPreview,
  chipOptions,
  chipPick,
  flowStrategy,
  recFitsPlan,
  showChipNudge,
  captainNotices,
  chipSwitchWarning,
  firstUnfinishedStep,
  shouldRunPickOnAdvance,
  footerFor,
  nextStep,
  prevStep,
  reviewSummary,
  reviewWarnings,
  stepCopy,
  transferOptions,
} from "@/lib/planFlow";
import { buildCaptainLab, withZnCaptain, type CaptainGoal } from "@/lib/captainLab";
import { buildZnAdvisor } from "@/lib/znAdvisor";
import { readHandoff, readStoredPreset, takeHandoffRequest } from "@/lib/wildcardDrafts";
import { znPickKey, znPickKeyFor } from "@/lib/znPickCache";
import { bankMFromEntryHistory } from "@/lib/entryBank";
import { useCountdown } from "@/hooks/useCountdown";
import { formatCountdown } from "@/lib/deadline";
import { StepChips } from "@/components/plan/StepChips";
import { StepHeader } from "@/components/plan/StepHeader";
import { RunPickCard } from "@/components/plan/RunPickCard";
import { SavedStrip } from "@/components/plan/SavedStrip";
import { PlanFooter } from "@/components/plan/PlanFooter";
import { TransfersStep } from "@/components/plan/TransfersStep";
import { CaptainStep } from "@/components/plan/CaptainStep";
import { BenchStep, type BenchMessage } from "@/components/plan/BenchStep";
import { ChipStep } from "@/components/plan/ChipStep";
import { ReviewStep } from "@/components/plan/ReviewStep";
import { MobileParameterDrawer } from "@/components/MobileParameterDrawer";
import { PitchVisualization } from "@/components/PitchVisualization";
import { RecommendationsPanel } from "@/components/RecommendationsPanel";
import { ChipNudgeCard } from "@/components/ChipNudgeCard";
import { OptimizeSquadDialog } from "@/components/OptimizeSquadDialog";
import { Navbar, type NavStat } from "@/components/layout/Navbar";
import { QueryErrorCard } from "@/components/QueryErrorCard";
import { isLatestSquad, resolveGwGateState } from "@/lib/gwGate";
import { Button } from "@/components/ui/button";
import { Loader2, MoreHorizontal, Zap } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { parseEntryIdInput, getInitialEntryId } from "@/lib/entryId";
import { checkEntryIdentity, rolloverMessage } from "@/lib/entryIdentity";
import { useProfile } from "@/hooks/useProfile";
import { useEntitlement } from "@/hooks/useEntitlement";
import { useAuth } from "@/contexts/AuthContext";
import { useIsDesktop } from "@/hooks/use-desktop";
import {
  fetchFixtures,
  fetchEntryIdentity,
  fetchNextEvent,
  fetchSquad,
  fetchTeamRecommendation,
  fetchChipPlan,
  getNextEventUrlTemplate,
  getRecommendationUrlTemplate,
  getFixturesUrlTemplate,
  getSquadUrlTemplate,
  CHIP_LABELS,
  type FplNextEventSummary,
  type FplChipStrategy,
  type FplEntryIdentity,
  type FplSquad,
  type FplTeamFixture,
  type FplTeamRecommendation,
  type TeamRecommendationParams,
  type ChipPlanResponse,
} from "@/lib/fplAssistantApi";

type PitchMode = "squad" | "recommendation";

// How often to refetch the squad while a gameweek is live. Matches the backend's
// EVENT_LIVE_TTL, so a poll that lands sooner would only re-serve the same cache.
const LIVE_POLL_MS = 60_000;

const clampGw = (gw: number) => Math.min(38, Math.max(1, gw));
const hasExplicitGwQuery = () => {
  const query = new URLSearchParams(window.location.search);
  return query.has("gw");
};

const getInitialGw = () => {
  const fromQuery = Number(new URLSearchParams(window.location.search).get("gw"));
  if (Number.isFinite(fromQuery) && fromQuery >= 1 && fromQuery <= 38) return clampGw(fromQuery);

  const fromStorage = Number(localStorage.getItem("fpl_selected_gw"));
  if (Number.isFinite(fromStorage) && fromStorage >= 1 && fromStorage <= 38) return clampGw(fromStorage);

  // No stored GW — return null so we wait for the next-event API before rendering
  return null;
};


const getInitialHorizon = () => {
  const fromQuery = Number(new URLSearchParams(window.location.search).get("horizon_gws"));
  if (Number.isFinite(fromQuery) && fromQuery > 0) return fromQuery;

  const fromStorage = Number(localStorage.getItem("fpl_horizon_gws"));
  if (Number.isFinite(fromStorage) && fromStorage > 0) return fromStorage;

  return 3;
};

// Canonical chip vocabulary lives in CHIP_LABELS (fplAssistantApi.ts) — reuse its keys
// here instead of hardcoding a second wildcard/free_hit-only whitelist, which used to
// silently drop bench_boost/triple_captain back to "none" on reload.
const isChipStrategyValue = (value: string): value is FplChipStrategy =>
  value === "none" || Object.prototype.hasOwnProperty.call(CHIP_LABELS, value);

const getInitialChipStrategy = (): FplChipStrategy => {
  const query = new URLSearchParams(window.location.search);
  const fromQuery = query.get("chip_strategy") ?? query.get("strategy");
  if (fromQuery && isChipStrategyValue(fromQuery)) return fromQuery;

  const fromStorage = localStorage.getItem("fpl_chip_strategy") ?? localStorage.getItem("fpl_transfer_strategy");
  if (fromStorage && isChipStrategyValue(fromStorage)) return fromStorage;
  return "none";
};

const getInitialChipPlayEventId = () => {
  const fromQuery = Number(new URLSearchParams(window.location.search).get("chip_play_event_id"));
  if (Number.isFinite(fromQuery) && fromQuery >= 1 && fromQuery <= 38) return clampGw(fromQuery);

  const fromStorage = Number(localStorage.getItem("fpl_chip_play_event_id"));
  if (Number.isFinite(fromStorage) && fromStorage >= 1 && fromStorage <= 38) return clampGw(fromStorage);

  return undefined;
};

const getInitialCaptainGoal = (): CaptainGoal => (localStorage.getItem("fpl_captain_goal") === "safe" ? "safe" : "chase");

const Index = () => {
  const [entryId, setEntryId] = useState(getInitialEntryId);
  const [captainGoal, setCaptainGoal] = useState<CaptainGoal>(getInitialCaptainGoal);
  const [swapSelection, setSwapSelection] = useState<number | null>(null);
  const [benchMessage, setBenchMessage] = useState<BenchMessage | null>(null);
  const [selectedGW, setSelectedGW] = useState<number | null>(getInitialGw);
  // Invariant: squadGW always initializes equal to selectedGW and is only ever
  // written in lockstep with it (setGwAndReset / setEntryAndReset / next-event default).
  // It exists as separate state solely so the squad query key is explicit about which
  // GW's picks it is for. It must never be written from a response (that was the P0 bug).
  const [squadGW, setSquadGW] = useState<number | null>(getInitialGw);
  const [horizonGws, setHorizonGws] = useState(getInitialHorizon);
  // Set by the Transfers step's horizon control: rerun ZN Pick once the new
  // horizon is in state (the mutation reads horizonGws from the closure).
  const [pendingHorizonRerun, setPendingHorizonRerun] = useState(false);
  const [chipStrategy, setChipStrategy] = useState<FplChipStrategy>(getInitialChipStrategy);
  const [differential, setDifferential] = useState<boolean>(
    () => typeof window !== "undefined" && localStorage.getItem("fpl_differential") === "true"
  );
  const [prioritizeInjured, setPrioritizeInjured] = useState<boolean>(
    () => typeof window === "undefined" || localStorage.getItem("fpl_prioritize_injured") !== "false"
  );
  const [chipPlayEventId, setChipPlayEventId] = useState<number | undefined>(getInitialChipPlayEventId);
  // Always on: the plan flow's Transfers step is built from the transfer advice,
  // and with it off the step could only offer Roll (review, 2026-12-04).
  const includeTransfers = true;
  const [pitchMode, setPitchMode] = useState<PitchMode>("squad");
  const [didApplyNextGwDefault, setDidApplyNextGwDefault] = useState(hasExplicitGwQuery);

  const { profile, saveEntryId } = useProfile();
  const isDesktop = useIsDesktop();
  const queryClient = useQueryClient();

  // Cross-device hydration: profile beats "nothing", localStorage beats profile.
  useEffect(() => {
    if (entryId > 0) return;
    if (profile?.entryId && profile.entryId > 0) {
      setEntryId(profile.entryId);
    }
  }, [entryId, profile?.entryId]);

  const nextEventTemplate = getNextEventUrlTemplate();
  const squadTemplate = getSquadUrlTemplate();
  const fixturesTemplate = getFixturesUrlTemplate();
  const recommendationTemplate = getRecommendationUrlTemplate();

  const canFetchNextEvent = Boolean(nextEventTemplate);
  const canFetchSquad = Boolean(squadTemplate);
  const canFetchFixtures = Boolean(fixturesTemplate);
  const canRecommend = Boolean(recommendationTemplate);
  const canChangeGw = true;

  const nextEventQuery = useQuery<FplNextEventSummary>({
    queryKey: ["next-event"],
    queryFn: ({ signal }) => fetchNextEvent(signal),
    enabled: canFetchNextEvent && (canFetchSquad || canRecommend || canFetchFixtures),
    // Was `retry: false`, which meant one cold-start 502 from Fly's
    // scale-to-zero wedged /app on a bare "Loading…" for first-time users.
    // Audit U1 — the render now surfaces a retryable error instead.
    retry: 2,
    staleTime: 5 * 60_000,
  });

  // gwResolved is declared later in this component (after the queries) — express the
  // same gate directly here rather than depending on a not-yet-declared binding.
  const chipPlanQuery = useQuery<ChipPlanResponse>({
    // The chip plan is the season's, not a GW's (fetchChipPlan takes none):
    // keyed per entry so browsing gameweeks doesn't refetch it.
    queryKey: ["chipPlan", entryId],
    queryFn: ({ signal }) => fetchChipPlan(entryId, undefined, signal),
    enabled: selectedGW !== null && entryId > 0,
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });

  const nextEventId = nextEventQuery.data?.event_id ?? undefined;
  // The GW in progress, from bootstrap's `is_current`. Previously derived as
  // `nextEventId - 1`, which marks a finished GW as live in the window before
  // the next one is flagged, and yields GW0 pre-season. Fall back to the old
  // arithmetic only while an older backend is still deployed.
  const currentLiveGw =
    typeof nextEventQuery.data?.current_event_id === "number"
      ? nextEventQuery.data.current_event_id
      : nextEventQuery.data?.current_event_id === null
        ? undefined
        : typeof nextEventId === "number"
          ? nextEventId - 1
          : undefined;
  const isLiveGw =
    typeof currentLiveGw === "number" && selectedGW !== null && selectedGW === currentLiveGw;

  const squadQuery = useQuery<FplSquad>({
    queryKey: ["squad", entryId, squadGW],
    queryFn: ({ signal }) => fetchSquad({ entryId, eventId: squadGW! }, signal),
    enabled: canFetchSquad && Number.isFinite(entryId) && entryId > 0 && squadGW !== null,
    placeholderData: (previousData) => previousData,
    // Poll only while the selected GW is actually live. A finished GW's points
    // never change and a future one has none, so polling those is pure waste.
    refetchInterval: isLiveGw ? LIVE_POLL_MS : false,
    refetchOnWindowFocus: isLiveGw,
  });
  const squadUpdatedAt = squadQuery.dataUpdatedAt;

  const fixturesQuery = useQuery<FplTeamFixture[]>({
    queryKey: ["fixtures", selectedGW],
    queryFn: ({ signal }) => fetchFixtures({ eventId: selectedGW! }, signal),
    enabled: canFetchFixtures && selectedGW !== null && selectedGW >= 1 && selectedGW <= 38,
  });

  const fixturesByTeam = useMemo(() => {
    const mapping: Record<string, FplTeamFixture[]> = {};
    for (const fixture of fixturesQuery.data ?? []) {
      const teamShort = fixture.team_short;
      if (!mapping[teamShort]) mapping[teamShort] = [];
      mapping[teamShort].push(fixture);
    }
    return mapping;
  }, [fixturesQuery.data]);

  const buildRecommendationParams = (
    eventId: number,
    overrides?: { chipPlayEventId?: number; chipStrategy?: FplChipStrategy }
  ): TeamRecommendationParams => {
    // The plan steps may override the strategy (flowStrategy): a leftover wildcard
    // preview must not turn the Transfers step's pick into a draft.
    const strategy = overrides?.chipStrategy ?? chipStrategy;
    const wildcardPlayEventId =
      strategy === "wildcard"
        ? overrides?.chipPlayEventId ??
          chipPlayEventId ??
          recommendationMutation.data?.chip_strategy?.play_event_id ??
          eventId
        : undefined;

    return {
      entryId,
      eventId,
      horizonGws: strategy === "free_hit" ? 1 : horizonGws,
      chipStrategy: strategy,
      chipHorizonGws: strategy === "wildcard" ? horizonGws : undefined,
      wildcardPreset: strategy === "wildcard" ? readStoredPreset() : undefined,
      pinnedIds: strategy === "wildcard" ? readHandoff().pinnedIds : undefined,
      excludedIds: strategy === "wildcard" ? readHandoff().excludedIds : undefined,
      chipPlayEventId: wildcardPlayEventId,
      differential:
        strategy === "wildcard" || strategy === "free_hit" ? differential : undefined,
      prioritizeInjured,
      strategy,
      includeTransfers,
      applyTransferCount: 0,
    };
  };

  // True while the pitch can show the user's GW plan. A ZN Pick run then keeps
  // the pitch on the plan instead of flipping to the engine's own lineup, which
  // disagreed with the plan rail (user testing, 2026-11); the toggle still shows it.
  const planOnPitchRef = useRef(false);
  const recommendationView = () => setPitchMode(planOnPitchRef.current ? "squad" : "recommendation");
  const recommendationMutation = useMutation<FplTeamRecommendation, unknown, TeamRecommendationParams>({
    mutationFn: async (params) => fetchTeamRecommendation(params),
    onSuccess: (data, params) => {
      // A plain pick goes in the shared cache: it outlives a page change, and
      // the Fixture Planner reads the same answer.
      const key = znPickKeyFor(params);
      if (key) queryClient.setQueryData(key, data);
      if (data.chip_strategy?.selected === "wildcard" && typeof data.chip_strategy.play_event_id === "number") {
        setChipPlayEventId(data.chip_strategy.play_event_id);
      }
      recommendationView();
    },
  });
  const resetRecommendation = () => {
    recommendationMutation.reset();
  };

  useEffect(() => {
    if (didApplyNextGwDefault) return;
    if (!nextEventQuery.isFetched) return;


    // A failed next-event call is not off-season. Latching the GW-38 placeholder
    // here (and persisting it) is how a transient backend outage left the app
    // permanently opening on GW38: the placeholder was written to localStorage as
    // if the user had chosen it, and every later visit started there. Leave the GW
    // alone and stay unlatched so the real default applies once the API recovers.
    if (nextEventQuery.isError) return;

    const nextGw = nextEventQuery.data?.event_id;
    if (Number.isFinite(nextGw) && nextGw !== null && nextGw >= 1 && nextGw <= 38) {
      // Open on the live GW (current in-progress) so the user sees real scores first.
      // They can navigate forward to plan transfers for the next GW.
      const liveGw = clampGw(
        typeof nextEventQuery.data?.current_event_id === "number"
          ? nextEventQuery.data.current_event_id
          : nextGw - 1,
      );
      setSelectedGW(liveGw);
      setSquadGW(liveGw);
    } else {
      // Genuinely off-season: the API answered and has no upcoming gameweek.
      // isOffSeason (below) gates whether the pitch or the off-season card renders.
      setSelectedGW(38);
      setSquadGW(38);
    }

    setPitchMode("squad");
    recommendationMutation.reset();
    setDidApplyNextGwDefault(true);
  }, [
    didApplyNextGwDefault,
    nextEventQuery.data?.event_id,
    nextEventQuery.data?.current_event_id,
    nextEventQuery.isFetched,
    nextEventQuery.isError,
    recommendationMutation,
  ]);

  // Root cause of the GW-navigation wedge (see BACKLOG P0): when the backend can't
  // fetch picks for the requested event_id (deterministically for future GWs mid-season
  // — FPL has no picks yet — or transiently for historical GWs on upstream hiccups) it
  // silently substitutes the nearest available GW's squad (200 OK, different event_id).
  // A since-removed effect here used to adopt that returned event_id into squadGW while
  // selectedGW stayed put, desyncing the GW nav from the squad actually rendered with no
  // indication anything was off ("bounce-back"/"wedge").
  //
  // The fix: never mutate GW state from a response. A substitution is detected as a
  // derived value and surfaced as an informational banner on the pitch (the returned
  // squad still renders — for future GWs "your latest squad" is the correct planning
  // basis, which is why the backend substitutes at all). The settled-state guards
  // (placeholder/fetching) stop the banner flashing mid-navigation while the previous
  // GW's data is shown as placeholder.
  const returnedSquadGw = squadQuery.data?.event_id;
  const squadSubstituted =
    pitchMode === "squad" &&
    !squadQuery.isPlaceholderData &&
    !squadQuery.isFetching &&
    squadQuery.isSuccess &&
    typeof returnedSquadGw === "number" &&
    squadGW !== null &&
    returnedSquadGw !== squadGW;
  // FPL reissues entry ids each season, so a stored id can resolve to a
  // different manager. Compare what the squad payload says the entry is now
  // against the snapshot taken when the user linked it.
  const identityCheck = useMemo(
    () =>
      checkEntryIdentity(
        profile
          ? {
              managerName: profile.managerName,
              teamName: profile.teamName,
              joinedTime: profile.joinedTime,
            }
          : null,
        squadQuery.data?.entry ?? null,
      ),
    [profile, squadQuery.data?.entry],
  );

  // Real scores belong on the pitch only when the squad shown is the one the
  // user asked for AND that gameweek has actually started. A future GW renders
  // the substituted latest squad; painting its points under a "GW3" heading
  // claims a score that doesn't exist yet.
  const showActualPoints =
    pitchMode === "squad" &&
    !squadSubstituted &&
    typeof currentLiveGw === "number" &&
    selectedGW !== null &&
    selectedGW <= currentLiveGw;

  const freeHitRevertedFrom = squadQuery.data?.free_hit_reverted_from;
  const substitutionNotice = !squadSubstituted
    ? undefined
    : typeof freeHitRevertedFrom === "number"
      ? `Your GW ${freeHitRevertedFrom} Free Hit squad lasted one week — showing your permanent squad (GW ${returnedSquadGw}).`
      : // FPL publishes a GW's team only after its deadline; "aren't available
        // yet" read like an error (user testing, 2026-11).
        `FPL shows your GW ${squadGW} team after the deadline, so this starts from your GW ${returnedSquadGw} squad.`;

  useEffect(() => {
    if (chipStrategy !== "wildcard" && chipPlayEventId !== undefined) {
      setChipPlayEventId(undefined);
    }
  }, [chipPlayEventId, chipStrategy]);

  useEffect(() => {
    try {
      localStorage.setItem("fpl_entry_id", String(entryId));
      // Only persist a GW the API actually confirmed. Storing a placeholder from
      // a failed fetch makes it the user's remembered choice forever.
      if (selectedGW !== null && nextEventQuery.isSuccess) {
        localStorage.setItem("fpl_selected_gw", String(selectedGW));
      }
      localStorage.setItem("fpl_horizon_gws", String(horizonGws));
      if (typeof chipPlayEventId === "number") {
        localStorage.setItem("fpl_chip_play_event_id", String(chipPlayEventId));
      } else {
        localStorage.removeItem("fpl_chip_play_event_id");
      }
      localStorage.setItem("fpl_differential", String(differential));
      localStorage.setItem("fpl_prioritize_injured", String(prioritizeInjured));
    } catch {
      // ignore
    }
  }, [entryId, selectedGW, horizonGws, chipStrategy, chipPlayEventId, differential,
      nextEventQuery.isSuccess, prioritizeInjured]);

  // Set by a chip pick that changes the strategy: the wildcard draft has to be
  // fetched even when ZN Pick hasn't run yet this session.
  const runOnStrategyChange = useRef(false);
  const answerShown = useRef(false);
  // Set by the Transfers step's horizon control, which reruns for the deadline
  // GW itself (pendingHorizonRerun): this effect must not run a second request.
  const skipSettingsRerun = useRef(false);
  useEffect(() => {
    const forced = runOnStrategyChange.current;
    runOnStrategyChange.current = false;
    if (skipSettingsRerun.current) {
      skipSettingsRerun.current = false;
      return;
    }
    // answerShown: an answer was on screen before this change (ZN Pick's own
    // run, or the shared cache after a reload / a visit to another page).
    if (!answerShown.current && !forced) return;
    if (recommendationMutation.isPending) return;

    const nextChipPlayEventId =
      chipStrategy === "wildcard"
        ? recommendationMutation.data?.chip_strategy?.play_event_id ?? chipPlayEventId ?? selectedGW
        : undefined;

    if (chipStrategy === "wildcard" && nextChipPlayEventId !== chipPlayEventId) {
      setChipPlayEventId(nextChipPlayEventId);
    }

    recommendationMutation.mutate(
      buildRecommendationParams(selectedGW, {
        chipPlayEventId: nextChipPlayEventId,
      })
    );
    recommendationView();
    // Every setting the request carries reruns an answer already on screen, so
    // a toggle never leaves stale advice until the next click.
  }, [horizonGws, chipStrategy, prioritizeInjured, differential]);

  // Don't render the app until we know which GW to show — avoids the fallback flash.
  const gwResolved = selectedGW !== null;
  const gwGateState = resolveGwGateState({
    gwResolved,
    nextEventError: nextEventQuery.isError,
    nextEventFetching: nextEventQuery.isFetching,
  });

  // isSuccess (not isFetched) — a failed next-event fetch must show the error path,
  // not a false "off-season" card.
  const isOffSeason = nextEventQuery.isSuccess && !Number.isFinite(nextEventQuery.data?.event_id);

  // ---- The GW plan (v2 flow) --------------------------------------------------
  // One client-side plan for the deadline GW. The pitch, the rail, the panel and
  // every step read it; only resetPlan() rebuilds the squad. It is keyed by the
  // deadline GW (not the GW on screen) and seeded from the latest picks — the
  // squad on screen counts as "latest" only when it is the live GW's or later,
  // so browsing back to GW20 never reseeds the plan from GW20's team.
  const deadlineGw = typeof nextEventId === "number" ? nextEventId : undefined;
  const squadIsLatest = isLatestSquad({
    squadEventId: squadQuery.data?.event_id,
    deadlineGw,
    placeholder: squadQuery.isPlaceholderData,
    freeHitRevertedFrom: squadQuery.data?.free_hit_reverted_from,
  });
  const [latestSquad, setLatestSquad] = useState<FplSquad | undefined>(undefined);
  useEffect(() => {
    if (squadIsLatest && squadQuery.data) setLatestSquad(squadQuery.data);
  }, [squadIsLatest, squadQuery.data]);
  useEffect(() => {
    setLatestSquad(undefined);
  }, [entryId]);
  const { user } = useAuth();
  const planStore = useGwPlanStore({ entryId, gw: deadlineGw ?? 0, squad: squadIsLatest ? squadQuery.data : undefined, userId: user?.id ?? null });
  const { plan, base: basePlan, setPlan, resetPlan } = planStore;

  // The recommendation informs the plan only when it was run for the deadline GW.
  // ...and fits the plan: a wildcard / free-hit draft has no transfer verdict, so it
  // only counts when the plan plays that chip (recFitsPlan).
  // ZN Pick's last plain answer for the deadline GW, from the shared cache
  // (znPickCache): read, never fetched here, so a reload or a visit to the
  // Fixture Planner doesn't send the steps back to "Run ZN Pick".
  const cachedPickQuery = useQuery<FplTeamRecommendation>({
    queryKey: znPickKey(entryId, deadlineGw, horizonGws, prioritizeInjured),
    queryFn: () => Promise.reject(new Error("ZN Pick runs through the mutation")),
    enabled: false,
  });
  const cachedPick = chipStrategy === "none" ? cachedPickQuery.data : undefined;
  const latestAnswer = recommendationMutation.data ?? (recommendationMutation.isPending ? undefined : cachedPick);
  const planRec =
    latestAnswer &&
    latestAnswer.event_id === deadlineGw &&
    recFitsPlan(latestAnswer, plan?.chip ?? null)
      ? latestAnswer
      : undefined;
  // The strategy the plan steps run ZN Pick with.
  const stepStrategy = flowStrategy(chipStrategy, plan?.chip ?? null);

  // Persist only what the plan stands behind: a wildcard preview is for this
  // visit, so a reload doesn't open on a draft the plan never chose. Waits for
  // the plan, else a saved wildcard would be overwritten before plan.chip loads.
  const planLoaded = Boolean(plan);
  useEffect(() => {
    if (!planLoaded) return;
    try {
      localStorage.setItem("fpl_chip_strategy", stepStrategy);
      localStorage.setItem("fpl_transfer_strategy", stepStrategy);
    } catch {
      // ignore
    }
  }, [stepStrategy, planLoaded]);
  // A saved (locked) plan isn't rewritten by the stale-pick effect; read past a stale pick here too.
  const planPick = plan && !pickIsStale(plan, planRec) ? plan.pick ?? null : null;
  const planCustom = plan?.custom ?? null;
  // A "make" plan keeps the moves it applied (plan.made): ZN Pick's answer is
  // gone after a reload or a tab switch, and a saved plan must not change on a rerun.
  const movesFromMade = plan ? usesMadeMoves(plan, planRec) : false;
  const planMoves = useMemo(
    () => (plan ? planMovesFor(plan, planRec, planPick) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [planRec, planPick, planCustom, plan?.transfer, plan?.made, plan?.locked],
  );
  const planWildcardSquad = plan?.wildcardSquad;
  const planMade = plan?.transfer === "make" ? plan.made?.moves ?? null : null;
  const playerLookup = useMemo(
    () => buildPlayerLookup(latestSquad ?? squadQuery.data, planRec, planWildcardSquad, planCustom, planMade),
    [latestSquad, squadQuery.data, planRec, planWildcardSquad, planCustom, planMade],
  );
  const resolvedPlan = useMemo(() => (plan ? resolvePlan(plan, planMoves, playerLookup) : null), [plan, planMoves, playerLookup]);
  // Derived, never stored: "make" applies the verdict's moves, nothing else does.
  // The backend's step squads follow ZN Pick's moves, so a picked runner-up uses none.
  const appliedTransferCount = plan?.transfer === "make" && !planPick && !planCustom && !movesFromMade ? planMoves.length : 0;
  const { canUseWildcardDrafter } = useEntitlement();
  const chipOpts = useMemo(
    () =>
      resolvedPlan && typeof deadlineGw === "number"
        ? chipOptions({
            resolved: resolvedPlan,
            lookup: playerLookup,
            chipPlan: chipPlanQuery.data,
            gw: deadlineGw,
            wildcardAllowed: canUseWildcardDrafter,
            pickPending: recommendationMutation.isPending,
          })
        : [],
    [resolvedPlan, playerLookup, chipPlanQuery.data, deadlineGw, canUseWildcardDrafter, recommendationMutation.isPending],
  );
  const freeHitGain = chipOpts.find((o) => o.chip === "free_hit")?.gain ?? null;
  const planProjected = resolvedPlan && plan ? projectPlan(resolvedPlan, playerLookup, plan.chip, freeHitGain) : null;
  const baseProjected = basePlan ? projectPlan(resolvePlan(basePlan, []), playerLookup, null) : null;
  const planDelta =
    typeof planProjected === "number" && typeof baseProjected === "number" ? Math.round((planProjected - baseProjected) * 10) / 10 : undefined;
  const planChanges = plan && basePlan ? countChanges(plan, basePlan, planMoves) : 0;
  // The right-hand Summary reads the same plan as the rail and the pitch.
  const planSummary = useMemo(() => {
    if (!plan || !resolvedPlan) return null;
    const p = (id: number) => playerLookup[id];
    const cap = p(resolvedPlan.cap);
    const vice = p(resolvedPlan.vice);
    if (!cap || !vice) return null;
    const count = (pos: string) => resolvedPlan.xi.filter((id) => p(id)?.pos === pos).length;
    return {
      projected: planProjected,
      delta: planDelta,
      captain: { name: cap.web_name, team: cap.team_short, xpts: cap.xpts },
      vice: { name: vice.web_name, team: vice.team_short },
      chip: plan.chip && plan.chip !== "none" ? CHIP_LABELS[plan.chip] : null,
      formation: [count("DEF"), count("MID"), count("FWD")],
    };
  }, [plan, resolvedPlan, playerLookup, planProjected, planDelta]);
  const planDirty = Boolean(plan && (planChanges > 0 || plan.transfer !== null || plan.chip !== null || Object.keys(plan.reviewed).length > 0));

  // Steps route as /app/plan/:step; /app is the squad overview.
  const { step: stepParam } = useParams();
  const step: PlanStep = isPlanStep(stepParam) ? stepParam : "squad";
  const navigate = useNavigate();
  const location = useLocation();
  // "Use in my plan" on the Fixture Planner: its trial swaps arrive as router
  // state and become the plan's transfer once the plan for that GW is loaded.
  // Not on a wildcard plan (the draft is its transfers).
  const plannerHandoff = (location.state as { plannerMoves?: { gw: number; custom: CustomMoves } } | null)?.plannerMoves;
  useEffect(() => {
    if (!plannerHandoff || !plan || plannerHandoff.gw !== deadlineGw) return;
    if (!plan.wildcardSquad?.length) {
      const lookup = buildPlayerLookup(latestSquad ?? squadQuery.data, planRec, null, plannerHandoff.custom);
      setPlan((p) => customMovesPatch(p, plannerHandoff.custom, lookup));
    }
    navigate(location.pathname, { replace: true, state: null });
  }, [plannerHandoff, plan, deadlineGw, latestSquad, squadQuery.data, planRec, setPlan, navigate, location.pathname]);
  const goStep = (s: PlanStep) => {
    setSwapSelection(null);
    setBenchMessage(null);
    // Entering the flow ends a wildcard preview. Its draft doesn't fit the plan,
    // so drop it and switch strategy without running: the steps wait for the user
    // to ask (a horizon button or Run ZN Pick), never run on entry (user testing, 2026-11).
    // With no answer held, the strategy effect has nothing to rerun.
    if (s !== "squad" && stepStrategy !== chipStrategy) {
      resetRecommendation();
      if (typeof deadlineGw === "number") {
        setSelectedGW(deadlineGw);
        setSquadGW(deadlineGw);
      }
      setChipStrategy(stepStrategy);
    }
    navigate(s === "squad" ? "/app" : `/app/plan/${s}`);
  };

  useEffect(() => {
    try {
      localStorage.setItem("fpl_captain_goal", captainGoal);
    } catch {
      // ignore
    }
  }, [captainGoal]);

  // The step views (flow handoff §3). Everything here reads the plan; nothing
  // refetches the squad.
  const transferOpts = useMemo(() => (planRec ? transferOptions(planRec) : null), [planRec]);
  const planPosOf = (id: number) => playerLookup[id]?.pos ?? "MID";
  const captainLab = useMemo(() => {
    if (!planRec || !resolvedPlan) return null;
    const pool = [...resolvedPlan.xi, ...resolvedPlan.bench].map((id) => playerLookup[id]).filter(Boolean);
    return buildCaptainLab(planRec, captainGoal, resolvedPlan.cap, {
      pool,
      benchedIds: new Set(resolvedPlan.bench),
      viceId: resolvedPlan.vice,
      currentCaptainId: basePlan?.cap ?? null,
    });
  }, [planRec, resolvedPlan, playerLookup, captainGoal, basePlan?.cap]);
  // The "ZN Pick says" card on the squad step: the same answer, captain lab and
  // chip cards the steps read, so it never names a different move (2026-12-05).
  const znAdvisor = useMemo(
    () =>
      plan
        ? buildZnAdvisor({
            plan,
            planMoves,
            transferOpts,
            captainLab,
            planCaptainId: resolvedPlan?.cap ?? null,
            nameOf: (id) => playerLookup[id]?.web_name,
            chipOpts,
            pending: recommendationMutation.isPending,
          })
        : null,
    [plan, planMoves, transferOpts, captainLab, resolvedPlan?.cap, playerLookup, chipOpts, recommendationMutation.isPending],
  );
  const planWarnings = resolvedPlan ? reviewWarnings(resolvedPlan) : [];
  const captainNoticeList = useMemo(
    () => (plan && resolvedPlan ? captainNotices({ plan, resolved: resolvedPlan, lookup: playerLookup, chipPlan: chipPlanQuery.data }) : []),
    [plan, resolvedPlan, playerLookup, chipPlanQuery.data],
  );
  const wildcardTransfers = useMemo(() => {
    if (plan?.chip === "wildcard" && !plan.wildcardSquad?.length) return "pending" as const;
    const wc = plan && basePlan ? wildcardMoves(plan, basePlan) : null;
    if (!wc) return null;
    const name = (id: number) => playerLookup[id]?.web_name ?? `#${id}`;
    return { out: wc.out.map(name), in: wc.in.map(name) };
  }, [plan, basePlan, playerLookup]);
  const deadlineRemaining = useCountdown(nextEventQuery.data?.deadline_time_utc);
  const countdownText = deadlineRemaining !== null && deadlineRemaining > 0 ? formatCountdown(deadlineRemaining) : "";

  const makeCaptain = (id: number) => setPlan((p) => armbandPick(p, "cap", toPlanId(id, planMoves), planMoves));
  const makeVice = (id: number) => setPlan((p) => armbandPick(p, "vice", toPlanId(id, planMoves), planMoves));
  const changeGoal = (g: CaptainGoal) => setCaptainGoal(g);

  const armSwap = (id: number | null) => {
    setSwapSelection(id);
    setBenchMessage(id === null ? null : { text: `Tap a highlighted starter to bring ${playerLookup[id]?.web_name ?? "him"} on.`, tone: "primary" });
  };
  const starterState = swapSelection !== null && resolvedPlan
    ? (id: number) => (swapCheck(resolvedPlan.xi, swapSelection, id, planPosOf) ? ("invalid" as const) : ("valid" as const))
    : undefined;
  const onStarterClick = (starterId: number) => {
    if (swapSelection === null || !resolvedPlan || !plan) return;
    const rule = swapCheck(resolvedPlan.xi, swapSelection, starterId, planPosOf);
    if (rule) {
      setBenchMessage({ text: rule, tone: "warning" });
      return;
    }
    const next = swapPlayers(plan, toPlanId(swapSelection, planMoves), toPlanId(starterId, planMoves));
    setPlan({ xi: next.xi, bench: next.bench });
    const inName = playerLookup[swapSelection]?.web_name ?? "He";
    const outName = playerLookup[starterId]?.web_name ?? "the starter";
    const capOut = starterId === resolvedPlan.cap;
    setBenchMessage(
      capOut
        ? { text: `${inName} is in for ${outName}. Your captain is now on the bench, so pick a new one.`, tone: "danger" }
        : { text: `${inName} is in for ${outName}.`, tone: "accent" },
    );
    setSwapSelection(null);
  };
  const onMoveBench = (index: number, dir: -1 | 1) => {
    if (!plan) return;
    const next = moveBench(plan, index, dir);
    if (next !== plan) setPlan({ bench: next.bench });
  };
  // A rerun can change the moves under a "make" plan; keep the promoted starter in step.
  useEffect(() => {
    if (!plan || plan.locked || Object.keys(playerLookup).length === 0) return;
    // A rerun that no longer lists the picked runner-up falls back to ZN Pick's move, visibly.
    if (pickIsStale(plan, planRec)) {
      setPlan((p) => transferPickPatch(p, p.transfer, null, planRec, playerLookup));
      return;
    }
    const patch = reconcilePromotion(plan, planMoves, playerLookup) ?? reconcileArmband(plan, planMoves, playerLookup);
    if (patch) {
      setPlan(patch);
      return;
    }
    // Record what "make" applies, so it survives a reload and a saved plan keeps it.
    const made = madeMovesPatch(plan, planRec, planPick);
    if (made) setPlan(made);
  }, [plan, planRec, planPick, planMoves, playerLookup, setPlan]);
  // ZN Pick's eleven for the plan's fifteen: the Bench step proposes it, so the
  // saved plan and the pitch's ZN Pick view no longer disagree on the formation.
  const znXi = useMemo(() => (resolvedPlan ? znLineup(resolvedPlan, playerLookup, planRec) : null), [resolvedPlan, playerLookup, planRec]);
  const adoptZnLineup = () => {
    if (!plan || !znXi) return;
    const patch = znLineupPatch(plan, znXi, planMoves, playerLookup);
    setPlan(patch);
    setSwapSelection(null);
    const capMoved = patch.cap !== plan.cap;
    const shownId = (pid: number) => (plan.transfer === "make" ? planMoves.find((m) => m.sell.id === pid)?.buy.id ?? pid : pid);
    setBenchMessage({
      text: capMoved
        ? `ZN Pick's lineup is in. Your captain is on the bench now, so the armband moved to ${playerLookup[shownId(patch.cap!)]?.web_name ?? "your best starter"}.`
        : "ZN Pick's lineup is in.",
      tone: capMoved ? "warning" : "accent",
    });
  };
  const benchSuggestion = useMemo(() => {
    if (!plan || !resolvedPlan) return null;
    const shown = new Map(plan.bench.map((id, i) => [id, resolvedPlan.bench[i]]));
    const order = suggestedBench(plan.bench, (id) => playerLookup[shown.get(id) ?? id]?.xpts);
    return order.every((id, i) => id === plan.bench[i]) ? null : order;
  }, [plan, resolvedPlan, playerLookup]);

  // ZN Pick is the default on the Captain and Bench steps (Ziad, 2026-12-04):
  // arriving there puts ZN Pick's captain / eleven / bench order in the plan,
  // until the user picks something else (znCaptainDefault / znLineupDefault).
  const znCapPlanId = captainLab?.znPickId != null ? toPlanId(captainLab.znPickId, plan?.transfer === "make" ? planMoves : []) : null;
  useEffect(() => {
    if (step !== "captain" || !plan) return;
    const patch = znCaptainDefault(plan, znCapPlanId, planMoves);
    if (patch) setPlan(patch);
  }, [step, plan, znCapPlanId, planMoves, setPlan]);
  useEffect(() => {
    if (step !== "bench" || !plan || !resolvedPlan || Object.keys(playerLookup).length === 0) return;
    const target = znXi ? znLineupPatch(plan, znXi, planMoves, playerLookup) : benchSuggestion ? { bench: benchSuggestion } : null;
    const patch = znLineupDefault(plan, target);
    if (!patch) return;
    setPlan(patch);
    if (patch.xi || patch.bench) {
      const formation = znXi ? ` (${znXi.formation.join("-")})` : "";
      setBenchMessage({ text: `ZN Pick's lineup${formation} and bench order are in. Swap or reorder to change them.`, tone: "accent" });
    }
  }, [step, plan, resolvedPlan, znXi, benchSuggestion, planMoves, playerLookup, setPlan]);


  // The cached answer is the deadline GW's: it shows only while that GW is on screen.
  const shownAnswer = recommendationMutation.data ?? (selectedGW === deadlineGw && !recommendationMutation.isPending ? cachedPick : undefined);
  useEffect(() => {
    answerShown.current = Boolean(shownAnswer);
  });
  const activeRecommendation = useMemo(() => {
    const rec = shownAnswer;
    if (!rec) return undefined;

    const steps = Array.isArray(rec.squad_with_transfers_steps) ? rec.squad_with_transfers_steps : [];
    if (steps.length === 0) return rec;

    const maxStep = Math.max(0, steps.length - 1);
    const targetCount = Math.min(Math.max(0, appliedTransferCount), maxStep);
    const fallbackStep = steps[targetCount];
    const selectedStep = steps.find((step) => step.applied_count === targetCount) ?? fallbackStep;
    if (!selectedStep) return rec;

    return {
      ...rec,
      transfer_application: selectedStep.transfer_application ?? rec.transfer_application,
      transfer_impact: selectedStep.transfer_impact ?? rec.transfer_impact,
      squad_with_transfers: selectedStep,
    };
  }, [appliedTransferCount, shownAnswer]);

  // On the deadline GW the squad view is the plan: the user's XI, bench order
  // and armbands with the transfer decision applied. Other GWs render their
  // own picks as before.
  const planTeam = useMemo(
    () => (plan && resolvedPlan && latestSquad && selectedGW === deadlineGw ? planToTeam(latestSquad, resolvedPlan, playerLookup) : undefined),
    [plan, resolvedPlan, latestSquad, selectedGW, deadlineGw, playerLookup],
  );
  planOnPitchRef.current = Boolean(planTeam);
  // The bench step always shows the plan, whatever GW the squad view is on.
  const benchTeam = useMemo(
    () => (plan && resolvedPlan && latestSquad ? planToTeam(latestSquad, resolvedPlan, playerLookup) : undefined),
    [plan, resolvedPlan, latestSquad, playerLookup],
  );
  const activeTeam = useMemo(() => {
    // The Captain step's ZN Pick wears the armband here too, so the toggle
    // never names a different captain from the one the flow proposed.
    if (pitchMode === "recommendation" && activeRecommendation) return withZnCaptain(activeRecommendation, captainLab?.znPickId ?? null);
    return planTeam ?? squadQuery.data;
  }, [pitchMode, activeRecommendation, planTeam, squadQuery.data, captainLab?.znPickId]);

  const activeError =
    pitchMode === "recommendation"
      ? recommendationMutation.error
      : squadQuery.error;

  const activeErrorMessage = useMemo(() => {
    if (!activeError) return undefined;
    if (activeError instanceof Error) return activeError.message;
    return String(activeError);
  }, [activeError]);

  const recommendErrorMessage = useMemo(() => {
    const err = recommendationMutation.error;
    if (!err) return undefined;
    if (err instanceof Error) return err.message;
    return String(err);
  }, [recommendationMutation.error]);

  const isLoading =
    pitchMode === "recommendation"
      ? recommendationMutation.isPending
      : squadQuery.isFetching;

  const setGwAndReset = (gw: number) => {
    setSelectedGW(gw);
    setSquadGW(gw);
    const shouldRefreshRecommendation =
      Boolean(recommendationMutation.data) &&
      (pitchMode === "recommendation" || chipStrategy !== "none");

    if (shouldRefreshRecommendation) {
      const nextChipPlayEventId =
        chipStrategy === "wildcard"
          ? chipPlayEventId ?? recommendationMutation.data?.chip_strategy?.play_event_id ?? gw
          : undefined;
      recommendationView();
      recommendationMutation.mutate(
        buildRecommendationParams(gw, { chipPlayEventId: nextChipPlayEventId })
      );
      return;
    }

    setPitchMode("squad");
    resetRecommendation();
  };

  const setEntryAndReset = (value: number, identity?: FplEntryIdentity | null) => {
    setEntryId(value);
    setSquadGW(selectedGW);
    setChipPlayEventId(undefined);
    setPitchMode("squad");
    resetRecommendation();
    // The identity snapshot rides along with the id: without it a season
    // rollover is undetectable and the app renders a stranger's squad.
    if (value > 0) {
      void saveEntryId(value, identity
        ? {
            managerName: identity.manager_name ?? null,
            teamName: identity.team_name ?? null,
            joinedTime: identity.joined_time ?? null,
          }
        : undefined);
    }
  };

  // Resolved GW for rendering — pre-resolution placeholder; gwResolved gates rendering
  const resolvedGW = selectedGW ?? 38;

  // "Optimize my squad" is a pre-first-deadline action: only surface it when the
  // current recommendation reports pre_first_deadline (unlimited free swaps, no hits).
  const showOptimize =
    recommendationMutation.data?.pre_first_deadline === true &&
    Number.isFinite(entryId) &&
    entryId > 0;

  // After Apply persists the optimized squad server-side, refetch the squad and
  // re-run the recommendation so the pitch + insights reflect the new squad.
  const handleOptimizeApplied = () => {
    void queryClient.invalidateQueries({ queryKey: ["squad", entryId, squadGW] });
    const nextChipPlayEventId = chipStrategy === "wildcard" ? resolvedGW : undefined;
    if (chipStrategy === "wildcard") {
      setChipPlayEventId(nextChipPlayEventId);
    }
    recommendationView();
    recommendationMutation.mutate(
      buildRecommendationParams(resolvedGW, { chipPlayEventId: nextChipPlayEventId })
    );
  };

  // A live gameweek cannot be planned — FPL has no picks for it yet. The old UI
  // disabled the button and told the user to go change the gameweek themselves.
  // Do it for them: the same constraint, expressed as the next step.
  const planGw = isLiveGw ? clampGw((currentLiveGw ?? resolvedGW) + 1) : resolvedGW;

  /** Ask ZN Pick again for the deadline GW — the steps' and the GW bar's rerun. */
  const rerunPick = () => {
    if (typeof deadlineGw !== "number") return;
    setSelectedGW(deadlineGw);
    setSquadGW(deadlineGw);
    // The squad view honours a wildcard preview; the steps run what the plan plays.
    runRecommendation(deadlineGw, step === "squad" ? chipStrategy : stepStrategy);
  };

  const runRecommendation = (eventId: number, strategy: FplChipStrategy = chipStrategy) => {
    const nextChipPlayEventId = strategy === "wildcard" ? eventId : undefined;
    if (strategy === "wildcard") setChipPlayEventId(nextChipPlayEventId);
    recommendationMutation.mutate(
      buildRecommendationParams(eventId, { chipPlayEventId: nextChipPlayEventId, chipStrategy: strategy })
    );
  };

  const handlePrimaryRecommend = () => {
    if (planGw !== resolvedGW) {
      // Move the view forward too, so the pitch and the result agree.
      // Deliberately not switching to squad mode first: the requested GW has no
      // picks yet, so the squad view would render the substituted latest squad
      // under a "GW3" heading for the length of the request, then flip to the
      // recommendation. Staying put until the result lands avoids that flash.
      setSelectedGW(planGw);
      setSquadGW(planGw);
    }
    runRecommendation(planGw);
  };

  // The Chip step's pick. A wildcard (in or out) changes ZN Pick's strategy for the
  // deadline GW; the strategy effect reruns the recommendation, whose pitch is the
  // wildcard draft.
  const switchStrategyForDeadline = (next: FplChipStrategy) => {
    runOnStrategyChange.current = true;
    if (typeof deadlineGw === "number") {
      setSelectedGW(deadlineGw);
      setSquadGW(deadlineGw);
    }
    setChipStrategy(next);
  };
  const runWildcardDraft = () => {
    if (typeof deadlineGw !== "number") return;
    setSelectedGW(deadlineGw);
    setSquadGW(deadlineGw);
    recommendationMutation.mutate(buildRecommendationParams(deadlineGw, { chipStrategy: "wildcard" }));
  };
  const handlePickChip = (chip: Exclude<PlanChip, null>) => {
    // Going back to the Chip step: a wildcard switch resets the later steps, so ask first.
    const warning = plan && basePlan ? chipSwitchWarning(plan, basePlan, chip) : null;
    if (warning && !window.confirm(warning)) return;
    const pick = chipPick(chip, chipStrategy);
    if (pick.chipStrategy !== null) switchStrategyForDeadline(pick.chipStrategy);
    // Already on the wildcard strategy (a preview or a hand-off): no strategy
    // change to rerun on, so ask for the draft directly.
    else if (chip === "wildcard" && !plan?.wildcardSquad) runWildcardDraft();
    // Triple Captain goes on its own player: playing it hands him the armband.
    const tcCap = chip === "triple_captain" ? chipOpts.find((o) => o.chip === "triple_captain")?.capId : undefined;
    if (tcCap !== undefined) {
      const pid = toPlanId(tcCap, planMoves);
      setPlan((p) => ({ ...pick.patch, cap: pid, vice: p.vice === pid ? p.cap : p.vice }));
    } else {
      setPlan(pick.patch);
    }
    if (pick.goTo) goStep(pick.goTo);
  };


  // "Use this squad" on the Wildcard page: the plan plays the wildcard and builds
  // that draft once (the click is the request, so this is not a step auto-run).
  useEffect(() => {
    if (!planLoaded || typeof deadlineGw !== "number") return;
    const handoff = takeHandoffRequest();
    if (!handoff) return;
    setChipStrategy("wildcard");
    // The exact 15 the page showed; rebuild only when it wasn't handed over.
    const adopted = handoff.squad ? adoptWildcardDraft(handoff.squad) : null;
    setPlan({ chip: "wildcard", ...(adopted ?? {}) });
    if (!adopted) runWildcardDraft();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planLoaded, deadlineGw]);

  // A wildcard draft for the deadline becomes the plan's squad (saved with the
  // plan, so a reload still shows it); a new draft replaces it, lineup edits on
  // the same 15 don't. Leaving the wildcard puts the real squad back.
  useEffect(() => {
    // A saved plan is the user's: only an unsaved one takes a newer draft.
    if (!plan || plan.chip !== "wildcard" || !planRec || plan.locked) return;
    const cs = planRec.chip_strategy;
    if (!cs?.is_active || cs.selected !== "wildcard" || !isNewWildcardDraft(plan, planRec)) return;
    const patch = adoptWildcardDraft(planRec);
    if (patch) setPlan(patch);
  }, [plan, planRec, setPlan]);
  useEffect(() => {
    if (!plan || !basePlan || plan.chip === "wildcard" || !plan.wildcardSquad) return;
    setPlan(dropWildcardDraft(basePlan));
  }, [plan, basePlan, setPlan]);

  useEffect(() => {
    if (!pendingHorizonRerun) return;
    setPendingHorizonRerun(false);
    if (typeof deadlineGw === "number") rerunPick();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingHorizonRerun, horizonGws]);


  const parameterProps = {
    entryId,
    onEntryIdSubmit: (raw: string) => handleEntryIdSubmit(raw),
    horizonGws,
    onHorizonGwsChange: setHorizonGws,
    chipStrategy,
    planChip: plan?.chip ?? null,
    // The chip is picked only in the Chip step (2026-12, one place per decision).
    onOpenChipStep: () => goStep("chip"),
    differential,
    onDifferentialChange: setDifferential,
    prioritizeInjured,
    onPrioritizeInjuredChange: setPrioritizeInjured,
    canRecommend,
    isRecommending: recommendationMutation.isPending,
    isLiveGw,
    planGw,
    maxHorizon: Math.max(1, 38 - resolvedGW + 1),
    onRecommend: handlePrimaryRecommend,
    recommendErrorMessage,
  };

  // The Command Center's four weekly decisions, derived — never stored — from
  // the plan, with the recommendation and the chip plan as context.
  const weekDecisions = useMemo(
    () =>
      deriveWeekDecisions({
        plan,
        base: basePlan,
        lookup: playerLookup,
        recommendation: planRec,
        chipPlan: chipPlanQuery.data ?? null,
        chipPlanError: chipPlanQuery.isError,
      }),
    [plan, basePlan, playerLookup, planRec, chipPlanQuery.data, chipPlanQuery.isError],
  );
  const reviewRows = plan && basePlan ? reviewSummary(plan, basePlan, planMoves, playerLookup, weekDecisions) : [];
  const planTodo =
    plan && basePlan ? buildTodo(plan, basePlan, planMoves, playerLookup, planHitCost(plan, planRec)) : [];
  const footer = footerFor({ step, plan, decisions: weekDecisions, warnings: planWarnings, gw: deadlineGw ?? planGw });
  const onFooterNext = () => {
    if (!plan) return;
    if (step === "confirm") {
      if (plan.locked) goStep("squad");
      else setPlan({ locked: true });
      return;
    }
    const to = step === "squad" ? firstUnfinishedStep(weekDecisions) : nextStep(step);
    // Start / Next is the user asking to move on: open Transfers / Captain with
    // ZN Pick already working rather than waiting for another click.
    const runPick = shouldRunPickOnAdvance({
      to,
      hasPlanRec: Boolean(planRec),
      pending: recommendationMutation.isPending,
      canRecommend,
      planChip: plan.chip,
    });
    if (step !== "squad") setPlan((p) => ({ reviewed: { ...p.reviewed, [step]: true } }));
    if (to) goStep(to);
    // The steps run what the plan plays (stepStrategy), even when leaving the
    // squad step from a wildcard preview: goStep has just dropped that preview.
    if (runPick && typeof deadlineGw === "number") {
      setSelectedGW(deadlineGw);
      setSquadGW(deadlineGw);
      runRecommendation(deadlineGw, stepStrategy);
    }
  };
  const onFooterBack = () => {
    const prev = prevStep(step);
    if (prev) goStep(prev);
  };
  const header = stepCopy(step, deadlineGw ?? planGw, { locked: Boolean(plan?.locked), desktop: isDesktop });
  const stepHeader =
    step === "captain" && captainLab ? { ...header, title: captainLab.headline, sub: captainLab.subcopy } : header;
  const verdictDetail = activeRecommendation?.transfer_plan_horizon?.verdict_detail;
  const freeTransfers =
    verdictDetail?.ft_before ??
    activeRecommendation?.transfer_plan_horizon?.start_free_transfers ??
    activeRecommendation?.transfers?.transfer_plan?.free_transfers;
  const bank = bankMFromEntryHistory(squadQuery.data?.entry_history);
  // Projected = the plan's own total (client-side, plan-GW xPts); until the
  // recommendation brings those, fall back to the engine's number.
  const projected = planProjected ?? activeRecommendation?.projected_points_with_captain;
  const projectedDelta = planProjected !== null ? planDelta : undefined;
  // "Top N%": place our (client-side) total on the backend's field quantiles so
  // the ring follows a captain swap or bench edit; without the grid, the
  // backend's own figure for the active step, then the base squad.
  const projectedPercentile =
    percentileFromQuantiles(activeRecommendation?.projected_field?.overall_quantiles, projected) ??
    activeRecommendation?.squad_with_transfers?.projected_percentile ??
    activeRecommendation?.projected_percentile ??
    undefined;
  const navbarStats: NavStat[] = [
    ...(typeof bank === "number" ? [{ label: "Bank", value: `£${bank.toFixed(1)}m` }] : []),
    ...(typeof freeTransfers === "number" ? [{ label: "Free transfers", value: String(freeTransfers) }] : []),
  ];

  const handleEntryIdSubmit = async (raw: string): Promise<string | null> => {
    const id = parseEntryIdInput(raw);
    if (id === null) {
      return "That doesn't look like a team ID. Paste the number or your full FPL team URL.";
    }
    // Validated against the entry itself, not against a squad fetch: the picks
    // endpoint 404s for any gameweek that hasn't locked, so checking the squad
    // rejects perfectly valid IDs before a deadline. The lookup also yields the
    // identity snapshot we need to store.
    let identity: FplEntryIdentity | null = null;
    try {
      identity = await fetchEntryIdentity(id);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Only a definitive not-found blocks onboarding; transient/backend
      // errors must not lock the user out — accept and let error states surface.
      if (/\b404\b|no fpl team found|not found/i.test(message)) {
        return "Couldn't find a team with that ID. Double-check it on the FPL site.";
      }
    }
    setEntryAndReset(id, identity);
    return null;
  };

  return (
    <GwPlanValueProvider value={planStore}>
    <div className="flex flex-col h-screen bg-background">
      <Navbar stats={navbarStats} planStatus={plan ? { changes: planChanges, locked: plan.locked } : undefined} />
      {entryId > 0 && gwGateState === "ready" && (
        <div className="fixed inset-x-0 top-14 z-40 border-b border-border bg-background/95 backdrop-blur lg:hidden">
          <StepChips decisions={weekDecisions} step={step} onSelect={goStep} />
        </div>
      )}
      <div className={`flex flex-1 min-h-0 flex-col lg:flex-row overflow-y-auto lg:overflow-hidden ${entryId > 0 && gwGateState === "ready" ? "pt-[106px] lg:pt-14" : "pt-14"}`}>
      {gwGateState === "error" ? (
        // A failed /events/next used to fall through to the "Loading…" branch
        // below and stay there forever (audit U1). Give the user a way out.
        <div className="flex flex-1 items-center justify-center p-6" role="alert">
          <div className="w-full max-w-md">
            <QueryErrorCard
              title="Couldn't reach the FPL Assistant"
              message="The server may be waking up. Try again in a moment."
              onRetry={() => nextEventQuery.refetch()}
              retrying={nextEventQuery.isFetching}
            />
          </div>
        </div>
      ) : gwGateState === "loading" ? (
        // Wait for next-event API before showing anything — prevents fallback-squad flash
        <div className="flex flex-1 items-center justify-center text-muted-foreground text-sm">
          Loading…
        </div>
      ) : (
        <>
      {isDesktop ? (
        <div className="hidden lg:flex shrink-0">
          <CommandRail
            decisions={weekDecisions}
            onSelectStep={goStep}
            activeStep={step}
            onReset={resetPlan}
            dirty={planDirty}
            gw={deadlineGw ?? planGw}
            projected={projected}
            delta={projectedDelta}
            percentile={projectedPercentile}
            top10kAvg={activeRecommendation?.projected_top10k_avg ?? undefined}
            overallAvg={activeRecommendation?.projected_overall_avg ?? undefined}
            parameters={parameterProps}
          />
        </div>
      ) : (
        <>
          {/* The drawer's floating button would sit on the flow footer's Next. */}
          {step === "squad" && <MobileParameterDrawer {...parameterProps} />}
          {/* The drawer closes before the request resolves, and the only other
              place this renders is inside it — so on a phone a failed
              recommendation produced no feedback at all. */}
          {recommendErrorMessage && (
            <div
              role="alert"
              className="lg:hidden mx-3 mt-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive break-words"
            >
              {recommendErrorMessage}
            </div>
          )}
        </>
      )}
      {/* entryId <= 0 falls through to the pitch so the onboarding overlay stays
          reachable during pre-season — otherwise first-run signups in the launch
          window would only ever see the off-season card. */}
      {step !== "squad" && entryId > 0 ? (
        <div className="flex flex-1 flex-col lg:min-h-0 lg:min-w-0">
          <div className="flex-1 px-4 py-5 lg:overflow-y-auto lg:px-8 lg:py-6">
            <div className={`mx-auto flex flex-col gap-4 ${step === "bench" ? "max-w-[1180px]" : "max-w-[880px]"}`}>
              <StepHeader copy={stepHeader} savedBanner={false} />
              {step === "transfers" && (
                <TransfersStep
                  options={transferOpts}
                  value={plan?.transfer ?? null}
                  pick={planPick}
                  onPick={(choice, pick) => setPlan((p) => transferPickPatch(p, choice, pick ?? null, planRec, playerLookup))}
                  loading={recommendationMutation.isPending}
                  error={recommendErrorMessage}
                  onRun={rerunPick}
                  horizonGws={horizonGws}
                  wildcard={wildcardTransfers}
                  custom={planCustom}
                  onClearCustom={() => setPlan((p) => transferPickPatch(p, null, null, planRec, playerLookup))}
                  onHorizonChange={(h) => {
                    // A 1-GW horizon judges this week alone (an injured starter
                    // out for one match is a real move); the rerun uses it.
                    if (h === horizonGws) return;
                    skipSettingsRerun.current = true;
                    setHorizonGws(h);
                    setPendingHorizonRerun(true);
                  }}
                />
              )}
              {step === "captain" &&
                (captainLab ? (
                  <CaptainStep
                    lab={captainLab}
                    goal={captainGoal}
                    onGoal={changeGoal}
                    onMakeCaptain={makeCaptain}
                    onMakeVice={makeVice}
                    notices={captainNoticeList}
                    onDropTripleCaptain={() => setPlan({ chip: "none" })}
                  />
                ) : (
                  <RunPickCard
                    idle="Run ZN Pick to see your captain options."
                    working="Projecting your captain options…"
                    loading={recommendationMutation.isPending}
                    error={recommendErrorMessage}
                    onRun={rerunPick}
                  />
                ))}
              {step === "bench" && resolvedPlan && plan && (
                // Pitch and bench side by side on desktop, so the bench order is in view
                // without scrolling past the pitch; stacked on a phone.
                <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
                  {benchTeam && (
                    <PitchVisualization
                      team={benchTeam}
                      requestedGw={deadlineGw ?? planGw}
                      onRequestedGwChange={() => {}}
                      gwSelectable={false}
                      compact
                      hideBench
                      fixturesByTeam={fixturesByTeam}
                      incoming={resolvedPlan.incoming}
                      starterState={starterState}
                      onStarterClick={onStarterClick}
                    />
                  )}
                  <BenchStep
                    resolved={resolvedPlan}
                    lookup={playerLookup}
                    swapSelection={swapSelection}
                    onSwapSelect={armSwap}
                    onMoveBench={onMoveBench}
                    autoSub={autoSubPreview(resolvedPlan, playerLookup)}
                    message={benchMessage}
                    onApplySuggested={benchSuggestion ? () => setPlan({ bench: benchSuggestion }) : undefined}
                    znLineup={znXi}
                    onUseZnLineup={adoptZnLineup}
                    clashes={lineupClashes(resolvedPlan.xi, playerLookup)}
                  />
                </div>
              )}
              {step === "chip" && plan && <ChipStep options={chipOpts} value={plan.chip} onPick={handlePickChip} />}
              {step === "confirm" && plan && benchTeam && (
                // The squad as planned — XI, bench order, armbands, buys — so the
                // last screen shows exactly what to set in the FPL app.
                <PitchVisualization
                  team={benchTeam}
                  requestedGw={deadlineGw ?? planGw}
                  onRequestedGwChange={() => {}}
                  gwSelectable={false}
                  compact
                  fixturesByTeam={fixturesByTeam}
                  incoming={resolvedPlan?.incoming}
                />
              )}
              {step === "confirm" && plan && (
                <ReviewStep
                  rows={reviewRows}
                  onRow={goStep}
                  warnings={planWarnings}
                  onFix={goStep}
                  projected={planProjected}
                  delta={planDelta}
                  locked={plan.locked}
                  todo={planTodo}
                  gw={deadlineGw ?? planGw}
                  countdown={countdownText}
                />
              )}
              {recommendErrorMessage && step !== "bench" && step !== "transfers" && (step !== "captain" || captainLab) && (
                <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {recommendErrorMessage}
                </div>
              )}
            </div>
          </div>
          <PlanFooter spec={footer} onBack={onFooterBack} onNext={onFooterNext} />
        </div>
      ) : isOffSeason && entryId > 0 ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-sm text-center rounded-2xl border border-border bg-card p-8">
            <h3 className="font-bold text-foreground mb-2">Season hasn't started</h3>
            <p className="text-sm text-muted-foreground">
              The FPL API has no upcoming gameweek yet. Check back when the new season fixtures are live.
            </p>
          </div>
        </div>
      ) : pitchMode === "squad" && squadQuery.isError && !squadQuery.data ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-sm">
            <QueryErrorCard
              message={activeErrorMessage}
              onRetry={() => squadQuery.refetch()}
              retrying={squadQuery.isFetching}
            />
          </div>
        </div>
      ) : (
        // A dedicated column wrapper: this whole branch used to spread the rollover
        // banner, the chip nudge, and PitchVisualization as separate ROW siblings
        // (JSX fragments don't add a DOM node), so on lg+ each one became its own
        // flex-row column and starved PitchVisualization's flex-1 down to ~0px
        // whenever the banner or nudge rendered. Wrapping them in one flex-col here
        // makes this div the flex-row item (taking over PitchVisualization's old
        // flex-1 min-w-0 role) and lets the banner/nudge stack above the pitch
        // inside it instead. min-h-0/flex-1 are lg-only: on mobile the page
        // stacks vertically and a collapsed-height column makes the pitch
        // overlap its siblings.
        <div className="flex flex-col lg:flex-1 lg:min-w-0 lg:min-h-0">
        {/* Desktop only, one line: the navbar pill already says "Saved", and the
            old eyebrow/title/paragraph/banner stack pushed the squad down. */}
        {plan?.locked && typeof deadlineGw === "number" && (
          <div className="mx-auto hidden w-full max-w-5xl px-4 pt-4 lg:block">
            <SavedStrip gw={deadlineGw} />
          </div>
        )}
        {/* No checklist strip on phones: the step chips under the navbar already
            carry the ✓ per decision, and the squad has to show in the first screen. */}
        {identityCheck.status === "rolled-over" && (
          <div className="mx-auto w-full max-w-5xl px-4 pt-4">
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
              {rolloverMessage(identityCheck)}
            </div>
          </div>
        )}
        {/* Wrapper only renders when there's an actionable nudge (mirrors ChipNudgeCard's
            own null-return gate) — an unconditional wrapper would leave a blank padded
            strip above the pitch on every load where there's nothing to show. */}
        {showChipNudge(chipPlanQuery.data?.nudge, chipStrategy, plan?.chip ?? null) && chipPlanQuery.data?.nudge && (
          <div className="mx-auto w-full max-w-5xl px-4 pt-4">
            <ChipNudgeCard
              nudge={chipPlanQuery.data.nudge}
              activeChipStrategy={chipStrategy}
              onOpenChipStep={() => goStep("chip")}
            />
          </div>
        )}
        <PitchVisualization
          entryId={entryId}
          onEntryIdSubmit={handleEntryIdSubmit}
          team={activeTeam}
          requestedGw={resolvedGW}
          onRequestedGwChange={setGwAndReset}
          gwSelectable={canChangeGw}
          isLoading={isLoading}
          errorMessage={activeErrorMessage}
          substitutionNotice={substitutionNotice}
          fixturesByTeam={fixturesByTeam}
          pitchMode={pitchMode}
          onPitchModeChange={setPitchMode}
          squadLabel={planTeam ? "Your plan" : "Squad"}
          incoming={activeTeam === planTeam && resolvedPlan ? resolvedPlan.incoming : undefined}
          hasRecommendation={Boolean(shownAnswer)}
          isLiveGw={isLiveGw}
          updatedAt={squadUpdatedAt}
          showActualPoints={showActualPoints}
          headerAction={
            <>
              {showOptimize && (
                <OptimizeSquadDialog
                  entryId={entryId}
                  horizonGws={horizonGws}
                  onApplied={handleOptimizeApplied}
                />
              )}
              {/* Desktop: one main button, the flow's own action (Start /
                  Continue / review). Re-running ZN Pick sits behind the "more"
                  menu beside it, so the bar never shows two big buttons. */}
              {plan && entryId > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="hidden h-8 w-8 lg:inline-flex"
                      aria-label="More actions"
                      title="More actions"
                      data-testid="gw-bar-more"
                    >
                      {recommendationMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onSelect={rerunPick}
                      disabled={!canRecommend || recommendationMutation.isPending}
                      className="gap-2"
                    >
                      <Zap className="h-3.5 w-3.5" />
                      {recommendationMutation.isPending ? "ZN Pick is working…" : `Re-run ZN Pick for GW${deadlineGw ?? planGw}`}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {plan && entryId > 0 ? (
                <Button
                  size="sm"
                  className={`hidden lg:inline-flex ${footer.variant === "accent" ? "bg-accent text-white hover:bg-accent/90" : ""}`}
                  onClick={onFooterNext}
                  disabled={footer.disabled}
                  title={footer.hint || undefined}
                >
                  {footer.short}
                </Button>
              ) : (
                <Button
                  size="sm"
                  className="hidden lg:inline-flex"
                  onClick={handlePrimaryRecommend}
                  disabled={!canRecommend || !(entryId > 0) || recommendationMutation.isPending}
                  title={planGw !== resolvedGW ? `GW${resolvedGW} is in progress — plan GW${planGw} instead` : undefined}
                >
                  <Zap className="h-3.5 w-3.5" />
                  {recommendationMutation.isPending ? "Working…" : planGw !== resolvedGW ? `Run ZN Pick · GW${planGw}` : "Run ZN Pick"}
                </Button>
              )}
            </>
          }
        />
        {/* Phones only: on desktop the same action sits in the GW bar above. */}
        {entryId > 0 && plan && (
          <div className="lg:hidden">
            <PlanFooter spec={footer} onBack={onFooterBack} onNext={onFooterNext} />
          </div>
        )}
        </div>
      )}
      {step === "squad" && (
      <RecommendationsPanel
        planSummary={planSummary}
        squad={squadQuery.data}
        recommendation={activeRecommendation}
        isRecommending={recommendationMutation.isPending}
        horizonGws={horizonGws}
        appliedTransferCount={appliedTransferCount}
        isApplyingTransfer={recommendationMutation.isPending}
        // No Apply/Undo here: the Transfers step is the one place to decide.
        onOpenStep={goStep}
        advisor={znAdvisor}
        chipPlan={chipPlanQuery.data ?? null}
        isChipPlanLoading={chipPlanQuery.isLoading}
        isChipPlanError={chipPlanQuery.isError}
      />
      )}
        </>
      )}
      </div>
    </div>
    </GwPlanValueProvider>
  );
};

export default Index;
