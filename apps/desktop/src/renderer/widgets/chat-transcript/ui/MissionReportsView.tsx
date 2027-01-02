import type { MissionReportKind } from "@chef/domain";
import { IconDone } from "@pixilui/icons/react/done";
import { IconGitFork } from "@pixilui/icons/react/git-fork";
import { IconHourglass } from "@pixilui/icons/react/hourglass";
import { IconProgress } from "@pixilui/icons/react/progress";
import { IconWarning } from "@pixilui/icons/react/warning";
import { Link } from "@tanstack/react-router";
import type { ComponentType, ReactNode } from "react";

const outcomes: Record<
  MissionReportKind,
  { label: string; icon: ComponentType<{ className?: string; "aria-hidden"?: "true" }> }
> = {
  done: { label: "Done", icon: IconDone },
  failed: { label: "Failed", icon: IconWarning },
  waiting: { label: "Waiting on you", icon: IconHourglass },
};

export function MissionReportView({
  kind,
  name,
  missionId,
}: {
  kind: MissionReportKind;
  name: string;
  missionId?: string;
}) {
  const { label, icon: Icon } = outcomes[kind];

  return (
    <li className="flex min-w-0 items-center gap-2.5">
      {missionId === undefined ? (
        <IconProgress aria-hidden="true" className="size-4 shrink-0" />
      ) : (
        <IconGitFork aria-hidden="true" className="size-4 shrink-0" />
      )}
      {missionId === undefined ? (
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{name} (deleted)</span>
      ) : (
        <Link
          to="/missions/$missionId"
          params={{ missionId }}
          className="min-w-0 flex-1 truncate underline-offset-4 hover:underline"
        >
          {name}
        </Link>
      )}
      <span
        className={`inline-flex shrink-0 items-center gap-1.5 text-caption ${kind === "failed" ? "text-destructive" : "text-muted-foreground"}`}
      >
        <Icon aria-hidden="true" className="size-3.5" />
        {label}
      </span>
    </li>
  );
}

export function MissionReportsView({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} data-slot="mission-reports" className="min-w-0 text-body">
      <p className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
        <IconGitFork aria-hidden="true" className="size-3.5 shrink-0" />
        <span className="truncate">{title}</span>
      </p>
      <ul className="mt-2 flex flex-col gap-1">{children}</ul>
    </section>
  );
}
