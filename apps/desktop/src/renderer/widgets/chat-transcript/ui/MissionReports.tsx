import type { ReportedMission } from "@chef/domain";

import { useDesktopState } from "../../../shared/api";
import { MissionReportsView, MissionReportView } from "./MissionReportsView";

export function MissionReports({ reports }: { reports: ReadonlyArray<ReportedMission> }) {
  const { view } = useDesktopState();

  return (
    <MissionReportsView
      title={reports.length === 1 ? "A mission reported" : `${reports.length} missions reported`}
    >
      {reports.map((report) => {
        const mission =
          view.status === "ready"
            ? view.snapshot.missions.find((item) => item.id === report.missionId)
            : undefined;

        return (
          <MissionReportView
            key={report.reportId}
            kind={report.kind}
            name={mission?.name ?? report.name}
            missionId={mission?.id}
          />
        );
      })}
    </MissionReportsView>
  );
}
