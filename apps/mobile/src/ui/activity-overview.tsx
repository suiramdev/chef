import {
  compareWithSameStretchOfPreviousPeriod,
  heatmap,
  type HeatmapCell,
  highlights,
  parseDay,
  type Period,
} from "@chef/client-runtime/activity-overview";
import { plural } from "@chef/client-runtime/plural";
import type { ActivityDay } from "@chef/domain";
import { useMemo, useState } from "react";

import {
  ActivityOverviewView,
  ActivityStatView,
  HeatmapDayView,
  HeatmapGapView,
  HeatmapWeekView,
} from "./activity-overview-view";
import { Row } from "./list";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const dayLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const weeks = 18;

const duration = (ms: number) => {
  const minutes = Math.round(ms / 60_000);

  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};

function change(now: number, before: number, period: Period, show: (value: number) => string) {
  const gap = now - before;

  if (show(Math.abs(gap)) === show(0)) return `Same as last ${period}`;

  return `${show(Math.abs(gap))} ${gap > 0 ? "more" : "less"} than last ${period}`;
}

export function ActivityOverview({
  days,
  labels,
}: {
  readonly days: ReadonlyArray<ActivityDay>;
  readonly labels: { readonly missions: string; readonly prompts: string; readonly time: string };
}) {
  const [period, setPeriod] = useState<Period>("week");
  const [picked, setPicked] = useState<HeatmapCell | null>(null);
  const { current, previous } = useMemo(
    () => compareWithSameStretchOfPreviousPeriod(days, period),
    [days, period],
  );

  const map = useMemo(() => heatmap(days, weeks), [days]);
  const facts = useMemo(() => highlights(days), [days]);
  const stats = [
    {
      label: labels.missions,
      value: String(current.missions),
      change: change(current.missions, previous.missions, period, String),
    },
    {
      label: labels.prompts,
      value: String(current.prompts),
      change: change(current.prompts, previous.prompts, period, String),
    },
    {
      label: labels.time,
      value: duration(current.durationMs),
      change: change(current.durationMs, previous.durationMs, period, duration),
    },
    {
      label: "Spend",
      value: usd.format(current.costUsd),
      change: change(current.costUsd, previous.costUsd, period, (value) => usd.format(value)),
    },
  ];

  return (
    <ActivityOverviewView
      period={period}
      onPeriod={setPeriod}
      stats={stats.map((stat) => (
        <ActivityStatView
          key={stat.label}
          label={stat.label}
          value={stat.value}
          change={stat.change}
        />
      ))}
      title={`Last ${weeks} weeks`}
      summary={
        picked
          ? `${dayLabel.format(parseDay(picked.date))}, ${plural(picked.prompts, "prompt")}`
          : plural(map.total, "prompt")
      }
      map={map.mondayFirstWeeks.map((week, index) => (
        <HeatmapWeekView key={index}>
          {week.map((cell, day) =>
            cell ? (
              <HeatmapDayView
                key={cell.date}
                label={`${dayLabel.format(parseDay(cell.date))}, ${plural(cell.prompts, "prompt")}`}
                level={cell.level}
                picked={picked?.date === cell.date}
                onPress={() => setPicked(cell)}
              />
            ) : (
              <HeatmapGapView key={day} />
            ),
          )}
        </HeatmapWeekView>
      ))}
    >
      <Row title="Current streak" value={plural(facts.currentStreak, "day")} />
      <Row title="Longest streak" value={plural(facts.longestStreak, "day")} />
      <Row title="Most active month" value={facts.busiestMonth?.label ?? "None yet"} />
      <Row title="Most active day" value={facts.busiestWeekday?.label ?? "None yet"} />
    </ActivityOverviewView>
  );
}
