import { CHIP_LABELS, type FplTransferVerdictMove } from "@/lib/fplAssistantApi";
import { fmtGain } from "@/lib/format";
import type { CaptainLab } from "@/lib/captainLab";
import type { GwPlan } from "@/lib/gwPlan";
import type { ChipOption, TransferOptions } from "@/lib/planFlow";

/** Where the plan stands against ZN Pick's call. Always shown as words, never colour alone. */
export type AdvisorStatus = "in-plan" | "differs" | "open" | "waiting";

export interface AdvisorRow {
  key: "transfers" | "captain" | "chip";
  label: string;
  /** ZN Pick's call, a few words: "Haaland → Solanke", "Roll the free transfer". */
  advice: string;
  /** One short figure under the call: "+2.4 pts over GW29–31 · free transfer". */
  detail?: string;
  /** The one-line reason, the same sentence the plan step shows. Behind "Why". */
  why?: string;
  status: AdvisorStatus;
  statusText: string;
  step: "transfers" | "captain" | "chip";
}

export interface AdvisorInput {
  plan: GwPlan | null;
  /** The moves the plan applies (planMovesFor): what the Transfers step shows. */
  planMoves: FplTransferVerdictMove[];
  /** transferOptions() of the same ZN Pick answer the Transfers step reads. */
  transferOpts: TransferOptions | null;
  /** The Captain step's own lab: its ZN Pick is the goal-aware one. */
  captainLab: CaptainLab | null;
  /** The plan's captain (resolved id) and how to name a player. */
  planCaptainId?: number | null;
  nameOf: (id: number) => string | undefined;
  /** chipOptions() for the deadline GW: the Chip step's cards. */
  chipOpts: ChipOption[];
  /** ZN Pick is running. */
  pending?: boolean;
}

const moveText = (moves: FplTransferVerdictMove[]) => moves.map((m) => `${m.sell.name} → ${m.buy.name}`).join(", ");
const sameMoves = (a: FplTransferVerdictMove[], b: FplTransferVerdictMove[]) => {
  const key = (ms: FplTransferVerdictMove[]) => ms.map((m) => `${m.sell.id}>${m.buy.id}`).sort().join("|");
  return key(a) === key(b);
};
const waiting = (pending?: boolean) => (pending ? "ZN Pick is working…" : "Run ZN Pick");

function transfersRow({ plan, planMoves, transferOpts, pending }: AdvisorInput): AdvisorRow {
  const base = { key: "transfers", label: "Transfers", step: "transfers" } as const;
  if (plan?.chip === "wildcard" || plan?.chip === "free_hit") {
    // The chip's draft is the transfer; there is no move to compare.
    return { ...base, advice: `${CHIP_LABELS[plan.chip]} squad`, status: "in-plan", statusText: "In your plan · all moves free" };
  }
  if (!transferOpts) {
    // No answer to compare with (e.g. after a reload): a decided plan still says what it does.
    if (plan?.transfer === "make" && planMoves.length) return { ...base, advice: moveText(planMoves), status: "in-plan", statusText: "In your plan · run ZN Pick to compare" };
    if (plan?.transfer === "roll") return { ...base, advice: "Roll the free transfer", status: "in-plan", statusText: "In your plan · run ZN Pick to compare" };
    return { ...base, advice: waiting(pending), status: "waiting", statusText: "No answer yet" };
  }
  const makeIsZn = Boolean(transferOpts.make?.zn);
  const zn = makeIsZn ? transferOpts.make! : transferOpts.roll;
  // "expected pts gained over GW29–31 · free transfer" → "+2.4 pts over GW29–31 · free transfer"
  const detail = makeIsZn ? `${fmtGain(zn.gain)} ${zn.meta.replace(/^expected pts gained/, "pts")}` : `Bank it: ${zn.meta.replace(/^this week · /, "")}`;
  const row = { ...base, advice: makeIsZn ? moveText(zn.moves) : "Roll the free transfer", detail, why: zn.why };

  if (!plan || plan.transfer === null) return { ...row, status: "open", statusText: "Not decided yet" };
  if (plan.transfer === "roll") {
    return makeIsZn ? { ...row, status: "differs", statusText: "Your plan: roll" } : { ...row, status: "in-plan", statusText: "In your plan" };
  }
  // A "make" plan: the same moves as ZN Pick's call, or the user's own.
  if (makeIsZn && sameMoves(planMoves, zn.moves)) return { ...row, status: "in-plan", statusText: "In your plan" };
  return { ...row, status: "differs", statusText: planMoves.length ? `Your plan: ${moveText(planMoves)}` : "Your plan: make a move" };
}

function captainRow({ captainLab, planCaptainId, nameOf, pending }: AdvisorInput): AdvisorRow {
  const base = { key: "captain", label: "Captain", step: "captain" } as const;
  const zn = captainLab?.candidates.find((c) => c.id === captainLab.znPickId);
  if (!captainLab || !zn) {
    const own = planCaptainId != null ? nameOf(planCaptainId) : undefined;
    if (own) return { ...base, advice: own, status: "in-plan", statusText: "In your plan · run ZN Pick to compare" };
    return { ...base, advice: waiting(pending), status: "waiting", statusText: "No answer yet" };
  }
  const row = { ...base, advice: `${zn.name} (${zn.team})`, detail: `${zn.xpts.toFixed(1)} xPts, doubled ${zn.doubled.toFixed(1)}`, why: captainLab.subcopy || undefined };
  if (planCaptainId == null) return { ...row, status: "open", statusText: "Not decided yet" };
  if (planCaptainId === zn.id) return { ...row, status: "in-plan", statusText: "In your plan" };
  return { ...row, status: "differs", statusText: `Your plan: ${nameOf(planCaptainId) ?? "another captain"}` };
}

function chipRow({ plan, chipOpts }: AdvisorInput): AdvisorRow {
  const base = { key: "chip", label: "Chip", step: "chip" } as const;
  const zn = chipOpts.find((o) => o.zn);
  if (!zn) return { ...base, advice: "Waiting for the chip plan", status: "waiting", statusText: "No answer yet" };
  const advice = zn.chip === "none" ? "Save your chips" : `Play ${zn.title}`;
  const detail = zn.chip !== "none" && typeof zn.gain === "number" ? `${fmtGain(zn.gain)} pts this week` : undefined;
  const row = { ...base, advice, detail, why: zn.why };
  const chosen = plan?.chip ?? null;
  if (chosen === null) return { ...row, status: "open", statusText: "Not decided yet" };
  if (chosen === zn.chip) return { ...row, status: "in-plan", statusText: "In your plan" };
  return { ...row, status: "differs", statusText: chosen === "none" ? "Your plan: save chips" : `Your plan: ${CHIP_LABELS[chosen]}` };
}

/** ZN Pick's three calls for the deadline GW, each against the plan. Built from the
 *  same answer the plan steps read, so the advisor never names a move, captain or
 *  chip the steps don't (2026-12-05: the old LLM advisor ran its own engine). */
export function buildZnAdvisor(input: AdvisorInput): AdvisorRow[] {
  return [transfersRow(input), captainRow(input), chipRow(input)];
}

/** "2 of 3 in your plan" — the card's one-line status. */
export function advisorSummary(rows: AdvisorRow[]): string {
  if (rows.every((r) => r.status === "waiting")) return "Waiting for ZN Pick";
  const inPlan = rows.filter((r) => r.status === "in-plan").length;
  return `${inPlan} of ${rows.length} in your plan`;
}
