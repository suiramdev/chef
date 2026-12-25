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

export function formatFullDate(timestamp: string): string {
  const ms = Date.parse(timestamp);

  if (!Number.isFinite(ms)) return "Unknown";

  return fullDate.format(ms);
}

export const activityPeriods = [
  "Today",
  "Yesterday",
  "Previous 7 days",
  "Previous 30 days",
  "Older",
] as const;

export type ActivityPeriod = (typeof activityPeriods)[number];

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
