import {
  CHIP_LABELS,
  type ChipName,
  type ChipNudge,
  type ChipPlanResponse,
  type FplChipStrategy,
  type FplTeamRecommendation,
  type FplTransferVerdictMove,
} from "@/lib/fplAssistantApi";
import { fmtGain, gwRange } from "@/lib/format";
import {
  PLAN_STEPS,
  STEP_LABELS,
  lineupChanged,
  resolvePlan,
  swapCheck,
  transfersDecided,
  type GwPlan,
  type PlanChip,
  type PlanDecisionKey,
  type PlanStep,
  type PlayerLookup,
  type ResolvedPlan,
} from "@/lib/gwPlan";
import type { WeekDecision } from "@/lib/weekDecisions";

/* ── steps ────────────────────────────────────────────────────────────────── */

export const nextStep = (step: PlanStep): PlanStep | null => PLAN_STEPS[PLAN_STEPS.indexOf(step) + 1] ?? null;
export const prevStep = (step: PlanStep): PlanStep | null => (PLAN_STEPS.indexOf(step) > 0 ? PLAN_STEPS[PLAN_STEPS.indexOf(step) - 1] : null);

/** Steps that show nothing useful until ZN Pick has answered. */
const PICK_STEPS: ReadonlySet<PlanStep> = new Set(["transfers", "captain"]);

/**
 * Whether pressing Start / Next should start ZN Pick for the step it opens.
 * Steps never run on mere entry (a step-chip jump or a reload, user testing
 * 2026-11), but Start / Next is the user asking to move on: finishing the chip
 * step used to land on an empty Transfers step that waited for a second click
 * before ZN Pick proposed anything (Ziad, 2026-12-04). A wildcard plan's
 * Transfers step lists the draft's moves and needs no run.
 */
export function shouldRunPickOnAdvance(args: {
  to: PlanStep | null;
  hasPlanRec: boolean;
  pending: boolean;
  canRecommend: boolean;
  planChip: PlanChip;
}): boolean {
  const { to, hasPlanRec, pending, canRecommend, planChip } = args;
  if (!to || !PICK_STEPS.has(to)) return false;
  if (hasPlanRec || pending || !canRecommend) return false;
  return planChip !== "wildcard";
}

/** Where "Start / Continue plan" lands: the first undecided decision, else the review. */
export function firstUnfinishedStep(decisions: WeekDecision[]): PlanStep {
  const open = decisions.find((d) => !d.done);
  return open ? open.key : "confirm";
}

export interface ReviewWarning {
  text: string;
  fixStep: PlanStep;
}

export interface FooterSpec {
  label: string;
  disabled: boolean;
  hint: string;
  variant: "primary" | "accent";
  hasBack: boolean;
  /** Same action, fewer words — for the desktop GW bar, where the long label
   *  wraps the bar onto a second row. Equals `label` on every step but squad. */
  short: string;
}

export function footerFor(args: { step: PlanStep; plan: GwPlan | null; decisions: WeekDecision[]; warnings: ReviewWarning[]; gw: number }): FooterSpec {
  const spec = footerSpec(args);
  return { ...spec, short: spec.short ?? spec.label };
}

