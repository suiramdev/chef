import { formatByteSize } from "@chef/client-runtime/format-bytes";
import type { Mission, WorkspaceFile } from "@chef/domain";
import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { fileKey, useFileEdits } from "../model/file-edits";
import type { OpenFile } from "../model/file-explorer";
import { FileErrorView, FileLoadingView, FileViewerView, NoPreviewView } from "./FileViewerView";
import { MediaViewer } from "./MediaViewer";

const CodeViewer = lazy(() =>
  import("./CodeViewer").then((module) => ({ default: module.CodeViewer })),
);

type FileState =
  | { status: "loading" }
  | { status: "ready"; file: WorkspaceFile }
  | { status: "error"; message: string };

export function FileViewer({
  mission,
  opened: { repositoryId, path },
  version,
  onSaved,
  onClose,
}: {
  mission: Mission;
  opened: OpenFile;
  version: string;
  onSaved(): void;
  onClose(): void;
}) {
  const [state, setState] = useState<FileState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const reads = useRef(0);

  useEffect(() => {
    const read = ++reads.current;
    const receive = (next: FileState) => {
      if (read !== reads.current) return;

      setState((previous) => {
        const editing =
          previous.status === "ready" &&
          previous.file.content.kind === "text" &&
          useFileEdits.getState().edits[fileKey({ missionId: mission.id, repositoryId, path })];

        const editable = next.status === "ready" && next.file.content.kind === "text";

        return editing && !editable ? previous : next;
      });
    };

    void desktop.workspaceFile(mission.id, repositoryId, path).then(
      (file) => receive({ status: "ready", file }),
      (cause) => receive({ status: "error", message: userMessage(cause) }),
    );

    return () => {
      reads.current += 1;
    };
  }, [mission.id, repositoryId, path, version, attempt]);

  return (
    <FileViewerView
      path={path}
      size={state.status === "ready" ? state.file.size : undefined}
      loading={state.status === "loading"}
      onClose={onClose}
    >
      {state.status === "loading" ? (
        <FileLoadingView />
      ) : state.status === "error" ? (
        <FileErrorView message={state.message} onRetry={() => setAttempt((value) => value + 1)} />
      ) : (
        <FileContent
          mission={mission}
          repositoryId={repositoryId}
          name={path.slice(path.lastIndexOf("/") + 1)}
          file={state.file}
          onDiskStale={() => {
            reads.current += 1;
            onSaved();
          }}
        />
      )}
    </FileViewerView>
  );
}

function FileContent({
  mission,
  repositoryId,
  name,
  file,
  onDiskStale,
}: {
  mission: Mission;
  repositoryId: string;
  name: string;
  file: WorkspaceFile;
  onDiskStale(): void;
}) {
  const { content } = file;
  const unavailable = (title: string, description: string) => (
    <NoPreview
      mission={mission}
      repositoryId={repositoryId}
      path={file.path}
      title={title}
      description={description}
    />
  );

  if (content.kind === "text")
    return (
      <EditorBoundary
        fallback={unavailable("The editor didn't load", "Close this file and open it again.")}
      >
        <Suspense fallback={<FileLoadingView />}>
          <CodeViewer
            target={{ missionId: mission.id, repositoryId, path: file.path }}
            disk={content}
            readOnly={mission.archivedAt !== null}
            onDiskStale={onDiskStale}
          />
        </Suspense>
      </EditorBoundary>
    );

  if (content.kind === "too-large")
    return unavailable(
      "This file is too large to display",
      `It is ${formatByteSize(file.size)}. Open it with another app instead.`,
    );

  if (content.kind === "binary")
    return unavailable(
      "No preview for this file",
      "It holds binary or non-UTF-8 data. Open it with another app instead.",
    );

  return (
    <MediaViewer
      key={content.data}
      kind={content.kind}
      mediaType={content.mediaType}
      data={content.data}
      name={name}
      fallback={unavailable(
        "No preview for this file",
        `Chef couldn't display this ${content.kind}. The file may be damaged or use an unsupported format.`,
      )}
    />
  );
}

class EditorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function NoPreview({
  mission,
  repositoryId,
  path,
  title,
  description,
}: {
  mission: Mission;
  repositoryId: string;
  path: string;
  title: string;
  description: string;
}) {
  const { server } = useDesktopState();
  const workspace = mission.workspaces.find((item) => item.repositoryId === repositoryId);

  return (
    <NoPreviewView
      title={title}
      description={description}
      showInFolder={server === null && workspace ? desktop.folderLabel() : undefined}
      onShowInFolder={() => {
        if (workspace)
          void desktop
            .showInFolder(`${workspace.workspacePath}/${path}`)
            .catch((cause: unknown) => toast.error(userMessage(cause)));
      }}
    />
  );
}
