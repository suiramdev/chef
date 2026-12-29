import type { Mission, Project } from "@chef/domain";
import { router } from "expo-router";
import { useState } from "react";

import type { EnvironmentView } from "../model/environments";
import { forget, useRemote } from "../model/remote";
import { allows, environmentParam } from "../model/use-environments";
import { Chip } from "../ui/controls";
import {
  FolderEntryView,
  FolderStatusView,
  MissionFilesView,
  NoMissionFilesView,
} from "./files-view";

type Where = {
  readonly environment: EnvironmentView;
  readonly missionId: string;
  readonly repositoryId: string;
};

function Folder({
  path,
  depth,
  ...where
}: Where & { readonly path: string; readonly depth: number }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const { environment, missionId, repositoryId } = where;
  const remote = useRemote(
    environment.key,
    { type: "list-workspace-directory", missionId, repositoryId, path },
    "workspace-directory",
  );

  const entries = (remote.value?.entries ?? []).toSorted(
    (left, right) =>
      Number(right.kind === "folder") - Number(left.kind === "folder") ||
      left.name.localeCompare(right.name),
  );

  if (!remote.value || entries.length === 0)
    return (
      <FolderStatusView
        state={
          remote.value
            ? path === ""
              ? "empty-workspace"
              : "empty"
            : remote.error
              ? "failed"
              : "loading"
        }
        depth={depth}
        error={remote.error}
        onRetry={() => void remote.refresh()}
      />
    );

  return entries.map((entry) => {
    const full = path === "" ? entry.name : `${path}/${entry.name}`;
    const folder = entry.kind === "folder";
    const shown = open.has(entry.name);

    return (
      <FolderEntryView
        key={entry.name}
        name={entry.name}
        kind={folder ? "folder" : "file"}
        open={shown}
        depth={depth}
        onPress={() => {
          if (!folder) {
            router.push({
              pathname: "/env/[environmentId]/mission/[missionId]/file",
              params: {
                environmentId: environmentParam(environment),
                missionId,
                repositoryId,
                path: full,
              },
            });

            return;
          }

          const next = new Set(open);

          if (!next.delete(entry.name)) next.add(entry.name);
          setOpen(next);
        }}
      >
        {folder && shown ? <Folder path={full} depth={depth + 1} {...where} /> : null}
      </FolderEntryView>
    );
  });
}

export function MissionFilesTab({
  environment,
  mission,
  project,
}: {
  readonly environment: EnvironmentView;
  readonly mission: Mission;
  readonly project: Project | null;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [reading, setReading] = useState(0);
  const active =
    mission.workspaces.find((workspace) => workspace.repositoryId === chosen) ??
    mission.workspaces[0];

  const nameOf = (repositoryId: string) =>
    project?.repositories.find((repository) => repository.id === repositoryId)?.name ??
    "Repository";

  if (!active) return <NoMissionFilesView reason="no-repository" />;

  if (!allows(environment, "operate")) return <NoMissionFilesView reason="locked" />;

  return (
    <MissionFilesView
      repository={nameOf(active.repositoryId)}
      choices={
        mission.workspaces.length > 1
          ? mission.workspaces.map(({ repositoryId }) => (
              <Chip
                key={repositoryId}
                label={nameOf(repositoryId)}
                active={repositoryId === active.repositoryId}
                onPress={() => setChosen(repositoryId)}
              />
            ))
          : null
      }
      onRefresh={() => {
        forget(`${environment.key} {"type":"list-workspace-directory"`);
        setReading((count) => count + 1);
      }}
    >
      <Folder
        key={`${active.repositoryId}:${reading}`}
        environment={environment}
        missionId={mission.id}
        repositoryId={active.repositoryId}
        path=""
        depth={0}
      />
    </MissionFilesView>
  );
}