function footerSpec(args: { step: PlanStep; plan: GwPlan | null; decisions: WeekDecision[]; warnings: ReviewWarning[]; gw: number }): Omit<FooterSpec, "short"> & { short?: string } {
  const { step, plan, decisions, warnings, gw } = args;
  const hasBack = step !== "squad";
  if (!plan) return { label: step === "squad" ? `Start GW${gw} plan` : `Next: ${STEP_LABELS[nextStep(step) ?? "confirm"]}`, disabled: true, hint: "", variant: "primary", hasBack };
  if (step === "squad") {
    // The button is the one line on a phone that says what's left to decide.
    const doneN = decisions.filter((d) => d.done).length;
    const left = decisions.length - doneN;
    const label = plan.locked
      ? "Plan saved · review"
      : left === 0
        ? "Review and save plan"
        : doneN === 0
          ? `Start GW${gw} plan · ${decisions.length} decisions`
          : `Continue plan · ${left} left`;
    const short = plan.locked || left === 0 ? "Review plan" : doneN === 0 ? `Start GW${gw} plan` : `Continue · ${left} left`;
    return { label, short, disabled: false, hint: "", variant: "primary", hasBack };
  }
  if (step === "confirm") {
    // Saved: nothing left to do on this step, so the button is the way home.
    if (plan.locked) return { label: "Done · back to squad", disabled: false, hint: "Plan saved", variant: "accent", hasBack };
    if (warnings.length > 0) return { label: `Save GW${gw} plan`, disabled: true, hint: "Fix the warning to save", variant: "accent", hasBack };
    // The step chips / rail can land here without visiting Transfers or Chip,
    // whose own Next buttons gate on a choice — so Save gates on them too.
    const undecided = [!transfersDecided(plan) && "transfers", plan.chip === null && "chip"].filter(Boolean);
    if (undecided.length > 0) {
      const hint = undecided.length === 2 ? "Decide transfers and chip first" : undecided[0] === "transfers" ? "Decide transfers first" : "Decide your chip first";
      return { label: `Save GW${gw} plan`, disabled: true, hint, variant: "accent", hasBack };
    }
    return { label: `Save GW${gw} plan`, disabled: false, hint: "", variant: "accent", hasBack };
  }
  const label = `Next: ${STEP_LABELS[nextStep(step) as PlanStep]}`;
  if ((step === "transfers" && !transfersDecided(plan)) || (step === "chip" && plan.chip === null)) {
    return { label, disabled: true, hint: "Pick an option to continue", variant: "primary", hasBack };
  }
  return { label, disabled: false, hint: "", variant: "primary", hasBack };
}

export interface StepCopy {
  eyebrow: string;
  title: string;
  sub: string;
}

/** Header copy per step. The captain step's title/sub come from the lab, so the
 *  caller overrides them when it has one. */
export function stepCopy(step: PlanStep, gw: number, opts: { locked: boolean; desktop: boolean }): StepCopy {
  switch (step) {
    case "squad":
      return {
        eyebrow: "Overview",
        title: `Your GW${gw} squad`,
        sub: `Work through the four decisions ${opts.desktop ? "on the left" : "below"}. Your changes appear here and stay put until you reset or the deadline passes.`,
      };
    case "chip":
      return {
        eyebrow: "Step 1 of 4 · Chip",
        title: "Play a chip this week?",
        sub: "Decided first: a Wildcard or Free Hit changes the squad the next steps work on. Compared with the best week left this season for each chip.",
      };
    case "transfers":
      return { eyebrow: "Step 2 of 4 · Transfers", title: "Make the move or roll?", sub: "ZN Pick compares the best free move with banking the transfer." };
    case "captain":
      return { eyebrow: "Step 3 of 4 · Captain", title: "Pick your captain.", sub: "Rank-aware captaincy: who the field holds, and what a haul would do." };
    case "bench":
      return { eyebrow: "Step 4 of 4 · Bench", title: "Set your bench order", sub: "Reorder subs, or swap a bench player with a starter. Formation rules are checked as you go." };
    case "confirm":
      return { eyebrow: "Review", title: opts.locked ? `You're set for GW${gw}.` : "Review and save your plan", sub: "Tap any row to change it." };
  }
}

/* ── review ───────────────────────────────────────────────────────────────── */

export function reviewWarnings(r: ResolvedPlan): ReviewWarning[] {
  return r.xi.includes(r.cap) ? [] : [{ text: "Your captain is on the bench. Pick a starter.", fixStep: "captain" }];
}

export interface ReviewRow {
  key: PlanDecisionKey;
  label: string;
  value: string;
  changed: boolean;
}

