import { useMemo, useState } from "react";
import { Ban, Search, TriangleAlert } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { JerseyIcon } from "@/components/JerseyIcon";
import { fmtGain } from "@/lib/format";
import {
  MAX_PER_CLUB,
  POSITION_WORD,
  fixtureWords,
  poolTotal,
  swapCandidates,
  type SwapCandidate,
} from "@/lib/plannerSwaps";
import type { FixtureDifficultyResponse, PoolPlayer } from "@/lib/fplAssistantApi";

interface SwapPlayerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The player in the row being swapped, as shown now. */
  outPlayer: PoolPlayer | null;
  squadIds: Set<number>;
  squadTeams: string[];
  pool: PoolPlayer[];
  bankM: number | null;
  gws: number[];
  horizon: number;
  ticker?: FixtureDifficultyResponse | null;
  onPick: (inId: number) => void;
}

/** How many rows to render before the search narrows them. */
const LIST_LIMIT = 40;
/** Fixtures written out on each candidate. */
const FIXTURES_SHOWN = 3;

const availabilityWord = (p: PoolPlayer): string | null => {
  if (!p.status || p.status === "a") return null;
  if (typeof p.chance === "number") return `${p.chance}% fit`;
  return { d: "Doubtful", i: "Injured", s: "Suspended", u: "Unavailable", n: "Not in squad" }[p.status] ?? null;
};

const BLOCK_TEXT = {
  budget: "Over budget",
  club: `Already ${MAX_PER_CLUB} from this club`,
} as const;

function CandidateRow({ c, gws, ticker, onPick }: { c: SwapCandidate; gws: number[]; ticker?: FixtureDifficultyResponse | null; onPick: () => void }) {
  const p = c.player;
  const fit = availabilityWord(p);
  const fixtures = fixtureWords(ticker, p.team_short, gws.slice(0, FIXTURES_SHOWN));
  return (
    <li
      data-testid="swap-candidate"
      className={`flex items-center gap-3 rounded-lg px-2 py-2 ${c.blocked ? "opacity-55" : "hover:bg-muted/50"}`}
    >
      <JerseyIcon team={p.team_short} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="truncate text-sm font-semibold text-foreground">{p.web_name}</span>
          <span className="text-[11px] text-muted-foreground">
            {p.team_short} · £{p.price_m.toFixed(1)}m
          </span>
          {fit && (
            <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-warning">
              <TriangleAlert className="h-3 w-3" aria-hidden /> {fit}
            </span>
          )}
        </div>
        <div className="mt-0.5 text-[11px] text-muted-foreground">
          {fixtures.map((f, i) => (
            <span key={f.gw}>
              {i > 0 && " · "}
              <span className="whitespace-nowrap">
                GW{f.gw} {f.text}
              </span>
            </span>
          ))}
        </div>
      </div>
      <div className="w-[72px] shrink-0 text-right">
        <div className="text-sm font-bold tabular-nums text-foreground">{c.total === null ? "—" : c.total.toFixed(1)}</div>
        <div className="text-[11px] font-semibold tabular-nums text-muted-foreground">
          {c.gain === null ? "" : `${fmtGain(c.gain)} vs out`}
        </div>
      </div>
      <div className="w-[92px] shrink-0 text-right">
        {c.blocked ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
            <Ban className="h-3 w-3" aria-hidden /> {BLOCK_TEXT[c.blocked]}
          </span>
        ) : (
          <Button size="sm" variant="secondary" className="h-7 px-3 text-xs" onClick={onPick}>
            Bring in
          </Button>
        )}
      </div>
    </li>
  );
}

/** Pick who replaces one of your fifteen: same position, best projected over
 *  the horizon first, with the budget and the three-per-club rule checked. */
export function SwapPlayerDialog({
  open,
  onOpenChange,
  outPlayer,
  squadIds,
  squadTeams,
  pool,
  bankM,
  gws,
  horizon,
  ticker,
  onPick,
}: SwapPlayerDialogProps) {
  const [query, setQuery] = useState("");
  const [showBlocked, setShowBlocked] = useState(false);
  const candidates = useMemo(
    () =>
      outPlayer
        ? swapCandidates({ outPlayer, squadIds, squadTeams, pool, bankM, gws, horizon, query })
        : [],
    [outPlayer, squadIds, squadTeams, pool, bankM, gws, horizon, query],
  );
  const shown = (showBlocked ? candidates : candidates.filter((c) => !c.blocked)).slice(0, LIST_LIMIT);
  const blockedCount = candidates.filter((c) => c.blocked).length;
  if (!outPlayer) return null;
  const outTotal = poolTotal(outPlayer, gws, horizon);
  const budget = bankM === null ? null : bankM + outPlayer.price_m;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setQuery("");
        onOpenChange(o);
      }}
    >
      <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col gap-3">
        <DialogHeader>
          <DialogTitle>Swap out {outPlayer.web_name}</DialogTitle>
          <DialogDescription>
            {outPlayer.team_short} {POSITION_WORD[outPlayer.pos]} · £{outPlayer.price_m.toFixed(1)}m
            {outTotal !== null ? ` · ${outTotal.toFixed(1)} xPts over ${horizon} GWs` : ""}
            {budget !== null ? `. You can spend up to £${budget.toFixed(1)}m.` : ". Your bank isn't known, so the budget isn't checked."}
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search a name or club"
            aria-label="Search players"
            className="pl-8"
          />
        </div>
        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
          <span>Best xPts over {horizon} GWs first. Prices are today's; FPL may pay you less for a player who rose.</span>
          {blockedCount > 0 && (
            <button type="button" className="shrink-0 font-semibold underline-offset-2 hover:underline" onClick={() => setShowBlocked((v) => !v)}>
              {showBlocked ? "Hide players you can't afford" : `Show ${blockedCount} you can't pick`}
            </button>
          )}
        </div>
        <ul className="-mx-2 min-h-0 flex-1 overflow-y-auto" aria-label="Players you can bring in">
          {shown.length === 0 ? (
            <li className="px-2 py-6 text-center text-sm text-muted-foreground">No {POSITION_WORD[outPlayer.pos]} matches.</li>
          ) : (
            shown.map((c) => (
              <CandidateRow
                key={c.player.player_id}
                c={c}
                gws={gws}
                ticker={ticker}
                onPick={() => {
                  onPick(c.player.player_id);
                  setQuery("");
                }}
              />
            ))
          )}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
