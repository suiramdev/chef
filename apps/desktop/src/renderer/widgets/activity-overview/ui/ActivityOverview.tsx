import {
  compareWithSameStretchOfPreviousPeriod,
  heatmap,
  heatmapWeeks,
  highlights,
  parseDay,
  type HeatmapCell,
  type Period,
  type Totals,
} from "@chef/client-runtime/activity-overview";
import type { ActivityDay, Bot, Project } from "@chef/domain";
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
import { useEffect, useState, type ReactNode } from "react";

import { desktop, useDesktopState } from "../../../shared/api";

const periods: Record<Period, { label: string; previous: string }> = {
  week: { label: "This week", previous: "last week" },
  month: { label: "This month", previous: "last month" },
};

const compactWeeks = 18;
const allProjects = "all";
const counts = new Intl.NumberFormat("en-US");
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const fullDay = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
});

const shortDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

function plural(count: number, word: string) {
  return `${counts.format(count)} ${word}${count === 1 ? "" : "s"}`;
}

function formatDuration(milliseconds: number) {
  const minutes = Math.round(milliseconds / 60_000);

  if (milliseconds > 0 && minutes === 0) return `${Math.max(1, Math.round(milliseconds / 1000))}s`;
  if (minutes < 60) return `${minutes}m`;

  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function formatSpend(amount: number) {
  return amount > 0 && amount < 0.01 ? "<$0.01" : dollars.format(amount);
}

type Agent = Pick<Bot, "id" | "name">;

const metrics = (
  agent: Agent | undefined,
): ReadonlyArray<{
  key: keyof Totals;
  label: string;
  format(value: number): string;
  directionIsNeutral?: boolean;
}> => [
  {
    key: "missions",
    label: agent ? "Missions joined" : "Missions started",
    format: (value) => counts.format(value),
  },
  {
    key: "prompts",
    label: agent ? `Prompts to ${agent.name}` : "Prompts sent",
    format: (value) => counts.format(value),
  },
  { key: "durationMs", label: agent ? "Working time" : "Agent time", format: formatDuration },
  { key: "costUsd", label: "Spend", format: formatSpend, directionIsNeutral: true },
];

const levels: Record<HeatmapCell["level"], string> = {
  0: "bg-chart-ramp-0",
  1: "bg-chart-ramp-1",
  2: "bg-chart-ramp-2",
  3: "bg-chart-ramp-3",
  4: "bg-chart-ramp-4",
};

type Load =
  | { status: "loading"; days?: ReadonlyArray<ActivityDay> }
  | { status: "ready"; days: ReadonlyArray<ActivityDay> }
  | { status: "error"; days?: ReadonlyArray<ActivityDay> };

function useActivity(projectId: string | null, botId: string | undefined, revision: string) {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setLoad((previous) => ({ status: "loading", days: previous.days }));
    desktop.activity(projectId, botId).then(
      (days) => current && setLoad({ status: "ready", days }),
      () => current && setLoad((previous) => ({ status: "error", days: previous.days })),
    );

    return () => {
      current = false;
    };
  }, [projectId, botId, revision, attempt]);

  return { load, retry: () => setAttempt((value) => value + 1) };
}

function Delta({
  current,
  previous,
  format,
  directionIsNeutral,
  period,
}: {
  current: number;
  previous: number;
  format(value: number): string;
  directionIsNeutral?: boolean;
  period: Period;
}) {
  const difference = current - previous;
  const label = periods[period].previous;

  if (difference === 0 || format(Math.abs(difference)) === format(0))
    return <p className="text-xs text-muted-foreground">Same as {label}</p>;

  const up = difference > 0;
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
          {format(Math.abs(difference))}
        </span>{" "}
        vs {label}
      </span>
    </p>
  );
}

function Stat({
  label,
  value,
  children,
}: {
  label: string;
  value: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 @xl:border-s @xl:ps-5 @xl:first:border-s-0 @xl:first:ps-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-2xl font-semibold tracking-tight tabular-nums">{value}</dd>
      <dd className="min-h-4">{children}</dd>
    </div>
  );
}