export function reviewSummary(plan: GwPlan, base: GwPlan, moves: FplTransferVerdictMove[], lookup: PlayerLookup, decisions: WeekDecision[]): ReviewRow[] {
  const r = resolvePlan(plan, moves, lookup);
  const name = (id: number) => lookup[id]?.web_name ?? `#${id}`;
  const transfersRow = decisions.find((d) => d.key === "transfers");
  const wildcard = plan.chip === "wildcard" && Boolean(plan.wildcardSquad?.length);
  return [
    {
      key: "chip",
      label: "Chip",
      value: plan.chip === null ? "Not decided" : plan.chip === "none" ? "Save chips" : CHIP_LABELS[plan.chip],
      changed: plan.chip !== null && plan.chip !== "none",
    },
    {
      key: "transfers",
      label: "Transfers",
      value: !transfersDecided(plan) ? "Not decided" : (transfersRow?.value ?? (plan.transfer === "roll" ? "Roll the transfer" : "Make the move")),
      changed: wildcard || (plan.transfer === "make" && moves.length > 0),
    },
    {
      key: "captain",
      label: "Captain",
      value: r.xi.includes(r.cap) ? `${name(r.cap)} (C) · ${name(r.vice)} (VC)` : "Captain is on the bench",
      changed: plan.cap !== base.cap || plan.vice !== base.vice,
    },
    {
      key: "bench",
      label: "Bench",
      value: `${r.bench.slice(1).map(name).join(", ")} · ${name(r.bench[0])} (GK)`,
      changed: lineupChanged(plan, base),
    },
  ];
}

/* ── captain step notices ─────────────────────────────────────────────────── */

export interface CaptainNotice {
  text: string;
  tone: "info" | "warning";
  /** Offer to drop Triple Captain (its player was sold and the new captain is under the bar). */
  dropTripleCaptain?: boolean;
}

