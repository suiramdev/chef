import type { Mission, Project } from "@chef/domain";
import { useRef, useState, type KeyboardEvent } from "react";

import { fileKey, useFileEdits } from "../model/file-edits";
import { useFileTree, type FileExplorer, type TreeRow } from "../model/file-explorer";
import {
  FilesErrorView,
  FilesLoadingView,
  FileTreeRowView,
  FileTreeView,
  MissionFilesView,
  NoFilesView,
  NoWorkspaceFilesView,
  WorkspaceNameView,
  WorkspaceOptionView,
  WorkspacePickerView,
} from "./MissionFilesView";

export function MissionFiles({
  mission,
  project,
  explorer,
}: {
  mission: Mission;
  project: Project | null;
  explorer: FileExplorer;
}) {
  const { repositoryId } = explorer;
  const repositoryName = (id: string) =>
    project?.repositories.find((repository) => repository.id === id)?.name ??
    "Repository unavailable";

  if (repositoryId === undefined) return <NoWorkspaceFilesView />;

  return (
    <MissionFilesView
      workspace={
        mission.workspaces.length > 1 ? (
          <WorkspacePickerView
            value={repositoryId}
            name={repositoryName(repositoryId)}
            onValueChange={explorer.selectRepository}
          >
            {mission.workspaces.map((workspace) => (
              <WorkspaceOptionView
                key={workspace.repositoryId}
                value={workspace.repositoryId}
                name={repositoryName(workspace.repositoryId)}
              />
            ))}
          </WorkspacePickerView>
        ) : (
          <WorkspaceNameView name={repositoryName(repositoryId)} />
        )
      }
      onRefresh={explorer.refresh}
    >
      <FileTree
        key={repositoryId}
        missionId={mission.id}
        repositoryId={repositoryId}
        label={`${repositoryName(repositoryId)} files`}
        explorer={explorer}
      />
    </MissionFilesView>
  );
}

function FileTree({
  missionId,
  repositoryId,
  label,
  explorer,
}: {
  missionId: string;
  repositoryId: string;
  label: string;
  explorer: FileExplorer;
}) {
  const { expanded, version } = explorer;
  const { rows, root } = useFileTree({ missionId, repositoryId, expanded, version });
  const edits = useFileEdits((state) => state.edits);
  const opened = explorer.opened?.repositoryId === repositoryId ? explorer.opened.path : null;
  const [active, setActive] = useState(opened);
  const elements = useRef(new Map<string, HTMLElement>());
  const tabStop = rows.some((row) => row.path === active) ? active : rows[0]?.path;

  function focusRow(row: TreeRow | undefined) {
    if (!row) return;
    setActive(row.path);
    elements.current.get(row.path)?.focus();
  }

  function activate(row: TreeRow) {
    setActive(row.path);

    if (row.kind === "folder") explorer.setExpanded(row.path, !row.expanded);
    else explorer.open({ repositoryId, path: row.path });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const index = rows.findIndex((row) => row.path === tabStop);
    const row = rows[index];

    if (!row) return;

    if (event.key === "ArrowDown") focusRow(rows[index + 1]);
    else if (event.key === "ArrowUp") focusRow(rows[index - 1]);
    else if (event.key === "Home") focusRow(rows[0]);
    else if (event.key === "End") focusRow(rows.at(-1));
    else if (event.key === "ArrowRight") {
      if (row.kind === "folder" && !row.expanded) explorer.setExpanded(row.path, true);
      else if (rows[index + 1]?.parent === row.path) focusRow(rows[index + 1]);
    } else if (event.key === "ArrowLeft") {
      if (row.expanded) explorer.setExpanded(row.path, false);
      else focusRow(rows.find((item) => item.path === row.parent));
    } else if (event.key === "Enter" || event.key === " ") activate(row);
    else if (event.key.length === 1) {
      const letter = event.key.toLowerCase();

      focusRow(
        [...rows.slice(index + 1), ...rows.slice(0, index)].find((item) =>
          item.name.toLowerCase().startsWith(letter),
        ),
      );
    } else return;

    event.preventDefault();
  }

  if (!root) return <FilesLoadingView />;

  if (root.status === "error")
    return <FilesErrorView message={root.message} onRetry={explorer.refresh} />;

  if (rows.length === 0) return <NoFilesView />;

  return (
    <FileTreeView label={label} onKeyDown={onKeyDown}>
      {rows.map((row) => (
        <FileTreeRowView
          key={row.path}
          ref={(element) => {
            if (element) elements.current.set(row.path, element);
            else elements.current.delete(row.path);
          }}
          path={row.path}
          name={row.name}
          kind={row.kind}
          level={row.level}
          position={row.position}
          siblings={row.siblings}
          expanded={row.expanded}
          loading={row.loading}
          selected={row.path === opened}
          tabStop={row.path === tabStop}
          unsaved={edits[fileKey({ missionId, repositoryId, path: row.path })] !== undefined}
          note={row.note}
          onActivate={() => activate(row)}
          onFocus={() => setActive(row.path)}
        />
      ))}
    </FileTreeView>
  );
}
