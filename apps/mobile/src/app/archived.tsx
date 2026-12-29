import { formatCompactRelativeTime } from "@chef/client-runtime/relative-time";
import { useState } from "react";

import { useNow } from "../model/clock";
import { allows, useEnvironments } from "../model/use-environments";
import { environmentParam } from "../model/use-environments";
import {
  deleteMissions,
  type MissionTarget,
  openMission,
  setArchived,
} from "../model/use-mission-actions";
import {
  ArchivedMissionRowView,
  ArchivedMissionSheet,
  ArchivedServerView,
  ArchivedView,
} from "../screens/archived-view";

export default function ArchivedScreen() {
  const all = useEnvironments();
  const now = useNow();
  const [query, setQuery] = useState("");
  const [held, setHeld] = useState<(MissionTarget & { admin: boolean }) | null>(null);
  const needle = query.trim().toLowerCase();

  const servers = all
    .map((environment) => ({
      environment,
      missions: (environment.snapshot?.missions ?? [])
        .filter((mission) => mission.archivedAt !== null)
        .filter((mission) => mission.name.toLowerCase().includes(needle))
        .toSorted((left, right) => (right.archivedAt ?? "").localeCompare(left.archivedAt ?? "")),
    }))
    .filter(({ missions }) => missions.length > 0);

  return (
    <ArchivedView
      query={query}
      onQuery={setQuery}
      searching={needle !== ""}
      empty={servers.length === 0}
      sheet={
        <ArchivedMissionSheet
          open={held !== null}
          name={held?.mission.name}
          canDelete={held?.admin ?? false}
          onClose={() => setHeld(null)}
          onRestore={() => held && void setArchived([held], false).then(() => setHeld(null))}
          onDelete={() => held && void deleteMissions([held]).then(() => setHeld(null))}
        />
      }
    >
      {servers.map(({ environment, missions }) => {
        const projects = new Map(
          environment.snapshot?.projects.map((project) => [project.id, project.name]),
        );

        return (
          <ArchivedServerView
            key={environment.key}
            title={all.length > 1 ? environment.label : null}
            count={missions.length}
          >
            {missions.slice(0, 200).map((mission) => (
              <ArchivedMissionRowView
                key={mission.id}
                name={mission.name}
                project={
                  mission.projectId
                    ? (projects.get(mission.projectId) ?? "Deleted project")
                    : "No project"
                }
                archived={formatCompactRelativeTime(mission.archivedAt ?? "", now)}
                connected={environment.state === "connected"}
                onRestore={() => void setArchived([{ key: environment.key, mission }], false)}
                onPress={() => openMission(environmentParam(environment), mission.id)}
                onLongPress={() =>
                  setHeld({ key: environment.key, mission, admin: allows(environment, "admin") })
                }
              />
            ))}
          </ArchivedServerView>
        );
      })}
    </ArchivedView>
  );
}
