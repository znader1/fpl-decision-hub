import { useEffect, useState } from "react";
import { Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { CHIP_LABELS, type ChipName, type FplChipStrategy } from "@/lib/fplAssistantApi";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const CHIP_OPTIONS: Array<{ value: FplChipStrategy; label: string }> = [
  { value: "none", label: "No chip" },
  { value: "wildcard", label: CHIP_LABELS.wildcard },
  { value: "free_hit", label: CHIP_LABELS.free_hit },
  { value: "bench_boost", label: CHIP_LABELS.bench_boost },
  { value: "triple_captain", label: CHIP_LABELS.triple_captain },
];

export interface ParameterFormProps {
  entryId: number;
  /** Called with what the user typed, on Enter or when the box loses focus
   *  (never per keystroke: each call saves the id to the profile). Resolves to
   *  an error to show, or null once the id is in use. */
  onEntryIdSubmit: (raw: string) => Promise<string | null>;
  horizonGws: number;
  onHorizonGwsChange: (horizonGws: number) => void;
  chipStrategy: FplChipStrategy;
  /** The chip the GW plan plays (Chip step). Shown in place of the strategy
   *  when set, so Bench Boost / Triple Captain don't read "No chip". */
  planChip?: "none" | ChipName | null;
  /** Opens the Chip step; the chip is shown here, never picked here. */
  onOpenChipStep?: () => void;
  differential: boolean;
  onDifferentialChange: (differential: boolean) => void;
  prioritizeInjured: boolean;
  onPrioritizeInjuredChange: (prioritizeInjured: boolean) => void;
  canRecommend: boolean;
  isRecommending: boolean;
  onRecommend: () => void;
  recommendErrorMessage?: string;
  isLiveGw?: boolean;
  /** GW the recommendation will run for. Differs from the viewed GW while one is live. */
  planGw?: number;
  maxHorizon?: number;
}

export const ParameterForm = (props: ParameterFormProps) => {
  const {
    entryId, onEntryIdSubmit, horizonGws, onHorizonGwsChange,
    chipStrategy, planChip, onOpenChipStep, differential, onDifferentialChange,
    prioritizeInjured, onPrioritizeInjuredChange,
    canRecommend, isRecommending, onRecommend, recommendErrorMessage,
    isLiveGw = false, planGw, maxHorizon = 6,
  } = props;

  const recommendDisabled =
    !canRecommend || !Number.isFinite(entryId) || entryId <= 0 || isRecommending;
  const cappedHorizonOptions = Array.from(
    { length: Math.max(1, Math.min(6, maxHorizon)) },
    (_, i) => i + 1
  );
  const chipActive = chipStrategy === "wildcard" || chipStrategy === "free_hit";
  const chipLabel =
    planChip && planChip !== "none"
      ? CHIP_LABELS[planChip]
      : planChip === "none"
        ? "No chip"
        : CHIP_OPTIONS.find((o) => o.value === chipStrategy)?.label ?? "No chip";

  // The box edits a draft; the id changes only on Enter / blur.
  const [entryDraft, setEntryDraft] = useState(entryId ? String(entryId) : "");
  const [entryError, setEntryError] = useState<string | null>(null);
  const [entryBusy, setEntryBusy] = useState(false);
  useEffect(() => {
    setEntryDraft(entryId ? String(entryId) : "");
  }, [entryId]);
  const commitEntry = async () => {
    const raw = entryDraft.trim();
    if (raw === "" || raw === String(entryId) || entryBusy) {
      if (raw === "") setEntryDraft(entryId ? String(entryId) : "");
      setEntryError(null);
      return;
    }
    setEntryBusy(true);
    try {
      setEntryError(await onEntryIdSubmit(raw));
    } finally {
      setEntryBusy(false);
    }
  };

  return (
    <>
      <div className="flex flex-col gap-5 p-4 flex-1">
        {/* Entry ID */}
        <div className="space-y-1.5">
          <Label htmlFor="entry-id" className="text-xs font-semibold text-sidebar-foreground/60 uppercase tracking-wider">
            Team Entry ID
          </Label>
          <Input
            id="entry-id"
            inputMode="numeric"
            placeholder="e.g. 588004"
            value={entryDraft}
            onChange={(e) => {
              setEntryDraft(e.target.value);
              setEntryError(null);
            }}
            onBlur={() => void commitEntry()}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void commitEntry();
              }
            }}
            aria-invalid={entryError ? true : undefined}
            aria-describedby={entryError ? "entry-id-error" : undefined}
            className="bg-sidebar border-sidebar-border text-sidebar-foreground placeholder:text-sidebar-foreground/30 h-9"
          />
          {entryError ? (
            <p id="entry-id-error" role="alert" className="text-[11px] text-destructive leading-relaxed">
              {entryError}
            </p>
          ) : (
            <p className="text-[11px] text-sidebar-foreground/40 leading-relaxed">
              {entryBusy ? "Checking…" : "Press Enter to switch team. Find yours on the FPL site under Points — it's in the page URL."}
            </p>
          )}
        </div>

        <div className="border-t border-sidebar-border" />

        {/* Horizon */}
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold text-sidebar-foreground/60 uppercase tracking-wider">
            Planning Horizon
          </Label>
          <Select
            value={String(horizonGws)}
            onValueChange={(v) => onHorizonGwsChange(Number(v))}
            disabled={chipStrategy === "free_hit"}
          >
            <SelectTrigger className="bg-sidebar border-sidebar-border text-sidebar-foreground h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {cappedHorizonOptions.map((gw) => (
                <SelectItem key={gw} value={String(gw)}>
                  {gw} GW{gw > 1 ? "s" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-[11px] text-sidebar-foreground/40 leading-relaxed">
            {chipStrategy === "free_hit"
              ? "Forced to 1 GW — Free Hit only optimises the next gameweek."
              : "How many gameweeks ahead to optimise for. 3 GWs is a good default."}
          </p>
        </div>

        {/* Chip: read-only here; the Chip step is the one place to pick it
            (2026-12, one place per decision). */}
        <div className="space-y-1.5" data-testid="chip-summary">
          <p className="text-xs font-semibold text-sidebar-foreground/60 uppercase tracking-wider">Chip</p>
          <div className="flex items-center justify-between gap-2 text-sm text-sidebar-foreground">
            <span>{chipLabel}</span>
            {onOpenChipStep && (
              <button
                type="button"
                onClick={onOpenChipStep}
                className="text-xs font-semibold text-primary hover:underline"
              >
                Change in the Chip step →
              </button>
            )}
          </div>
        </div>

        {/* Differential draft (chip builds only) */}
        {chipActive && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-semibold text-sidebar-foreground/60 uppercase tracking-wider">
                Differential draft
              </p>
              <Switch checked={differential} onCheckedChange={onDifferentialChange} />
            </div>
            <p className="text-[11px] text-sidebar-foreground/40 leading-relaxed">
              Penalises highly-owned template picks so your chip squad differs from the
              crowd — slightly lower mean, higher rank upside.
            </p>
          </div>
        )}

        {/* Prioritise removing injured players */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-semibold text-sidebar-foreground/60 uppercase tracking-wider">
              Prioritise removing injured players
            </p>
            <Switch checked={prioritizeInjured} onCheckedChange={onPrioritizeInjuredChange} />
          </div>
          <p className="text-[11px] text-sidebar-foreground/40 leading-relaxed">
            When two moves are close, sell the doubtful player first. Turn off to see the raw
            ranking. Changing it updates ZN Pick's answer.
          </p>
        </div>

      </div>

      {/* Recommend CTA — pinned to bottom. Hidden on desktop, where the single
          entry point lives in the gameweek bar; kept here for narrow viewports
          where that bar has no room for it. */}
      <div className="p-4 border-t border-sidebar-border space-y-2 lg:hidden">
        <Button
          className="w-full bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90 font-bold shadow-md"
          onClick={onRecommend}
          disabled={recommendDisabled}
          title={
            !Number.isFinite(entryId) || entryId <= 0
              ? "Enter your FPL team ID first."
              : undefined
          }
        >
          <Zap className="h-4 w-4 mr-2" />
          {isRecommending
            ? "Computing…"
            : chipActive
              ? "Run ZN Pick · chip draft"
              : isLiveGw && planGw
                ? `Run ZN Pick · GW${planGw}`
                : "Run ZN Pick"}
        </Button>
        {isLiveGw && planGw && (
          <p className="text-xs text-muted-foreground">
            GW in progress — this plans GW{planGw}.
          </p>
        )}
        {recommendErrorMessage && (
          <p className="text-xs text-destructive break-words">{recommendErrorMessage}</p>
        )}
      </div>
    </>
  );
};
