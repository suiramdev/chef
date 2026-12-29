import { heatmapWeeks, parseDay, type Period } from "@chef/client-runtime/activity-overview";
import { Button } from "@chef/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@chef/ui/components/select";
import { Skeleton } from "@chef/ui/components/skeleton";
import { IconArrowDownRight } from "@pixilui/icons/react/arrow-down-right";
import { IconArrowUpRight } from "@pixilui/icons/react/arrow-up-right";
import { IconElapsed } from "@pixilui/icons/react/elapsed";
import { useState, type ReactNode } from "react";

import { plural } from "../lib/format";

const periods: Record<Period, { label: string; previous: string }> = {
  week: { label: "This week", previous: "last week" },
  month: { label: "This month", previous: "last month" },
};

const fullDay = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
});

const levels = {
  0: "bg-chart-ramp-0",
  1: "bg-chart-ramp-1",
  2: "bg-chart-ramp-2",
  3: "bg-chart-ramp-3",
  4: "bg-chart-ramp-4",
};

export function ActivityOverviewView({
  compact = false,
  loading,
  filters,
  error,
  onRetry,
  stats,
  children,
}: {
  compact?: boolean;
  loading: boolean;
  filters: ReactNode;
  error?: string;
  onRetry(): void;
  stats: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section
      aria-labelledby="activity-overview"
      aria-busy={loading}
      className={`@container mx-auto flex w-full max-w-3xl flex-col gap-8 pb-8 ${compact ? "px-4 pt-4" : "px-6 pt-6"}`}
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="activity-overview" className="text-sm font-medium">
          Overview
        </h2>
        <div className="flex items-center gap-2">{filters}</div>
      </header>
      {error !== undefined && (
        <div role="alert" className="flex items-center justify-between gap-3 text-sm">
          <p className="text-muted-foreground">{error}</p>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            Retry
          </Button>
        </div>
      )}
      <StatsView>{stats}</StatsView>
      {children}
    </section>
  );
}

export function PeriodSelectView({
  period,
  onPeriodChange,
}: {
  period: Period;
  onPeriodChange(period: Period): void;
}) {
  return (
    <Select
      items={Object.entries(periods).map(([value, { label }]) => ({ value, label }))}
      value={period}
      onValueChange={(value) => {
        if (value === "week" || value === "month") onPeriodChange(value);
      }}
    >
      <SelectTrigger size="sm" aria-label="Period">
        <IconElapsed aria-hidden="true" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end" alignItemWithTrigger={false}>
        {Object.entries(periods).map(([value, { label }]) => (
          <SelectItem key={value} value={value}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function ProjectSelectView({
  value,
  label,
  onValueChange,
  children,
}: {
  value: string;
  label: string;
  onValueChange(value: string): void;
  children: ReactNode;
}) {
  return (
    <Select value={value} onValueChange={(next) => next && onValueChange(next)}>
      <SelectTrigger size="sm" aria-label="Projects">
        <SelectValue>{label}</SelectValue>
      </SelectTrigger>
      <SelectContent align="end" alignItemWithTrigger={false}>
        {children}
      </SelectContent>
    </Select>
  );
}

export function StatsView({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-2 gap-x-5 gap-y-6 @xl:grid-cols-4">{children}</dl>;
}

export function StatView({
  label,
  value,
  children,
}: {
  label: string;
  value?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 @xl:border-s @xl:ps-5 @xl:first:border-s-0 @xl:first:ps-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold tracking-tight tabular-nums">
        {value ?? <Skeleton className="my-1 h-6 w-14" />}
      </dd>
      <dd className="min-h-4">{children}</dd>
    </div>
  );
}

export function StatNoteView({ children }: { children: ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

export function DeltaView({
  direction,
  amount,
  directionIsNeutral = false,
  period,
}: {
  direction: "same" | "up" | "down";
  amount: string;
  directionIsNeutral?: boolean;
  period: Period;
}) {
  const label = periods[period].previous;

  if (direction === "same") return <StatNoteView>Same as {label}</StatNoteView>;

  const up = direction === "up";
  const Arrow = up ? IconArrowUpRight : IconArrowDownRight;
  const tone = directionIsNeutral
    ? "bg-muted text-muted-foreground"
    : up
      ? "bg-gain/15 text-gain"
      : "bg-loss/15 text-loss";

  return (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <span aria-hidden="true" className={`grid size-4 place-items-center rounded-sm ${tone}`}>
        <Arrow className="size-3" />
      </span>
      <span>
        <span className="font-medium text-foreground tabular-nums">
          {up ? "+" : "−"}
          {amount}
        </span>{" "}
        vs {label}
      </span>
    </p>
  );
}

export function ActivityHeatmapView({
  weeks,
  total,
  recipient = "",
  months,
  children,
}: {
  weeks: number;
  total: number;
  recipient?: string;
  months: ReactNode;
  children: ReactNode;
}) {
  const span = weeks === heatmapWeeks ? "year" : `${weeks} weeks`;
  const [hovered, setHovered] = useState<{ date: string; prompts: number } | null>(null);

  const summary = hovered
    ? `${plural(hovered.prompts, "prompt")}${recipient} on ${fullDay.format(parseDay(hovered.date))}`
    : total === 0
      ? `No prompts${recipient} in the last ${span} yet`
      : `${plural(total, "prompt")}${recipient} in the last ${span}`;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm font-medium tabular-nums">{summary}</p>
        <div aria-hidden="true" className="flex items-center gap-1 text-xs text-muted-foreground">
          Less
          {([0, 1, 2, 3, 4] as const).map((level) => (
            <span key={level} className={`size-2.5 rounded-xs ${levels[level]}`} />
          ))}
          More
        </div>
      </div>
      <div
        role="img"
        aria-label={`Prompts per day for the last ${weeks} weeks. ${summary}.`}
        className="flex flex-col gap-1.5"
      >
        <div aria-hidden="true" className="flex gap-2 text-xs text-muted-foreground">
          <span className="w-7 shrink-0" />
          <div className="flex min-w-0 flex-1 gap-0.75">{months}</div>
        </div>
        <div className="flex gap-2">
          <div
            aria-hidden="true"
            className="flex w-7 shrink-0 flex-col gap-0.75 text-xs leading-none text-muted-foreground"
          >
            {["Mon", "", "Wed", "", "Fri", "", ""].map((label, index) => (
              <span key={index} className="flex min-h-0 flex-1 items-center">
                {label}
              </span>
            ))}
          </div>
          <div
            className="flex min-w-0 flex-1 gap-0.75"
            onPointerOver={(event) => {
              const cell =
                event.target instanceof Element
                  ? event.target.closest<HTMLElement>("[data-date]")
                  : null;

              if (cell?.dataset.date)
                setHovered({ date: cell.dataset.date, prompts: Number(cell.dataset.prompts) });
            }}
            onPointerLeave={() => setHovered(null)}
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export function HeatmapMonthView({ label }: { label?: string }) {
  return <span className="min-w-0 flex-1 whitespace-nowrap">{label}</span>;
}

export function HeatmapWeekView({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 flex-1 flex-col gap-0.75">{children}</div>;
}

export function HeatmapDayView({
  date,
  prompts = 0,
  level = 0,
}: {
  date?: string;
  prompts?: number;
  level?: keyof typeof levels;
}) {
  return date === undefined ? (
    <span className="aspect-square" />
  ) : (
    <span
      data-date={date}
      data-prompts={prompts}
      className={`aspect-square rounded-xs ${levels[level]}`}
    />
  );
}
