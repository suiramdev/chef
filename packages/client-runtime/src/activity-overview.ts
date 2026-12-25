import type { ActivityDay } from "@chef/domain";

export type Period = "week" | "month";

export type Totals = { missions: number; prompts: number; durationMs: number; costUsd: number };

export type HeatmapCell = { date: string; prompts: number; level: 0 | 1 | 2 | 3 | 4 };

export type Heatmap = {
  mondayFirstWeeks: ReadonlyArray<ReadonlyArray<HeatmapCell | null>>;
  months: ReadonlyArray<{ label: string; week: number }>;
  total: number;
};

export type Highlights = {
  currentStreak: number;
  currentStreakStart: string | null;
  longestStreak: number;
  busiestMonth: { label: string; prompts: number } | null;
  busiestWeekday: { label: string; prompts: number } | null;
};

export const heatmapWeeks = 53;
const monthLabel = new Intl.DateTimeFormat("en-US", { month: "short" });
const monthYearLabel = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" });
const weekdayLabel = new Intl.DateTimeFormat("en-US", { weekday: "long" });
const knownSunday = new Date(2024, 0, 7);

export function dayKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export function parseDay(key: string): Date {
  const [year = 0, month = 1, day = 1] = key.split("-").map(Number);

  return new Date(year, month - 1, day);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function startOfWeek(date: Date): Date {
  return addDays(date, -((date.getDay() + 6) % 7));
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function sum(days: ReadonlyArray<ActivityDay>, from: Date, through: Date): Totals {
  const first = dayKey(from);
  const last = dayKey(through);
  const totals: Totals = { missions: 0, prompts: 0, durationMs: 0, costUsd: 0 };

  for (const day of days) {
    if (day.date < first || day.date > last) continue;
    totals.missions += day.missions;
    totals.prompts += day.prompts;
    totals.durationMs += day.durationMs;
    totals.costUsd += day.costUsd ?? 0;
  }

  return totals;
}

export function compareWithSameStretchOfPreviousPeriod(
  days: ReadonlyArray<ActivityDay>,
  period: Period,
  now = new Date(),
): { current: Totals; previous: Totals } {
  const today = startOfDay(now);

  if (period === "week") {
    const start = startOfWeek(today);

    return {
      current: sum(days, start, today),
      previous: sum(days, addDays(start, -7), addDays(today, -7)),
    };
  }

  const start = new Date(today.getFullYear(), today.getMonth(), 1);
  const previousStart = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const previousLength = new Date(today.getFullYear(), today.getMonth(), 0).getDate();

  return {
    current: sum(days, start, today),
    previous: sum(
      days,
      previousStart,
      new Date(
        previousStart.getFullYear(),
        previousStart.getMonth(),
        Math.min(today.getDate(), previousLength),
      ),
    ),
  };
}

function level(prompts: number, busiest: number): HeatmapCell["level"] {
  if (prompts === 0) return 0;
  const share = prompts / busiest;

  return share <= 0.25 ? 1 : share <= 0.5 ? 2 : share <= 0.75 ? 3 : 4;
}

export function heatmap(
  days: ReadonlyArray<ActivityDay>,
  shownWeeks = heatmapWeeks,
  now = new Date(),
): Heatmap {
  const today = startOfDay(now);
  const first = addDays(startOfWeek(today), -7 * (shownWeeks - 1));
  const prompts = new Map(days.map((day) => [day.date, day.prompts]));
  let busiest = 0;
  let total = 0;

  for (let date = first; date <= today; date = addDays(date, 1)) {
    const count = prompts.get(dayKey(date)) ?? 0;
    busiest = Math.max(busiest, count);
    total += count;
  }

  const weeks: Array<Array<HeatmapCell | null>> = [];
  const months: Array<{ label: string; week: number }> = [];

  for (let week = 0; week < shownWeeks; week++) {
    const monday = addDays(first, week * 7);
    const cells: Array<HeatmapCell | null> = [];

    for (let weekday = 0; weekday < 7; weekday++) {
      const date = addDays(monday, weekday);
      const key = dayKey(date);
      const count = prompts.get(key) ?? 0;

      cells.push(date > today ? null : { date: key, prompts: count, level: level(count, busiest) });
    }

    weeks.push(cells);

    const startsMonth = week > 0 && monday.getMonth() !== addDays(monday, -7).getMonth();
    const leadingMonthHasRoom = week === 0 && addDays(monday, 14).getMonth() === monday.getMonth();

    if (startsMonth || leadingMonthHasRoom) months.push({ label: monthLabel.format(monday), week });
  }

  return { mondayFirstWeeks: weeks, months, total };
}

export function highlights(days: ReadonlyArray<ActivityDay>, now = new Date()): Highlights {
  const today = startOfDay(now);
  const active = new Set(days.filter((day) => day.prompts > 0).map((day) => day.date));
  const streakIncludesToday = active.has(dayKey(today));
  let cursor = streakIncludesToday ? today : addDays(today, -1);
  let currentStreak = 0;

  while (active.has(dayKey(cursor))) {
    currentStreak++;
    cursor = addDays(cursor, -1);
  }

  let longestStreak = 0;
  let run = 0;
  let previous: Date | null = null;

  for (const key of [...active].sort()) {
    const date = parseDay(key);
    run = previous && dayKey(addDays(previous, 1)) === key ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run);
    previous = date;
  }

  const yearAgo = dayKey(new Date(today.getFullYear(), today.getMonth() - 11, 1));
  const months = new Map<string, number>();
  const weekdays = new Map<number, number>();

  for (const day of days) {
    if (day.prompts === 0 || day.date < yearAgo) continue;
    const month = day.date.slice(0, 7);
    months.set(month, (months.get(month) ?? 0) + day.prompts);
    const weekday = parseDay(day.date).getDay();
    weekdays.set(weekday, (weekdays.get(weekday) ?? 0) + day.prompts);
  }

  const [month] = [...months].sort((left, right) => right[1] - left[1]);
  const [weekday] = [...weekdays].sort((left, right) => right[1] - left[1]);

  return {
    currentStreak,
    currentStreakStart: currentStreak > 0 ? dayKey(addDays(cursor, 1)) : null,
    longestStreak,
    busiestMonth: month
      ? { label: monthYearLabel.format(parseDay(`${month[0]}-01`)), prompts: month[1] }
      : null,
    busiestWeekday: weekday
      ? { label: `${weekdayLabel.format(addDays(knownSunday, weekday[0]))}s`, prompts: weekday[1] }
      : null,
  };
}
