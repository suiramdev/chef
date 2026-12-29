import type { WorkspaceChanges as WorkspaceChangesData, WorkspaceFileDiff } from "@chef/domain";
import { useEffect, useRef, useState } from "react";

import { desktop, userMessage } from "../../../shared/api";
import {
  ChangedFileRowView,
  FileDiffErrorView,
  FileDiffLoadingView,
  FileDiffSectionView,
  NoFileDiffView,
} from "./ChangedFileRowView";
import { FileDiffViewer } from "./FileDiffViewer";

export type FileChange = WorkspaceChangesData["files"][number];

export function fileKey(file: { path: string; staged: boolean }) {
  return `${file.staged}:${file.path}`;
}

export function ChangedFileRow({
  missionId,
  repositoryId,
  file,
  open,
  version,
  busy,
  disabled,
  readOnly,
  onOpenChange,
  onStage,
  onUnstage,
  onDiscard,
}: {
  missionId: string;
  repositoryId: string;
  file: FileChange;
  open: boolean;
  version: number;
  busy: boolean;
  disabled: boolean;
  readOnly: boolean;
  onOpenChange(open: boolean): void;
  onStage(): void;
  onUnstage(): void;
  onDiscard(): void;
}) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "ready"; diff: WorkspaceFileDiff }
    | { status: "error"; message: string }
  >({ status: "loading" });

  const [reading, setReading] = useState(false);
  const loadedVersion = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!open || loadedVersion.current === version) return;
    let current = true;
    setReading(true);
    void desktop.workspaceFileDiff(missionId, repositoryId, file.path, file.staged).then(
      (diff) => {
        if (!current) return;
        loadedVersion.current = version;
        setState({ status: "ready", diff });
        setReading(false);
      },
      (cause) => {
        if (!current) return;
        loadedVersion.current = version;
        setState({ status: "error", message: userMessage(cause) });
        setReading(false);
      },
    );

    return () => {
      current = false;
    };
  }, [missionId, repositoryId, file.path, file.staged, open, version]);

  return (
    <ChangedFileRowView
      path={file.path}
      status={file.status}
      staged={file.staged}
      additions={file.lineChanges?.additions}
      deletions={file.lineChanges?.deletions}
      open={open}
      busy={busy}
      disabled={disabled}
      readOnly={readOnly}
      onOpenChange={onOpenChange}
      onStage={onStage}
      onUnstage={onUnstage}
      onDiscard={onDiscard}
    >
      <FileDiffSectionView
        path={file.path}
        originalPath={file.originalPath}
        staged={file.staged}
        reading={reading}
      >
        {state.status === "loading" && <FileDiffLoadingView />}
        {state.status === "error" && <FileDiffErrorView message={state.message} />}
        {state.status === "ready" &&
          (state.diff.original === null || state.diff.modified === null ? (
            <NoFileDiffView reason="binary" />
          ) : state.diff.original === "" && state.diff.modified === "" ? (
            <NoFileDiffView reason="empty" />
          ) : (
            <FileDiffViewer
              path={state.diff.file.path}
              originalPath={state.diff.file.originalPath}
              status={state.diff.file.status}
              original={state.diff.original}
              modified={state.diff.modified}
            />
          ))}
      </FileDiffSectionView>
    </ChangedFileRowView>
  );
}
