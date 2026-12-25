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
import { Button } from "../ui/controls";
import { Empty } from "../ui/feedback";
import { SearchField } from "../ui/field";
import { Group, Note, PlainRows, Row, SectionHeader } from "../ui/list";
import { NavBar, Screen } from "../ui/screen";
import { Sheet } from "../ui/sheet";
import { Txt } from "../ui/text";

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
    <Screen header={<NavBar title="Archived" />}>
      <SearchField value={query} onChangeText={setQuery} placeholder="Search archived missions" />
      {servers.length === 0 ? (
        <Empty
          icon="archive"
          title={needle ? "Nothing matches" : "No archived missions"}
          detail={needle ? undefined : "Archive a mission to put it away without deleting it."}
        />
      ) : null}
      {servers.map(({ environment, missions }) => {
        const projects = new Map(
          environment.snapshot?.projects.map((project) => [project.id, project.name]),
        );

        return (
          <PlainRowsWithTitle
            key={environment.key}
            title={all.length > 1 ? environment.label : null}
            count={missions.length}
          >
            {missions.slice(0, 200).map((mission) => (
              <Row
                key={mission.id}
                title={mission.name}
                detail={`${mission.projectId ? (projects.get(mission.projectId) ?? "Deleted project") : "No project"}, archived ${formatCompactRelativeTime(mission.archivedAt ?? "", now)} ago`}
                control={
                  <Button
                    label="Restore"
                    size="sm"
                    tone="secondary"
                    disabled={environment.state !== "connected"}
                    onPress={() => void setArchived([{ key: environment.key, mission }], false)}
                  />
                }
                onPress={() => openMission(environmentParam(environment), mission.id)}
                onLongPress={() =>
                  setHeld({ key: environment.key, mission, admin: allows(environment, "admin") })
                }
              />
            ))}
          </PlainRowsWithTitle>
        );
      })}
      {servers.length > 0 ? (
        <Note>Hold a mission to delete it for good. Settings, Archive prunes old ones.</Note>
      ) : null}
      <Sheet open={held !== null} title={held?.mission.name} onClose={() => setHeld(null)}>
        <Group>
          <Row
            icon="trash-restore"
            title="Restore"
            onPress={() => held && void setArchived([held], false).then(() => setHeld(null))}
          />
          {held?.admin ? (
            <Row
              icon="delete"
              title="Delete permanently"
              detail="This can’t be undone."
              tone="destructive"
              onPress={() => held && void deleteMissions([held]).then(() => setHeld(null))}
            />
          ) : null}
        </Group>
      </Sheet>
    </Screen>
  );
}

function PlainRowsWithTitle({
  title,
  count,
  children,
}: {
  readonly title: string | null;
  readonly count: number;
  readonly children: React.ReactNode;
}) {
  return (
    <>
      {title ? <SectionHeader title={title} count={count} /> : <Txt style={{ height: 6 }} />}
      <PlainRows>{children}</PlainRows>
    </>
  );
}
