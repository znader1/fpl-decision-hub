import type { WildcardPreset } from "@/lib/fplAssistantApi";

export const WILDCARD_PRESET_LABELS: Record<WildcardPreset, string> = {
  aggressive: "Aggressive",
  balanced: "Balanced",
  gems: "Gems",
};

interface WildcardDraftStripProps {
  /** "ready": the draft is the squad on the pitch. "building": the request is
   *  running. "missing": the wildcard is on but no draft came back. */
  state: "ready" | "building" | "missing";
  preset: WildcardPreset;
  /** Players the draft brings in (ready only). */
  changes?: number;
  error?: string;
  onSeeChanges?: () => void;
  onBuild?: () => void;
}

/** Strip above the pitch while the plan plays the Wildcard. It says whose
 *  fifteen the pitch is showing: without it the draft looked like the user's
 *  own squad, and the wait for the draft looked like nothing had happened
 *  (owner feedback, 2026-11-30). */
export function WildcardDraftStrip({ state, preset, changes, error, onSeeChanges, onBuild }: WildcardDraftStripProps) {
  const squad = `${WILDCARD_PRESET_LABELS[preset]} squad`;
  const linkClass = "font-semibold text-primary underline-offset-2 hover:underline";
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-primary/40 bg-primary/[0.08] px-3.5 py-2 text-[13px] text-foreground"
    >
      <span className="rounded-md bg-primary px-2 py-0.5 text-xs font-bold text-white">Wildcard</span>
      {state === "ready" && (
        <span className="flex-1">
          <span className="font-semibold">The pitch shows your wildcard draft</span>
          <span className="text-muted-foreground">
            {" "}
            · {squad}
            {typeof changes === "number" && ` · ${changes === 0 ? "keeps your 15" : `${changes} of 15 new`}`}
          </span>
        </span>
      )}
      {state === "building" && (
        <span className="flex-1">
          <span className="font-semibold">Building your wildcard draft…</span>
          <span className="text-muted-foreground"> · {squad} · the pitch shows your current squad until it is ready</span>
        </span>
      )}
      {state === "missing" && (
        <span className="flex-1">
          <span className="font-semibold">Wildcard is on, but its draft is not built</span>
          <span className="text-muted-foreground"> · the pitch shows your current squad{error ? ` · ${error}` : ""}</span>
        </span>
      )}
      {state === "ready" && onSeeChanges && (
        <button type="button" onClick={onSeeChanges} className={linkClass}>
          See the changes
        </button>
      )}
      {state === "missing" && onBuild && (
        <button type="button" onClick={onBuild} className={linkClass}>
          Build the draft
        </button>
      )}
      {state !== "building" && (
        <a href="/app/wildcard" className={linkClass}>
          Compare squads
        </a>
      )}
    </div>
  );
}
