import { formatByteSize } from "@chef/client-runtime/format-bytes";
import type { Mission, WorkspaceFile } from "@chef/domain";
import { ThinkingShimmer } from "@chef/ui/agentui/thinking-shimmer";
import { Button } from "@chef/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@chef/ui/components/empty";
import { IconClose } from "@pixilui/icons/react/close";
import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { desktop, useDesktopState, userMessage } from "../../../shared/api";
import { fileKey, useFileEdits } from "../model/file-edits";
import type { OpenFile } from "../model/file-explorer";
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
  const separator = path.lastIndexOf("/");
  const name = path.slice(separator + 1);
  const folder = path.slice(0, Math.max(separator, 0));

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
    <section
      aria-label={`File ${path}`}
      aria-busy={state.status === "loading"}
      className="absolute inset-0 z-10 flex min-h-0 min-w-0 flex-col bg-background"
    >
      <header className="flex min-h-11 min-w-0 shrink-0 items-center gap-2 border-b pr-2 pl-4">
        <h2 className="flex min-w-0 flex-1 items-baseline gap-2 text-sm" title={path}>
          <span className="max-w-full shrink-0 truncate font-medium">{name}</span>
          {folder && <span className="truncate text-xs text-muted-foreground">{folder}</span>}
        </h2>
        {state.status === "ready" && (
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {formatByteSize(state.file.size)}
          </span>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Close file"
          title="Close file"
          onClick={onClose}
        >
          <IconClose aria-hidden="true" />
        </Button>
      </header>
      {state.status === "loading" ? (
        <FileLoading />
      ) : state.status === "error" ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Couldn't open this file</EmptyTitle>
            <EmptyDescription role="alert">{state.message}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAttempt((value) => value + 1)}
            >
              Try again
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <FileContent
          mission={mission}
          repositoryId={repositoryId}
          name={name}
          file={state.file}
          onDiskStale={() => {
            reads.current += 1;
            onSaved();
          }}
        />
      )}
    </section>
  );
}

function FileLoading() {
  return (
    <p
      role="status"
      className="p-4 text-sm transition-opacity delay-300 duration-150 starting:opacity-0 motion-reduce:transition-none"
    >
      <ThinkingShimmer>Opening file…</ThinkingShimmer>
    </p>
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
        <Suspense fallback={<FileLoading />}>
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
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {server === null && workspace && (
        <EmptyContent>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              void desktop
                .showInFolder(`${workspace.workspacePath}/${path}`)
                .catch((cause: unknown) => toast.error(userMessage(cause)))
            }
          >
            {desktop.folderLabel()}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}
