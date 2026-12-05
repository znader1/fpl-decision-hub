// Wildcard v2: three structurally different squads (Aggressive / Balanced /
// Gems) on the entry's real selling-price budget, side by side, with the
// shared core and per-player breakdowns. "Use this squad" hands the chosen
// preset to the plan flow (chipStrategy=wildcard + stored preset).
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { QueryErrorCard } from "@/components/QueryErrorCard";
import { WildcardPresetCard } from "@/components/WildcardPresetCard";
import { WildcardCoreStrip } from "@/components/WildcardCoreStrip";
import { WildcardPresetTabs } from "@/components/WildcardPresetTabs";
import { useProfile } from "@/hooks/useProfile";
import { getInitialEntryId } from "@/lib/entryId";
import { fetchWildcardDrafts, type WildcardPreset } from "@/lib/fplAssistantApi";
import { presetToSquad, storeHandoff } from "@/lib/wildcardDrafts";

const HORIZONS = [3, 4, 5, 6, 7, 8];

const BUDGET_SOURCE_LABEL: Record<string, string> = {
  my_team: "selling prices + live bank (linked account)",
  entry_value: "FPL team value as of the last finished GW (selling prices + bank)",
  market: "market prices + bank — selling prices unavailable, may overstate a risen squad",
};

export default function Wildcard({ embedded = false }: { embedded?: boolean } = {}) {
  const navigate = useNavigate();
  const { profile } = useProfile();
  const [entryId, setEntryId] = useState(getInitialEntryId);
  const [horizon, setHorizon] = useState(5);
  const [pinned, setPinned] = useState<Set<number>>(new Set());
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [selected, setSelected] = useState<WildcardPreset>("balanced");

  useEffect(() => {
    if (entryId > 0) return;
    if (profile?.entryId && profile.entryId > 0) setEntryId(profile.entryId);
  }, [entryId, profile?.entryId]);

  const pinnedIds = useMemo(() => [...pinned].sort((a, b) => a - b), [pinned]);
  const excludedIds = useMemo(() => [...excluded].sort((a, b) => a - b), [excluded]);

  const query = useQuery({
    queryKey: ["wildcard-drafts", entryId, horizon, pinnedIds, excludedIds],
    queryFn: ({ signal }) => fetchWildcardDrafts({ entryId, horizonGws: horizon, pinnedIds, excludedIds }, signal),
    enabled: entryId > 0,
    staleTime: 5 * 60 * 1000,
  });

  const togglePin = (id: number) =>
    setPinned((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else {
        next.add(id);
        setExcluded((ex) => {
          if (!ex.has(id)) return ex;
          const e = new Set(ex);
          e.delete(id);
          return e;
        });
      }
      return next;
    });
  const toggleExclude = (id: number) =>
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else {
        next.add(id);
        setPinned((pn) => {
          if (!pn.has(id)) return pn;
          const p = new Set(pn);
          p.delete(id);
          return p;
        });
      }
      return next;
    });

  const usePreset = (name: WildcardPreset) => {
    storeHandoff({
      preset: name,
      pinnedIds,
      excludedIds,
      horizonGws: horizon,
      playEventId: query.data?.event_id ?? null,
      squad: (() => {
        const p = query.data?.presets.find((x) => x.name === name);
        return p && query.data ? presetToSquad(p, entryId, query.data.event_id) : null;
      })(),
    });
    navigate("/app/plan/squad");
  };

  const data = query.data;
  const allPlayers = data ? data.presets.flatMap((p) => p.squad) : [];

  const current = data ? data.presets.find((p) => p.name === selected) ?? data.presets[0] : null;

  const body = (
    <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            Three full squads for your wildcard{data ? ` in GW${data.event_id}` : ""}, on your real budget.
          </p>
          <label className="flex items-center gap-2 text-sm">
            Horizon
            <select
              className="rounded-md border border-border bg-card px-2 py-1"
              value={horizon}
              onChange={(e) => setHorizon(Number(e.target.value))}
            >
              {HORIZONS.map((h) => (
                <option key={h} value={h}>{h} GWs</option>
              ))}
            </select>
          </label>
        </div>

        {entryId <= 0 && (
          <p className="mt-6 text-sm text-muted-foreground">Link your FPL entry on the Squad page first.</p>
        )}
        {query.isPending && entryId > 0 && (
          <div className="mt-10 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Building three squads…
          </div>
        )}
        {query.isError && (
          <div className="mt-6">
            <QueryErrorCard
              title="Couldn't build the wildcard squads"
              message={query.error instanceof Error ? query.error.message : String(query.error)}
              onRetry={() => void query.refetch()}
              retrying={query.isFetching}
            />
          </div>
        )}

        {data && current && (
          <div className="mt-3 space-y-3">
            <WildcardPresetTabs presets={data.presets} selected={current.name} onSelect={setSelected} />

            <WildcardPresetCard
              key={current.name}
              preset={current}
              budgetM={data.budget_breakdown.budget_m}
              allPlayers={allPlayers}
              onUse={usePreset}
              pinned={pinned}
              excluded={excluded}
              onPin={togglePin}
              onExclude={toggleExclude}
            />

            <WildcardCoreStrip coreIds={data.core_ids} players={allPlayers} />

            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">About these squads and the budget</summary>
              <p className="mt-1" data-testid="budget-line">
                Budget £{data.budget_breakdown.budget_m.toFixed(1)}m = £{data.budget_breakdown.squad_sell_value_m.toFixed(1)}m squad + £{data.budget_breakdown.bank_m.toFixed(1)}m bank ·{" "}
                {BUDGET_SOURCE_LABEL[data.budget_breakdown.source] ?? data.budget_breakdown.source}
              </p>
              <p className="mt-1">
                Three ways to spend the same money over {data.horizon_gws} gameweeks. "Use this squad" carries the preset, pins, bans and horizon into the plan, which rebuilds the squad with your plan settings.
              </p>
              {data.notes.length > 0 && (
                <ul className="mt-1 space-y-0.5">
                  {data.notes.map((n) => <li key={n}>{n}</li>)}
                </ul>
              )}
            </details>
          </div>
        )}
    </>
  );

  if (embedded) return <div className="w-full max-w-3xl">{body}</div>;
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="mx-auto w-full max-w-3xl px-4 pb-4 pt-20">{body}</main>
    </div>
  );
}
