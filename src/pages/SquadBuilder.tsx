// One page for building a whole 15 (2026-12): the three wildcard squads and
// the from-scratch draft used to be two top-menu tabs that both built a squad.
// The tab lives in the URL (?tab=draft) so old links can land on either view.
import { lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { Navbar } from "@/components/layout/Navbar";
import { cn } from "@/lib/utils";

const Wildcard = lazy(() => import("./Wildcard"));
const SquadPicker = lazy(() => import("./SquadPicker"));

export type BuilderTab = "wildcard" | "draft";

export const BUILDER_TABS: { id: BuilderTab; label: string }[] = [
  { id: "wildcard", label: "Wildcard squads" },
  { id: "draft", label: "Draft from scratch" },
];

export const builderTabFrom = (raw: string | null): BuilderTab => (raw === "draft" ? "draft" : "wildcard");

export default function SquadBuilder() {
  const [params, setParams] = useSearchParams();
  const tab = builderTabFrom(params.get("tab"));

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Navbar />
      <main className="mx-auto max-w-6xl space-y-4 px-4 pb-8 pt-20">
        <div role="tablist" aria-label="Squad builder" className="inline-flex rounded-xl border border-border bg-card p-1">
          {BUILDER_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setParams(t.id === "wildcard" ? {} : { tab: t.id }, { replace: true })}
              className={cn(
                "rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors",
                tab === t.id ? "bg-primary text-white" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <Suspense
          fallback={
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </div>
          }
        >
          {tab === "wildcard" ? <Wildcard embedded /> : <SquadPicker embedded />}
        </Suspense>
      </main>
    </div>
  );
}