/** What the transfers did to the armband, and what Triple Captain is now worth. */
export function captainNotices(args: {
  plan: GwPlan;
  resolved: ResolvedPlan;
  lookup: PlayerLookup;
  chipPlan?: ChipPlanResponse | null;
}): CaptainNotice[] {
  const { plan, resolved: r, lookup, chipPlan } = args;
  const name = (id: number) => lookup[id]?.web_name ?? `#${id}`;
  const notices: CaptainNotice[] = [];
  const a = plan.transfer === "make" ? plan.armband : null;
  const capSold = Boolean(a && a.capSold && plan.cap === a.cap);
  if (a && capSold) {
    notices.push({ text: `Captain ${name(a.prevCap)} sold, armband moved to ${name(r.cap)}. Change it below if you prefer someone else.`, tone: "warning" });
  } else if (a && a.viceSold && plan.vice === a.vice) {
    notices.push({ text: `Vice-captain ${name(a.prevVice)} sold, vice moved to ${name(r.vice)}.`, tone: "info" });
  }
  if (plan.chip === "triple_captain") {
    const xp = lookup[r.cap]?.xpts;
    const gain = typeof xp === "number" ? `about ${fmtGain(Math.round(xp * 10) / 10)} xPts` : "an extra captain score";
    const bar = chipPlan?.outlook?.find((x) => x.chip === "triple_captain")?.bar;
    if (capSold && a) {
      const under = typeof xp === "number" && typeof bar === "number" && xp < bar;
      notices.push({
        text: `Triple Captain was planned for ${name(a.prevCap)} (sold). On ${name(r.cap)} it adds ${gain}.${
          under ? ` That's under the ${bar!.toFixed(0)}-pt bar ZN Pick plays it at: worth saving the chip?` : ""
        }`,
        tone: "warning",
        dropTripleCaptain: under,
      });
    } else {
      notices.push({ text: `Triple Captain is on ${name(r.cap)}: it adds ${gain}. Changing captain moves it too.`, tone: "info" });
    }
  }
  return notices;
}

/** The squad-changing chip switch resets the other steps; say so before it happens.
 *  Null when nothing would be lost. */
export function chipSwitchWarning(plan: GwPlan, base: GwPlan, next: Exclude<PlanChip, null>): string | null {
  const entering = next === "wildcard" && plan.chip !== "wildcard";
  const leaving = plan.chip === "wildcard" && next !== "wildcard";
  if (!entering && !leaving) return null;
  const progress =
    plan.transfer !== null ||
    Boolean(plan.reviewed.captain || plan.reviewed.bench) ||
    (!leaving && (plan.cap !== base.cap || plan.vice !== base.vice || lineupChanged(plan, base))) ||
    (leaving && Boolean(plan.wildcardSquad?.length));
  if (!progress) return null;
  return entering
    ? "Wildcard replaces your squad with the draft: your transfer, captain and bench choices will be reset. Continue?"
    : "Leaving Wildcard puts your real squad back: the draft and its captain and bench choices will be reset. Continue?";
}

/* ── transfers step ───────────────────────────────────────────────────────── */

export interface TransferOption {
  zn: boolean;
  /** Net xPts over the horizon after any hit. */
  gain: number;
  meta: string;
  why: string;
  moves: FplTransferVerdictMove[];
}

export interface AlsoConsidered {
  sellId: number;
  buyId: number;
  /** Clears ZN Pick's bar too, just by less than the pick. */
  clearsBar: boolean;
  sell: string;
  buy: string;
  sellTeam: string;
  buyTeam: string;
  net: number;
  hit: boolean;
  bar: number;
}

export interface TransferOptions {
  make: TransferOption | null;
  roll: TransferOption;
  alsoConsidered: AlsoConsidered[];
}

const fixturesLine = (moves: FplTransferVerdictMove[]) =>
  moves
    .filter((m) => m.sell.next_fixture || m.buy.next_fixture)
    .map((m) => `${m.sell.name} has ${m.sell.next_fixture ?? "no fixture"}; ${m.buy.name} gets ${m.buy.next_fixture ?? "no fixture"}.`)
    .join(" ");

const ALSO_CONSIDERED = 3;

/** The two radio cards and the "Also considered" rows, from `verdict_detail`. */
export function transferOptions(rec: FplTeamRecommendation | undefined): TransferOptions {
  const d = rec?.transfer_plan_horizon?.verdict_detail;
  const empty: TransferOption = { zn: false, gain: 0, meta: "", why: "", moves: [] };
  if (!d) return { make: null, roll: empty, alsoConsidered: [] };
  const range = gwRange(d.horizon);
  const rollMeta = `this week · ${d.action === "roll" ? d.ft_after : Math.min(5, d.ft_before + 1)} FT${(d.action === "roll" ? d.ft_after : d.ft_before + 1) === 1 ? "" : "s"} in GW${(d.horizon.start_gw ?? 0) + 1}`;
  // Up to three pickable alternatives, best first (user testing, 2026-11). A
  // runner-up repeating a buy the Make card already shows is the same pick restated.
  const shownBuys = new Set((d.action === "roll" ? d.roll_alternative?.moves ?? [] : d.moves).map((m) => m.buy.id));
  const hit = d.ft_before === 0;
  const alsoConsidered: AlsoConsidered[] = (d.runner_ups ?? [])
    .filter((m) => !shownBuys.has(m.buy.id))
    .slice(0, ALSO_CONSIDERED)
    .map((m) => ({
      sellId: m.sell.id,
      buyId: m.buy.id,
      clearsBar: m.clears_bar,
      sell: m.sell.name,
      buy: m.buy.name,
      sellTeam: m.sell.team,
      buyTeam: m.buy.team,
      net: Math.round((m.horizon_gain - (hit ? 4 : 0)) * 10) / 10,
      hit,
      bar: d.threshold,
    }));

  if (d.action === "roll") {
    const alt = d.roll_alternative;
    const make: TransferOption | null =
      alt && alt.moves.length > 0
        ? {
            zn: false,
            gain: alt.moves.reduce((s, m) => s + m.horizon_gain, 0),
            meta: `expected pts gained over ${range} · ${d.ft_before > 0 ? "free transfer" : "−4 hit"}`,
            why: `${fixturesLine(alt.moves)} Moving now nets ${fmtGain(alt.net)} over ${range}; rolling nets ${fmtGain(d.plan_net)}.`.trim(),
            moves: alt.moves,
          }
        : null;
    const next = d.next_move ? ` Next planned move: ${d.next_move.moves.map((m) => `${m.sell.name} → ${m.buy.name}`).join(", ")} in GW${d.next_move.gw}.` : "";
    return {
      make,
      roll: { zn: true, gain: 0, meta: rollMeta, why: `Bank the free transfer. No move clears ${fmtGain(d.threshold)} over ${range}.${next}`, moves: [] },
      alsoConsidered,
    };
  }

  const make: TransferOption = {
    zn: true,
    gain: Math.round((d.horizon_gain - d.hit_cost) * 10) / 10,
    meta: `expected pts gained over ${range} · ${d.hit_cost > 0 ? `−${d.hit_cost} hit` : "free transfer"}`,
    why: fixturesLine(d.moves) || `Beats the ${fmtGain(d.threshold)} pts ZN Pick needs over ${range} before spending a transfer.`,
    moves: d.moves,
  };
  const alt = d.roll_alternative;
  const roll: TransferOption = {
    zn: false,
    gain: 0,
    meta: rollMeta,
    why: alt ? `Rolling nets ${fmtGain(alt.net)} over ${range} against ${fmtGain(d.plan_net)} for moving now.` : `Rolling banks the transfer; moving now nets ${fmtGain(d.plan_net)} over ${range}.`,
    moves: [],
  };
  return { make, roll, alsoConsidered };
}

/* ── chip step ────────────────────────────────────────────────────────────── */

export interface ChipOption {
  chip: Exclude<PlanChip, null>;
  title: string;
  zn: boolean;
  /** This week's gain; null when unknown or the chip can't be played. */
  gain: number | null;
  /** Set when `gain` isn't a this-week number (the wildcard's is a multi-GW uplift). */
  gainNote?: string;
  why: string;
  /** Already played this season. */
  used: boolean;
  /** Can't be picked right now (ZN Pick is still answering). */
  disabled?: boolean;
  /** Triple Captain: who wears the armband when it is played (resolved id). */
  capId?: number;
}

const bestWeek = (plan: ChipPlanResponse | null | undefined, chip: ChipName) => {
  const recs = (plan?.recommendations ?? []).filter((r) => r.chip === chip && typeof r.ev_gain === "number");
  const top = recs.sort((a, b) => (b.ev_gain ?? 0) - (a.ev_gain ?? 0))[0];
  if (top) return { gw: top.event_id, gain: top.ev_gain as number };
  const o = plan?.outlook?.find((row) => row.chip === chip && typeof row.event_id === "number" && typeof row.ev_gain === "number");
  return o ? { gw: o.event_id as number, gain: o.ev_gain as number } : null;
};

const thisWeek = (plan: ChipPlanResponse | null | undefined, chip: ChipName, gw: number): number | null => {
  const r = plan?.recommendations.find((x) => x.chip === chip && x.event_id === gw && typeof x.ev_gain === "number");
  if (r) return r.ev_gain as number;
  const o = plan?.outlook?.find((x) => x.chip === chip && x.event_id === gw && typeof x.ev_gain === "number");
  return o ? (o.ev_gain as number) : null;
};

export function chipOptions(args: {
  resolved: ResolvedPlan;
  lookup: PlayerLookup;
  chipPlan: ChipPlanResponse | null | undefined;
  gw: number;
  /** Entitlement `canUseWildcardDrafter`; false leaves the wildcard out. */
  wildcardAllowed?: boolean;
  /** ZN Pick is running: a wildcard pick now would be dropped, so it waits. */
  pickPending?: boolean;
}): ChipOption[] {
  const { resolved: r, lookup, chipPlan, gw, wildcardAllowed = true, pickPending = false } = args;
  const nudge = chipPlan?.nudge && chipPlan.nudge.event_id === gw ? chipPlan.nudge.chip : null;
  const used = (chip: ChipName) => chipPlan?.chips_remaining.some((c) => c.name === chip && !c.available) ?? false;
  const capIn = r.xi.includes(r.cap);
  const capName = lookup[r.cap]?.web_name ?? "your captain";

  const bestAny = (chipPlan?.recommendations ?? [])
    .filter((x) => typeof x.ev_gain === "number")
    .sort((a, b) => (b.ev_gain ?? 0) - (a.ev_gain ?? 0))[0];
  // A chip whose best week is this one, but which ZN Pick still doesn't play: the
  // Save card must say why, or it contradicts that chip's own card.
  const nowChip = (["wildcard", "free_hit", "bench_boost", "triple_captain"] as ChipName[]).find(
    (c) => c !== nudge && !used(c) && bestWeek(chipPlan, c)?.gw === gw,
  );
  // Lead with the verdict: "its best week is this one" read as "play it" (user testing, 2026-11).
  const nowGain = nowChip ? thisWeek(chipPlan, nowChip, gw) : null;
  const nowBar = nowChip ? chipPlan?.outlook?.find((x) => x.chip === nowChip)?.bar : undefined;
  const saveWhy = nowChip
    ? `No chip clears its bar this week. ${CHIP_LABELS[nowChip]} comes closest${
        nowGain !== null ? ` at ${fmtGain(nowGain)}${typeof nowBar === "number" ? ` against a ${nowBar.toFixed(0)}-pt bar` : ""}` : ""
      }, so keep it for a bigger swing.`
    : bestAny
    ? `${CHIP_LABELS[bestAny.chip]} is worth ${fmtGain(bestAny.ev_gain as number)} in GW${bestAny.event_id}, the best week left for any chip.`
    : chipPlan
      ? "No chip window stands out ahead; keep them."
      : "The chip plan hasn't answered yet; saving is the default.";

  const bbBest = bestWeek(chipPlan, "bench_boost");
  const bbGain = r.bench.every((id) => typeof lookup[id]?.xpts === "number") ? Math.round(r.bench.reduce((s, id) => s + (lookup[id]?.xpts ?? 0), 0) * 10) / 10 : null;
  const bbWhy = `Adds your bench this week.${bbBest ? ` Worth ${fmtGain(bbBest.gain)} in GW${bbBest.gw}${bbGain !== null && bbBest.gain > 2 * bbGain ? ", more than double this week" : ""}.` : ""}`;

  const fhBest = bestWeek(chipPlan, "free_hit");
  const fhOutlook = chipPlan?.outlook?.find((x) => x.chip === "free_hit");
  const fhWhy = fhOutlook?.guidance ?? (fhBest ? `Better saved for GW${fhBest.gw}, where it is worth ${fmtGain(fhBest.gain)}.` : "A one-week squad rebuild; the engine has no window for it yet.");

  const tcBest = bestWeek(chipPlan, "triple_captain");
  // Triple Captain is about one player's points, not this week's captain pick:
  // it goes on the XI's highest-projected attacker, and playing it makes him captain.
  const attackerXi = r.xi.filter((id) => (lookup[id]?.pos === "MID" || lookup[id]?.pos === "FWD") && typeof lookup[id]?.xpts === "number");
  const tcId = attackerXi.sort((a, b) => (lookup[b].xpts as number) - (lookup[a].xpts as number))[0];
  const tcP = tcId !== undefined ? lookup[tcId] : undefined;
  const tcWhy = !tcP
    ? "No attacker in your XI has a projection yet."
    : `On ${tcP.web_name} (${tcP.team_short}), your highest-projected attacker at ${(tcP.xpts as number).toFixed(1)} xPts.${
        tcId !== r.cap ? ` Playing it makes him your captain${capIn ? ` instead of ${capName}` : ""}.` : ""
      }${
        tcBest
          ? tcBest.gw === gw
            ? nudge === "triple_captain"
              ? " This is the best week left for it."
              : " Not this week: the gain is under the bar ZN Pick needs to play it, and no later week projects higher."
            : ` Its best week left is GW${tcBest.gw}.`
          : " No double gameweek this week, so the upside is capped."
      }`;

  // The wildcard's EV is its uplift over the whole wildcard window (net of the
  // transfer plan), not this week's points — gainNote says so on the card.
  const wcOutlook = chipPlan?.outlook?.find((x) => x.chip === "wildcard");
  // Near expiry the engine scores every week through expiry and compares them
  // (timing): this week's gain is always known, even when a later week is the plan.
  const wcTiming = wcOutlook?.timing && wcOutlook.timing.now_gw === gw ? wcOutlook.timing : undefined;
  const wcGain = wcTiming ? (wcTiming.now_gain > 0 ? wcTiming.now_gain : null) : thisWeek(chipPlan, "wildcard", gw);
  const wcWhy = `Rebuilds all 15 for free. ${
    wcOutlook?.guidance ?? (chipPlan ? "No wildcard week stands out yet." : "The chip plan hasn't answered yet.")
  }`;
  // Not ZN Pick's call: say so up front and show the bar, so a positive window
  // gain doesn't read as "play it" (user testing, 2026-11).
  const wcHold = nudge !== "wildcard";
  const wcBar = typeof wcOutlook?.bar === "number" ? wcOutlook.bar : null;
  const wcNote = (): string => {
    if (!wcTiming) return wcHold && wcBar !== null ? `over the wildcard window · needs ${wcBar.toFixed(0)} pts to play` : "over the wildcard window";
    const through = `through GW${wcTiming.end_gw}`;
    if (!wcHold) return wcTiming.next_best_gw !== null ? `${through} · next best GW${wcTiming.next_best_gw} +${wcTiming.next_best_gain.toFixed(1)}` : through;
    const planned = wcOutlook?.event_id;
    if (typeof planned === "number" && planned !== gw) return `${through} · best week GW${planned}`;
    return wcBar !== null ? `${through} · needs ${wcBar.toFixed(0)} pts to play now` : through;
  };
  const wildcard: ChipOption = {
    chip: "wildcard",
    title: CHIP_LABELS.wildcard,
    zn: !wcHold,
    gain: wcGain,
    ...(wcGain !== null && { gainNote: wcNote() }),
    // The engine's guidance usually opens with "Hold"/"Keep" already; don't say it twice.
    why: wcHold && wcGain !== null && !/^(Hold|Keep)\b/.test(wcOutlook?.guidance ?? "") ? `Hold. ${wcWhy}` : wcWhy,
    used: used("wildcard"),
    ...(pickPending && { disabled: true }),
  };

  const raw: ChipOption[] = [
    { chip: "none", title: "Save chips", zn: nudge === null, gain: 0, why: saveWhy, used: false },
    { chip: "bench_boost", title: CHIP_LABELS.bench_boost, zn: nudge === "bench_boost", gain: bbGain, why: bbWhy, used: used("bench_boost") },
    { chip: "free_hit", title: CHIP_LABELS.free_hit, zn: nudge === "free_hit", gain: thisWeek(chipPlan, "free_hit", gw), why: fhWhy, used: used("free_hit") },
    {
      chip: "triple_captain",
      title: CHIP_LABELS.triple_captain,
      zn: nudge === "triple_captain",
      gain: tcP ? (tcP.xpts as number) : null,
      why: tcWhy,
      used: used("triple_captain"),
      ...(tcId !== undefined && { capId: tcId }),
    },
    ...(wildcardAllowed ? [wildcard] : []),
  ];
  // A played chip has no gain to show.
  const options = raw.map((o) => (o.used ? { ...o, gain: null, gainNote: undefined } : o));
  // ZN Pick first, then the rest as listed; chips already played go last. A chip
  // whose best week is this one but which ZN Pick doesn't play is not moved up:
  // second place read as a recommendation (user testing, 2026-11). The Save card
  // names it instead (saveWhy).
  const rank = (o: ChipOption) => (o.used ? 2 : o.zn ? 0 : 1);
  return options.map((o, i) => ({ o, i })).sort((a, b) => rank(a.o) - rank(b.o) || a.i - b.i).map(({ o }) => o);
}

export interface ChipPick {
  patch: Partial<GwPlan>;
  /** The chip strategy ZN Pick should run with next; null leaves it alone. */
  chipStrategy: FplChipStrategy | null;
  goTo: PlanStep | null;
}

/** A wildcard replaces the squad, so picking it reruns ZN Pick as a wildcard draft
 *  and goes to the squad view, where the pitch shows the drafted 15; leaving it
 *  reruns the normal pick. Other chips don't touch the draft — only the choice is
 *  recorded. The backend skips the transfer planner while a wildcard is active, so
 *  there is no transfer decision to re-open. */
export function chipPick(chip: Exclude<PlanChip, null>, current: FplChipStrategy): ChipPick {
  if (chip === "wildcard") return { patch: { chip }, chipStrategy: current === "wildcard" ? null : "wildcard", goTo: "squad" };
  if (current === "wildcard") return { patch: { chip }, chipStrategy: "none", goTo: null };
  return { patch: { chip }, chipStrategy: null, goTo: null };
}

/** The chip nudge above the pitch. It also hides once the plan already plays
 *  the nudged chip (plan.chip is the source of truth, not the
 *  persisted chip strategy). */
export function showChipNudge(
  nudge: ChipNudge | null | undefined,
  chipStrategy: FplChipStrategy,
  planChip: PlanChip,
): boolean {
  if (!nudge || nudge.chip === chipStrategy) return false;
  // The plan already plays the nudged chip (Bench Boost / Triple Captain never
  // change the strategy, so the check above misses them).
  if (planChip === nudge.chip) return false;
  return true;
}

/** Chips that make the backend rebuild the squad and skip the transfer planner. */
const SQUAD_REBUILD = new Set<FplChipStrategy>(["wildcard", "free_hit"]);

/** The strategy ZN Pick runs with for the plan steps. A wildcard / free hit only
 *  when the plan plays it: otherwise a leftover preview (or a Parameters choice)
 *  would ask for a draft, the backend would skip the transfer planner, and the
 *  Transfers step would offer nothing but Roll. */
export function flowStrategy(chipStrategy: FplChipStrategy, planChip: PlanChip): FplChipStrategy {
  return SQUAD_REBUILD.has(chipStrategy) && planChip !== chipStrategy ? "none" : chipStrategy;
}

/** Whether a recommendation can feed the plan steps: a squad rebuilt by a chip
 *  carries no transfer verdict, so it only fits a plan that plays that chip. */
export function recFitsPlan(rec: FplTeamRecommendation, planChip: PlanChip): boolean {
  const cs = rec.chip_strategy;
  if (!cs?.is_active || !SQUAD_REBUILD.has(cs.selected)) return true;
  return planChip === cs.selected;
}

/* ── bench step ───────────────────────────────────────────────────────────── */

const FLAG_SEVERITY = new Set(["high", "medium"]);

/** "If X (75% fit) doesn't play, Y comes on automatically." for the first flagged starter. */
export function autoSubPreview(r: ResolvedPlan, lookup: PlayerLookup): string {
  const tail = "Order your bench by who you'd want first.";
  const flagged = r.xi.find((id) => lookup[id]?.alerts?.some((a) => FLAG_SEVERITY.has(a.severity ?? "")));
  if (!flagged) return `No flagged starters. ${tail}`;
  const p = lookup[flagged];
  const flag = p.alerts?.find((a) => FLAG_SEVERITY.has(a.severity ?? ""))?.text;
  const posOf = (id: number) => lookup[id]?.pos ?? "MID";
  const sub = r.bench.find((b) => swapCheck(r.xi, b, flagged, posOf) === null);
  return `If ${p.web_name}${flag ? ` (${flag})` : ""} doesn't play, ${sub ? lookup[sub]?.web_name : "nobody"} comes on automatically. ${tail}`;
}
