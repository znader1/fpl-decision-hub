import { Link } from "react-router-dom";
import { TrendArrow } from "@/components/TrendArrow";
import { ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { JerseyIcon } from "@/components/JerseyIcon";
import { fmtGain } from "@/lib/format";
import type { TransferOptions } from "@/lib/planFlow";
import type { CustomMoves } from "@/lib/gwPlan";
import { RadioCard, RadioDot } from "./RadioCard";
import { RunPickCard } from "./RunPickCard";

interface TransfersStepProps {
  /** Null until the recommendation has answered. */
  options: TransferOptions | null;
  value: "make" | "roll" | null;
  /** The runner-up the plan makes instead of ZN Pick's move, if any. */
  pick?: { sell: number; buy: number } | null;
  /** `pick` set = make that "Also considered" move instead of the Make card's. */
  onPick: (choice: "make" | "roll", pick?: { sell: number; buy: number }) => void;
  loading?: boolean;
  /** Ask ZN Pick (again) for the deadline GW. */
  onRun?: () => void;
  error?: string;
  /** Horizon the moves are judged over; with a handler the step shows a 1/2/3/5 GW control. */
  horizonGws?: number;
  onHorizonChange?: (horizonGws: number) => void;
  /** The plan plays Wildcard: its draft's changes replace the make/roll choice
   *  ("pending" while the draft is still being built). */
  wildcard?: { out: string[]; in: string[] } | "pending" | null;
  /** The user's own moves from the Fixture Planner ("Use in my plan"); they are the plan's transfer while set. */
  custom?: CustomMoves | null;
  /** Drop the Planner moves (the plan goes back to undecided). */
  onClearCustom?: () => void;
}

const HORIZON_CHOICES = [1, 2, 3, 5];

/** Step 1: "Make the move" (the verdict's moves) vs "Roll the transfer", as two radio cards. */
export function TransfersStep(props: TransfersStepProps) {
  const { custom = null, onClearCustom, wildcard = null } = props;
  const mine = custom && custom.moves.length > 0 && !wildcard ? custom : null;
  if (!mine) return <TransferChoices {...props} />;
  return (
    <div className="flex flex-col gap-3.5">
      <PlannerMovesCard custom={mine} onClear={onClearCustom} />
      <TransferChoices {...props} />
    </div>
  );
}

/** "Use in my plan" from the Fixture Planner: these moves are the plan's transfer. */
function PlannerMovesCard({ custom, onClear }: { custom: CustomMoves; onClear?: () => void }) {
  const gain = custom.moves.reduce((sum, m) => sum + m.horizon_gain, 0);
  const net = gain - custom.hitCost;
  const n = custom.moves.length;
  return (
    <div data-testid="planner-moves" className="flex flex-col gap-2.5 rounded-2xl border-2 border-primary bg-primary/5 p-4">
      <div className="flex items-center gap-2.5">
        <RadioDot checked />
        <span className="flex-1 text-base font-extrabold text-foreground">Your moves from the Planner</span>
        <Badge variant="outline" className="border-primary text-primary">In your plan</Badge>
      </div>
      {custom.moves.map((m) => (
        <div key={`${m.sell.id}-${m.buy.id}`} className="flex items-center gap-1.5">
          <JerseyIcon team={m.sell.team} size="sm" />
          <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
          <JerseyIcon team={m.buy.team} size="sm" />
          <span className="ml-1 text-[13px]">
            <span className="text-muted-foreground line-through">{m.sell.name}</span>{" "}
            <span className="text-[11px] text-muted-foreground">({m.sell.team})</span> → <b>{m.buy.name}</b>{" "}
            <span className="text-[11px] text-muted-foreground">({m.buy.team})</span>
            <span className="text-[11px] text-muted-foreground"> · {fmtGain(m.horizon_gain)}</span>
          </span>
        </div>
      ))}
      <div className="flex items-baseline gap-2">
        <span className={`text-[34px] font-black leading-none tracking-tight tabular-nums ${net >= 0 ? "text-accent" : "text-fdr-4"}`}><TrendArrow value={net} />{fmtGain(net)}</span>
        <span className="text-xs text-muted-foreground">
          xPts over {custom.horizonGws} GWs{custom.hitCost > 0 ? ` after the −${custom.hitCost} hit` : `, ${n === 1 ? "free transfer" : "all free"}`}
        </span>
      </div>
      <p className="text-[13px] leading-relaxed text-foreground/80">
        Player for player, before lineup changes. Pick any card below to use ZN Pick's advice instead.
      </p>
      <div className="flex flex-wrap gap-3 text-xs font-semibold">
        <Link to="/app/fixtures" className="text-primary underline-offset-2 hover:underline">
          Change them in the Planner
        </Link>
        {onClear && (
          <button type="button" onClick={onClear} className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
            Remove from my plan
          </button>
        )}
      </div>
    </div>
  );
}

function TransferChoices({ options, value, pick = null, onPick, loading = false, onRun = () => {}, error, horizonGws, onHorizonChange, wildcard = null, custom = null }: TransfersStepProps) {
  const hasCustom = Boolean(custom && custom.moves.length > 0);
  if (wildcard === "pending") {
    return (
      <RunPickCard
        idle="Wildcard is on. Build its draft to see your free transfers."
        working="Building your wildcard draft…"
        loading={loading}
        error={error}
        onRun={onRun}
      />
    );
  }
  if (wildcard) return <WildcardTransfers out={wildcard.out} inn={wildcard.in} />;
  const horizonControl = onHorizonChange ? (
    <div role="group" aria-label="Judge moves over" className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <span className="mr-1">Judge moves over</span>
      {HORIZON_CHOICES.map((h) => {
        // Before the first run nothing is highlighted: the click is the choice
        // and starts ZN Pick (user testing, 2026-11).
        const active = Boolean(options) && h === horizonGws;
        return (
          <button
            key={h}
            type="button"
            aria-pressed={active}
            disabled={loading}
            onClick={() => onHorizonChange(h)}
            className={`rounded-full border px-2.5 py-1 font-semibold transition-colors ${
              active ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {h} GW
          </button>
        );
      })}
      <span className="ml-1">1 GW judges this week alone, no roll-vs-move.</span>
    </div>
  ) : null;
  if (!options) {
    return (
      <div className="flex flex-col gap-3.5">
        {horizonControl}
        <RunPickCard
          idle={horizonControl ? "Pick how many gameweeks to judge moves over to run ZN Pick." : "Run ZN Pick to see your moves."}
          working="ZN Pick is working out your moves…"
          loading={loading}
          error={error}
          onRun={horizonControl && !error ? undefined : onRun}
        />
      </div>
    );
  }
  const { make, roll, alsoConsidered } = options;
  const makeChecked = value === "make" && !pick && !hasCustom;
  return (
    <div className="flex flex-col gap-3.5">
      {horizonControl}
      <div className="grid gap-3.5 [grid-template-columns:repeat(auto-fit,minmax(260px,1fr))]">
        <RadioCard checked={makeChecked} disabled={!make} onPick={() => onPick("make")} label="Make the move">
          <div className="flex items-center gap-2.5">
            <RadioDot checked={makeChecked} />
            <span className="flex-1 text-base font-extrabold text-foreground">Make the move</span>
            {make?.zn && <Badge className="bg-primary text-white hover:bg-primary">ZN Pick</Badge>}
          </div>
          {make ? (
            <>
              {make.moves.map((m) => (
                <div key={`${m.sell.id}-${m.buy.id}`} className="flex items-center gap-1.5">
                  <JerseyIcon team={m.sell.team} size="sm" />
                  <ArrowRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                  <JerseyIcon team={m.buy.team} size="sm" />
                  <span className="ml-1 text-[13px]">
                    <span className="text-muted-foreground line-through">{m.sell.name}</span>{" "}
                    <span className="text-[11px] text-muted-foreground">({m.sell.team})</span> → <b>{m.buy.name}</b>{" "}
                    <span className="text-[11px] text-muted-foreground">({m.buy.team})</span>
                  </span>
                </div>
              ))}
              <div className="flex items-baseline gap-2">
                <span className={`text-[34px] font-black leading-none tracking-tight tabular-nums ${make.gain >= 0 ? "text-accent" : "text-fdr-4"}`}><TrendArrow value={make.gain} />{fmtGain(make.gain)}</span>
                <span className="text-xs text-muted-foreground">{make.meta}</span>
              </div>
              <p className="text-[13px] leading-relaxed text-foreground/80">{make.why}</p>
            </>
          ) : (
            <p className="text-[13px] text-muted-foreground">No move clears the bar</p>
          )}
        </RadioCard>

        <RadioCard checked={value === "roll"} onPick={() => onPick("roll")} label="Roll the transfer">
          <div className="flex items-center gap-2.5">
            <RadioDot checked={value === "roll"} />
            <span className="flex-1 text-base font-extrabold text-foreground">Roll the transfer</span>
            {roll.zn && <Badge className="bg-primary text-white hover:bg-primary">ZN Pick</Badge>}
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-[34px] font-black leading-none tracking-tight tabular-nums text-foreground">{fmtGain(roll.gain)}</span>
            <span className="text-xs text-muted-foreground">{roll.meta}</span>
          </div>
          <p className="text-[13px] leading-relaxed text-foreground/80">{roll.why}</p>
        </RadioCard>
      </div>

      {alsoConsidered.length > 0 && (
        <div role="radiogroup" aria-label="Also considered" className="flex flex-col gap-2">
          <span className="px-1 text-[11px] font-semibold uppercase tracking-[.08em] text-muted-foreground">Also considered · pick one instead</span>
          {alsoConsidered.map((a) => {
            const checked = value === "make" && !hasCustom && pick?.sell === a.sellId && pick?.buy === a.buyId;
            return (
              <RadioCard
                key={`${a.sellId}-${a.buyId}`}
                checked={checked}
                onPick={() => onPick("make", { sell: a.sellId, buy: a.buyId })}
                label={`Make ${a.sell} to ${a.buy} instead`}
                className="!flex-row !flex-wrap !items-center !gap-2.5 !rounded-xl !px-3.5 !py-3"
              >
                <RadioDot checked={checked} size={16} />
                <span className="flex-1 text-[13px] text-foreground/90">
                  <span className="text-muted-foreground line-through">{a.sell}</span>{" "}
                  <span className="text-[11px] text-muted-foreground">({a.sellTeam})</span> → <b>{a.buy}</b>{" "}
                  <span className="text-[11px] text-muted-foreground">({a.buyTeam})</span>
                  <span className="text-xs text-muted-foreground">
                    {a.hit ? " · −4 hit" : ""} · net <b className={a.net < 0 ? "text-fdr-4" : "text-foreground"}>{fmtGain(a.net)}</b>
                  </span>
                </span>
                <span className="ml-auto text-xs text-muted-foreground">{a.clearsBar ? `clears the ${fmtGain(a.bar)} bar` : `under the ${fmtGain(a.bar)} pts needed`}</span>
              </RadioCard>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Wildcard on: no make/roll, the draft's moves are the transfers (all free). */
function WildcardTransfers({ out, inn }: { out: string[]; inn: string[] }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 text-sm">
      <div className="flex items-center gap-2">
        <span className="flex-1 text-base font-extrabold text-foreground">Wildcard transfers</span>
        <Badge className="bg-primary text-white hover:bg-primary">All free</Badge>
      </div>
      {out.length === 0 ? (
        <p className="text-muted-foreground">The draft keeps your current 15.</p>
      ) : (
        <>
          <p>
            <span className="font-semibold text-foreground">Out:</span> <span className="text-muted-foreground">{out.join(", ")}</span>
          </p>
          <p>
            <span className="font-semibold text-foreground">In:</span> <span className="text-muted-foreground">{inn.join(", ")}</span>
          </p>
        </>
      )}
      <p className="text-xs text-muted-foreground">
        To change the draft, pick another squad on the{" "}
        <a href="/app/squad-builder" className="font-semibold text-primary underline-offset-2 hover:underline">
          Wildcard page
        </a>{" "}
        and press "Use this squad".
      </p>
    </div>
  );
}
