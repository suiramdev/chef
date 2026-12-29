import {
  compareWithSameStretchOfPreviousPeriod,
  heatmap,
  heatmapWeeks,
  highlights,
  parseDay,
  type Period,
  type Totals,
} from "@chef/client-runtime/activity-overview";
import type { ActivityDay, Bot, Project } from "@chef/domain";
import { SelectItem } from "@chef/ui/components/select";
import { useEffect, useState } from "react";

import { desktop, useDesktopState } from "../../../shared/api";
import { counts, plural } from "../lib/format";
import {
  ActivityHeatmapView,
  ActivityOverviewView,
  DeltaView,
  HeatmapDayView,
  HeatmapMonthView,
  HeatmapWeekView,
  PeriodSelectView,
  ProjectSelectView,
  StatNoteView,
  StatsView,
  StatView,
} from "./ActivityOverviewView";

const compactWeeks = 18;
const allProjects = "all";
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const shortDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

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
  const amount = format(Math.abs(difference));
  const direction =
    difference === 0 || amount === format(0) ? "same" : difference > 0 ? "up" : "down";

  return (
    <DeltaView
      direction={direction}
      amount={amount}
      directionIsNeutral={directionIsNeutral}
      period={period}
    />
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
  const monthLabels = new Map(map.months.map((month) => [month.week, month.label]));

  return (
    <ActivityHeatmapView
      weeks={weeks}
      total={map.total}
      recipient={recipient}
      months={map.mondayFirstWeeks.map((_, week) => (
        <HeatmapMonthView key={week} label={monthLabels.get(week)} />
      ))}
    >
      {map.mondayFirstWeeks.map((week, column) => (
        <HeatmapWeekView key={column}>
          {week.map((cell, row) => (
            <HeatmapDayView
              key={cell?.date ?? row}
              date={cell?.date}
              prompts={cell?.prompts}
              level={cell?.level}
            />
          ))}
        </HeatmapWeekView>
      ))}
    </ActivityHeatmapView>
  );
}

function Highlights({ days }: { days: ReadonlyArray<ActivityDay> }) {
  const facts = highlights(days);

  return (
    <StatsView>
      <StatView label="Current streak" value={plural(facts.currentStreak, "day")}>
        <StatNoteView>
          {facts.currentStreakStart
            ? `Since ${shortDay.format(parseDay(facts.currentStreakStart))}`
            : "Send a prompt to start one"}
        </StatNoteView>
      </StatView>
      <StatView label="Longest streak" value={plural(facts.longestStreak, "day")}>
        <StatNoteView>In the last year</StatNoteView>
      </StatView>
      <StatView label="Most active month" value={facts.busiestMonth?.label ?? "—"}>
        <StatNoteView>
          {facts.busiestMonth ? plural(facts.busiestMonth.prompts, "prompt") : "No prompts yet"}
        </StatNoteView>
      </StatView>
      <StatView label="Most active day" value={facts.busiestWeekday?.label ?? "—"}>
        <StatNoteView>
          {facts.busiestWeekday ? plural(facts.busiestWeekday.prompts, "prompt") : "No prompts yet"}
        </StatNoteView>
      </StatView>
    </StatsView>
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
    <ActivityOverviewView
      compact={compact}
      loading={load.status === "loading"}
      filters={
        <>
          <PeriodSelectView period={period} onPeriodChange={setPeriod} />
          <ProjectSelectView
            value={projectId ?? allProjects}
            label={projects.find((project) => project.id === projectId)?.name ?? "All projects"}
            onValueChange={setProjectChoice}
          >
            <SelectItem value={allProjects}>All projects</SelectItem>
            {projects.map((project) => (
              <SelectItem key={project.id} value={project.id}>
                {project.name}
              </SelectItem>
            ))}
          </ProjectSelectView>
        </>
      }
      error={
        load.status === "error"
          ? load.days
            ? "Couldn’t refresh your activity. Showing the last numbers."
            : "Couldn’t load your activity."
          : undefined
      }
      onRetry={retry}
      stats={metrics(agent).map((metric) => (
        <StatView
          key={metric.key}
          label={metric.label}
          value={comparison ? metric.format(comparison.current[metric.key]) : undefined}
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
        </StatView>
      ))}
    >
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
    </ActivityOverviewView>
  );
}
