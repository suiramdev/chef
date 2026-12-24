import { useSyncExternalStore } from "react";

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

const fullDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

export function formatCompactRelativeTime(timestamp: string, now: number): string {
  const parsed = Date.parse(timestamp);

  if (!Number.isFinite(parsed)) return "—";

  const elapsed = now - parsed;

  if (elapsed < minute) return "now";
  if (elapsed < hour) return `${Math.floor(elapsed / minute)}m`;
  if (elapsed < day) return `${Math.floor(elapsed / hour)}h`;

  const days = Math.floor(elapsed / day);

  if (days < 7) return `${days}d`;
  if (days < 30) return `${Math.floor(days / 7)}w`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;

  return `${Math.floor(days / 365)}y`;
}

export function clockTime(time: number, now: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    ...(time - now > 20 * hour ? { weekday: "short" as const } : undefined),
  }).format(time);
}

export function formatFullDate(timestamp: string): string {
  const ms = Date.parse(timestamp);

  if (!Number.isFinite(ms)) return "Unknown";

  return fullDate.format(ms);
}

let now = Date.now();
let timer: number | undefined;
const listeners = new Set<() => void>();

function tick() {
  now = Date.now();

  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  if (!timer) {
    now = Date.now();
    timer = window.setInterval(tick, minute);
  }

  return () => {
    listeners.delete(listener);

    if (listeners.size > 0) return;
    window.clearInterval(timer);
    timer = undefined;
  };
}

function getNow() {
  return now;
}

export function useMinuteClock(): number {
  return useSyncExternalStore(subscribe, getNow);
}

export const activityPeriods = [
  "Today",
  "Yesterday",
  "Previous 7 days",
  "Previous 30 days",
  "Older",
] as const;

export type ActivityPeriod = (typeof activityPeriods)[number];

// SAFETY: periods follow local calendar days, so a Mission from late last night reads as Yesterday rather than within the last 24 hours.
export function activityPeriod(timestamp: string, now: number): ActivityPeriod {
  const day = (time: number) => {
    const date = new Date(time);

    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
  };

  const days = day(now) - day(Date.parse(timestamp));

  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days <= 7) return "Previous 7 days";

  return days <= 30 ? "Previous 30 days" : "Older";
}
