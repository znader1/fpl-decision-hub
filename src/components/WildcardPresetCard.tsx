import { AlertTriangle, Pin, PinOff, Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DraftPitch } from "@/components/DraftPitch";
import {
  fixtureRun,
  gwList,
  hardNowPicks,
  PRESET_BLURB,
  ROLE_LABELS,
  summary,
  toDraftPitchPlayers,
  type WildcardDraftPreset,
} from "@/lib/wildcardDrafts";
import type { FplTeamRecommendationPlayer, WildcardPreset } from "@/lib/fplAssistantApi";

interface Props {
  preset: WildcardDraftPreset;
  budgetM: number;
  /** Every player across the three squads, so dropped pins can be named. */
  allPlayers?: FplTeamRecommendationPlayer[];
  onUse: (name: WildcardPreset) => void;
  pinned: Set<number>;
  excluded: Set<number>;
  onPin: (playerId: number) => void;
  onExclude: (playerId: number) => void;
}

const fmt1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1);

/** One of the three wildcard squads: headline stats, the pitch, bench roles,
 *  pin / ban controls per player, and the hand-off button. */
export function WildcardPresetCard({ preset, budgetM, allPlayers = [], onUse, pinned, excluded, onPin, onExclude }: Props) {
  if (!preset.ok) {
    return (
      <div className="rounded-2xl border border-border bg-card p-4">
        <p className="text-sm text-muted-foreground">Could not build this squad: {preset.reason ?? "unknown reason"}</p>
      </div>
    );
  }
  const s = summary(preset, budgetM);
  const names = new Map(allPlayers.map((p) => [p.player_id, p.web_name]));
  const pitch = toDraftPitchPlayers(preset.squad);
  const xiIds = new Set(preset.xi_ids);
  const bench = preset.squad.filter((p) => !xiIds.has(p.player_id));
  const hardNow = hardNowPicks(preset);
  const runGws = preset.squad
    .map((p) => (p.fixtures_horizon ?? []).map((f) => f.event_id))
    .reduce((a, b) => (b.length > a.length ? b : a), [] as number[]);

  return (
    <div className="flex flex-col gap-3">
      <DraftPitch squad={pitch} xiIds={xiIds} captainId={preset.captain_id ?? null} viceId={preset.vice_id ?? null} />

      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="rounded-full bg-muted px-2 py-0.5">{s.premiums} premiums</span>
        <span className="rounded-full bg-muted px-2 py-0.5">Bench {fmt1(s.bench)} xPts</span>
        {s.ownership !== null && <span className="rounded-full bg-muted px-2 py-0.5">{fmt1(s.ownership)}% avg owned</span>}
        {s.transfers !== null && <span className="rounded-full bg-muted px-2 py-0.5">{s.transfers} transfers</span>}
        <span className="rounded-full bg-muted px-2 py-0.5">£{fmt1(s.left)}m left</span>
        {s.flags > 0 && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-700">{s.flags} flagged</span>}
        <span className="ml-auto text-muted-foreground">{PRESET_BLURB[preset.name]}</span>
      </div>

      <div className="flex flex-wrap gap-1.5 text-[11px]">
        {bench.map((p) => {
          const role = p.score_breakdown?.wildcard?.role ?? preset.bench_roles?.[String(p.player_id)] ?? "enabler";
          return (
            <span key={p.player_id} className="rounded-full border border-border px-2 py-0.5">
              <span>{p.web_name}</span> · <span>{ROLE_LABELS[role] ?? role}</span>
            </span>
          );
        })}
      </div>

      {hardNow.length > 0 && (
        <p data-testid="hard-now" className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
          <AlertTriangle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            <span className="font-medium text-foreground">Hard this week:</span>{" "}
            {hardNow
              .map((h) => `${h.web_name} v ${h.opponent}${h.laterGws.length > 0 ? `, picked for ${gwList(h.laterGws)}` : ""}`)
              .join(" · ")}
          </span>
        </p>
      )}

      {runGws.length > 0 && (
        <details className="text-xs" data-testid="fixture-run">
          <summary className="cursor-pointer text-muted-foreground">Fixtures {gwList(runGws)}: why these players</summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[520px] text-[11px]">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="py-1 pr-2 font-medium">Player</th>
                  {runGws.map((gw) => (
                    <th key={gw} className="py-1 pr-2 font-medium">GW{gw}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preset.squad.map((p) => (
                  <tr key={p.player_id} className="border-t border-border">
                    <td className="py-1 pr-2 whitespace-nowrap">
                      {p.web_name} <span className="text-muted-foreground">{p.team_short}</span>
                      {!xiIds.has(p.player_id) && <span className="text-muted-foreground"> · bench</span>}
                    </td>
                    {fixtureRun(p).map((c) => (
                      <td key={c.gw} className={`py-1 pr-2 whitespace-nowrap ${c.difficulty === "Hard" ? "font-medium" : ""}`}>
                        {c.text}
                        {c.xpts !== null && <span className="text-muted-foreground"> · {fmt1(c.xpts)}</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-[11px] text-muted-foreground">Each cell: opponent, H/A, Easy / Medium / Hard, then xPts that week.</p>
          </div>
        </details>
      )}

      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground">Pin or ban players</summary>
        <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1">
          {preset.squad.map((p) => {
            const isPinned = pinned.has(p.player_id);
            const isBanned = excluded.has(p.player_id);
            return (
              <li key={p.player_id} className="flex items-center justify-between gap-1">
                <span className={isBanned ? "line-through text-muted-foreground" : ""}>{p.web_name}</span>
                <span className="flex gap-1">
                  <button
                    type="button"
                    aria-label={`${isPinned ? "Unpin" : "Pin"} ${p.web_name}`}
                    className={`rounded p-0.5 ${isPinned ? "text-primary" : "text-muted-foreground"} hover:bg-muted`}
                    onClick={() => onPin(p.player_id)}
                  >
                    {isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    aria-label={`Ban ${p.web_name}`}
                    className={`rounded p-0.5 ${isBanned ? "text-rose-600" : "text-muted-foreground"} hover:bg-muted`}
                    onClick={() => onExclude(p.player_id)}
                  >
                    <Ban className="h-3.5 w-3.5" />
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      </details>

      {preset.notes.length > 0 && (
        <ul className="space-y-0.5 text-[11px] text-muted-foreground">
          {preset.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {preset.pins_conflict.length > 0 && (
        <p className="text-[11px] text-amber-700">
          Pins dropped (shape or cap): {preset.pins_conflict.map((id) => names.get(id) ?? `#${id}`).join(", ")}
        </p>
      )}

      <Button className="w-full" onClick={() => onUse(preset.name)}>
        Use this squad
      </Button>
    </div>
  );
}
