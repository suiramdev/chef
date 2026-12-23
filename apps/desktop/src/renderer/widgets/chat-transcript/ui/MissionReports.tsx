import type { MissionReportKind, ReportedMission } from "@chef/domain";
import { IconDone } from "@pixilui/icons/react/done";
import { IconGitFork } from "@pixilui/icons/react/git-fork";
import { IconHourglass } from "@pixilui/icons/react/hourglass";
import { IconProgress } from "@pixilui/icons/react/progress";
import { IconWarning } from "@pixilui/icons/react/warning";
import { Link } from "@tanstack/react-router";
import type { ComponentType } from "react";

import { useDesktopState } from "../../../shared/api";

const outcomes: Record<
  MissionReportKind,
  { label: string; icon: ComponentType<{ className?: string; "aria-hidden"?: "true" }> }
> = {
  done: { label: "Done", icon: IconDone },
  failed: { label: "Failed", icon: IconWarning },
  waiting: { label: "Waiting on you", icon: IconHourglass },
};

export function MissionReports({ reports }: { reports: ReadonlyArray<ReportedMission> }) {
  const { view } = useDesktopState();
  const title = reports.length === 1 ? "A mission reported" : `${reports.length} missions reported`;

  return (
    <section aria-label={title} data-slot="mission-reports" className="min-w-0 text-sm">
      <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <IconGitFork aria-hidden="true" className="size-3.5 shrink-0" />
        <span className="truncate">{title}</span>
      </p>
      <ul className="mt-2 space-y-1">
        {reports.map((report) => {
          const mission =
            view.status === "ready"
              ? view.snapshot.missions.find((item) => item.id === report.missionId)
              : undefined;

          const { label, icon: Icon } = outcomes[report.kind];

          return (
            <li key={report.reportId} className="flex min-w-0 items-center gap-2.5">
              {mission ? (
                <IconGitFork aria-hidden="true" className="size-4 shrink-0" />
              ) : (
                <IconProgress aria-hidden="true" className="size-4 shrink-0" />
              )}
              {mission ? (
                <Link
                  to="/missions/$missionId"
                  params={{ missionId: mission.id }}
                  className="min-w-0 flex-1 truncate underline-offset-4 hover:underline"
                >
                  {mission.name}
                </Link>
              ) : (
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {report.name} (deleted)
                </span>
              )}
              <span
                className={`inline-flex shrink-0 items-center gap-1.5 text-xs ${report.kind === "failed" ? "text-destructive" : "text-muted-foreground"}`}
              >
                <Icon aria-hidden="true" className="size-3.5" />
                {label}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