function ActivityHeatmap({
  days,
  recipient,
  weeks,
}: {
  days: ReadonlyArray<ActivityDay>;
  recipient: string;
  weeks: number;
}) {
  const map = heatmap(days, weeks);
  const span = weeks === heatmapWeeks ? "year" : `${weeks} weeks`;
  const monthLabels = new Map(map.months.map((month) => [month.week, month.label]));
  const [hovered, setHovered] = useState<{ date: string; prompts: number } | null>(null);

  const summary = hovered
    ? `${plural(hovered.prompts, "prompt")}${recipient} on ${fullDay.format(parseDay(hovered.date))}`
    : map.total === 0
      ? `No prompts${recipient} in the last ${span} yet`
      : `${plural(map.total, "prompt")}${recipient} in the last ${span}`;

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
          <div className="flex min-w-0 flex-1 gap-0.75">
            {map.mondayFirstWeeks.map((_, week) => (
              <span key={week} className="min-w-0 flex-1 whitespace-nowrap">
                {monthLabels.get(week)}
              </span>
            ))}
          </div>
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
            {map.mondayFirstWeeks.map((week, column) => (
              <div key={column} className="flex min-w-0 flex-1 flex-col gap-0.75">
                {week.map((cell, row) =>
                  cell ? (
                    <span
                      key={cell.date}
                      data-date={cell.date}
                      data-prompts={cell.prompts}
                      className={`aspect-square rounded-xs ${levels[cell.level]}`}
                    />
                  ) : (
                    <span key={row} className="aspect-square" />
                  ),
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Highlights({ days }: { days: ReadonlyArray<ActivityDay> }) {
  const facts = highlights(days);

  return (
    <dl className="grid grid-cols-2 gap-x-5 gap-y-6 @xl:grid-cols-4">
      <Stat label="Current streak" value={plural(facts.currentStreak, "day")}>
        <p className="text-xs text-muted-foreground">
          {facts.currentStreakStart
            ? `Since ${shortDay.format(parseDay(facts.currentStreakStart))}`
            : "Send a prompt to start one"}
        </p>
      </Stat>
      <Stat label="Longest streak" value={plural(facts.longestStreak, "day")}>
        <p className="text-xs text-muted-foreground">In the last year</p>
      </Stat>
      <Stat label="Most active month" value={facts.busiestMonth?.label ?? "—"}>
        <p className="text-xs text-muted-foreground">
          {facts.busiestMonth ? plural(facts.busiestMonth.prompts, "prompt") : "No prompts yet"}
        </p>
      </Stat>
      <Stat label="Most active day" value={facts.busiestWeekday?.label ?? "—"}>
        <p className="text-xs text-muted-foreground">
          {facts.busiestWeekday ? plural(facts.busiestWeekday.prompts, "prompt") : "No prompts yet"}
        </p>
      </Stat>
    </dl>
  );
}

export function ActivityOverview({
  projects,
  agent,
  compact = false,
}: {
  projects: ReadonlyArray<Project>;
  agent?: Agent;
  compact?: boolean;
}) {
  const { view } = useDesktopState();
  const [period, setPeriod] = useState<Period>("week");
  const [projectChoice, setProjectChoice] = useState<string>(allProjects);
  const projectId = projects.some((project) => project.id === projectChoice) ? projectChoice : null;

  const missions = view.status === "ready" ? view.snapshot.missions : [];
  const revision = `${missions.length}:${missions.reduce(
    (latest, mission) => (mission.lastActivityAt > latest ? mission.lastActivityAt : latest),
    "",
  )}`;

  const { load, retry } = useActivity(projectId, agent?.id, revision);
  const comparison = load.days ? compareWithSameStretchOfPreviousPeriod(load.days, period) : null;

  return (
    <section
      aria-labelledby="activity-overview"
      aria-busy={load.status === "loading"}
      className={`@container mx-auto flex w-full max-w-3xl flex-col gap-8 pb-8 ${compact ? "px-4 pt-4" : "px-6 pt-6"}`}
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="activity-overview" className="text-sm font-medium">
          Overview
        </h2>
        <div className="flex items-center gap-2">
          <Select
            items={Object.entries(periods).map(([value, { label }]) => ({ value, label }))}
            value={period}
            onValueChange={(value) => {
              if (value === "week" || value === "month") setPeriod(value);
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
          <Select
            items={[
              { value: allProjects, label: "All projects" },
              ...projects.map((project) => ({ value: project.id, label: project.name })),
            ]}
            value={projectId ?? allProjects}
            onValueChange={(value) => value && setProjectChoice(value)}
          >
            <SelectTrigger size="sm" aria-label="Projects">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end" alignItemWithTrigger={false}>
              <SelectItem value={allProjects}>All projects</SelectItem>
              {projects.map((project) => (
                <SelectItem key={project.id} value={project.id}>
                  {project.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </header>
      {load.status === "error" && (
        <div role="alert" className="flex items-center justify-between gap-3 text-sm">
          <p className="text-muted-foreground">
            {load.days
              ? "Couldn’t refresh your activity. Showing the last numbers."
              : "Couldn’t load your activity."}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={retry}>
            Retry
          </Button>
        </div>
      )}
      <dl className="grid grid-cols-2 gap-x-5 gap-y-6 @xl:grid-cols-4">
        {metrics(agent).map((metric) => (
          <Stat
            key={metric.key}
            label={metric.label}
            value={
              comparison ? (
                metric.format(comparison.current[metric.key])
              ) : (
                <Skeleton className="my-1 h-6 w-14" />
              )
            }
          >
            {comparison && (
              <Delta
                current={comparison.current[metric.key]}
                previous={comparison.previous[metric.key]}
                format={metric.format}
                directionIsNeutral={metric.directionIsNeutral}
                period={period}
              />
            )}
          </Stat>
        ))}
      </dl>
      {load.days && (
        <>
          <ActivityHeatmap
            days={load.days}
            recipient={agent ? ` to ${agent.name}` : ""}
            weeks={compact ? compactWeeks : heatmapWeeks}
          />
          <Highlights days={load.days} />
        </>
      )}
    </section>
  );
}
