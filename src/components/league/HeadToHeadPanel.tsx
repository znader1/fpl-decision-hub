import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Equal, Minus, Plus, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CHIP_LABELS, fetchHeadToHead, type HeadToHeadPlayer, type HeadToHeadResponse } from "@/lib/fplAssistantApi";
import { edgeView, gapLine, playerNote, sideName, type H2HGroup } from "@/lib/headToHead";
import { cn } from "@/lib/utils";

/* Your squad against one league rival: who you share, who only one of you
 * owns, captains, and the edge from the players you differ on. Colour is
 * never the only signal: each group has a symbol and a title, each edge an
 * arrow and "You"/"Them". */

type Props = { entryId: number; leagueId: number };

export function HeadToHeadPanel({ entryId, leagueId }: Props) {
  // null = let the backend pick (the manager directly above you).
  const [opponentId, setOpponentId] = useState<number | null>(null);
  const q = useQuery<HeadToHeadResponse>({
    queryKey: ["league-h2h", entryId, leagueId, opponentId],
    queryFn: ({ signal }) => fetchHeadToHead({ entry_id: entryId, league_id: leagueId, opponent_id: opponentId }, signal),
    staleTime: 60_000,
  });

  if (q.isLoading) {
    return (
      <div className="space-y-3" data-testid="h2h-loading">
        <Skeleton className="h-16" />
        <div className="grid gap-3 md:grid-cols-3">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-48" />)}
        </div>
      </div>
    );
  }
  if (q.isError || !q.data) {
    return (
      <div className="rounded-md border border-destructive/50 p-4 text-sm">
        <p className="text-destructive">{q.error instanceof Error ? q.error.message : "Couldn't load head to head."}</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => q.refetch()}>Try again</Button>
      </div>
    );
  }

  const d = q.data;
  const them = sideName(d.opponent);
  const options = d.standings.filter((r) => r.entry_id !== entryId);
  const c = d.comparison;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="h2h-opponent" className="text-xs uppercase tracking-wide text-muted-foreground">Compare with</label>
        <select
          id="h2h-opponent"
          value={d.opponent.entry_id}
          onChange={(e) => setOpponentId(Number(e.target.value))}
          className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm sm:max-w-sm"
        >
          {options.map((r) => (
            <option key={r.entry_id} value={r.entry_id}>
              #{r.rank} {r.entry_name} · {r.total} pts
            </option>
          ))}
        </select>
        <Button variant="ghost" size="sm" onClick={() => q.refetch()} disabled={q.isFetching} aria-label="Refresh">
          <RefreshCw className={cn("h-4 w-4", q.isFetching && "animate-spin")} />
        </Button>
      </div>

      {!c ? (
        <p className="text-sm text-muted-foreground">
          FPL has no GW{d.event_id} picks for {d.me.has_picks ? them : "you"} yet, so there's nothing to compare.
        </p>
      ) : (
        <>
          <Verdict d={d} them={them} />
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Group kind="same" players={c.same} />
            <Group kind="mine" players={c.only_me} />
            <Group kind="theirs" players={c.only_them} />
          </div>
          <p className="text-[11px] text-muted-foreground">
            GW{d.event_id} squads. Projected edge = (your multiplier − theirs) × GW{d.xpts_event_id ?? "?"} xPts
            {d.xpts_source === "fpl_ep_next" ? " (FPL's own estimate; the model was unavailable)" : ""}, over both squads.
            Points are before auto-subs and hits.
          </p>
        </>
      )}
    </div>
  );
}

function Verdict({ d, them }: { d: HeadToHeadResponse; them: string }) {
  const c = d.comparison!;
  const differ = c.only_me.length;
  const chips = [
    d.me.active_chip && `You played ${CHIP_LABELS[d.me.active_chip]}.`,
    d.opponent.active_chip && `${them} played ${CHIP_LABELS[d.opponent.active_chip]}.`,
  ].filter(Boolean);
  return (
    <div>
      <p className="text-sm leading-relaxed" data-testid="h2h-verdict">
        {gapLine(d.gap, them)} You share <b>{c.same.length} of 15</b> players; <b>{differ}</b> {differ === 1 ? "is" : "are"} different.{" "}
        {c.same_captain ? "Same captain." : "Different captains."} {chips.join(" ")}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        <Tile label="Shared players" value={`${c.same.length}/15`} />
        <Tile
          label="Captain"
          value={c.same_captain ? `Same · ${c.my_captain?.name ?? "—"}` : "Different"}
          hint={c.same_captain ? undefined : `You ${c.my_captain?.name ?? "—"} · Them ${c.their_captain?.name ?? "—"}`}
        />
        <Edge label="Projected edge" value={c.x_diff} unit="xPts" />
        <Edge label={`GW${d.event_id} from differences`} value={c.pts_diff} unit="pts" digits={0} />
      </div>
    </div>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-md border border-border px-3 py-2">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-0.5 truncate font-semibold">{value}</div>
      {hint && <div className="truncate text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

function Edge({ label, value, unit, digits = 1 }: { label: string; value: number | null; unit: string; digits?: number }) {
  const e = edgeView(value, digits);
  return (
    <div className="rounded-md border border-border px-3 py-2">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div
        className={cn(
          "mt-0.5 font-semibold tabular-nums",
          e.side === "you" && "text-fdr-1",
          e.side === "them" && "text-fdr-4",
          e.side === "none" && "text-muted-foreground",
        )}
      >
        {e.text}
        {(e.side === "you" || e.side === "them") && <span className="ml-1 text-[10px] font-normal text-muted-foreground">{unit}</span>}
      </div>
    </div>
  );
}

const GROUPS: Record<H2HGroup, { icon: typeof Equal; title: string; sub: string; ring: string; chip: string; empty: string }> = {
  same: { icon: Equal, title: "Same", sub: "in both squads", ring: "border-border", chip: "bg-muted text-foreground", empty: "No players in common." },
  mine: { icon: Plus, title: "Only you", sub: "your differentials", ring: "border-primary/40", chip: "bg-primary/15 text-primary", empty: "None." },
  theirs: { icon: Minus, title: "Only them", sub: "their differentials", ring: "border-fdr-4/40", chip: "bg-fdr-4/15 text-fdr-4", empty: "None." },
};

function Group({ kind, players }: { kind: H2HGroup; players: HeadToHeadPlayer[] }) {
  const g = GROUPS[kind];
  const Icon = g.icon;
  return (
    <section className={cn("rounded-md border p-3", g.ring)} aria-label={g.title}>
      <div className="mb-2 flex items-center gap-2">
        <span className={cn("grid h-6 w-6 place-items-center rounded-full", g.chip)} aria-hidden>
          <Icon className="h-3.5 w-3.5" strokeWidth={2.5} />
        </span>
        <h3 className="text-sm font-semibold">
          {g.title} <span className="text-xs font-normal text-muted-foreground">({players.length})</span>
        </h3>
        <span className="ml-auto text-[11px] text-muted-foreground">{g.sub}</span>
      </div>
      {players.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground">{g.empty}</p>
      ) : (
        <ul className="divide-y divide-border">
          {players.map((p) => {
            const note = playerNote(p, kind);
            return (
              <li key={p.id} className="flex items-center gap-2 py-1.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm">{p.name}</div>
                  <div className="text-[10px] text-muted-foreground">
                    {p.pos} {p.team}
                    {p.xpts != null && ` · ${p.xpts.toFixed(1)} xPts`}
                    {p.points != null && ` · ${p.points} pts`}
                  </div>
                </div>
                {note && <Badge variant="outline" className="shrink-0 text-[10px]">{note}</Badge>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
