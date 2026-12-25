import { withoutRewoundRuns, type ContextUsage, type ThreadEvent } from "@chef/domain";

export function projectContextUsage(events: ReadonlyArray<ThreadEvent>): ContextUsage | null {
  const children = new Set(
    events.flatMap((event) => (event.type === "run-started" ? [event.runId] : [])),
  );

  return (
    withoutRewoundRuns(events)
      .flatMap((event) =>
        event.type === "context-usage" && !children.has(event.runId) ? [event.usage] : [],
      )
      .at(-1) ?? null
  );
}
