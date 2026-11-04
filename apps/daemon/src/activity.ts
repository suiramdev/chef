import type { ActivityEvents } from "@chef/database";
import type { ActivityDay } from "@chef/domain";

const heatmapAndPreviousPeriodDays = 380;

type Day = { -readonly [Key in keyof ActivityDay]: ActivityDay[Key] };

export function activitySince(now = new Date()): string {
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - heatmapAndPreviousPeriodDays,
  ).toISOString();
}

function localDate(timestamp: string): string {
  const date = new Date(timestamp);

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export function activityDays(events: ActivityEvents, since: string): ReadonlyArray<ActivityDay> {
  const days = new Map<string, Day>();

  function day(timestamp: string) {
    const date = localDate(timestamp);
    let current = days.get(date);

    if (!current) {
      current = { date, missions: 0, prompts: 0, durationMs: 0, costUsd: null };
      days.set(date, current);
    }

    return current;
  }

  for (const createdAt of events.missionStarts) day(createdAt).missions++;
  for (const createdAt of events.prompts) day(createdAt).prompts++;

  const queries = new Map<string, (typeof events.cumulativeUsage)[number]>();
  const sessionCosts = new Map<string, number>();

  for (const event of events.cumulativeUsage) {
    const query = `${event.missionId}:${event.runId}:${event.phase}`;
    queries.set(query, event);
    const cost = event.report?.costUsd;

    if (cost == null) continue;
    const session = event.sessionId ? `${event.missionId}:${event.sessionId}` : query;
    const previous = sessionCosts.get(session) ?? 0;

    if (cost <= previous) continue;
    sessionCosts.set(session, cost);

    if (event.createdAt < since) continue;
    const current = day(event.createdAt);
    current.costUsd = (current.costUsd ?? 0) + cost - previous;
  }

  for (const event of queries.values()) {
    const duration = event.report?.durationMs;

    if (duration == null || event.createdAt < since) continue;
    day(event.createdAt).durationMs += duration;
  }

  return [...days.values()].sort((left, right) => left.date.localeCompare(right.date));
}
