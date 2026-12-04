import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchNextEvent, type FplNextEventSummary } from "@/lib/fplAssistantApi";
import { useCountdown } from "@/hooks/useCountdown";
import { deadlineRefreshDelay, formatCountdown, parseDeadline } from "@/lib/deadline";

/** Navbar pill: pulsing dot · "GW29 deadline" · `1d 04:12:33`, ticking every second.
 *  Shares the `["next-event"]` cache entry with Index, so it costs no extra request.
 *  Renders nothing with no upcoming deadline or once it has passed. It also
 *  refetches that entry once the deadline passes, so a tab left open moves on
 *  to the next gameweek instead of planning the one that has locked. */
export function DeadlineCountdown() {
  const queryClient = useQueryClient();
  const { data, dataUpdatedAt } = useQuery<FplNextEventSummary>({
    queryKey: ["next-event"],
    queryFn: ({ signal }) => fetchNextEvent(signal),
    staleTime: 5 * 60_000,
  });
  const deadlineIso = data?.deadline_time_utc;
  useEffect(() => {
    const delay = deadlineRefreshDelay(deadlineIso, Date.now());
    // setTimeout overflows past ~24.8 days; a deadline that far off needs no timer yet.
    if (delay === null || delay > 2 ** 31 - 1) return;
    const id = setTimeout(() => void queryClient.invalidateQueries({ queryKey: ["next-event"] }), delay);
    return () => clearTimeout(id);
  }, [deadlineIso, dataUpdatedAt, queryClient]);
  const remaining = useCountdown(deadlineIso);
  if (remaining === null || remaining <= 0 || typeof data?.event_id !== "number") return null;

  return (
    <div
      data-testid="deadline-pill"
      className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full border border-primary/35 bg-primary/10 px-3 py-1.5 text-xs"
      title={`Deadline ${new Date(parseDeadline(data.deadline_time_utc) as number).toLocaleString()}`}
    >
      <span aria-hidden className="h-[7px] w-[7px] rounded-full bg-primary animate-fpl-pulse" />
      <span className="font-semibold text-foreground">GW{data.event_id} deadline</span>
      <span className="font-bold tabular-nums text-primary">{formatCountdown(remaining)}</span>
    </div>
  );
}
